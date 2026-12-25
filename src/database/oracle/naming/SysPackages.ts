import captured from '../packages/sysPackageAccess.json';

export interface SysPackageAccess {
  readonly grantees: readonly string[];
  readonly synonym?: false;
}

const ACCESS: ReadonlyMap<string, SysPackageAccess> = new Map(Object.entries(captured as unknown as Record<string, SysPackageAccess>));

export const SYS_PACKAGE_NAMES: ReadonlySet<string> = new Set(ACCESS.keys());

export function sysPackageAccess(name: string): SysPackageAccess | null {
  return ACCESS.get(name) ?? null;
}

export function isReservedSysPackage(name: string): boolean {
  const access = sysPackageAccess(name);
  return access !== null && !access.grantees.includes('PUBLIC');
}

export function sysPackageGrants(): Array<{ readonly grantee: string; readonly packageName: string }> {
  return [...ACCESS].flatMap(([packageName, { grantees }]) => grantees.map(grantee => ({ grantee, packageName })));
}

const DICTIONARY_SYNONYM = /^(?:(?:DBA|ALL|USER|CDB)_.+|DUAL)$/;

export function hasSuppliedPublicSynonym(name: string): boolean {
  const access = sysPackageAccess(name);
  return access === null ? DICTIONARY_SYNONYM.test(name) : access.synonym !== false;
}
