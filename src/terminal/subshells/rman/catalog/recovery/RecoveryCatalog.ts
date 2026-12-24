import { ZonedDate } from '@/network/core/time/ZonedDate';
import type { KeepLimit } from '../keep';
import { ok, err, type Result } from '../../core/Result';
import type { RmanError } from '../../core/RmanError';
import type { SqlQueryOutcome } from '../../integration/IRmanOracleContext';
import { CATALOG_INSTALLATION_STEP, RMAN_ERRORS, rmanFailure, rmanMessage, rmanStack, rmanStackAfter } from '../../core/RmanMessages';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { rmanWallDay } from '../../core/pureUtils';
import { CATALOG_DATE_FORMAT, CatalogFailure, CatalogStore, NEXT_KEY, type CatalogConnection } from './CatalogStore';
import { CatalogResync, DATABASE_COLUMNS, type CatalogedDatabase, type ResyncOutcome } from './CatalogResync';
import { CatalogScripts } from './CatalogScripts';
import { SITE_COLUMNS, catalogDdl, catalogRemoval, shapeOf, type CatalogRow } from './records';

export const CATALOG_VERSION = '19.03.00.00.00';

export interface CatalogTarget {
  dbName(): string;
  readonly mounted: () => boolean;
  readonly knownDbId: () => number | null;
  readonly query: (statement: string) => SqlQueryOutcome;
}

export type CatalogConfirmation = 'DROP' | 'UPGRADE';

const TARGET_NOT_FOUND = rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, RMAN_ERRORS.RMAN_20001));

const REGISTERED_SHAPE = shapeOf('DB_KEY DBINC_KEY DBID NAME:8');
const SITE_SUMMARY = shapeOf('DB_KEY DATABASE_ROLE:7 DB_UNIQUE_NAME:120');
const INCARNATION_VIEW = shapeOf('DB_KEY DBINC_KEY NAME:8 DBID STATUS:8 RESETLOGS_CHANGE# RESETLOGS_TIME:d');
const SCHEMA_FILE = shapeOf('FILE# TS# TABLESPACE_NAME:30 NAME:1024 BYTES CREATION_CHANGE# CREATION_TIME:d DROP_CHANGE# DROP_TIME:d');
const SCHEMA_TEMPFILE = shapeOf('FILE# TS# TABLESPACE_NAME:30 NAME:1024 BYTES MAXSIZE BLOCK_SIZE CREATION_CHANGE# CREATION_TIME:d DROP_CHANGE# DROP_TIME:d');
const SCHEMA_TABLESPACE = shapeOf('TS# NAME:30 RBS_COUNT');

export interface CatalogedSchema {
  readonly datafiles: readonly CatalogRow[];
  readonly tempfiles: readonly CatalogRow[];
  readonly rollbackTablespaces: ReadonlySet<string>;
  readonly uniqueName: string;
}

export type SchemaMoment = { readonly scn: number } | { readonly time: Date } | null;

export class RecoveryCatalog {
  private readonly store: CatalogStore;
  private readonly resynchronizer: CatalogResync;
  private located: CatalogedDatabase | null = null;
  private awaiting: CatalogConfirmation | null = null;
  readonly scripts: CatalogScripts;

  constructor(connection: CatalogConnection, private readonly target: CatalogTarget, readonly owner: string) {
    this.store = new CatalogStore(connection);
    this.resynchronizer = new CatalogResync(this.store, target.query);
    this.scripts = new CatalogScripts(this.store, () => (this.installed() ? this._found()?.dbKey ?? null : null));
  }

  installed(): boolean {
    return this.store.attempt('SELECT VERSION FROM RCVER').ok === true;
  }

  confirms(action: CatalogConfirmation): boolean {
    const confirmed = this.awaiting === action;
    this.awaiting = confirmed ? null : action;
    return confirmed;
  }

  createSchema(tablespace?: string): Result<void, RmanError> {
    if (!this._holdsOwnerRole()) return err(rmanFailure(RMAN_ERRORS.RMAN_06426, this.owner));
    if (this.installed()) return err(this._installationFailure('rcver', [ORACLE_ERRORS.ORA_00955]));
    for (const statement of catalogDdl(tablespace)) {
      const created = this.store.attempt(statement);
      if (created.ok === true) continue;
      const object = /^CREATE \w+ (\w+)/.exec(statement)?.[1]?.toLowerCase() ?? '';
      this._removeSchema();
      return err(this._installationFailure(object, [created.error]));
    }
    const room = this.store.attempt('ALTER TABLE CONFIG ALLOCATE EXTENT');
    if (room.ok === false) {
      this._removeSchema();
      return err(this._installationFailure('config_update', [room.error, ORACLE_ERRORS.ORA_00942]));
    }
    return this._guard(() => {
      this.store.insert('RCVER', shapeOf('VERSION:15'), { VERSION: CATALOG_VERSION });
      this.store.commit();
    });
  }

  dropSchema(): Result<void, RmanError> {
    if (!this.installed()) return err(rmanFailure(RMAN_ERRORS.RMAN_06428));
    this._removeSchema();
    this.located = null;
    this.resynchronizer.forget();
    return ok(undefined);
  }

  locate(): Result<CatalogedDatabase, RmanError> {
    if (!this.installed()) return err(rmanFailure(RMAN_ERRORS.RMAN_06428));
    return this._guard(() => {
      const found = this._found();
      if (found === null) throw new CatalogFailure(TARGET_NOT_FOUND);
      return found;
    });
  }

  registerDatabase(): Result<void, RmanError> {
    if (!this.installed()) return err(rmanFailure(RMAN_ERRORS.RMAN_06428));
    return this._guard(() => {
      if (this._found() !== null) throw new CatalogFailure(rmanFailure(RMAN_ERRORS.RMAN_20002));
      const database = this.resynchronizer.targetDatabase();
      const name = String(database.NAME);
      const uniqueName = String(database.DB_UNIQUE_NAME ?? name);
      const dbKey = this.store.insertKeyed('DB', DATABASE_COLUMNS, 'DB_KEY', { DB_ID: database.DBID, REG_DB_UNIQUE_NAME: uniqueName });
      const incarnation = this.resynchronizer.firstIncarnation(dbKey, name);
      const siteKey = this.store.insertKeyed('NODE', SITE_COLUMNS, 'SITE_KEY', {
        ...Object.fromEntries(SITE_COLUMNS.filter(column => /^(?:HIGH|LOW)_/.test(column.name)).map(column => [column.name, 0])),
        DB_KEY: dbKey, DATABASE_ROLE: String(database.DATABASE_ROLE).startsWith('PRIMARY') ? 'PRIMARY' : 'STANDBY', CF_CREATE_TIME: database.CONTROLFILE_CREATED,
        DB_UNIQUE_NAME: uniqueName, FORCE_RESYNC2CF: 'NO', DBINC_KEY: incarnation, BCR_IN_USE: 'YES',
      });
      const [pdbKey, pdbIncarnation] = [this._nextKey(), this._nextKey()];
      this.store.update('DB', DATABASE_COLUMNS, { CURR_DBINC_KEY: incarnation, PDB_KEY: pdbKey, PDBINC_KEY: pdbIncarnation }, { DB_KEY: dbKey });
      this.resynchronizer.forget();
      this.located = null;
      this.resynchronizer.run(this._found() as CatalogedDatabase, true);
      this.store.commit();
    });
  }

  unregisterDatabase(database: { readonly dbKey: number }): Result<void, RmanError> {
    return this._guard(() => {
      this.store.remove('DB', DATABASE_COLUMNS, { DB_KEY: database.dbKey });
      this.store.commit();
      this.located = null;
      this.resynchronizer.forget();
    });
  }

  resync(full: boolean): Result<ResyncOutcome, RmanError> {
    const database = this.locate();
    if (database.ok === false) return database;
    if (!this.target.mounted()) return ok({ structural: false, newIncarnation: false });
    return this._guard(() => {
      const outcome = this.resynchronizer.run(database.value, full);
      this.store.commit();
      this.located = null;
      return outcome;
    });
  }

  records(table: string): readonly CatalogRow[] {
    const database = this._found();
    return database === null ? [] : this.resynchronizer.records(database, table);
  }

  databaseNamed(name: string): readonly CatalogRow[] {
    return this.store.select('RC_DATABASE', REGISTERED_SHAPE, `WHERE NAME = '${name.toUpperCase().replace(/'/g, "''")}'`);
  }

  databaseWithId(dbId: number): { readonly name: string } | undefined {
    if (!this.installed()) return undefined;
    const [found] = this.store.select('RC_DATABASE', REGISTERED_SHAPE, `WHERE DBID = ${dbId}`);
    return found === undefined ? undefined : { name: String(found.NAME) };
  }

  locatedName(): string {
    const database = this._found();
    return database === null ? '' : this.databaseWithId(database.dbId)?.name ?? '';
  }

  databases(): readonly CatalogRow[] {
    const registered = this.store.select('RC_DATABASE', REGISTERED_SHAPE);
    return this.store.select('RC_SITE', SITE_SUMMARY, 'ORDER BY SITE_KEY').map(site => ({ ...registered.find(database => database.DB_KEY === site.DB_KEY), ...site }));
  }

  incarnations(): readonly CatalogRow[] {
    return this.store.select('RC_DATABASE_INCARNATION', INCARNATION_VIEW, 'ORDER BY DB_KEY, RESETLOGS_CHANGE#');
  }

  schemaAt(database: CatalogedDatabase, moment: SchemaMoment): CatalogedSchema {
    const existing = `WHERE DB_KEY = ${database.dbKey} AND ${existedAt(moment)} ORDER BY FILE#`;
    const tablespaces = this.store.select('TS', SCHEMA_TABLESPACE, `WHERE DB_KEY = ${database.dbKey}`);
    return {
      datafiles: this.store.select('DF', SCHEMA_FILE, existing),
      tempfiles: this.store.select('TF', SCHEMA_TEMPFILE, existing),
      rollbackTablespaces: new Set(tablespaces.filter(row => Number(row.RBS_COUNT ?? 0) > 0).map(row => String(row.NAME))),
      uniqueName: String(this.databases().find(row => row.DB_KEY === database.dbKey)?.DB_UNIQUE_NAME ?? ''),
    };
  }

  forgetBackupSet(bsKey: number): void {
    for (const table of ['BP', 'BDF', 'BCF', 'BSF', 'BRL', 'BS']) this.store.remove(table, [], { BS_KEY: bsKey });
    this.store.commit();
    this.resynchronizer.forget();
  }

  forgetBackupPiece(bpKey: number): void {
    this.store.remove('BP', [], { BP_KEY: bpKey });
    this.store.commit();
    this.resynchronizer.forget();
  }

  setPieceStatus(bpKey: number, status: string): void {
    this.store.update('BP', shapeOf('STATUS:1'), { STATUS: status }, { BP_KEY: bpKey });
    this.store.commit();
    this.resynchronizer.forget();
  }

  setBackupSetKeep(bsKey: number, limit: KeepLimit, zone: string | undefined): void {
    const until = typeof limit === 'number' ? wallText(ZonedDate.in(limit, zone ?? 'UTC')) : null;
    this.store.update('BS', shapeOf('KEEP:3 KEEP_UNTIL:d KEEP_OPTIONS:11'), { KEEP: limit === undefined ? 'NO' : 'YES', KEEP_UNTIL: until, KEEP_OPTIONS: limit === undefined ? null : 'BACKUP_LOGS' }, { BS_KEY: bsKey });
    this.store.commit();
    this.resynchronizer.forget();
  }

  knowsUser(user: string): boolean {
    return this.store.select('ALL_USERS', shapeOf('USERNAME:128'), `WHERE USERNAME = '${user.replace(/'/g, "''")}'`).length > 0;
  }

  reading(): RecoveryCatalog | null {
    return this.locate().ok ? this : null;
  }

  private _nextKey(): number {
    return Number(this.store.select('DUAL', [{ name: NEXT_KEY, type: 'NUMBER' }])[0]?.[NEXT_KEY]);
  }

  private _found(): CatalogedDatabase | null {
    if (this.located !== null) return this.located;
    const id = this.target.knownDbId();
    const matches = id === null ? this.databaseNamed(this.target.dbName()) : this.store.select('RC_DATABASE', REGISTERED_SHAPE, `WHERE DBID = ${id}`);
    if (matches.length > 1) throw new CatalogFailure(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, RMAN_ERRORS.RMAN_20005)));
    if (matches.length === 0) return null;
    const dbKey = Number(matches[0].DB_KEY);
    const row = this.store.select('DB', DATABASE_COLUMNS, `WHERE DB_KEY = ${dbKey}`)[0] ?? {};
    const site = this.store.select('NODE', shapeOf('SITE_KEY'), `WHERE DB_KEY = ${dbKey}`)[0] ?? {};
    this.located = {
      dbKey, dbId: Number(row.DB_ID), currentIncarnation: Number(row.CURR_DBINC_KEY), pdbKey: Number(row.PDB_KEY), pdbIncarnation: Number(row.PDBINC_KEY), siteKey: Number(site.SITE_KEY),
    };
    return this.located;
  }

  private _holdsOwnerRole(): boolean {
    return this.store.select('SESSION_ROLES', shapeOf('ROLE:30')).some(row => row.ROLE === 'RECOVERY_CATALOG_OWNER' || row.ROLE === 'DBA');
  }

  private _installationFailure(step: string, errors: readonly string[]): RmanError {
    const relayed = (error: string): string => rmanMessage(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, error).replace(/^RMAN-\d+: /, '');
    return rmanStackAfter([rmanMessage(CATALOG_INSTALLATION_STEP, step), ...errors.map(relayed)], RMAN_ERRORS.RMAN_06433);
  }

  private _removeSchema(): void {
    for (const statement of catalogRemoval()) this.store.attempt(statement);
  }

  private _guard<T>(work: () => T): Result<T, RmanError> {
    try {
      return ok(work());
    } catch (failure) {
      if (failure instanceof CatalogFailure) return err(failure.failure);
      throw failure;
    }
  }
}

function existedAt(moment: SchemaMoment): string {
  if (moment === null) return 'DROP_CHANGE# IS NULL';
  if ('scn' in moment) return `CREATION_CHANGE# <= ${moment.scn} AND (DROP_CHANGE# IS NULL OR DROP_CHANGE# > ${moment.scn})`;
  const instant = `TO_DATE('${wallText(moment.time)}', '${CATALOG_DATE_FORMAT}')`;
  return `CREATION_TIME <= ${instant} AND (DROP_TIME IS NULL OR DROP_TIME > ${instant})`;
}

function wallText(wall: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${rmanWallDay(wall)} ${two(wall.getHours())}:${two(wall.getMinutes())}:${two(wall.getSeconds())}`;
}
