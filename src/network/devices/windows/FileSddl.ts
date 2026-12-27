import { fileRightsMask } from './FileRights';
import { accountNameOf } from './PrincipalName';
import type { RegistrySecurity } from './RegistryAccess';
import type { WinACE, WinAuditACE, WinSecurityDescriptor } from './WindowsFileSystem';

export interface SidLookup {
  sidOf(account: string): string;
}

const TRUSTEE_ALIASES: Readonly<Record<string, string>> = {
  administrators: 'BA', system: 'SY', users: 'BU', everyone: 'WD', 'authenticated users': 'AU', guests: 'BG',
  'creator owner': 'CO', 'local service': 'LS', 'network service': 'NS', interactive: 'IU', network: 'NU',
};

type RightsAliases = ReadonlyMap<number, string>;

const FILE_RIGHTS: RightsAliases = new Map([[0x1f01ff, 'FA'], [0x120089, 'FR'], [0x100116, 'FW'], [0x120116, 'FW']]);
const KEY_RIGHTS: RightsAliases = new Map([[0xf003f, 'KA'], [0x20019, 'KR'], [0x20006, 'KW']]);

function maskText(mask: number, aliases: RightsAliases): string {
  return aliases.get(mask) ?? `0x${mask.toString(16)}`;
}

const rightsText = (permissions: readonly string[]): string => maskText(fileRightsMask(permissions), FILE_RIGHTS);

function trusteeText(principal: string, lookup: SidLookup): string {
  const alias = TRUSTEE_ALIASES[accountNameOf(principal)];
  if (alias !== undefined) return alias;
  return /^S-1-/i.test(principal) ? principal : lookup.sidOf(principal);
}

function inheritText(ace: Pick<WinACE, 'inherit' | 'inherited'>): string {
  return `${(ace.inherit ?? []).join('')}${ace.inherited ? 'ID' : ''}`;
}

function auditFlagText(ace: WinAuditACE): string {
  return `${ace.flags.includes('success') ? 'SA' : ''}${ace.flags.includes('failure') ? 'FA' : ''}`;
}

export function fileSddl(descriptor: WinSecurityDescriptor, lookup: SidLookup): string {
  const access = descriptor.acl.map((ace) =>
    `(${ace.type === 'allow' ? 'A' : 'D'};${inheritText(ace)};${rightsText(ace.permissions)};;;${trusteeText(ace.principal, lookup)})`);
  const audit = descriptor.sacl.map((ace) =>
    `(AU;${inheritText(ace)}${auditFlagText(ace)};${rightsText(ace.permissions)};;;${trusteeText(ace.principal, lookup)})`);
  return `D:${descriptor.aclProtected ? 'P' : ''}AI${access.join('')}${audit.length > 0 ? `S:AI${audit.join('')}` : ''}`;
}

export function ownedFileSddl(descriptor: WinSecurityDescriptor, group: string, lookup: SidLookup): string {
  return `O:${trusteeText(descriptor.owner, lookup)}G:${trusteeText(group, lookup)}${fileSddl(descriptor, lookup)}`;
}

export function registryKeySddl(security: RegistrySecurity, group: string, lookup: SidLookup): string {
  const access = security.rules.map((ace) => {
    const flags = `${ace.containerInherit ? 'CI' : ''}${ace.inheritOnly === true ? 'IO' : ''}${ace.inherited === true ? 'ID' : ''}`;
    return `(${ace.type === 'allow' ? 'A' : 'D'};${flags};${maskText(ace.rights, KEY_RIGHTS)};;;${trusteeText(ace.principal, lookup)})`;
  });
  return `O:${trusteeText(security.owner, lookup)}G:${trusteeText(group, lookup)}D:${security.isProtected ? 'P' : ''}AI${access.join('')}`;
}
