import { SYSTEM_SID } from './AuditIdentity';
import { AUTHENTICATED_USERS_SID, EVERYONE_SID, INTERACTIVE_SID, WELL_KNOWN_GROUP_SIDS } from '../WindowsUserManager';

export type ChannelRight = 'read' | 'write' | 'clear';

const RIGHT_BITS: Readonly<Record<ChannelRight, number>> = { read: 0x1, write: 0x2, clear: 0x4 };

const SDDL_SID_ALIASES: Readonly<Record<string, string>> = {
  WD: EVERYONE_SID,
  IU: INTERACTIVE_SID,
  SU: 'S-1-5-6',
  AU: AUTHENTICATED_USERS_SID,
  SY: SYSTEM_SID,
  LS: 'S-1-5-19',
  NS: 'S-1-5-20',
  BA: WELL_KNOWN_GROUP_SIDS['Administrators'],
  BU: WELL_KNOWN_GROUP_SIDS['Users'],
  SO: 'S-1-5-32-549',
  BO: 'S-1-5-32-551',
  ER: WELL_KNOWN_GROUP_SIDS['Event Log Readers'],
};

interface AccessControlEntry { readonly allow: boolean; readonly mask: number | null; readonly sid: string }

function daclOf(sddl: string): string | null {
  const start = sddl.indexOf('D:');
  if (start < 0) return null;
  const rest = sddl.slice(start + 2);
  const end = rest.search(/S:(?![^(]*\))/);
  return end < 0 ? rest : rest.slice(0, end);
}

function entriesOf(dacl: string): AccessControlEntry[] {
  const entries: AccessControlEntry[] = [];
  for (const [, body] of dacl.matchAll(/\(([^)]*)\)/g)) {
    const fields = body.split(';');
    const type = (fields[0] ?? '').toUpperCase();
    if (type !== 'A' && type !== 'D') continue;
    const rights = fields[2] ?? '';
    const mask = /^0x[0-9a-f]+$/i.test(rights) ? Number.parseInt(rights, 16) : null;
    const trustee = fields[5] ?? '';
    entries.push({ allow: type === 'A', mask, sid: SDDL_SID_ALIASES[trustee.toUpperCase()] ?? trustee });
  }
  return entries;
}

export function channelGrants(sddl: string, token: ReadonlySet<string>, right: ChannelRight): boolean {
  const dacl = daclOf(sddl);
  if (dacl === null) return true;
  const bit = RIGHT_BITS[right];
  for (const entry of entriesOf(dacl)) {
    if (!token.has(entry.sid)) continue;
    if (!entry.allow && (entry.mask === null || (entry.mask & bit) !== 0)) return false;
    if (entry.allow && entry.mask !== null && (entry.mask & bit) !== 0) return true;
  }
  return false;
}
