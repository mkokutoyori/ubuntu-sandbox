/**
 * OracleRuntimeStateActor — maintains the `OracleRuntimeState`
 * collections from the `oracle.*` event stream.
 *
 * This is the canonical reactive bridge for the V$/GV$ views: every
 * mutation here is triggered by a domain event that, in a real Oracle
 * server, would feed the equivalent fixed table. The view files
 * themselves only *read* from this state, never mutate it — keeping
 * the registry strictly Open/Closed.
 */



import { transactionXid } from '../storage/UndoSegments';
import { DEFAULT_LISTENER } from '../listener/ListenerConfiguration';
import type { OracleBlockCorruptionType } from '../events';
import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import {
  type OracleRuntimeState,
  type RuntimeStateBudget,
  type RuntimeRmanStatusRecord,
  DEFAULT_RUNTIME_BUDGET,
} from '../views/OracleRuntimeState';
import { hostNowMs } from '../time/OracleHostClock';
import { dropOldestBeyond } from '../storage/BoundedHistory';
import type { BackupDatafileRecord, OracleRmanOutputExpiredPayload, OracleRmanOutputPayload, OracleRmanStatusPayload, RmanStatusKey, RmanStatusRow, OracleConnectionTracedPayload, OracleSqlParsedPayload, OracleSqlParseFailedPayload, OracleStatisticsNotedPayload, RedoLogSwitchClosedLog } from '../events';

function sameRmanStatus(a: RmanStatusKey, b: RmanStatusKey): boolean {
  return a.recid === b.recid && a.stamp === b.stamp;
}

/** LRU eviction on a Map keyed by `lastLoadTime`-style timestamp. */
function capSqlCache<T extends { lastLoadTime: number }>(
  cache: Map<string, T>, max: number,
): void {
  if (cache.size <= max) return;
  // Sort entries by ascending lastLoadTime and drop the oldest.
  const entries = [...cache.entries()].sort((a, b) => a[1].lastLoadTime - b[1].lastLoadTime);
  const drop = cache.size - max;
  for (let i = 0; i < drop; i++) cache.delete(entries[i][0]);
}

function sessionNumber(sessionId: string): number {
  return parseInt(sessionId, 10) || 0;
}

const BIND_CAPTURE_INTERVAL_MS = 900_000;

export class OracleRuntimeStateActor {
  private subs: Unsubscribe[] = [];
  private nextSid = 100;
  private nextSerial = 1;
  /** Bus events processed since last drain — used to schedule drains
   *  without needing a wall-clock timer. */
  private eventsSinceLastDrain = 0;
  private nextArchivedLogRecid(): number {
    return this.state.archivedLogs.length + this.state.shippedLogs.length + 1;
  }

  /** How often to drain (in handled events). 256 means we sweep once
   *  every ≈256 published events, which keeps drain cost amortised. */
  private static readonly DRAIN_INTERVAL = 256;

  constructor(
    private readonly bus: IEventBus,
    private readonly deviceId: string,
    private readonly state: OracleRuntimeState,
    private readonly budget: RuntimeStateBudget = DEFAULT_RUNTIME_BUDGET,
  ) {}

  start(): void {
    if (this.subs.length > 0) return;
    this.state.startedAt = hostNowMs();

    const scoped = <T extends { deviceId: string }>(handler: (p: T) => void) =>
      (event: { payload: unknown }) => {
        const p = event.payload as T;
        if (p.deviceId !== this.deviceId) return;
        handler(p);
        this.tickDrain();
      };

    this.subs.push(
      this.bus.subscribe('oracle.instance.state-changed', scoped<{
        deviceId: string; sid: string; newState: 'SHUTDOWN' | 'NOMOUNT' | 'MOUNT' | 'OPEN';
      }>((p) => {
        if (p.newState === 'SHUTDOWN') this.clearVolatileState();
      })),

      this.bus.subscribe('oracle.instance.background-process-started', scoped<{ deviceId: string; sessionSid: number }>((p) => {
        this.state.statistics.logon(p.sessionSid);
      })),

      this.bus.subscribe('oracle.session.connected', scoped<{
        deviceId: string; sessionId: string; schema: string; role?: string;
      }>((p) => {
        const sid = this.nextSid++;
        const serial = this.nextSerial++;
        this.state.sessions.set(p.sessionId, {
          sessionId: p.sessionId,
          sid,
          serial,
          username: p.schema.toUpperCase(),
          schema: p.schema.toUpperCase(),
          role: p.role,
          program: 'sqlplus@localhost',
          type: 'USER',
          status: 'INACTIVE',
          logonTime: hostNowMs(),
          inTransaction: false,
        });
      })),

      this.bus.subscribe('oracle.security.connection-traced', scoped<OracleConnectionTracedPayload>((p) => {
        if (p.outcome === 'SUCCESS') this.state.statistics.logon(p.sessionId);
        else if (p.outcome === 'LOGOFF') this.state.statistics.logoff(p.sessionId);
      })),

      this.bus.subscribe('oracle.statistics.noted', scoped<OracleStatisticsNotedPayload>((p) => {
        const sid = sessionNumber(p.sessionId);
        for (const [name, amount] of p.increments) this.state.statistics.add(sid, name, amount);
      })),

      this.bus.subscribe('oracle.session.disconnected', scoped<{
        deviceId: string; sessionId: string;
      }>((p) => {
        this.state.sessions.delete(p.sessionId);
      })),

      this.bus.subscribe('oracle.transaction.started', scoped<{
        deviceId: string; sessionId: string; txId: number; readOnly?: boolean; name?: string;
      }>((p) => {
        const sess = this.state.sessions.get(p.sessionId);
        if (sess) sess.inTransaction = true;
        this.state.transactions.set(p.txId, {
          txId: p.txId,
          sessionId: p.sessionId,
          startedAt: hostNowMs(),
          status: 'ACTIVE',
          usedUblk: 0,
          usedUrec: 0,
          readOnly: p.readOnly === true,
          name: p.name ?? null,
        });
      })),

      this.bus.subscribe('oracle.transaction.committed', scoped<{
        deviceId: string; sessionId: string; txId: number;
      }>((p) => {
        const sess = this.state.sessions.get(p.sessionId);
        if (sess) sess.inTransaction = false;
        const tx = this.state.transactions.get(p.txId);
        if (tx) tx.status = 'COMMITTED';
        if (tx !== undefined && tx.usedUrec > 0) this.state.undoReleasedAt.set(transactionXid(p.txId).usn, hostNowMs());
        this.state.transactions.delete(p.txId);
        this.state.statistics.add(sessionNumber(p.sessionId), 'user commits', 1);
      })),

      this.bus.subscribe('oracle.transaction.rolled-back', scoped<{
        deviceId: string; sessionId: string; txId: number;
      }>((p) => {
        const sess = this.state.sessions.get(p.sessionId);
        if (sess) sess.inTransaction = false;
        this.state.transactions.delete(p.txId);
        this.state.statistics.add(sessionNumber(p.sessionId), 'user rollbacks', 1);
      })),

      this.bus.subscribe('oracle.transaction.undo-measured', scoped<{
        deviceId: string; txId: number; usedUrec: number; usedUblk: number;
      }>((p) => {
        const tx = this.state.transactions.get(p.txId);
        if (tx) { tx.usedUrec = p.usedUrec; tx.usedUblk = p.usedUblk; }
      })),

      this.bus.subscribe('oracle.dml.executed', scoped<{
        deviceId: string; sessionId: string;
      }>((p) => {
        this.state.counters.dml++;
        const sess = this.state.sessions.get(p.sessionId);
        if (sess) sess.status = 'ACTIVE';
      })),

      this.bus.subscribe('oracle.ddl.executed', scoped(() => {
        this.state.counters.ddl++;
      })),

      this.bus.subscribe('oracle.error.raised', scoped(() => {
        this.state.counters.errors++;
      })),

      this.bus.subscribe('oracle.instance.shared-pool-flushed', scoped(() => {
        this.state.sqlCache.clear();
      })),

      this.bus.subscribe('oracle.instance.redo-log-switched', scoped<{ deviceId: string; closed?: RedoLogSwitchClosedLog }>((p) => {
        this.state.counters.redoSwitches++;
        if (p.closed === undefined) return;
        const previous = this.state.logHistory[this.state.logHistory.length - 1];
        this.state.logHistory.push({ recid: (previous?.recid ?? 0) + 1, thread: 1, ...p.closed });
      })),

      this.bus.subscribe('oracle.archive-log.created', scoped<{
        deviceId: string; sequence: number; path: string; scn?: number; resetlogsId: number;
        firstScn?: number; firstTime?: number; nextTime?: number; origin?: string; creator?: string;
      }>((p) => {
        const recid = this.nextArchivedLogRecid();
        const now = hostNowMs();
        const previous = this.state.archivedLogs[this.state.archivedLogs.length - 1];
        const nextScn = p.scn ?? (previous ? previous.nextScn + 1 : 1);
        this.state.archivedLogs.push({
          recid,
          name: p.path,
          sequence: p.sequence,
          thread: 1,
          resetlogsId: p.resetlogsId,
          firstScn: p.firstScn ?? (previous ? previous.nextScn : Math.max(1, nextScn - 1)),
          nextScn,
          firstTime: p.firstTime ?? (previous ? previous.nextTime : now - 60_000),
          nextTime: p.nextTime ?? now,
          creator: p.creator ?? 'ARCH',
          registrar: p.origin === 'RFS' ? 'RFS' : p.creator === 'SRMN' ? 'SRMN' : p.origin === 'CATALOG' ? 'RMAN' : 'ARCH',
        });
        this.state.counters.archiveLogs++;
      })),

      this.bus.subscribe('oracle.archive-log.shipped', scoped<{
        deviceId: string; destId: number; service: string; creator: string; path: string;
      }>((p) => {
        const local = this.state.archivedLogs.find(log => log.name === p.path);
        if (local === undefined) return;
        const known = this.state.shippedLogs.some(log => log.destId === p.destId && log.sequence === local.sequence && log.resetlogsId === local.resetlogsId);
        if (known) return;
        this.state.shippedLogs.push({
          ...local, recid: this.nextArchivedLogRecid(), name: p.service, destId: p.destId, creator: p.creator, registrar: p.creator, deleted: false, expired: false, unavailable: false,
        });
      })),

      this.bus.subscribe('oracle.instance.alert-log-entry-added', scoped<{
        deviceId: string; text: string;
      }>((p) => {
        this.state.alertEntries.push({ ts: hostNowMs(), line: p.text });
        dropOldestBeyond(this.state.alertEntries, this.budget.alertEntries);
      })),

      this.bus.subscribe('oracle.wait.recorded', scoped<{
        deviceId: string; sid: number; sessionId?: string; event: string;
        waitClass: string; waitTimeMicros: number; sqlId?: string;
      }>((p) => {
        const seq = this.state.waitHistory.length + 1;
        this.state.waitHistory.push({
          sid: p.sid,
          event: p.event,
          waitClass: p.waitClass,
          seq,
          waitTimeMicros: p.waitTimeMicros,
          timestamp: hostNowMs(),
        });
        dropOldestBeyond(this.state.waitHistory, this.budget.waitHistory);
      })),

      this.bus.subscribe('oracle.latch.event', scoped<{
        deviceId: string; sid: number; latch: string; level: number;
        kind: 'acquired' | 'released' | 'sleep'; spinCount?: number;
      }>((p) => {
        this.state.latches.push({
          sid: p.sid, latch: p.latch, level: p.level,
          kind: p.kind, spinCount: p.spinCount ?? 0, ts: hostNowMs(),
        });
        dropOldestBeyond(this.state.latches, this.budget.latches);
      })),

      this.bus.subscribe('oracle.lock.event', scoped<{
        deviceId: string; sid: number; sessionId: string; type: string;
        id1: number; id2: number; lmode: number; request: number;
        schema?: string; table?: string;
        kind: 'acquired' | 'released' | 'wait';
      }>((p) => {
        if (p.kind === 'released') {
          this.state.locks.splice(
            0, this.state.locks.length,
            ...this.state.locks.filter(l =>
              !(l.sid === p.sid && l.type === p.type && l.id1 === p.id1 && l.id2 === p.id2)
            )
          );
          return;
        }
        this.state.locks.push({
          sid: p.sid,
          sessionId: p.sessionId,
          type: p.type,
          id1: p.id1,
          id2: p.id2,
          lmode: p.lmode,
          request: p.request,
          block: p.kind === 'wait' ? 1 : 0,
          schema: p.schema ?? '',
          table: p.table ?? '',
        });
      })),

      this.bus.subscribe('oracle.sql.parsed', scoped<OracleSqlParsedPayload>((p) => {
        const now = hostNowMs();
        const existing = this.state.sqlCache.get(p.sqlId);
        if (existing?.invalidated) {
          Object.assign(existing, {
            lastLoadTime: now, loads: existing.loads + 1, invalidated: false, parseCalls: 1,
            executions: 0, elapsedMicros: 0, cpuMicros: 0, bufferGets: 0, diskReads: 0, rowsProcessed: 0,
          });
        } else if (existing) {
          existing.lastLoadTime = now;
          existing.parseCalls++;
          if (p.binds.length > 0 && now - existing.bindsCapturedAt >= BIND_CAPTURE_INTERVAL_MS) {
            existing.binds = p.binds;
            existing.bindsCapturedAt = now;
          }
        } else if (p.commandType !== null) {
          this.state.sqlCache.set(p.sqlId, {
            sqlId: p.sqlId,
            hashValue: p.hashValue,
            commandType: p.commandType,
            text: p.text,
            parsingSchema: p.parsingSchema,
            module: p.module,
            action: p.action,
            parseCalls: 1,
            executions: 0,
            elapsedMicros: 0,
            cpuMicros: 0,
            bufferGets: 0,
            diskReads: 0,
            rowsProcessed: 0,
            firstLoadTime: now,
            lastLoadTime: now,
            loads: 1,
            invalidations: 0,
            invalidated: false,
            binds: p.binds,
            bindsCapturedAt: now,
          });
        }
        const sid = sessionNumber(p.sessionId);
        this.state.statistics.add(sid, 'parse count (total)', 1);
        if (p.hardParse) this.state.statistics.add(sid, 'parse count (hard)', 1);
      })),

      this.bus.subscribe('oracle.sql.parse-failed', scoped<OracleSqlParseFailedPayload>((p) => {
        if (p.hardParse) this.state.sqlCache.delete(p.sqlId);
      })),

      this.bus.subscribe('oracle.sql.executed', scoped<{
        deviceId: string; sessionId: string; sqlId: string;
        elapsedMicros: number; cpuMicros: number; bufferGets: number;
        diskReads: number; rowsProcessed: number;
      }>((p) => {
        const e = this.state.sqlCache.get(p.sqlId);
        if (e) {
          e.executions++;
          e.elapsedMicros += p.elapsedMicros;
          e.cpuMicros += p.cpuMicros;
          e.bufferGets += p.bufferGets;
          e.diskReads += p.diskReads;
          e.rowsProcessed += p.rowsProcessed;
        }
      })),

      this.bus.subscribe('oracle.block-corruption.found', scoped<{
        deviceId: string; fileNo: number; block?: number; blocks: number;
        type: OracleBlockCorruptionType; seenByBackup?: boolean;
      }>((p) => {
        const block = p.block ?? 1;
        const known = this.state.blockCorruptions.find(c => c.fileNo === p.fileNo && c.block === block);
        if (known) {
          known.blocks = p.blocks;
          known.type = p.type;
          known.seenByBackup = known.seenByBackup || p.seenByBackup;
          return;
        }
        this.state.blockCorruptions.push({
          fileNo: p.fileNo, block, blocks: p.blocks, changeScn: 0, type: p.type, seenByBackup: p.seenByBackup,
        });
      })),

      this.bus.subscribe('oracle.nonlogged-block.recorded', scoped<{
        deviceId: string; tablespace: string; blocks: number; scn: number; reason: string;
      }>((p) => {
        const deja = this.state.nonloggedRanges.find(r => r.tablespace === p.tablespace);
        if (deja) {
          deja.blocks += p.blocks;
          deja.endScn = p.scn;
          return;
        }
        this.state.nonloggedRanges.push({
          tablespace: p.tablespace, blocks: p.blocks,
          startScn: p.scn, endScn: p.scn, reason: p.reason,
        });
      })),

      this.bus.subscribe('oracle.nonlogged-block.cleared', scoped<{
        deviceId: string; tablespace: string;
      }>((p) => {
        const index = this.state.nonloggedRanges.findIndex(r => r.tablespace === p.tablespace);
        if (index >= 0) this.state.nonloggedRanges.splice(index, 1);
      })),

      this.bus.subscribe('oracle.backup-corruption.found', scoped<{
        deviceId: string; setStamp: number; fileNo: number; block?: number; blocks: number;
        markedCorrupt: boolean; type: OracleBlockCorruptionType;
        kind: 'BACKUPSET' | 'COPY';
      }>((p) => {
        this.state.backupCorruptions.push({
          recid: this.state.backupCorruptions.length + 1,
          setStamp: p.setStamp, piece: 1, fileNo: p.fileNo, block: p.block ?? 1,
          blocks: p.blocks, changeScn: 0, markedCorrupt: p.markedCorrupt,
          type: p.type, kind: p.kind,
        });
      })),

      this.bus.subscribe('oracle.block-corruption.repaired', scoped<{
        deviceId: string; fileNo: number; block?: number;
      }>((p) => {
        const kept = this.state.blockCorruptions.filter(c => c.fileNo !== p.fileNo || (p.block !== undefined && c.block !== p.block));
        this.state.blockCorruptions.splice(0, this.state.blockCorruptions.length, ...kept);
      })),

      this.bus.subscribe('oracle.backup.recorded', scoped<{
        deviceId: string; setId: number; pieceId: number; setCount?: number; pieceNo?: number; sectionBlocks?: number; copyNo?: number; type: string;
        handle: string; bytes: number; startedAt: number; completedAt: number;
        status: string; tag?: string; incrementalLevel?: 0 | 1 | null; controlfileIncluded?: boolean; controlfileCheckpointScn?: number; spfileModifiedAt?: number;
        datafiles?: ReadonlyArray<BackupDatafileRecord>;
        archivedLogs?: ReadonlyArray<{ thread: number; sequence: number; firstScn: number; nextScn: number }>;
        inputBytes?: number; rmanStatus?: RmanStatusKey;
      }>((p) => {
        this.state.backups.push({
          setId: p.setId,
          pieceId: p.pieceId,
          setCount: p.setCount ?? p.setId,
          pieceNo: p.pieceNo ?? 1,
          sectionBlocks: p.sectionBlocks ?? 0,
          copyNo: p.copyNo,
          type: p.type,
          handle: p.handle,
          bytes: p.bytes,
          startedAt: p.startedAt,
          completedAt: p.completedAt,
          status: p.status,
          tag: p.tag ?? '',
          incrementalLevel: p.incrementalLevel ?? null,
          controlfileIncluded: p.controlfileIncluded ?? p.type === 'CONTROLFILE',
          ...(p.controlfileCheckpointScn === undefined ? {} : { controlfileCheckpointScn: p.controlfileCheckpointScn }),
          ...(p.spfileModifiedAt === undefined ? {} : { spfileModifiedAt: p.spfileModifiedAt }),
          datafiles: p.datafiles ?? [],
          archivedLogs: p.archivedLogs ?? [],
          inputBytes: p.inputBytes ?? 0,
          rmanStatus: p.rmanStatus ?? null,
        });
      })),

      this.bus.subscribe('oracle.rman.status', scoped<OracleRmanStatusPayload>((p) => {
        this.upsertRmanStatus(p.row);
        if (p.row.session !== null) {
          const session = this.state.rmanStatus.find(row => sameRmanStatus(row, p.row.session!));
          if (session !== undefined) this.upsertRmanStatus(session);
        }
        dropOldestBeyond(this.state.rmanStatus, this.budget.rmanStatus);
      })),

      this.bus.subscribe('oracle.rman.output', scoped<OracleRmanOutputPayload>((p) => {
        this.state.rmanOutput.push(p.line);
        dropOldestBeyond(this.state.rmanOutput, this.budget.rmanOutput);
      })),

      this.bus.subscribe('oracle.rman.output.expired', scoped<OracleRmanOutputExpiredPayload>((p) => {
        const kept = this.state.rmanOutput.filter(line => line.stamp >= p.beforeStamp);
        this.state.rmanOutput.splice(0, this.state.rmanOutput.length, ...kept);
      })),

      this.bus.subscribe('oracle.backup.deleted', scoped<{
        deviceId: string; handle: string;
      }>((p) => {
        for (const record of this.state.backups) {
          if (record.handle === p.handle) record.status = 'DELETED';
        }
      })),

      this.bus.subscribe('oracle.backup.expired', scoped<{
        deviceId: string; handle: string; expired: boolean;
      }>((p) => {
        for (const record of this.state.backups) {
          if (record.handle === p.handle && record.status !== 'DELETED') record.status = p.expired ? 'EXPIRED' : 'COMPLETED';
        }
      })),

      this.bus.subscribe('oracle.archive-log.deleted', scoped<{
        deviceId: string; path: string;
      }>((p) => {
        for (const record of this.state.archivedLogs) {
          if (record.name === p.path) record.deleted = true;
        }
      })),

      this.bus.subscribe('oracle.archive-log.expired', scoped<{
        deviceId: string; path: string; expired: boolean;
      }>((p) => {
        for (const record of this.state.archivedLogs) {
          if (record.name !== p.path) continue;
          record.expired = p.expired;
          if (p.expired) record.unavailable = false;
        }
      })),

      this.bus.subscribe('oracle.archive-log.unavailable', scoped<{
        deviceId: string; path: string; unavailable: boolean;
      }>((p) => {
        for (const record of this.state.archivedLogs) {
          if (record.name !== p.path) continue;
          record.unavailable = p.unavailable;
          record.expired = false;
        }
      })),

      this.bus.subscribe('oracle.listener.event', scoped<{
        deviceId: string; listener: string; state: 'running' | 'stopped'; endpoint: string;
      }>((p) => {
        if (p.listener !== DEFAULT_LISTENER) return;
        this.state.listenerState = p.state;
        this.state.listenerEndpoint = p.endpoint;
      })),

      this.bus.subscribe('oracle.session.longops', scoped<{
        deviceId: string; session: { sid: number; serial: number; username: string }; opname: string; target: string;
        targetDesc?: string; sofar: number; totalwork: number; units: string; context?: number; startedAt?: number; updatedAt?: number;
      }>((p) => {
        this.state.longops.push({
          ...p.session,
          opname: p.opname, target: p.target, targetDesc: p.targetDesc ?? '',
          sofar: p.sofar, totalwork: p.totalwork, units: p.units,
          context: p.context ?? 0, startedAt: p.startedAt ?? hostNowMs(), ts: p.updatedAt ?? hostNowMs(),
        });
      })),

      this.bus.subscribe('oracle.session.metric', scoped<{
        deviceId: string; sid: number; metricName: string; value: number;
      }>((p) => {
        this.state.sessionMetrics.push({
          sid: p.sid, metric: p.metricName, value: p.value, ts: hostNowMs(),
        });
        dropOldestBeyond(this.state.sessionMetrics, this.budget.sessionMetrics);
      })),

    );
  }

  stop(): void {
    for (const u of this.subs) u();
    this.subs.length = 0;
  }

  /** Called once per processed event. Triggers a sweep when the
   *  amortised interval is reached. */
  private upsertRmanStatus(row: RmanStatusRow): void {
    const index = this.state.rmanStatus.findIndex(existing => sameRmanStatus(existing, row));
    const record: RuntimeRmanStatusRecord = { ...row, ...this.rmanStatusTotals(row, index >= 0 ? this.state.rmanStatus[index] : undefined) };
    if (index >= 0) this.state.rmanStatus[index] = record;
    else this.state.rmanStatus.push(record);
  }

  private rmanStatusTotals(row: RmanStatusRow, previous: RuntimeRmanStatusRecord | undefined): Pick<RuntimeRmanStatusRecord, 'inputBytes' | 'outputBytes' | 'outputDeviceType'> {
    if (row.rowType === 'SESSION') {
      const commands = this.state.rmanStatus.filter(command => command.session !== null && sameRmanStatus(command.session, row));
      return {
        inputBytes: commands.reduce((total, command) => total + command.inputBytes, 0),
        outputBytes: commands.reduce((total, command) => total + command.outputBytes, 0),
        outputDeviceType: commands.find(command => command.outputDeviceType !== null)?.outputDeviceType ?? null,
      };
    }
    const pieces = this.state.backups.filter(piece => piece.rmanStatus !== null && sameRmanStatus(piece.rmanStatus, row));
    if (pieces.length === 0) return { inputBytes: Math.max(row.readBytes, previous?.inputBytes ?? 0), outputBytes: previous?.outputBytes ?? 0, outputDeviceType: previous?.outputDeviceType ?? null };
    return {
      inputBytes: row.readBytes + pieces.reduce((total, piece) => total + piece.inputBytes, 0),
      outputBytes: pieces.reduce((total, piece) => total + piece.bytes, 0),
      outputDeviceType: 'DISK',
    };
  }

  private tickDrain(): void {
    this.eventsSinceLastDrain++;
    if (this.eventsSinceLastDrain >= OracleRuntimeStateActor.DRAIN_INTERVAL) {
      this.drain();
    }
  }

  /**
   * Memory drain — caps every collection and evicts anything older than
   * the TTL window. Safe to call at any time; idempotent.
   *
   * The bus itself uses synchronous dispatch with a bounded re-entrance
   * queue, so the only place memory grows is in the runtime-state
   * collections. Capping them here is the canonical drain mechanism.
   */
  drain(now: number = hostNowMs()): void {
    this.eventsSinceLastDrain = 0;
    const ttl = this.budget.historyTtlMs;
    const cutoff = now - ttl;

    dropOldestBeyond(this.state.waitHistory, this.budget.waitHistory);
    dropOldestBeyond(this.state.alertEntries, this.budget.alertEntries);
    dropOldestBeyond(this.state.latches, this.budget.latches);
    dropOldestBeyond(this.state.backups, this.budget.backups);
    dropOldestBeyond(this.state.longops, this.budget.longops);
    dropOldestBeyond(this.state.sessionMetrics, this.budget.sessionMetrics);
    dropOldestBeyond(this.state.archivedLogs, this.budget.archivedLogs);
    dropOldestBeyond(this.state.shippedLogs, this.budget.archivedLogs);
    dropOldestBeyond(this.state.logHistory, this.budget.logHistory);

    capSqlCache(this.state.sqlCache, this.budget.sqlCacheMaxEntries);

    // TTL-based eviction (in-place filter, preserving the same array).
    const ttlPrune = <T>(arr: T[], stamp: (e: T) => number) => {
      let writeIdx = 0;
      for (let i = 0; i < arr.length; i++) {
        if (stamp(arr[i]) >= cutoff) arr[writeIdx++] = arr[i];
      }
      arr.length = writeIdx;
    };
    ttlPrune(this.state.waitHistory, e => e.timestamp);
    ttlPrune(this.state.alertEntries, e => e.ts);
    ttlPrune(this.state.latches, e => e.ts);
    ttlPrune(this.state.longops, e => e.ts);
    ttlPrune(this.state.sessionMetrics, e => e.ts);

    for (const [k, v] of this.state.sqlCache) {
      if (v.lastLoadTime < cutoff) this.state.sqlCache.delete(k);
    }
  }

  clearVolatileState(): void {
    this.state.sessions.clear();
    this.state.waitHistory.length = 0;
    this.state.sqlCache.clear();
    this.state.transactions.clear();
    this.state.locks.length = 0;
    this.state.latches.length = 0;
    this.state.longops.length = 0;
    this.state.sessionMetrics.length = 0;
    this.state.rmanOutput.length = 0;
    const c = this.state.counters;
    c.dml = c.ddl = c.errors = 0;
    c.redoSwitches = c.archiveLogs = 0;
    this.state.statistics.clear();
  }

}
