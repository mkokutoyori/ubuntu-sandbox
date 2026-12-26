/**
 * DBMS_WORKLOAD_REPOSITORY — Oracle's AWR control package.
 *
 * Implemented routines:
 *   CREATE_SNAPSHOT([flush_level])      → INT  (snap_id)
 *   DROP_SNAPSHOT_RANGE(low, high)
 *   MODIFY_SNAPSHOT_SETTINGS(retention, interval, topnsql)
 *
 * The routines dispatch into the active OracleInstance's
 * AwrSnapshotManager. AwrSnapshotManager is exposed via the instance
 * itself, which is reachable through the live OracleSession's
 * `instance` reference (set on session construction).
 */

import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import type { AwrSnapshotManager } from '../awr/AwrSnapshotManager';
import { OracleError } from '../../engine/types/DatabaseError';
import { withinPackage } from './packageFailure';

const PACKAGE = 'DBMS_WORKLOAD_REPOSITORY';

function withStack(lines: readonly number[], run: () => void): null {
  try {
    run();
  } catch (error) {
    if (!(error instanceof OracleError)) throw error;
    throw new OracleError(Number(error.code.replace('ORA-', '')), [error.message.replace(/^ORA-\d+:\s*/, ''), ...lines.map(line => withinPackage(PACKAGE, line))].join('\n'));
  }
  return null;
}

function manager(ctx: PackageCallContext): AwrSnapshotManager | null {
  return ctx.services.awr ?? null;
}

class CreateSnapshot implements IPackageRoutine {
  readonly fullName = 'DBMS_WORKLOAD_REPOSITORY.CREATE_SNAPSHOT';
  readonly parameters = ['FLUSH_LEVEL', 'DBID', 'SOURCE_NAME'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const mgr = manager(ctx);
    if (!mgr) return null;
    const flush = (args[0] ?? 'TYPICAL').toUpperCase() as 'TYPICAL' | 'ALL' | 'BASIC';
    const id = mgr.createSnapshot({ flushLevel: flush, manual: true });
    return `Snapshot ${id} created`;
  }
}

class DropSnapshotRange implements IPackageRoutine {
  readonly fullName = 'DBMS_WORKLOAD_REPOSITORY.DROP_SNAPSHOT_RANGE';
  readonly parameters = ['LOW_SNAP_ID', 'HIGH_SNAP_ID', 'DBID'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const mgr = manager(ctx);
    if (!mgr) return null;
    const lo = parseInt(args[0] ?? '0', 10);
    const hi = parseInt(args[1] ?? '0', 10);
    const n = mgr.dropSnapshotRange(lo, hi);
    return `${n} snapshots dropped`;
  }
}

class ModifySnapshotSettings implements IPackageRoutine {
  readonly fullName = 'DBMS_WORKLOAD_REPOSITORY.MODIFY_SNAPSHOT_SETTINGS';
  readonly parameters = ['RETENTION', 'INTERVAL', 'TOPNSQL', 'DBID'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const mgr = manager(ctx);
    if (!mgr) return null;
    const retention = args[0] ? parseInt(args[0], 10) : undefined;
    const interval  = args[1] ? parseInt(args[1], 10) : undefined;
    const topnsql   = args[2] ? parseInt(args[2], 10) : undefined;
    return withStack([213, 265], () => mgr.modifySettings({
      ...(retention !== undefined ? { retentionMinutes: retention } : {}),
      ...(interval !== undefined  ? { intervalMinutes: interval } : {}),
      ...(topnsql !== undefined   ? { topnSql: topnsql } : {}),
    }));
  }
}

class CreateBaseline implements IPackageRoutine {
  readonly fullName = 'DBMS_WORKLOAD_REPOSITORY.CREATE_BASELINE';
  readonly parameters = ['START_SNAP_ID', 'END_SNAP_ID', 'BASELINE_NAME', 'DBID', 'EXPIRATION'];
  invoke([start, end, name]: string[], ctx: PackageCallContext): string | null {
    return withStack([362, 400], () => manager(ctx)?.createBaseline(Number(start), Number(end), name));
  }
}

class DropBaseline implements IPackageRoutine {
  readonly fullName = 'DBMS_WORKLOAD_REPOSITORY.DROP_BASELINE';
  readonly parameters = ['BASELINE_NAME', 'CASCADE', 'DBID'];
  invoke([name]: string[], ctx: PackageCallContext): string | null {
    return withStack([1054], () => manager(ctx)?.dropBaseline(name));
  }
}

export class DbmsWorkloadRepository {
  static register(): void {
    builtinPackageRegistry.register(new CreateSnapshot());
    builtinPackageRegistry.register(new DropSnapshotRange());
    builtinPackageRegistry.register(new ModifySnapshotSettings());
    builtinPackageRegistry.register(new CreateBaseline());
    builtinPackageRegistry.register(new DropBaseline());
  }
}
