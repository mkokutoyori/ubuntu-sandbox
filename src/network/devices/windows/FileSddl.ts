import { fileRightsMask } from './FileRights';
import { accountNameOf } from './PrincipalName';
import type { WinACE, WinAuditACE, WinSecurityDescriptor } from './WindowsFileSystem';

export interface SidLookup {
  sidOf(account: string): string;
}

const TRUSTEE_ALIASES: Readonly<Record<string, string>> = {
  administrators: 'BA', system: 'SY', users: 'BU', everyone: 'WD', 'authenticated users': 'AU', guests: 'BG',
  'creator owner': 'CO', 'local service': 'LS', 'network service': 'NS', interactive: 'IU', network: 'NU',
};

const RIGHTS_ALIASES = new Map([[0x1f01ff, 'FA'], [0x120089, 'FR'], [0x100116, 'FW'], [0x120116, 'FW']]);

function rightsText(permissions: readonly string[]): string {
  const mask = fileRightsMask(permissions);
  return RIGHTS_ALIASES.get(mask) ?? `0x${mask.toString(16)}`;
}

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
