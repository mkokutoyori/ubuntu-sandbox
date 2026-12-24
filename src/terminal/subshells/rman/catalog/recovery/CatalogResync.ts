import type { SqlQueryOutcome } from '../../integration/IRmanOracleContext';
import { RMAN_ERRORS, rmanFailure } from '../../core/RmanMessages';
import { CatalogFailure, CatalogStore, NEXT_KEY, OWN_KEY, differences, rowsOf, selectList, type Assigned } from './CatalogStore';
import { DEFAULT_OUTPUT_KEPT_DAYS } from '../../session/RmanConfig';
import {
  DATABASE_SHAPE, INCARNATION_SHAPE, MIRRORED_RECORDS, OWNED_TABLES, SESSION_COLUMNS, SITE_COLUMNS, identityOf, shapeOf, sourceShape, storedColumns,
  type CatalogRow, type ColumnShape, type MirroredRecord,
} from './records';

export interface CatalogedDatabase {
  readonly dbKey: number;
  readonly dbId: number;
  readonly currentIncarnation: number;
  readonly pdbKey: number;
  readonly pdbIncarnation: number;
  readonly siteKey: number;
}

export type TargetQuery = (statement: string) => SqlQueryOutcome;

export interface ResyncOutcome {
  readonly structural: boolean;
  readonly newIncarnation: boolean;
}

interface KnownRecords {
  readonly rows: Map<string, CatalogRow>;
}

const ownedShape = (table: string): ColumnShape[] => shapeOf(OWNED_TABLES.find(owned => owned.table === table)?.shape ?? '');
export const INCARNATION_COLUMNS = ownedShape('DBINC');
export const DATABASE_COLUMNS = ownedShape('DB');
const CHECKPOINT_COLUMNS = ownedShape('CKP');
const APPEND_ONLY: ReadonlySet<string> = new Set(['RLH', 'ROUT']);
const HIGH_WATER: Readonly<Record<string, string>> = {
  RLH: 'HIGH_RLH_RECID', AL: 'HIGH_AL_RECID', BS: 'HIGH_BS_RECID', BP: 'HIGH_BP_RECID', BDF: 'HIGH_BDF_RECID', CDF: 'HIGH_CDF_RECID', BRL: 'HIGH_BRL_RECID', BSF: 'HIGH_BSF_RECID', RSR: 'HIGH_RSR_RECID',
};

export class CatalogResync {
  private readonly known = new Map<string, KnownRecords>();
  private incarnations: CatalogRow[] | null = null;

  constructor(private readonly store: CatalogStore, private readonly target: TargetQuery) {}

  forget(): void {
    this.known.clear();
    this.incarnations = null;
  }

  records(database: CatalogedDatabase, table: string): readonly CatalogRow[] {
    const record = MIRRORED_RECORDS.find(candidate => candidate.table === table);
    return record === undefined ? [] : [...this._known(record, database).rows.values()];
  }

  incarnationRows(database: CatalogedDatabase): readonly CatalogRow[] {
    this.incarnations ??= this.store.select('DBINC', INCARNATION_COLUMNS, `WHERE DB_KEY = ${database.dbKey} ORDER BY DBINC_KEY`);
    return this.incarnations;
  }

  read(view: string, shape: string): CatalogRow[] {
    const columns = shapeOf(shape);
    const answer = this.target(`SELECT ${selectList(columns)} FROM ${view}`);
    if (answer.ok === false) throw new CatalogFailure(rmanFailure(RMAN_ERRORS.RMAN_06003, answer.error));
    return rowsOf(columns, answer);
  }

  targetDatabase(): CatalogRow {
    return this.read('V$DATABASE', DATABASE_SHAPE)[0] ?? {};
  }

  firstIncarnation(dbKey: number, name: string): number {
    const current = this.read('V$DATABASE_INCARNATION', INCARNATION_SHAPE).find(row => row.STATUS === 'CURRENT') ?? {};
    return this.store.insertKeyed('DBINC', INCARNATION_COLUMNS, 'DBINC_KEY', this._incarnation(dbKey, name, current, null));
  }

  run(database: CatalogedDatabase, full: boolean): ResyncOutcome {
    const views = new Map<string, CatalogRow[]>();
    const read = (view: string, shape: string): readonly CatalogRow[] => {
      const id = `${view} ${shape}`;
      const rows = views.get(id) ?? this.read(view, shape);
      views.set(id, rows);
      return rows;
    };
    const target = read('V$DATABASE', DATABASE_SHAPE)[0] ?? {};
    const opened = String(target.OPEN_MODE ?? '').startsWith('READ');
    const newIncarnation = this._currentIncarnation(database, target, read);
    let structural = newIncarnation;
    const current = this._database(database);
    let changed = structural;
    for (const record of MIRRORED_RECORDS) {
      if (record.lifecycle === 'schema' && !opened) continue;
      const altered = this._mirror(record, current, read, target);
      changed ||= altered;
      structural ||= altered && record.structural === true;
      if (record.table === 'DF') changed = this._ancestors(current, target, read) || changed;
    }
    this._expireOutput(current, read);
    if (full || structural || changed) this._checkpoint(current, target, full || structural ? 'FULL' : 'PARTIAL');
    return { structural, newIncarnation };
  }

  private _expireOutput(database: CatalogedDatabase, read: (view: string, shape: string) => readonly CatalogRow[]): void {
    const configured = read('V$RMAN_CONFIGURATION', 'NAME:65 VALUE:1025').find(row => row.NAME === 'RMAN OUTPUT')?.VALUE;
    const keptDays = /\d+/.exec(String(configured ?? ''))?.[0] ?? String(DEFAULT_OUTPUT_KEPT_DAYS);
    this.store.execute(`DELETE FROM ROUT WHERE DB_KEY = ${database.dbKey} AND RSR_KEY IN (SELECT RSR_KEY FROM RSR WHERE DB_KEY = ${database.dbKey} AND START_TIME <= SYSDATE - ${keptDays})`);
  }

  private _database(database: CatalogedDatabase): CatalogedDatabase {
    const current = this.incarnationRows(database).find(row => row.STATUS === 'CURRENT');
    return current === undefined ? database : { ...database, currentIncarnation: Number(current.DBINC_KEY) };
  }

  private _incarnation(dbKey: number, name: string, row: CatalogRow, parent: number | null): CatalogRow {
    return {
      DB_KEY: dbKey, DB_NAME: name, 'RESETLOGS_CHANGE#': row['RESETLOGS_CHANGE#'] ?? null, RESETLOGS_TIME: row.RESETLOGS_TIME ?? null, PARENT_DBINC_KEY: parent,
      'PRIOR_RESETLOGS_CHANGE#': row['PRIOR_RESETLOGS_CHANGE#'] || null, PRIOR_RESETLOGS_TIME: row.PRIOR_RESETLOGS_TIME ?? null, STATUS: row.STATUS ?? null,
    };
  }

  private _matching(database: CatalogedDatabase, scn: unknown, time: unknown): CatalogRow | undefined {
    const rows = this.incarnationRows(database);
    return rows.find(row => row['RESETLOGS_CHANGE#'] === scn && row.RESETLOGS_TIME === time) ?? rows.find(row => row['RESETLOGS_CHANGE#'] === scn);
  }

  private _currentIncarnation(database: CatalogedDatabase, target: CatalogRow, read: (view: string, shape: string) => readonly CatalogRow[]): boolean {
    const all = read('V$DATABASE_INCARNATION', INCARNATION_SHAPE);
    const current = all.find(row => row.STATUS === 'CURRENT');
    if (current === undefined || this._matching(database, current['RESETLOGS_CHANGE#'], current.RESETLOGS_TIME)?.STATUS === 'CURRENT') return false;
    const prior = this._matching(database, current['PRIOR_RESETLOGS_CHANGE#'], current.PRIOR_RESETLOGS_TIME);
    const existing = this._matching(database, current['RESETLOGS_CHANGE#'], current.RESETLOGS_TIME);
    this.store.update('DBINC', INCARNATION_COLUMNS, { STATUS: 'PARENT' }, { DB_KEY: database.dbKey, STATUS: 'CURRENT' });
    const key = existing === undefined
      ? this.store.insertKeyed('DBINC', INCARNATION_COLUMNS, 'DBINC_KEY', this._incarnation(database.dbKey, String(target.NAME), current, prior === undefined ? null : Number(prior.DBINC_KEY)))
      : Number(existing.DBINC_KEY);
    if (existing !== undefined) this.store.update('DBINC', INCARNATION_COLUMNS, { STATUS: 'CURRENT' }, { DBINC_KEY: key });
    this.store.update('DB', DATABASE_COLUMNS, { CURR_DBINC_KEY: key }, { DB_KEY: database.dbKey });
    this.incarnations = null;
    return true;
  }

  private _ancestors(database: CatalogedDatabase, target: CatalogRow, read: (view: string, shape: string) => readonly CatalogRow[]): boolean {
    const all = [...read('V$DATABASE_INCARNATION', INCARNATION_SHAPE)].sort((a, b) => Number(a['INCARNATION#']) - Number(b['INCARNATION#']));
    let changed = false;
    for (const row of all) {
      const parent = this._matching(database, row['PRIOR_RESETLOGS_CHANGE#'], row.PRIOR_RESETLOGS_TIME);
      const parentKey = parent === undefined ? null : Number(parent.DBINC_KEY);
      const known = this._matching(database, row['RESETLOGS_CHANGE#'], row.RESETLOGS_TIME);
      if (known === undefined) {
        this.store.insert('DBINC', INCARNATION_COLUMNS, { ...this._incarnation(database.dbKey, String(target.NAME), row, parentKey), DBINC_KEY: { sql: NEXT_KEY } });
      } else {
        const altered = differences(known, { STATUS: row.STATUS, PARENT_DBINC_KEY: parentKey ?? known.PARENT_DBINC_KEY }, ['STATUS', 'PARENT_DBINC_KEY']);
        if (Object.keys(altered).length === 0) continue;
        this.store.update('DBINC', INCARNATION_COLUMNS, altered, { DBINC_KEY: known.DBINC_KEY });
      }
      this.incarnations = null;
      changed = true;
    }
    return changed;
  }

  private _known(record: MirroredRecord, database: CatalogedDatabase): KnownRecords {
    const present = this.known.get(record.table);
    if (present !== undefined) return present;
    const columns = storedColumns(record).filter(column => !APPEND_ONLY.has(record.table) || record.identity.includes(column.name));
    const rows = this.store.select(record.table, columns, `WHERE DB_KEY = ${database.dbKey}`);
    const loaded = { rows: new Map(rows.filter(row => record.lifecycle !== 'schema' || row['DROP_CHANGE#'] === null).map(row => [identityOf(row, record.identity), row])) };
    this.known.set(record.table, loaded);
    return loaded;
  }

  private _mirror(record: MirroredRecord, database: CatalogedDatabase, read: (view: string, shape: string) => readonly CatalogRow[], target: CatalogRow): boolean {
    const known = this._known(record, database);
    const columns = storedColumns(record);
    const compared = columns.map(column => column.name).filter(name => name !== record.key && !SESSION_COLUMNS.has(name) && !(record.parents ?? []).some(parent => parent.column === name));
    const seen = new Set<string>();
    let changed = false;
    let inserted = false;
    for (const source of read(record.source, sourceShape(record))) {
      if (record.keeps?.(source) === false) continue;
      const row: CatalogRow = { ...source, ...record.derive?.(source, read) };
      const identity = identityOf(row, record.identity);
      seen.add(identity);
      const stored = known.rows.get(identity);
      if (record.gone?.(row) === true) {
        if (stored === undefined) continue;
        this.store.remove(record.table, columns, { DB_KEY: database.dbKey, ...pick(row, record.identity) });
        known.rows.delete(identity);
        changed = true;
        continue;
      }
      if (stored === undefined) {
        const parents = this._parents(record, database, row);
        if (parents === null) continue;
        this.store.insert(record.table, columns, { ...pick(row, compared), ...this._sessionKeys(database, row), ...parents, ...(record.key === undefined ? {} : { [record.key]: { sql: NEXT_KEY } }) });
        known.rows.set(identity, { ...row, DB_KEY: database.dbKey });
        inserted = true;
        changed = true;
        continue;
      }
      if (APPEND_ONLY.has(record.table)) continue;
      const altered = differences(stored, row, compared.filter(name => name !== 'DROP_CHANGE#' && name !== 'DROP_TIME'));
      if (Object.keys(altered).length === 0) continue;
      this.store.update(record.table, columns, altered, { DB_KEY: database.dbKey, ...pick(row, record.identity) });
      known.rows.set(identity, { ...stored, ...altered });
      changed = true;
    }
    for (const [identity, row] of record.lifecycle === 'record' ? [] : [...known.rows]) {
      if (seen.has(identity)) continue;
      const where = { DB_KEY: database.dbKey, ...pick(row, record.identity) };
      if (record.lifecycle === 'current') this.store.remove(record.table, columns, where);
      else this.store.update(record.table, columns, { 'DROP_CHANGE#': target.CURRENT_SCN, DROP_TIME: { sql: 'SYSDATE' } }, where);
      known.rows.delete(identity);
      changed = true;
    }
    if (inserted && record.key !== undefined) this.known.delete(record.table);
    return changed;
  }

  private _sessionKeys(database: CatalogedDatabase, row: CatalogRow): Record<string, number> {
    const own = row['RESETLOGS_CHANGE#'] === undefined ? undefined : this._matching(database, row['RESETLOGS_CHANGE#'], row.RESETLOGS_TIME);
    return { DB_KEY: database.dbKey, DBINC_KEY: own === undefined ? database.currentIncarnation : Number(own.DBINC_KEY), SITE_KEY: database.siteKey, PDB_KEY: database.pdbKey, PDBINC_KEY: database.pdbIncarnation };
  }

  private _parents(record: MirroredRecord, database: CatalogedDatabase, row: CatalogRow): Record<string, Assigned> | null {
    const keys: Record<string, Assigned> = {};
    for (const parent of record.parents ?? []) {
      const identity = parent.locate(row);
      if (identity === null) continue;
      if (identity === 'SELF') {
        keys[parent.column] = { sql: OWN_KEY };
        continue;
      }
      const owner = MIRRORED_RECORDS.find(candidate => candidate.table === parent.table) as MirroredRecord;
      const found = this._known(owner, database).rows.get(identity);
      if (found === undefined) {
        if (parent.table === 'BS') return null;
        continue;
      }
      const values = Object.fromEntries(owner.identity.map((name, index) => [name, Number(identity.split('|')[index])]));
      const key = found[owner.key as string];
      keys[parent.column] = typeof key === 'number'
        ? key
        : { sql: `(SELECT ${owner.key} FROM ${owner.table} WHERE DB_KEY = ${database.dbKey} AND ${Object.entries(values).map(([name, value]) => `${name} = ${value}`).join(' AND ')})` };
    }
    return keys;
  }

  private _checkpoint(database: CatalogedDatabase, target: CatalogRow, type: 'FULL' | 'PARTIAL'): void {
    if (type === 'PARTIAL') this.store.remove('CKP', CHECKPOINT_COLUMNS, { DB_KEY: database.dbKey, CKP_TYPE: 'PARTIAL' });
    const sequence = target['CONTROLFILE_SEQUENCE#'];
    this.store.insert('CKP', CHECKPOINT_COLUMNS, {
      CKP_KEY: { sql: NEXT_KEY }, DB_KEY: database.dbKey, DBINC_KEY: database.currentIncarnation, CKP_SCN: target['CONTROLFILE_CHANGE#'], CKP_CF_SEQ: sequence,
      CKP_TIME: type === 'FULL' ? target.CONTROLFILE_TIME : null, CKP_TYPE: type, CKP_DB_STATUS: String(target.OPEN_MODE ?? '').startsWith('READ') ? 'OPEN' : 'MOUNTED',
      SITE_KEY: database.siteKey, CF_CREATE_TIME: target.CONTROLFILE_CREATED, RESYNC_TIME: { sql: 'SYSDATE' },
    });
    const highest = Object.fromEntries(Object.entries(HIGH_WATER).map(([table, column]) => [column, Math.max(0, ...this.records(database, table).map(row => Number(row.RECID ?? 0)))]));
    this.store.update('NODE', SITE_COLUMNS, {
      DBINC_KEY: database.currentIncarnation, CKP_SCN: target['CONTROLFILE_CHANGE#'], ...(type === 'FULL' ? { FULL_CKP_CF_SEQ: sequence } : {}), JOB_CKP_CF_SEQ: sequence, ...highest,
    }, { SITE_KEY: database.siteKey });
  }
}

function pick(row: CatalogRow, names: readonly string[]): CatalogRow {
  return Object.fromEntries(names.map(name => [name, row[name] ?? null]));
}
