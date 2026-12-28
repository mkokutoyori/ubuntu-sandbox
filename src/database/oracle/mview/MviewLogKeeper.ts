import type { AlterMviewLogStatement, CreateMviewLogStatement, Expression, MviewLogPurge, MviewLogRecording } from '../../engine/parser/ASTNode';
import type { CellValue, ColumnMeta, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { ORACLE_ERRORS } from '../OracleConfig';
import type { MaterializedViewMeta, MviewLogMeta, MviewLogPurgePlan, OracleCatalog } from '../OracleCatalog';
import type { OracleStorage } from '../OracleStorage';
import { oracleFailureAt } from '../OracleFailure';
import { keyOf } from './FastRefresh';
import {
  NEVER_REFRESHED, logRecords, logTableColumns, masterLogColumn, primaryKeyOf, recordedColumns, rowidLogColumn, sequenceLogColumn, updatableLogColumns,
  type LoggedChange,
} from './MviewLogTable';

export interface MviewLogHost {
  readonly storage: OracleStorage;
  readonly catalog: OracleCatalog;
  now(): string;
  evaluateDate(expression: Expression): string;
  tablespaceOf(owner: string, named: string | undefined): string;
  rowidOf(owner: string, master: TableMeta, change: LoggedChange): string;
  transactionNumber(): number;
}

const MAX_NAME = 128;
const LOG_PREFIX = 'MLOG$_';
const UPDATABLE_PREFIX = 'RUPD$_';
const LOG_COMMENT = 'snapshot log for master table';
const UPDATABLE_COMMENT = 'temporary updatable snapshot log';
const SECOND_MS = 1_000;

const subscriberKey = (view: { owner: string; name: string }): string => `${view.owner}.${view.name}`;

const nextSecond = (date: string): string => new Date(Date.parse(`${date.replace(' ', 'T')}Z`) + SECOND_MS).toISOString().slice(0, 19).replace('T', ' ');

export class MviewLogKeeper {
  constructor(private readonly host: MviewLogHost) {}

  create(statement: CreateMviewLogStatement, master: TableMeta): void {
    const { catalog, storage } = this.host;
    const owner = master.schema;
    const { recording } = statement;
    if (owner === 'SYS') throw oracleFailureAt(0, ORACLE_ERRORS.ORA_12010);
    if (catalog.getMviewLog(owner, master.name) !== undefined) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_12000, master.name);
    if (master.temporary === true) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_14451);
    if (recording.objectId) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_12086, owner, master.name);
    const withPrimaryKey = recording.primaryKey || !recording.rowid;
    if (withPrimaryKey && primaryKeyOf(master).length === 0) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_12014, master.name);
    this.requireFilterColumns(recording, master, withPrimaryKey ? primaryKeyOf(master) : [], ORACLE_ERRORS.ORA_12026);
    const tablespace = this.host.tablespaceOf(owner, statement.tablespace);
    const log: MviewLogMeta = {
      owner, master: master.name,
      logTable: this.freeName(owner, LOG_PREFIX, master.name),
      updatableLogTable: withPrimaryKey ? this.freeName(owner, UPDATABLE_PREFIX, master.name) : null,
      withRowid: recording.rowid, withPrimaryKey, withSequence: recording.sequence, commitScnBased: recording.commitScn,
      filterColumns: recording.filterColumns.map(column => column.name),
      includeNewValues: statement.includeNewValues,
      purge: this.purgePlan(statement.purge),
      subscribers: new Map(), commitSubscribers: new Set(), transactionStamps: new Map(), truncatedAt: 0, lastSequence: 0,
      created: new Date(Date.parse(`${this.host.now().replace(' ', 'T')}Z`)),
    };
    storage.createTable({
      schema: owner, name: log.logTable, columns: logTableColumns(log, master), constraints: [], tablespace, rowCount: 0,
      ...(Object.keys(statement.physical).length === 0 ? {} : { physical: statement.physical }),
    });
    storage.createIndex(owner, { name: `I_${log.logTable}`.slice(0, MAX_NAME), tableName: log.logTable, columns: ['XID$$'], unique: false, tablespace });
    catalog.setTableComment(owner, log.logTable, `${LOG_COMMENT} ${owner}.${master.name}`);
    if (log.updatableLogTable !== null) {
      storage.createTable({
        schema: owner, name: log.updatableLogTable, columns: updatableLogColumns(master), constraints: [], temporary: true, onCommit: 'PRESERVE_ROWS', rowCount: 0,
      });
      catalog.setTableComment(owner, log.updatableLogTable, UPDATABLE_COMMENT);
    }
    catalog.registerMviewLog(log);
  }

  alter(statement: AlterMviewLogStatement, master: TableMeta): void {
    const log = this.required(master);
    const { added } = statement;
    if (added !== undefined) this.record(added, log, master, statement.force);
    if (statement.includeNewValues !== undefined) log.includeNewValues = statement.includeNewValues;
    if (statement.purge !== undefined) log.purge = { ...this.purgePlan(statement.purge), lastPurge: log.purge.lastPurge };
    const table = this.host.storage.getTableMeta(log.owner, log.logTable);
    if (table !== undefined && Object.keys(statement.physical).length > 0) table.physical = { ...table.physical, ...statement.physical };
  }

  drop(master: TableMeta): void {
    this.forget(this.required(master));
  }

  masterDropped(owner: string, name: string): void {
    const log = this.host.catalog.getMviewLog(owner, name);
    if (log !== undefined) this.forget(log);
  }

  masterTruncated(owner: string, name: string): void {
    const log = this.host.catalog.getMviewLog(owner, name);
    if (log === undefined) return;
    this.stampPending(log, this.momentAfterAll(log));
    log.truncatedAt = this.host.catalog.nextMviewEvent();
  }

  rowChanged(master: TableMeta, change: LoggedChange): void {
    const { catalog, storage } = this.host;
    if (!catalog.hasMviewLogs()) return;
    const log = catalog.getMviewLog(master.schema, master.name);
    const table = log === undefined ? undefined : storage.getTableMeta(log.owner, log.logTable);
    if (log === undefined || table === undefined) return;
    const shared = {
      ...(log.withRowid ? { M_ROW$$: this.host.rowidOf(master.schema, master, change) } : {}),
      SNAPTIME$$: NEVER_REFRESHED, XID$$: this.host.transactionNumber(),
    };
    for (const record of logRecords(log, master, change)) {
      const cells: Record<string, CellValue> = { ...record, ...shared, ...(log.withSequence ? { SEQUENCE$$: ++log.lastSequence } : {}) };
      table.segmentCreated = true;
      storage.insertRow(log.owner, log.logTable, table.columns.map(column => cells[column.name] ?? null));
    }
  }

  changedKeysFor(view: MaterializedViewMeta, log: MviewLogMeta, master: TableMeta): Set<string> {
    const table = this.host.storage.getTableMeta(log.owner, log.logTable)!;
    const through = log.subscribers.get(subscriberKey(view)) ?? '';
    const positions = primaryKeyOf(master).map(name => table.columns.findIndex(column => column.name.toUpperCase() === name));
    const stampOf = this.stampReader(log, table);
    return new Set(this.host.storage.getRows(log.owner, log.logTable).filter(row => stampOf(row) > through).map(row => keyOf(row, positions)));
  }

  isSubscribed(view: MaterializedViewMeta, log: MviewLogMeta): boolean {
    return (view.refreshMode === 'COMMIT' ? log.commitSubscribers : log.subscribers).has(subscriberKey(view));
  }

  subscribe(view: MaterializedViewMeta, log: MviewLogMeta): void {
    if (view.refreshMode === 'COMMIT') log.commitSubscribers.add(subscriberKey(view));
    else this.readThrough(view, log);
  }

  unsubscribe(view: MaterializedViewMeta): void {
    for (const log of this.host.catalog.getMviewLogs()) {
      log.commitSubscribers.delete(subscriberKey(view));
      if (log.subscribers.delete(subscriberKey(view)) && log.purge.mode !== 'DEFERRED') this.purge(log);
    }
  }

  refreshed(view: MaterializedViewMeta, log: MviewLogMeta): void {
    if (view.refreshMode === 'COMMIT') {
      log.commitSubscribers.add(subscriberKey(view));
      if (log.subscribers.size === 0) this.removeRowsThrough(log, NEVER_REFRESHED);
      return;
    }
    this.readThrough(view, log);
    if (log.purge.mode !== 'DEFERRED') this.purge(log);
  }

  private readThrough(view: MaterializedViewMeta, log: MviewLogMeta): void {
    log.subscribers.delete(subscriberKey(view));
    const moment = this.momentAfterAll(log);
    this.stampPending(log, moment);
    log.subscribers.set(subscriberKey(view), moment);
  }

  private momentAfterAll(log: MviewLogMeta): string {
    const latest = [...log.subscribers.values()].reduce((highest, through) => (through > highest ? through : highest), '');
    const now = this.host.now();
    return latest >= now ? nextSecond(latest) : now;
  }

  purgeDue(): void {
    const { catalog } = this.host;
    if (!catalog.hasMviewLogs()) return;
    for (const log of catalog.getMviewLogs()) {
      if (log.purge.mode !== 'DEFERRED' || log.purge.start === null || log.purge.start > this.host.now()) continue;
      this.purge(log);
      log.purge.start = this.nextPurge(log);
    }
  }

  purgeOldest(owner: string, master: string, views: number, evenUnread: boolean): void {
    const log = this.host.catalog.getMviewLog(owner, master);
    if (log === undefined) return;
    const oldest = [...log.subscribers].sort(([, left], [, right]) => (left < right ? -1 : left > right ? 1 : 0));
    for (const [key] of oldest.slice(0, views)) log.subscribers.delete(key);
    const kept = oldest.slice(views).map(([, through]) => through);
    if (kept.length > 0) this.removeRowsThrough(log, kept[0]);
    else if (evenUnread || oldest.length > 0) this.removeRowsThrough(log, NEVER_REFRESHED);
  }

  private nextPurge(log: MviewLogMeta): string | null {
    if (log.purge.next === null) return null;
    const next = this.host.evaluateDate(log.purge.next);
    return next > this.host.now() ? next : nextSecond(this.host.now());
  }

  private purge(log: MviewLogMeta): void {
    if (log.subscribers.size === 0) return;
    const seenByAll = [...log.subscribers.values()].reduce((lowest, through) => (through < lowest ? through : lowest));
    this.removeRowsThrough(log, seenByAll);
  }

  private removeRowsThrough(log: MviewLogMeta, through: string): void {
    const table = this.host.storage.getTableMeta(log.owner, log.logTable);
    if (table === undefined) return;
    const stampOf = this.stampReader(log, table);
    const rows = this.host.storage.deleteRows(log.owner, log.logTable, row => stampOf(row) <= through);
    log.purge.lastPurge = { at: this.host.now(), rows };
  }

  private stampPending(log: MviewLogMeta, refreshedAt: string): void {
    const table = this.host.storage.getTableMeta(log.owner, log.logTable);
    if (table === undefined) return;
    const stampOf = this.stampReader(log, table);
    const snaptime = table.columns.findIndex(column => column.name === 'SNAPTIME$$');
    const transaction = table.columns.findIndex(column => column.name === 'XID$$');
    if (snaptime < 0) {
      for (const row of this.host.storage.getRows(log.owner, log.logTable)) {
        if (stampOf(row) >= NEVER_REFRESHED) log.transactionStamps.set(Number(row[transaction]), refreshedAt);
      }
      return;
    }
    this.host.storage.updateRows(log.owner, log.logTable, row => stampOf(row) >= NEVER_REFRESHED, row => row.map((cell, index) => (index === snaptime ? refreshedAt : cell)));
  }

  private stampReader(log: MviewLogMeta, table: TableMeta): (row: StorageRow) => string {
    const snaptime = table.columns.findIndex(column => column.name === 'SNAPTIME$$');
    const transaction = table.columns.findIndex(column => column.name === 'XID$$');
    return snaptime >= 0
      ? row => String(row[snaptime] ?? NEVER_REFRESHED)
      : row => log.transactionStamps.get(Number(row[transaction])) ?? NEVER_REFRESHED;
  }

  private forget(log: MviewLogMeta): void {
    const { storage, catalog } = this.host;
    for (const table of [log.logTable, log.updatableLogTable]) {
      if (table !== null && storage.tableExists(log.owner, table)) storage.dropTable(log.owner, table);
    }
    catalog.dropMviewLog(log.owner, log.master);
  }

  private required(master: TableMeta): MviewLogMeta {
    const log = this.host.catalog.getMviewLog(master.schema, master.name);
    if (log === undefined) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_12002, master.schema, master.name);
    return log;
  }

  private record(added: MviewLogRecording, log: MviewLogMeta, master: TableMeta, force: boolean): void {
    if (added.objectId) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_12086, log.owner, log.master);
    if (added.rowid && log.withRowid && !force) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_12022, log.owner, log.master);
    if (added.primaryKey && log.withPrimaryKey && !force) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_12025, log.owner, log.master);
    if (added.sequence && log.withSequence && !force) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_12100, log.owner, log.master);
    if (added.primaryKey && primaryKeyOf(master).length === 0) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_12014, log.master);
    const known = recordedColumns(log, master);
    const fresh = force ? added.filterColumns.filter(column => !known.includes(column.name)) : added.filterColumns;
    this.requireFilterColumns({ ...added, filterColumns: fresh }, master, known, ORACLE_ERRORS.ORA_12027);
    const columns: Omit<ColumnMeta, 'ordinalPosition'>[] = [];
    if (added.rowid && !log.withRowid) columns.push(rowidLogColumn());
    if (added.primaryKey && !log.withPrimaryKey) columns.push(...primaryKeyOf(master).map(name => masterLogColumn(master, name)));
    columns.push(...fresh.map(column => masterLogColumn(master, column.name)));
    if (added.sequence && !log.withSequence) columns.push(sequenceLogColumn());
    for (const column of columns) this.addColumn(log, column);
    log.withRowid ||= added.rowid;
    log.withPrimaryKey ||= added.primaryKey;
    log.withSequence ||= added.sequence;
    log.filterColumns.push(...fresh.map(column => column.name));
  }

  private addColumn(log: MviewLogMeta, column: Omit<ColumnMeta, 'ordinalPosition'>): void {
    const table = this.host.storage.getTableMeta(log.owner, log.logTable)!;
    table.columns.push({ ...column, ordinalPosition: table.columns.length });
    for (const row of this.host.storage.getRows(log.owner, log.logTable)) row.push(null);
  }

  private requireFilterColumns(recording: MviewLogRecording, master: TableMeta, taken: readonly string[], repeated: string): void {
    for (const { name } of recording.filterColumns) {
      if (!master.columns.some(column => column.name.toUpperCase() === name)) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_12026);
      if (taken.includes(name)) throw oracleFailureAt(0, repeated);
    }
  }

  private purgePlan(purge: MviewLogPurge | undefined): MviewLogPurgePlan {
    const lastPurge = { at: this.host.now(), rows: 0 };
    if (purge?.mode !== 'DEFERRED') return { mode: purge?.mode ?? 'SYNCHRONOUS', start: null, interval: null, next: null, lastPurge };
    return {
      mode: 'DEFERRED', start: this.host.evaluateDate((purge.start ?? purge.next)!), interval: purge.nextText ?? null, next: purge.next ?? null, lastPurge,
    };
  }

  private freeName(owner: string, prefix: string, master: string): string {
    const base = `${prefix}${master}`.slice(0, MAX_NAME);
    if (!this.host.storage.tableExists(owner, base)) return base;
    let suffix = 1;
    while (this.host.storage.tableExists(owner, `${base}${suffix}`)) suffix += 1;
    return `${base}${suffix}`;
  }
}
