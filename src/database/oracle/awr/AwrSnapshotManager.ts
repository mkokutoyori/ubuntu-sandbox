/**
 * AwrSnapshotManager — owns the AWR snapshot collection.
 *
 * Exposes the operations DBMS_WORKLOAD_REPOSITORY wraps:
 *   CREATE_SNAPSHOT   — capture state now
 *   DROP_SNAPSHOT_RANGE — purge a [low_snap_id, high_snap_id] window
 *   MODIFY_SNAPSHOT_SETTINGS — change interval / retention
 *
 * Snapshot capture is event-driven once an MMON-style tick is fired
 * (typically by SQL*Plus `AWR SNAP` directive or DBMS_WORKLOAD_REPOSITORY).
 * The manager itself is passive — it does not auto-snapshot, so tests
 * remain deterministic.
 */



import type { OracleInstance } from '../OracleInstance';
import { AwrSnapshot, SQL_COUNTERS, type SqlCounters, type SqlStatSnapshot, type SysStatSnapshot } from './AwrSnapshot';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { packageFailure } from '../packages/packageFailure';
import type { RuntimeSqlRecord } from '../views/OracleRuntimeState';
import { hostNowDate, hostNowMs } from '../time/OracleHostClock';
import { STATISTICS } from '../statistics/SystemStatistics';

export interface SnapshotSettings {
  /** Interval in minutes between automatic snapshots. Default 60. */
  intervalMinutes: number;
  /** Retention window in minutes. Default 8 days (11520). */
  retentionMinutes: number;
  topnSql: number | null;
}

export interface AwrBaseline {
  id: number;
  name: string;
  startSnapId: number;
  endSnapId: number;
  createdAt: Date;
}

export interface AwrContents {
  settings: SnapshotSettings;
  baselines: AwrBaseline[];
  snapshots: AwrSnapshot[];
}

const SHIPPED_SETTINGS: SnapshotSettings = { intervalMinutes: 60, retentionMinutes: 8 * 24 * 60, topnSql: null };
const DEFAULT_TOP_SQL = 30;
const SMALLEST_INTERVAL = 10;
const SMALLEST_RETENTION = 1440;
const LONGEST_SETTING = 52_560_000;

const loadOf = ({ sqlId, loads }: RuntimeSqlRecord): string => `${sqlId}#${loads}`;
const countersOf = (sql: RuntimeSqlRecord): SqlCounters => Object.fromEntries(SQL_COUNTERS.map(name => [name, sql[name]])) as SqlCounters;

function since(total: SqlCounters, earlier: SqlCounters | undefined): SqlCounters {
  return Object.fromEntries(SQL_COUNTERS.map(name => [name, earlier === undefined ? total[name] : Math.max(0, total[name] - earlier[name])])) as SqlCounters;
}

export class AwrSnapshotManager {
  private snapshots: AwrSnapshot[] = [];
  private nextSnapId = 1;
  private lastEndInterval: Date;
  /** Tracks previous SQL stats so deltas can be computed. */
  private lastSqlSnapshot = new Map<string, SqlCounters>();
  private settings: SnapshotSettings = SHIPPED_SETTINGS;
  private baselines: AwrBaseline[] = [];
  private nextBaselineId = 1;

  constructor(private readonly instance: OracleInstance) {
    this.lastEndInterval = instance.startupTime ?? hostNowDate();
  }

  // ── DBMS_WORKLOAD_REPOSITORY routines ─────────────────────────────

  /** CREATE_SNAPSHOT — capture state now. Returns the new snap_id. */
  createSnapshot(opts: { flushLevel?: 'TYPICAL' | 'ALL' | 'BASIC'; manual?: boolean } = {}): number {
    const now = hostNowDate();
    const runtime = this.instance.getRuntimeState();
    const startup = this.instance.startupTime ?? now;

    const c = runtime.counters;
    const sysStats: SysStatSnapshot[] = STATISTICS
      .filter(statistic => statistic.name !== 'logons current')
      .map(statistic => ({ statId: statistic.id, statName: statistic.name, value: runtime.statistics.systemValue(statistic.name) }));

    const sqlStats = this.topSqlSince([...runtime.sqlCache.values()]);

    const snap = new AwrSnapshot({
      snapId: this.nextSnapId++,
      beginInterval: this.lastEndInterval,
      endInterval: now,
      startupTime: startup,
      snapLevel: opts.flushLevel ?? 'TYPICAL',
      manual: opts.manual ?? true,
      sysStats, sqlStats,
      activeSessions: runtime.sessions.size,
      logonsCumulative: c.logonsCumulative,
    });
    this.snapshots.push(snap);
    this.purgeOld();
    this.lastEndInterval = now;
    this.instance.getBus().publish({
      topic: 'oracle.awr.snapshot-created',
      payload: {
        deviceId: this.instance.getDeviceId(), sid: this.instance.config.sid,
        snapId: snap.snapId, beginInterval: snap.beginInterval,
        endInterval: snap.endInterval, manual: snap.manual,
        flushLevel: snap.snapLevel,
      },
    });
    return snap.snapId;
  }

  private topSqlSince(cursors: readonly RuntimeSqlRecord[]): SqlStatSnapshot[] {
    const active = cursors.map(sql => {
      const total = countersOf(sql);
      return {
        sqlId: sql.sqlId, planHashValue: this.instance.planCache.hashOf(sql.sqlId), text: sql.text, commandType: sql.commandType, parsingSchema: sql.parsingSchema, module: sql.module, action: sql.action,
        total, delta: since(total, this.lastSqlSnapshot.get(loadOf(sql))),
      };
    }).filter(({ delta }) => delta.executions > 0);
    this.lastSqlSnapshot = new Map(cursors.map(sql => [loadOf(sql), countersOf(sql)]));
    const limit = this.settings.topnSql ?? DEFAULT_TOP_SQL;
    const kept = new Set(SQL_COUNTERS.flatMap(name => [...active].sort((a, b) => b.delta[name] - a.delta[name]).slice(0, limit)));
    return active.filter(stat => kept.has(stat));
  }

  createBaseline(startSnapId: number, endSnapId: number, name: string): void {
    if (startSnapId >= endSnapId || !this.getSnapshot(startSnapId) || !this.getSnapshot(endSnapId)) {
      throw packageFailure(oracleError(ORACLE_ERRORS.ORA_13506, startSnapId, endSnapId));
    }
    if (this.baselines.some(baseline => baseline.name === name)) throw packageFailure(oracleError(ORACLE_ERRORS.ORA_13528, name));
    this.baselines.push({ id: this.nextBaselineId++, name, startSnapId, endSnapId, createdAt: hostNowDate() });
  }

  dropBaseline(name: string): void {
    if (!this.baselines.some(baseline => baseline.name === name)) throw packageFailure(oracleError(ORACLE_ERRORS.ORA_13526, name));
    this.baselines = this.baselines.filter(baseline => baseline.name !== name);
  }

  getBaselines(): readonly AwrBaseline[] { return this.baselines; }

  contents(): AwrContents | null {
    return this.settings === SHIPPED_SETTINGS && this.snapshots.length === 0 ? null
      : { settings: this.settings, baselines: this.baselines, snapshots: this.snapshots };
  }

  adoptContents(contents: AwrContents): void {
    this.settings = contents.settings;
    this.baselines = contents.baselines;
    this.snapshots = contents.snapshots;
    this.nextSnapId = Math.max(0, ...this.snapshots.map(snapshot => snapshot.snapId)) + 1;
    this.nextBaselineId = Math.max(0, ...this.baselines.map(baseline => baseline.id)) + 1;
  }

  /** DROP_SNAPSHOT_RANGE — remove snapshots in [low, high]. */
  dropSnapshotRange(low: number, high: number): number {
    const before = this.snapshots.length;
    this.snapshots = this.snapshots.filter(s => s.snapId < low || s.snapId > high);
    return before - this.snapshots.length;
  }

  /** MODIFY_SNAPSHOT_SETTINGS — change interval / retention / topnsql. */
  modifySettings(s: Partial<SnapshotSettings>): void {
    const { retentionMinutes, intervalMinutes } = s;
    if (retentionMinutes && (retentionMinutes < SMALLEST_RETENTION || retentionMinutes > LONGEST_SETTING)) {
      throw packageFailure(oracleError(ORACLE_ERRORS.ORA_13510, retentionMinutes, SMALLEST_RETENTION, LONGEST_SETTING));
    }
    if (intervalMinutes && (intervalMinutes < SMALLEST_INTERVAL || intervalMinutes > LONGEST_SETTING)) {
      throw packageFailure(oracleError(ORACLE_ERRORS.ORA_13511, intervalMinutes, SMALLEST_INTERVAL, LONGEST_SETTING));
    }
    this.settings = { ...this.settings, ...s };
    this.purgeOld();
  }

  // ── Snapshot APIs ─────────────────────────────────────────────────

  getSnapshots(): readonly AwrSnapshot[] { return this.snapshots; }
  getSnapshot(snapId: number): AwrSnapshot | undefined {
    return this.snapshots.find(s => s.snapId === snapId);
  }
  getSettings(): Readonly<SnapshotSettings> { return this.settings; }

  // ── Internal ──────────────────────────────────────────────────────

  private purgeOld(): void {
    if (this.settings.retentionMinutes === 0) return;
    const cutoff = hostNowMs() - this.settings.retentionMinutes * 60_000;
    const pinned = (snapId: number): boolean => this.baselines.some(({ startSnapId, endSnapId }) => startSnapId <= snapId && snapId <= endSnapId);
    this.snapshots = this.snapshots.filter(s => s.endInterval.getTime() >= cutoff || pinned(s.snapId));
  }
}
