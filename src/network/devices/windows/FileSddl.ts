import { fileRightsMask, fileRightsNames } from './FileRights';
import { sddlDacl, sddlDaclControl } from './security/Sddl';
import { accountNameOf } from './PrincipalName';
import type { RegistrySecurity } from './RegistryAccess';
import { isAceInheritFlag, type WinACE, type WinAuditACE, type WinSecurityDescriptor } from './WindowsFileSystem';

export interface SidLookup {
  sidOf(account: string): string;
}

const TRUSTEE_ALIASES: Readonly<Record<string, string>> = {
  administrators: 'BA', system: 'SY', users: 'BU', everyone: 'WD', 'authenticated users': 'AU', guests: 'BG',
  'creator owner': 'CO', 'local service': 'LS', 'network service': 'NS', interactive: 'IU', network: 'NU',
};

type RightsAliases = ReadonlyMap<number, string>;

const FILE_RIGHTS: RightsAliases = new Map([[0x1f01ff, 'FA'], [0x120089, 'FR'], [0x100116, 'FW'], [0x120116, 'FW']]);
const GENERIC_RIGHTS: RightsAliases = new Map([[0x1f01ff, 'GA'], [0x1301bf, 'SDGXGWGR'], [0x1200a9, 'GXGR'], [0x120089, 'GR']]);
const RIGHTS_BY_CODE: Readonly<Record<string, number>> = {
  FA: 0x1f01ff, FR: 0x120089, FW: 0x120116, FX: 0x1200a0, GA: 0x1f01ff, GR: 0x120089, GW: 0x120116, GX: 0x1200a0,
  SD: 0x10000, RC: 0x20000, WD: 0x40000, WO: 0x80000, CC: 0x1, DC: 0x2, LC: 0x4, SW: 0x8, RP: 0x10, WP: 0x20, DT: 0x40, LO: 0x80, CR: 0x100,
};
const KEY_RIGHTS: RightsAliases = new Map([[0xf003f, 'KA'], [0x20019, 'KR'], [0x20006, 'KW']]);

function maskText(mask: number, aliases: RightsAliases): string {
  return aliases.get(mask) ?? `0x${mask.toString(16)}`;
}

const rightsText = (permissions: readonly string[]): string => maskText(fileRightsMask(permissions), FILE_RIGHTS);

function accessRightsText(ace: WinACE): string {
  const isGeneric = ace.generic === true && (ace.inherit ?? []).includes('IO');
  return (isGeneric ? GENERIC_RIGHTS.get(fileRightsMask(ace.permissions)) : undefined) ?? rightsText(ace.permissions);
}

function maskOfRights(text: string): number | null {
  if (/^0x[0-9a-f]+$/i.test(text)) return Number.parseInt(text, 16);
  const codes: readonly string[] = text.toUpperCase().match(/../g) ?? [];
  if (codes.join('').length !== text.length || !codes.every((code) => code in RIGHTS_BY_CODE)) return null;
  return codes.reduce((mask, code) => mask | RIGHTS_BY_CODE[code], 0);
}

function trusteeOf(sid: string, nameOf: (sid: string) => string | null): string {
  const alias = Object.keys(TRUSTEE_ALIASES).find((name) => TRUSTEE_ALIASES[name] === sid.toUpperCase());
  return nameOf(alias ?? sid) ?? sid;
}

export interface FileDacl {
  readonly acl: readonly WinACE[];
  readonly aclProtected: boolean;
}

export function fileDaclFrom(sddl: string, nameOf: (sid: string) => string | null): FileDacl | null {
  const aces = /^(O:[^:]+)?(G:[^:]+)?D:[A-Z]*(\([^()]*\))*(S:.*)?$/i.test(sddl) ? sddlDacl(sddl) : null;
  if (aces === null) return null;
  const acl: WinACE[] = [];
  for (const { type, flags, rights, sid } of aces) {
    const mask = maskOfRights(rights);
    if (mask === null || sid === '' || (type !== 'A' && type !== 'D')) return null;
    const listed: readonly string[] = flags.toUpperCase().match(/../g) ?? [];
    const inherit = listed.filter(isAceInheritFlag);
    acl.push({
      principal: trusteeOf(sid, nameOf), type: type === 'A' ? 'allow' : 'deny', permissions: fileRightsNames(mask),
      ...(inherit.length > 0 ? { inherit } : {}), ...(listed.includes('ID') ? { inherited: true } : {}), ...(/^(?!0x).*G[ARWX]/i.test(rights) ? { generic: true } : {}),
    });
  }
  return { acl, aclProtected: sddlDaclControl(sddl).includes('P') };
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
    `(${ace.type === 'allow' ? 'A' : 'D'};${inheritText(ace)};${accessRightsText(ace)};;;${trusteeText(ace.principal, lookup)})`);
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
