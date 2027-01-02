import type { DomainFsmoRole, DirectoryStore, FsmoRole } from '../DirectoryStore';
import { featureWithGuid } from '../adOptionalFeatures';
import { getForestForDomain } from '../forest/Forest';
import type { Modification } from './DirectoryTree';
import { ERROR_DS_COULDNT_CONTACT_FSMO, ERROR_DS_INSUFF_ACCESS_RIGHTS, ERROR_NOT_SUPPORTED, win32LdapResult } from './ldapDiagnostic';
import { LdapResultCode, ldapResult, type LdapResult } from './LdapMessage';

export type { FsmoRole };

export const ENABLE_OPTIONAL_FEATURE = 'enableOptionalFeature';

const PROTECT_ADMINISTRATORS = 'runProtectAdminGroupsTask';

export const ROLE_OPERATIONS: Readonly<Record<FsmoRole, string>> = {
  PDCEmulator: 'becomePdc', RIDMaster: 'becomeRidMaster', InfrastructureMaster: 'becomeInfrastructureMaster',
  SchemaMaster: 'becomeSchemaMaster', DomainNamingMaster: 'becomeDomainMaster',
};
const FSMO_ROLES = Object.keys(ROLE_OPERATIONS) as FsmoRole[];

const ADMINISTRATIVE_GROUPS: readonly string[] = ['domain admins', 'enterprise admins', 'administrators'];

export function fsmoRoleNamed(text: string): FsmoRole | null {
  const wanted = text.toLowerCase().replace(/\s+/g, '');
  return FSMO_ROLES.find((role, index) => role.toLowerCase() === wanted || String(index) === wanted) ?? null;
}

export function assignOperationMasterRole(store: DirectoryStore, role: FsmoRole, holder: string): void {
  const forest = getForestForDomain(store.dnsName);
  if (role === 'SchemaMaster') forest?.transferFsmoRole('schemaMaster', holder);
  else if (role === 'DomainNamingMaster') forest?.transferFsmoRole('domainNamingMaster', holder);
  if (isDomainRole(role) || holdsForestRoot(store)) store.transferDomainFsmoRole(role, holder);
}

function holdsForestRoot(store: DirectoryStore): boolean {
  const root = getForestForDomain(store.dnsName)?.getRootDomain();
  return !root || root.dnsName.toLowerCase() === store.dnsName.toLowerCase();
}

export function operationMasterRoleHolder(store: DirectoryStore, role: FsmoRole): string {
  if (isDomainRole(role)) return store.getDomainFsmoRoleOwner(role);
  const { schemaMaster, domainNamingMaster } = store.forestFsmoRoles();
  return role === 'SchemaMaster' ? schemaMaster : domainNamingMaster;
}

export interface RoleTaker {
  readonly hostName: string;
  pullFromHolder(role: FsmoRole): boolean;
  informFormerHolder(holder: string): void;
}

export function isDomainRole(role: FsmoRole): role is DomainFsmoRole {
  return role !== 'SchemaMaster' && role !== 'DomainNamingMaster';
}

export function performDirectoryOperation(store: DirectoryStore, taker: RoleTaker, subject: string, changes: readonly Modification[]): LdapResult {
  const requester = store.accessControl().requester(subject);
  if (changes.every((change) => change.type.toLowerCase() === PROTECT_ADMINISTRATORS.toLowerCase())) {
    return protectAdministrators(store, taker.hostName, store.accessControl().holdsControlRight(requester, store.getTree().getRootDn(), 'run-protect-admin-groups-task'));
  }
  if (!ADMINISTRATIVE_GROUPS.some((group) => requester.names.has(group))) {
    return win32LdapResult(LdapResultCode.insufficientAccessRights, ERROR_DS_INSUFF_ACCESS_RIGHTS);
  }
  const refusal = changes.map((change) => perform(store, taker, change)).find((result) => result !== null);
  return refusal ?? ldapResult(LdapResultCode.success);
}

function protectAdministrators(store: DirectoryStore, hostName: string, allowed: boolean): LdapResult {
  if (!allowed) return win32LdapResult(LdapResultCode.insufficientAccessRights, ERROR_DS_INSUFF_ACCESS_RIGHTS);
  if (holdsPdcEmulator(store, hostName)) store.protectAdministrators();
  return ldapResult(LdapResultCode.success);
}

export function holdsPdcEmulator(store: DirectoryStore, hostName: string): boolean {
  return store.getDomainFsmoRoleOwner('PDCEmulator').toLowerCase() === hostName.toLowerCase();
}

function perform(store: DirectoryStore, taker: RoleTaker, change: Modification): LdapResult | null {
  const name = change.type.toLowerCase();
  const role = FSMO_ROLES.find((candidate) => ROLE_OPERATIONS[candidate].toLowerCase() === name);
  if (role !== undefined) {
    if (!taker.pullFromHolder(role)) return win32LdapResult(LdapResultCode.unavailable, ERROR_DS_COULDNT_CONTACT_FSMO);
    const formerHolder = operationMasterRoleHolder(store, role);
    assignOperationMasterRole(store, role, taker.hostName);
    taker.informFormerHolder(formerHolder);
    return null;
  }
  const refused = win32LdapResult(LdapResultCode.unwillingToPerform, ERROR_NOT_SUPPORTED);
  if (name !== ENABLE_OPTIONAL_FEATURE.toLowerCase()) return refused;
  const operand = change.values[0] ?? '';
  const separator = operand.lastIndexOf(':');
  const feature = featureWithGuid(operand.slice(separator + 1));
  return feature !== null && store.enableOptionalFeature(feature.name, operand.slice(0, separator)).ok ? null : refused;
}
