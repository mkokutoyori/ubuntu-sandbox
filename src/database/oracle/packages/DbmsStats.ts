/**
 * DBMS_STATS — Oracle's statistics-gathering package.
 *
 * Implemented routines (spec from Oracle 19c PL/SQL Packages
 * reference; arg shape mirrors the production signature):
 *
 *   GATHER_TABLE_STATS(ownname, tabname [, partname, estimate_percent, …])
 *   GATHER_SCHEMA_STATS(ownname [, estimate_percent, …])
 *   GATHER_DATABASE_STATS([estimate_percent, …])
 *   DELETE_TABLE_STATS(ownname, tabname)
 *   DELETE_SCHEMA_STATS(ownname)
 *   SET_TABLE_STATS(ownname, tabname, numrows, …)
 *
 * Each call dispatches into the active instance's StatisticsManager.
 */

import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import type { StatisticsManager } from '../statistics/StatisticsManager';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { packageFailure, withinPackage } from './packageFailure';

const inDbmsStats = (line: number): string => withinPackage('DBMS_STATS', line);

function tableOf(args: string[], ctx: PackageCallContext): { owner: string; table: string; exists: boolean } {
  const owner = (args[0] ?? '').toUpperCase() || ctx.session.currentSchema;
  const table = (args[1] ?? '').toUpperCase();
  return { owner, table, exists: ctx.services.storage?.getTableMeta(owner, table) != null };
}

function requireTable(args: string[], ctx: PackageCallContext, stack: string[]): { owner: string; table: string } {
  const found = tableOf(args, ctx);
  if (!found.exists) throw packageFailure(oracleError(ORACLE_ERRORS.ORA_20000_TABLE_MISSING, found.owner, found.table), ...stack);
  return found;
}

function requireUnlocked(m: StatisticsManager, owner: string, table: string, stack: string[]): void {
  const locked = m.lockedStattype(owner, table);
  if (locked !== null) throw packageFailure(oracleError(ORACLE_ERRORS.ORA_20005, locked), ...stack);
}

type Stattype = 'ALL' | 'DATA' | 'CACHE';

function stattypeOf(arg: string | undefined, stack: string[]): Stattype {
  const upper = (arg ?? '').toUpperCase() || 'ALL';
  if (upper !== 'ALL' && upper !== 'DATA' && upper !== 'CACHE') throw packageFailure(ORACLE_ERRORS.ORA_20001, ...stack);
  return upper;
}

function stats(ctx: PackageCallContext): StatisticsManager | null {
  return ctx.services.statistics ?? null;
}

class GatherIndexStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.GATHER_INDEX_STATS';
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const owner = (args[0] ?? '').toUpperCase();
    const indexName = (args[1] ?? '').toUpperCase();
    const storage = ctx.services.storage;
    if (!storage) return null;
    const idx = storage.getIndexes(owner).find((x) => x.name.toUpperCase() === indexName);
    if (!idx) return null;
    // GATHER_INDEX_STATS recomputes the index's owning-table stats
    // (per Oracle docs: includes index stats). Re-gather covers it.
    const ok = m.gatherTableStats(owner, idx.tableName);
    return ok ? 'PL/SQL procedure successfully completed.' : null;
  }
}

class DeleteIndexStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.DELETE_INDEX_STATS';
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    m.deleteIndexStats?.(args[0] ?? '', args[1] ?? '');
    return null;
  }
}

class GatherTableStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.GATHER_TABLE_STATS';
  readonly parameters = ['OWNNAME', 'TABNAME', 'PARTNAME', 'ESTIMATE_PERCENT', 'BLOCK_SAMPLE', 'METHOD_OPT', 'DEGREE', 'GRANULARITY', 'CASCADE', 'STATTAB', 'STATID', 'STATOWN', 'NO_INVALIDATE', 'STATTYPE', 'FORCE'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const { owner, table, exists } = tableOf(args, ctx);
    if (!exists) throw packageFailure(oracleError(ORACLE_ERRORS.ORA_20000_ANALYZE, owner, table), inDbmsStats(40753), inDbmsStats(40026), inDbmsStats(40185), inDbmsStats(40734));
    if ((args[14] ?? '').toUpperCase() !== 'TRUE') requireUnlocked(m, owner, table, [inDbmsStats(40753), inDbmsStats(40037), inDbmsStats(9393), inDbmsStats(10317), inDbmsStats(39326), inDbmsStats(40185), inDbmsStats(40734)]);
    const ok = m.gatherTableStats(args[0] ?? '', args[1] ?? '', 1.0, args[5]);
    return ok ? 'PL/SQL procedure successfully completed.' : null;
  }
}

class GatherSchemaStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.GATHER_SCHEMA_STATS';
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const n = m.gatherSchemaStats(args[0] ?? '');
    return `Schema stats gathered for ${n} table(s).`;
  }
}

class GatherDatabaseStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.GATHER_DATABASE_STATS';
  invoke(_args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const storage = ctx.services.storage;
    if (!storage) return null;
    const schemas = new Set(storage.getAllTables().map(t => t.schema));
    let total = 0;
    for (const s of schemas) total += m.gatherSchemaStats(s);
    return `Database stats gathered for ${total} table(s).`;
  }
}

class DeleteTableStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.DELETE_TABLE_STATS';
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const { owner, table } = requireTable(args, ctx, [inDbmsStats(20148), inDbmsStats(10321), inDbmsStats(20113)]);
    requireUnlocked(m, owner, table, [inDbmsStats(20148), inDbmsStats(9393), inDbmsStats(10317), inDbmsStats(20113)]);
    m.deleteTableStats(args[0] ?? '', args[1] ?? '');
    return null;
  }
}

class LockTableStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.LOCK_TABLE_STATS';
  readonly parameters = ['OWNNAME', 'TABNAME', 'STATTYPE'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const { owner, table } = requireTable(args, ctx, [inDbmsStats(47118), inDbmsStats(46992), inDbmsStats(47024), inDbmsStats(47109)]);
    m.lockStatistics(owner, table, stattypeOf(args[2], [inDbmsStats(47118), inDbmsStats(46972), inDbmsStats(47020), inDbmsStats(47109)]));
    return null;
  }
}

class UnlockTableStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.UNLOCK_TABLE_STATS';
  readonly parameters = ['OWNNAME', 'TABNAME', 'STATTYPE'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const { owner, table } = requireTable(args, ctx, [inDbmsStats(47280), inDbmsStats(46992), inDbmsStats(47024), inDbmsStats(47272)]);
    m.unlockStatistics(owner, table, stattypeOf(args[2], [inDbmsStats(47280), inDbmsStats(46972), inDbmsStats(47020), inDbmsStats(47272)]));
    return null;
  }
}

class SetTableStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.SET_TABLE_STATS';
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const { owner, table } = requireTable(args, ctx, [inDbmsStats(18064), inDbmsStats(10321), inDbmsStats(17935)]);
    requireUnlocked(m, owner, table, [inDbmsStats(18064), inDbmsStats(9393), inDbmsStats(10317), inDbmsStats(17935)]);
    const numrows = args[2] ? parseInt(args[2], 10) : 0;
    // Easiest path — gather, then overwrite NUM_ROWS via a fresh stats row.
    m.gatherTableStats(owner, table);
    const tab = m.getTableStats(owner, table);
    if (tab) (tab as { numRows: number }).numRows = numrows;
    return null;
  }
}

export class DbmsStats {
  static register(): void {
    builtinPackageRegistry.register(new GatherTableStats());
    builtinPackageRegistry.register(new GatherSchemaStats());
    builtinPackageRegistry.register(new GatherDatabaseStats());
    builtinPackageRegistry.register(new DeleteTableStats());
    builtinPackageRegistry.register(new LockTableStats());
    builtinPackageRegistry.register(new UnlockTableStats());
    builtinPackageRegistry.register(new SetTableStats());
    builtinPackageRegistry.register(new GatherIndexStats());
    builtinPackageRegistry.register(new DeleteIndexStats());
  }
}
