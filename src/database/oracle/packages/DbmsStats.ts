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

import { spelledName } from '../naming/QuotedNames';
import type { TableMeta } from '../../engine/storage/BaseStorage';
import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import type { StatisticsManager } from '../statistics/StatisticsManager';
import { ORACLE_MAINTAINED_USERS } from '../security/OracleMaintainedAccounts';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { OracleError } from '../../engine/types/DatabaseError';
import { packageFailure, withinPackage } from './packageFailure';
import { DATABASE_SCOPE, SCHEMA_SCOPE, TABLE_SCOPE } from '../statistics/StatisticsPreferences';

const inDbmsStats = (line: number): string => withinPackage('DBMS_STATS', line);

function tableOf(args: string[], ctx: PackageCallContext): { owner: string; table: string; exists: boolean } {
  const owner = (args[0] ?? '').toUpperCase() || ctx.session.currentSchema;
  const table = (args[1] ?? '').toUpperCase();
  return { owner, table, exists: ctx.services.storage?.getTableMeta(owner, table) != null };
}

function mayAnalyze(owner: string, ctx: PackageCallContext): boolean {
  const user = ctx.session.currentUser;
  if (user === 'SYS' || user === owner) return true;
  const engine = ctx.services.catalog?.getSecurityEngine();
  return !engine || engine.privileges.anyPrivilegeCovers(user, 'ANALYZE ANY', owner, ctx.session.getEnabledRoles());
}

function ownerNamed(name: string | undefined, ctx: PackageCallContext): string {
  return (name ?? '').toUpperCase() || ctx.session.currentSchema;
}

function holdsSystemPrivilege(privilege: string, ctx: PackageCallContext): boolean {
  if (ctx.session.currentUser === 'SYS') return true;
  const engine = ctx.services.catalog?.getSecurityEngine();
  return !engine || engine.privileges.hasSystemPrivilege(ctx.session.currentUser, privilege, ctx.session.getEnabledRoles());
}

const mayAnalyzeAny = (ctx: PackageCallContext): boolean => holdsSystemPrivilege('ANALYZE ANY', ctx);
const mayAnalyzeDictionary = (ctx: PackageCallContext): boolean => holdsSystemPrivilege('ANALYZE ANY DICTIONARY', ctx);
const mayAnalyzeEverything = (ctx: PackageCallContext): boolean => mayAnalyzeAny(ctx) && mayAnalyzeDictionary(ctx);

function requireSchema(name: string | undefined, ctx: PackageCallContext, lines: readonly number[]): string {
  const owner = ownerNamed(name, ctx);
  if (ctx.services.catalog?.userExists(owner) === false) throw packageFailure(oracleError(ORACLE_ERRORS.ORA_20000_SCHEMA_MISSING, owner), ...lines.map(inDbmsStats));
  return owner;
}

function tablesOf(owner: string, ctx: PackageCallContext): TableMeta[] {
  return ctx.services.storage?.getAllTables().filter(table => table.schema.toUpperCase() === owner) ?? [];
}

function cascadeOf(argument: string | undefined): boolean | undefined {
  const upper = (argument ?? '').toUpperCase();
  return upper === 'TRUE' ? true : upper === 'FALSE' ? false : undefined;
}

function requireTable(args: string[], ctx: PackageCallContext, stack: string[]): { owner: string; table: string } {
  const found = tableOf(args, ctx);
  if (!found.exists || !mayAnalyze(found.owner, ctx)) throw packageFailure(oracleError(ORACLE_ERRORS.ORA_20000_TABLE_MISSING, found.owner, found.table), ...stack);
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
    const owner = ownerNamed(args[0], ctx);
    const indexName = (args[1] ?? '').toUpperCase();
    const storage = ctx.services.storage;
    if (!storage) return null;
    const idx = storage.getIndexes(owner).find((x) => x.name.toUpperCase() === indexName);
    if (idx === undefined || !mayAnalyze(owner, ctx)) throw packageFailure(oracleError(ORACLE_ERRORS.ORA_20000_INDEX_ANALYZE, owner, indexName), ...[30110, 30024, 29963, 30097].map(inDbmsStats));
    m.gatherIndexStats(owner, idx.name);
    return null;
  }
}

class DeleteIndexStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.DELETE_INDEX_STATS';
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const owner = ownerNamed(args[0], ctx);
    const indexName = (args[1] ?? '').toUpperCase();
    const known = ctx.services.storage?.getIndexes(owner).some(index => index.name.toUpperCase() === indexName) === true;
    if (!known || !mayAnalyze(owner, ctx)) throw packageFailure(oracleError(ORACLE_ERRORS.ORA_20000_INDEX_MISSING, owner, indexName), ...[20023, 10321, 19996].map(inDbmsStats));
    m.deleteIndexStats(owner, indexName);
    return null;
  }
}

class GatherTableStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.GATHER_TABLE_STATS';
  readonly parameters = ['OWNNAME', 'TABNAME', 'PARTNAME', 'ESTIMATE_PERCENT', 'BLOCK_SAMPLE', 'METHOD_OPT', 'DEGREE', 'GRANULARITY', 'CASCADE', 'STATTAB', 'STATID', 'STATOWN', 'NO_INVALIDATE', 'STATTYPE', 'FORCE'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const { owner, table, exists } = tableOf(args, ctx);
    if (!exists || !mayAnalyze(owner, ctx)) throw packageFailure(oracleError(ORACLE_ERRORS.ORA_20000_ANALYZE, owner, table), inDbmsStats(40751), inDbmsStats(40024), inDbmsStats(40183), inDbmsStats(40732));
    if ((args[14] ?? '').toUpperCase() !== 'TRUE') requireUnlocked(m, owner, table, [inDbmsStats(40751), inDbmsStats(40035), inDbmsStats(9393), inDbmsStats(10317), inDbmsStats(39324), inDbmsStats(40183), inDbmsStats(40732)]);
    try {
      m.gatherTableStats(owner, table, 1.0, args[5], false, cascadeOf(args[8]));
    } catch (failure) {
      if (!(failure instanceof OracleError)) throw failure;
      throw packageFailure(oracleError(ORACLE_ERRORS.ORA_20011_NDV, failure.message), ...[40751, 40035, 38912, 37089, 34971, 34951, 36653, 38738, 39738, 40183, 40732].map(inDbmsStats));
    }
    return null;
  }
}

class GatherSchemaStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.GATHER_SCHEMA_STATS';
  readonly parameters = ['OWNNAME', 'ESTIMATE_PERCENT', 'BLOCK_SAMPLE', 'METHOD_OPT', 'DEGREE', 'GRANULARITY', 'CASCADE', 'STATTAB', 'STATID', 'OPTIONS', 'STATOWN', 'NO_INVALIDATE', 'GATHER_TEMP', 'GATHER_FIXED', 'STATTYPE', 'FORCE', 'OBJ_FILTER_LIST'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const owner = requireSchema(args[0], ctx, [42210, 42165, 9404, 42048, 42196]);
    if (!mayAnalyze(owner, ctx) && tablesOf(owner, ctx).some(table => m.lockedStattype(owner, table.name) === null)) {
      throw packageFailure(ORACLE_ERRORS.ORA_20000_SCHEMA_ANALYZE, ...[42210, 42165, 41983, 41163, 41930, 42115, 42196].map(inDbmsStats));
    }
    m.gatherSchemaStats(owner, args[3], cascadeOf(args[6]), (args[9] || 'GATHER').toUpperCase());
    return null;
  }
}

class GatherDatabaseStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.GATHER_DATABASE_STATS';
  invoke(_args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const storage = ctx.services.storage;
    if (!storage) return null;
    if (!mayAnalyzeEverything(ctx)) throw packageFailure(ORACLE_ERRORS.ORA_20000_DATABASE_ANALYZE, ...[42559, 42521, 41983, 41163, 41930, 42478, 42549].map(inDbmsStats));
    for (const schema of new Set(storage.getAllTables().map(t => t.schema))) m.gatherSchemaStats(schema);
    return null;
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
    const { owner, table } = requireTable(args, ctx, [inDbmsStats(47116), inDbmsStats(46990), inDbmsStats(47022), inDbmsStats(47107)]);
    m.lockStatistics(owner, table, stattypeOf(args[2], [inDbmsStats(47116), inDbmsStats(46970), inDbmsStats(47018), inDbmsStats(47107)]));
    return null;
  }
}

class UnlockTableStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.UNLOCK_TABLE_STATS';
  readonly parameters = ['OWNNAME', 'TABNAME', 'STATTYPE'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const { owner, table } = requireTable(args, ctx, [inDbmsStats(47278), inDbmsStats(46990), inDbmsStats(47022), inDbmsStats(47270)]);
    m.unlockStatistics(owner, table, stattypeOf(args[2], [inDbmsStats(47278), inDbmsStats(46970), inDbmsStats(47018), inDbmsStats(47270)]));
    return null;
  }
}

const UNSET_TABLE_STATS = { numRows: 2000, blocks: 100, avgRowLen: 100, sampleSize: 2000 };

class SetTableStats implements IPackageRoutine {
  readonly fullName = 'DBMS_STATS.SET_TABLE_STATS';
  readonly parameters = ['OWNNAME', 'TABNAME', 'PARTNAME', 'STATTAB', 'STATID', 'NUMROWS', 'NUMBLKS', 'AVGRLEN', 'FLAGS', 'STATOWN', 'NO_INVALIDATE', 'CACHEDBLK', 'CACHEHIT', 'FORCE', 'IM_IMCU_COUNT', 'IM_BLOCK_COUNT', 'SCANRATE'];
  invoke(args: string[], ctx: PackageCallContext): string | null {
    const m = stats(ctx); if (!m) return null;
    const { owner, table } = requireTable(args, ctx, [inDbmsStats(18064), inDbmsStats(10321), inDbmsStats(17935)]);
    requireUnlocked(m, owner, table, [inDbmsStats(18064), inDbmsStats(9393), inDbmsStats(10317), inDbmsStats(17935)]);
    const given = (index: number): number | undefined => (args[index] ? parseInt(args[index], 10) : undefined);
    const supplied = [given(5), given(6), given(7)];
    if (supplied.some(value => value !== undefined && value < 0)) throw packageFailure(ORACLE_ERRORS.ORA_20001, inDbmsStats(18060));
    const hadStats = m.getTableStats(owner, table) !== undefined;
    if (!hadStats) m.gatherTableStats(owner, table);
    const tab = m.getTableStats(owner, table) as { numRows: number; blocks: number; avgRowLen: number; sampleSize: number } | undefined;
    if (!tab) return null;
    if (!hadStats) Object.assign(tab, { numRows: UNSET_TABLE_STATS.numRows, blocks: UNSET_TABLE_STATS.blocks, avgRowLen: UNSET_TABLE_STATS.avgRowLen, sampleSize: UNSET_TABLE_STATS.sampleSize });
    tab.numRows = supplied[0] ?? tab.numRows;
    tab.blocks = supplied[1] ?? tab.blocks;
    tab.avgRowLen = supplied[2] ?? tab.avgRowLen;
    return null;
  }
}

function routine(name: string, parameters: readonly string[], run: (args: string[], ctx: PackageCallContext, manager: StatisticsManager) => void): IPackageRoutine {
  return {
    fullName: `DBMS_STATS.${name}`, parameters,
    invoke: (args, ctx) => {
      const manager = stats(ctx);
      if (manager !== null) run(args, ctx, manager);
      return null;
    },
  };
}

const refuse = (message: string, lines: readonly number[]): never => { throw packageFailure(message, ...lines.map(inDbmsStats)); };
const given = (argument: string | undefined): string | null => argument || null;

function preferenceTable(args: string[], ctx: PackageCallContext, missing: readonly number[], refused: string, refusedAt: number): { owner: string; table: string } {
  const { owner, table, exists } = tableOf(args, ctx);
  if (!exists) refuse(oracleError(ORACLE_ERRORS.ORA_20000_TABLE_MISSING, owner, table), missing);
  if (!mayAnalyze(owner, ctx)) refuse(oracleError(refused, owner, table), [refusedAt]);
  return { owner, table };
}

function preferenceSchema(name: string | undefined, ctx: PackageCallContext, missing: readonly number[], refused: readonly number[]): { owner: string; table: string }[] {
  const owner = requireSchema(name, ctx, missing);
  if (!mayAnalyze(owner, ctx)) refuse(ORACLE_ERRORS.ORA_20000_PRIVILEGES, refused);
  return tablesOf(owner, ctx).map(table => ({ owner, table: table.name }));
}

function preferenceDatabase(ctx: PackageCallContext, refused: readonly number[], withSuppliedSchemas: string | undefined): { owner: string; table: string }[] {
  if (!mayAnalyzeAny(ctx)) refuse(ORACLE_ERRORS.ORA_20000_PRIVILEGES, refused);
  return (ctx.services.storage?.getAllTables() ?? []).filter(table => cascadeOf(withSuppliedSchemas) === true || !ORACLE_MAINTAINED_USERS.has(table.schema)).map(table => ({ owner: table.schema, table: table.name }));
}

const PREFERENCE_ROUTINES: readonly IPackageRoutine[] = [
  routine('SET_GLOBAL_PREFS', ['PNAME', 'PVALUE'], (args, ctx, manager) => {
    if (!mayAnalyzeAny(ctx)) refuse(ORACLE_ERRORS.ORA_20000_PRIVILEGES, [10348, 52374, 52737]);
    if (!mayAnalyzeDictionary(ctx)) refuse(ORACLE_ERRORS.ORA_20000_PRIVILEGES, [10370, 52375, 52737]);
    manager.preferences.setGlobal(args[0] ?? '', given(args[1]));
  }),
  routine('SET_TABLE_PREFS', ['OWNNAME', 'TABNAME', 'PNAME', 'PVALUE'], (args, ctx, manager) => {
    const table = preferenceTable(args, ctx, [52970, 9446, 52893], ORACLE_ERRORS.ORA_20000_SET_PREFERENCES, 52965);
    manager.preferences.setForTables([table], args[2] ?? '', given(args[3]), TABLE_SCOPE);
  }),
  routine('SET_SCHEMA_PREFS', ['OWNNAME', 'PNAME', 'PVALUE'], (args, ctx, manager) => {
    manager.preferences.setForTables(preferenceSchema(args[0], ctx, [53532, 9404, 53466], [53532, 10348, 53474]), args[1] ?? '', given(args[2]), SCHEMA_SCOPE);
  }),
  routine('SET_DATABASE_PREFS', ['PNAME', 'PVALUE', 'ADD_SYS'], (args, ctx, manager) => {
    manager.preferences.setForTables(preferenceDatabase(ctx, [53858, 10348, 53788], args[2]), args[0] ?? '', given(args[1]), DATABASE_SCOPE);
  }),
  routine('DELETE_TABLE_PREFS', ['OWNNAME', 'TABNAME', 'PNAME'], (args, ctx, manager) => {
    const table = preferenceTable(args, ctx, [53055, 9446, 53013], ORACLE_ERRORS.ORA_20000_DELETE_PREFERENCES, 53045);
    manager.preferences.deleteForTables([table], args[2] ?? '', 53055, 53033);
  }),
  routine('DELETE_SCHEMA_PREFS', ['OWNNAME', 'PNAME'], (args, ctx, manager) => {
    manager.preferences.deleteForTables(preferenceSchema(args[0], ctx, [53604, 9404, 53565], [53604, 10348, 53573]), args[1] ?? '', 53604, 53581);
  }),
  routine('DELETE_DATABASE_PREFS', ['PNAME', 'ADD_SYS'], (args, ctx, manager) => {
    manager.preferences.deleteForTables(preferenceDatabase(ctx, [53939, 10348, 53888], args[1]), args[0] ?? '', 53939, 53911);
  }),
];

const GET_PREFS: IPackageRoutine = {
  fullName: 'DBMS_STATS.GET_PREFS', parameters: ['PNAME', 'OWNNAME', 'TABNAME'], returnType: 'VARCHAR2',
  invoke([name, ownerName, tableName], ctx) {
    const manager = stats(ctx);
    if (manager === null) return null;
    if (!tableName) return manager.preferences.read(name ?? '');
    const { owner, table, exists } = tableOf([ownerName ?? '', tableName], ctx);
    if (!exists) refuse(oracleError(ORACLE_ERRORS.ORA_20000_TABLE_MISSING, owner, table), [52804, 9446, 52786]);
    return manager.preferences.read(name ?? '', owner, table);
  },
};

function eachTableOf(owner: string, ctx: PackageCallContext, lines: readonly number[], act: (table: string) => void): void {
  const tables = tablesOf(owner, ctx);
  if (tables.length > 0 && !mayAnalyze(owner, ctx)) refuse(oracleError(ORACLE_ERRORS.ORA_20000_TABLE_MISSING, owner, tables[0].name), lines);
  for (const table of tables) act(table.name);
}

const GROUP_ROUTINES: readonly IPackageRoutine[] = [
  routine('LOCK_SCHEMA_STATS', ['OWNNAME', 'STATTYPE'], (args, ctx, manager) => {
    const owner = ownerNamed(args[0], ctx);
    eachTableOf(owner, ctx, [47233, 46990, 47040, 47040, 47224], table => manager.lockStatistics(owner, table, 'ALL'));
  }),
  routine('UNLOCK_SCHEMA_STATS', ['OWNNAME', 'STATTYPE'], (args, ctx, manager) => {
    const owner = ownerNamed(args[0], ctx);
    eachTableOf(owner, ctx, [47373, 46990, 47040, 47040, 47364], table => manager.unlockStatistics(owner, table, 'ALL'));
  }),
  routine('DELETE_SCHEMA_STATS', ['OWNNAME', 'STATTAB', 'STATID', 'STATOWN', 'NO_INVALIDATE', 'STATTYPE', 'FORCE', 'STAT_CATEGORY'], (args, ctx, manager) => {
    const owner = requireSchema(args[0], ctx, [20225, 9404, 19557, 19762, 20208]);
    const unlocked = tablesOf(owner, ctx).filter(table => cascadeOf(args[6]) === true || manager.lockedStattype(owner, table.name) === null);
    if (unlocked.length > 0 && !mayAnalyze(owner, ctx)) refuse(ORACLE_ERRORS.ORA_20000_WITHIN_DATABASE, [20225, 19734, 19762, 20208]);
    for (const table of unlocked) manager.deleteTableStats(owner, table.name);
  }),
  routine('DELETE_DATABASE_STATS', [], (_args, ctx, manager) => {
    if (!mayAnalyzeEverything(ctx)) refuse(ORACLE_ERRORS.ORA_20000_WITHIN_DATABASE, [20298, 19734, 19777, 20281]);
    for (const table of ctx.services.storage?.getAllTables() ?? []) if (manager.lockedStattype(table.schema, table.name) === null) manager.deleteTableStats(table.schema, table.name);
  }),
  routine('DELETE_COLUMN_STATS', ['OWNNAME', 'TABNAME', 'COLNAME', 'PARTNAME', 'STATTAB', 'STATID', 'CASCADE_PARTS', 'STATOWN', 'NO_INVALIDATE', 'FORCE', 'COL_STAT_TYPE'], (args, ctx, manager) => {
    const { owner, table } = requireTable(args, ctx, [19911, 10321, 19857].map(inDbmsStats));
    const column = spelledName(args[2] ?? '').toUpperCase();
    if (ctx.services.storage?.getTableMeta(owner, table)?.columns.some(candidate => candidate.name.toUpperCase() === column) !== true) {
      refuse(oracleError(ORACLE_ERRORS.ORA_20000_COLUMN_NAME, column), [19911, 18701, 9460, 18388, 19881]);
    }
    manager.deleteColumnStats(owner, table, column);
  }),
  routine('GATHER_DICTIONARY_STATS', [], (_args, ctx, manager) => {
    if (!mayAnalyzeEverything(ctx)) refuse(ORACLE_ERRORS.ORA_20000_DICTIONARY_ANALYZE, [46587, 46544, 41983, 41163, 41876, 46477, 46574]);
    manager.gatherSchemaStats('SYS');
    manager.gatherSchemaStats('SYSTEM');
  }),
  routine('GATHER_FIXED_OBJECTS_STATS', [], (_args, ctx) => {
    if (!mayAnalyzeDictionary(ctx)) refuse(ORACLE_ERRORS.ORA_20000_FIXED_ANALYZE, [43554, 43533, 41983, 41163, 41852, 43511, 43547]);
  }),
  routine('GATHER_SYSTEM_STATS', ['GATHERING_MODE', 'INTERVAL', 'STATTAB', 'STATID', 'STATOWN'], (_args, ctx) => {
    const user = ctx.session.currentUser;
    const roles = ctx.services.catalog?.getSecurityEngine()?.privileges.getEffectiveRoles(user, ctx.session.getEnabledRoles()) ?? [];
    if (user !== 'SYS' && !roles.includes('GATHER_SYSTEM_STATISTICS')) refuse(ORACLE_ERRORS.ORA_20000_SYSTEM_STATISTICS, [46308, 46201]);
  }),
  routine('FLUSH_DATABASE_MONITORING_INFO', [], (_args, ctx) => {
    if (!mayAnalyzeAny(ctx) && !mayAnalyzeDictionary(ctx)) refuse(ORACLE_ERRORS.ORA_20000_PRIVILEGES, [10348, 43437]);
  }),
];

const OBJECT_NAME_ARGUMENTS = 2;

function withNamedObjects(routine: IPackageRoutine): IPackageRoutine {
  return {
    fullName: routine.fullName, parameters: routine.parameters, returnType: routine.returnType,
    invoke: (args, ctx) => routine.invoke(args.map((argument, index) => (index < OBJECT_NAME_ARGUMENTS && argument ? spelledName(argument) : argument)), ctx),
  };
}

export class DbmsStats {
  static register(): void {
    builtinPackageRegistry.register(withNamedObjects(new GatherTableStats()));
    builtinPackageRegistry.register(withNamedObjects(new GatherSchemaStats()));
    builtinPackageRegistry.register(withNamedObjects(new GatherDatabaseStats()));
    builtinPackageRegistry.register(withNamedObjects(new DeleteTableStats()));
    builtinPackageRegistry.register(withNamedObjects(new LockTableStats()));
    builtinPackageRegistry.register(withNamedObjects(new UnlockTableStats()));
    builtinPackageRegistry.register(withNamedObjects(new SetTableStats()));
    builtinPackageRegistry.register(withNamedObjects(new GatherIndexStats()));
    builtinPackageRegistry.register(withNamedObjects(new DeleteIndexStats()));
    for (const declared of [...PREFERENCE_ROUTINES, ...GROUP_ROUTINES]) builtinPackageRegistry.register(withNamedObjects(declared));
    builtinPackageRegistry.register(GET_PREFS);
  }
}
