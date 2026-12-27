import type { DomainFsmoRole, DirectoryStore } from '../DirectoryStore';
import { featureWithGuid } from '../adOptionalFeatures';
import { getForestForDomain } from '../forest/Forest';
import type { Modification } from './DirectoryTree';
import { ERROR_DS_INSUFF_ACCESS_RIGHTS, ERROR_NOT_SUPPORTED, win32LdapResult } from './ldapDiagnostic';
import { LdapResultCode, ldapResult, type LdapResult } from './LdapMessage';

type ForestFsmoRole = 'SchemaMaster' | 'DomainNamingMaster';
export type FsmoRole = DomainFsmoRole | ForestFsmoRole;

export const ENABLE_OPTIONAL_FEATURE = 'enableOptionalFeature';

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
  else store.transferDomainFsmoRole(role, holder);
}

export function performDirectoryOperation(store: DirectoryStore, hostName: string, subject: string, changes: readonly Modification[]): LdapResult {
  const requester = store.accessControl().requester(subject);
  if (!ADMINISTRATIVE_GROUPS.some((group) => requester.names.has(group))) {
    return win32LdapResult(LdapResultCode.insufficientAccessRights, ERROR_DS_INSUFF_ACCESS_RIGHTS);
  }
  const refusal = changes.map((change) => perform(store, hostName, change)).find((result) => result !== null);
  return refusal ?? ldapResult(LdapResultCode.success);
}

function perform(store: DirectoryStore, hostName: string, change: Modification): LdapResult | null {
  const name = change.type.toLowerCase();
  const role = FSMO_ROLES.find((candidate) => ROLE_OPERATIONS[candidate].toLowerCase() === name);
  if (role !== undefined) {
    assignOperationMasterRole(store, role, hostName);
    return null;
  }
  const refused = win32LdapResult(LdapResultCode.unwillingToPerform, ERROR_NOT_SUPPORTED);
  if (name !== ENABLE_OPTIONAL_FEATURE.toLowerCase()) return refused;
  const operand = change.values[0] ?? '';
  const separator = operand.lastIndexOf(':');
  const feature = featureWithGuid(operand.slice(separator + 1));
  return feature !== null && store.enableOptionalFeature(feature.name, operand.slice(0, separator)).ok ? null : refused;
}
