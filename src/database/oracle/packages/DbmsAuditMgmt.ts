import { builtinPackageRegistry, type IPackageRoutine, type PackageCallContext } from './PackageRegistry';
import { AuditManagement, type PropertyKind, type TrailKind } from '../security/audit/management/AuditManagement';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';

function manager(ctx: PackageCallContext): AuditManagement {
  const audit = ctx.services.audit;
  if (!audit) throw new OracleError(6550, 'DBMS_AUDIT_MGMT is not available');
  return audit;
}

function flag(text: string | undefined, fallback: boolean): boolean {
  if (text === undefined || text.trim() === '') return fallback;
  return /^(TRUE|1)$/i.test(text.trim());
}

function integer(text: string | undefined, argument: string, routine: string): number {
  const value = Number(text);
  if (text === undefined || text.trim() === '' || !Number.isFinite(value)) {
    const message = oracleError(ORACLE_ERRORS.ORA_46250, argument, routine);
    throw new OracleError(oracleErrorCode(message), message);
  }
  return value;
}

const PURGE_JOB_ENABLE_CODE = '31';

type Body = (args: string[], ctx: PackageCallContext, audit: AuditManagement) => string | null;

function routine(name: string, parameters: readonly string[], body: Body): IPackageRoutine {
  return {
    fullName: `DBMS_AUDIT_MGMT.${name}`,
    parameters,
    invoke: (args, ctx) => body(args, ctx, manager(ctx)),
  };
}

const trail = (args: string[], index: number, name: string): TrailKind => AuditManagement.trailOf(args[index] ?? '', name);
const property = (args: string[], index: number, name: string): PropertyKind => AuditManagement.propertyOf(args[index] ?? '', name);

const ROUTINES: readonly IPackageRoutine[] = [
  routine('INIT_CLEANUP', ['AUDIT_TRAIL_TYPE', 'DEFAULT_CLEANUP_INTERVAL', 'CONTAINER'], (a, _c, m) => {
    m.initCleanup(trail(a, 0, 'INIT_CLEANUP'), integer(a[1], 'default_cleanup_interval', 'INIT_CLEANUP'));
    return null;
  }),
  routine('DEINIT_CLEANUP', ['AUDIT_TRAIL_TYPE', 'CONTAINER'], (a, _c, m) => {
    m.deinitCleanup(trail(a, 0, 'DEINIT_CLEANUP'));
    return null;
  }),
  routine('IS_CLEANUP_INITIALIZED', ['AUDIT_TRAIL_TYPE', 'CONTAINER'], (a, _c, m) => (m.isCleanupInitialized(trail(a, 0, 'IS_CLEANUP_INITIALIZED')) ? 'TRUE' : 'FALSE')),
  routine('CLEAN_AUDIT_TRAIL', ['AUDIT_TRAIL_TYPE', 'USE_LAST_ARCH_TIMESTAMP', 'CONTAINER', 'DATABASE_ID', 'CONTAINER_GUID', 'DROP_PARTITION_ONLY'], (a, _c, m) => {
    m.clean(trail(a, 0, 'CLEAN_AUDIT_TRAIL'), flag(a[1], true));
    return null;
  }),
  routine('SET_LAST_ARCHIVE_TIMESTAMP', ['AUDIT_TRAIL_TYPE', 'LAST_ARCHIVE_TIME', 'RAC_INSTANCE_NUMBER', 'CONTAINER', 'DATABASE_ID', 'CONTAINER_GUID'], (a, c, m) => {
    const when = c.services.evaluateTimestamp?.(a[1] ?? '');
    if (!when) throw new OracleError(1861, 'literal does not match format string');
    m.setLastArchiveTimestamp(trail(a, 0, 'SET_LAST_ARCHIVE_TIMESTAMP'), when);
    return null;
  }),
  routine('CLEAR_LAST_ARCHIVE_TIMESTAMP', ['AUDIT_TRAIL_TYPE', 'RAC_INSTANCE_NUMBER', 'CONTAINER', 'DATABASE_ID', 'CONTAINER_GUID'], (a, _c, m) => {
    m.clearLastArchiveTimestamp(trail(a, 0, 'CLEAR_LAST_ARCHIVE_TIMESTAMP'));
    return null;
  }),
  routine('GET_LAST_ARCHIVE_TIMESTAMP', ['AUDIT_TRAIL_TYPE'], (a, _c, m) => m.lastArchiveTimestamp(trail(a, 0, 'GET_LAST_ARCHIVE_TIMESTAMP'))?.toISOString() ?? null),
  routine('SET_AUDIT_TRAIL_LOCATION', ['AUDIT_TRAIL_TYPE', 'AUDIT_TRAIL_LOCATION_VALUE'], (a, _c, m) => {
    m.setLocation(trail(a, 0, 'SET_AUDIT_TRAIL_LOCATION'), a[1] ?? '');
    return null;
  }),
  routine('SET_AUDIT_TRAIL_PROPERTY', ['AUDIT_TRAIL_TYPE', 'AUDIT_TRAIL_PROPERTY', 'AUDIT_TRAIL_PROPERTY_VALUE'], (a, _c, m) => {
    m.setProperty(trail(a, 0, 'SET_AUDIT_TRAIL_PROPERTY'), property(a, 1, 'SET_AUDIT_TRAIL_PROPERTY'), integer(a[2], 'audit_trail_property_value', 'SET_AUDIT_TRAIL_PROPERTY'));
    return null;
  }),
  routine('CLEAR_AUDIT_TRAIL_PROPERTY', ['AUDIT_TRAIL_TYPE', 'AUDIT_TRAIL_PROPERTY', 'USE_DEFAULT_VALUES'], (a, _c, m) => {
    m.clearProperty(trail(a, 0, 'CLEAR_AUDIT_TRAIL_PROPERTY'), property(a, 1, 'CLEAR_AUDIT_TRAIL_PROPERTY'), flag(a[2], false));
    return null;
  }),
  routine('GET_AUDIT_TRAIL_PROPERTY_VALUE', ['AUDIT_TRAIL_TYPE', 'AUDIT_TRAIL_PROPERTY'], (a, _c, m) => {
    const value = m.propertyValue(trail(a, 0, 'GET_AUDIT_TRAIL_PROPERTY_VALUE'), property(a, 1, 'GET_AUDIT_TRAIL_PROPERTY_VALUE'));
    return value === null ? null : String(value);
  }),
  routine('CREATE_PURGE_JOB', ['AUDIT_TRAIL_TYPE', 'AUDIT_TRAIL_PURGE_INTERVAL', 'AUDIT_TRAIL_PURGE_NAME', 'USE_LAST_ARCH_TIMESTAMP', 'CONTAINER'], (a, _c, m) => {
    m.createPurgeJob(trail(a, 0, 'CREATE_PURGE_JOB'), integer(a[1], 'audit_trail_purge_interval', 'CREATE_PURGE_JOB'), a[2] ?? '', flag(a[3], true));
    return null;
  }),
  routine('DROP_PURGE_JOB', ['AUDIT_TRAIL_PURGE_NAME'], (a, _c, m) => { m.dropPurgeJob(a[0] ?? ''); return null; }),
  routine('SET_PURGE_JOB_STATUS', ['AUDIT_TRAIL_PURGE_NAME', 'AUDIT_TRAIL_STATUS_VALUE'], (a, _c, m) => {
    m.setPurgeJobStatus(a[0] ?? '', /ENABLE/i.test(a[1] ?? '') || (a[1] ?? '').trim() === PURGE_JOB_ENABLE_CODE);
    return null;
  }),
  routine('SET_PURGE_JOB_INTERVAL', ['AUDIT_TRAIL_PURGE_NAME', 'AUDIT_TRAIL_INTERVAL_VALUE'], (a, _c, m) => {
    m.setPurgeJobInterval(a[0] ?? '', integer(a[1], 'audit_trail_interval_value', 'SET_PURGE_JOB_INTERVAL'));
    return null;
  }),
  routine('FLUSH_UNIFIED_AUDIT_TRAIL', ['FLUSH_TYPE', 'CONTAINER'], () => null),
  routine('LOAD_UNIFIED_AUDIT_FILES', ['LOAD_TYPE', 'CONTAINER'], () => null),
  routine('SET_DEBUG_LEVEL', ['DEBUG_LEVEL'], () => null),
];

export class DbmsAuditMgmt {
  static register(): void {
    for (const r of ROUTINES) builtinPackageRegistry.register(r);
  }
}
