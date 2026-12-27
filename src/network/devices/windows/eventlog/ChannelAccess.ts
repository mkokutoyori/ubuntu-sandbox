import { sddlDacl, type SddlAce } from '../security/Sddl';

export type ChannelRight = 'read' | 'write' | 'clear';

const RIGHT_BITS: Readonly<Record<ChannelRight, number>> = { read: 0x1, write: 0x2, clear: 0x4 };

interface AccessControlEntry { readonly allow: boolean; readonly mask: number | null; readonly sid: string }

function entriesOf(dacl: readonly SddlAce[]): AccessControlEntry[] {
  return dacl.filter(({ type }) => type === 'A' || type === 'D').map(({ type, rights, sid }) => ({
    allow: type === 'A', mask: /^0x[0-9a-f]+$/i.test(rights) ? Number.parseInt(rights, 16) : null, sid,
  }));
}

export function channelGrants(sddl: string, token: ReadonlySet<string>, right: ChannelRight): boolean {
  const dacl = sddlDacl(sddl);
  if (dacl === null) return true;
  const bit = RIGHT_BITS[right];
  for (const entry of entriesOf(dacl)) {
    if (!token.has(entry.sid)) continue;
    if (!entry.allow && (entry.mask === null || (entry.mask & bit) !== 0)) return false;
    if (entry.allow && entry.mask !== null && (entry.mask & bit) !== 0) return true;
  }
  return false;
}
