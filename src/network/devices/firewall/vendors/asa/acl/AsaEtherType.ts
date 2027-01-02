import { ETHERTYPE_IPV4, ETHERTYPE_IPV6 } from '@/network/core/types';
import { ETHERTYPE_MPLS_MULTICAST, ETHERTYPE_MPLS_UNICAST } from '@/network/mpls/MplsLabel';
import { ETHERTYPE_STP } from '@/network/stp/types';
import { parseAclAction } from './AsaAccessEntry';
import type { WordCursor } from './WordCursor';

export type EtherTypeMatch =
  | { readonly kind: 'any' }
  | { readonly kind: 'dsap' | 'type'; readonly value: number };

export interface AsaEtherTypeEntry {
  readonly kind: 'ethertype';
  readonly action: 'permit' | 'deny';
  readonly match: EtherTypeMatch;
}

export interface TypedEtherType {
  readonly entries: readonly AsaEtherTypeEntry[];
  readonly savedAs: readonly string[];
}

const ETHERTYPE_ARP = 0x0806;
const ETHERTYPE_IPX = 0x8137;
const LOWEST_ETHERTYPE = 0x600;
const DSAP_BPDU = 0x42;

const DSAP_KEYWORDS: Readonly<Record<string, number>> = { bpdu: DSAP_BPDU, ipx: 0xe0, isis: 0xfe, 'raw-ipx': 0xff };
const TYPE_KEYWORDS: Readonly<Record<string, number>> = {
  'eii-ipx': ETHERTYPE_IPX, 'mpls-unicast': ETHERTYPE_MPLS_UNICAST, 'mpls-multicast': ETHERTYPE_MPLS_MULTICAST,
};

const dsap = (value: number): EtherTypeMatch => ({ kind: 'dsap', value });
const type = (value: number): EtherTypeMatch => ({ kind: 'type', value });

const SHORTCUTS: Readonly<Record<string, readonly EtherTypeMatch[]>> = {
  bpdu: [dsap(DSAP_BPDU)],
  isis: [dsap(DSAP_KEYWORDS.isis)],
  ipx: [type(ETHERTYPE_IPX), dsap(DSAP_KEYWORDS.ipx), dsap(DSAP_KEYWORDS['raw-ipx'])],
};

function hexadecimal(word: string, low: number, high: number): number | undefined {
  if (!/^(0x)?[0-9a-f]{1,4}$/i.test(word)) return undefined;
  const value = Number.parseInt(word.replace(/^0x/i, ''), 16);
  return value >= low && value <= high ? value : undefined;
}

export function parseEtherTypeEntry(words: WordCursor): TypedEtherType {
  const action = parseAclAction(words);
  const entry = (match: EtherTypeMatch): AsaEtherTypeEntry => ({ kind: 'ethertype', action, match });
  if (words.accept('any')) return { entries: [entry({ kind: 'any' })], savedAs: [] };
  if (words.accept('dsap')) {
    return { entries: [entry(dsap(words.require((word) => DSAP_KEYWORDS[word] ?? hexadecimal(word, 1, 0xff))))], savedAs: [] };
  }
  const typed = words.take();
  const shortcut = SHORTCUTS[typed];
  if (shortcut !== undefined) {
    return {
      entries: shortcut.map(entry),
      savedAs: shortcut.map((match) => `INFO: ethertype ${typed} is saved to config as ethertype ${renderEtherTypeMatch(match)}`),
    };
  }
  const value = TYPE_KEYWORDS[typed] ?? hexadecimal(typed, LOWEST_ETHERTYPE, 0xffff);
  if (value === undefined) return words.refuse();
  return { entries: [entry(type(value))], savedAs: [] };
}

export function renderEtherTypeMatch(match: EtherTypeMatch): string {
  if (match.kind === 'any') return 'any';
  const keywords = match.kind === 'dsap' ? DSAP_KEYWORDS : TYPE_KEYWORDS;
  const named = Object.entries(keywords).find(([, value]) => value === match.value)?.[0] ?? `0x${match.value.toString(16)}`;
  return match.kind === 'dsap' ? `dsap ${named}` : named;
}

export function renderEtherTypeEntry(entry: AsaEtherTypeEntry): string {
  return `ethertype ${entry.action} ${renderEtherTypeMatch(entry.match)}`;
}

export function isBridgeProtocolFrame(etherType: number): boolean { return etherType === ETHERTYPE_STP; }

export function escapesImplicitDeny(etherType: number): boolean { return [ETHERTYPE_IPV4, ETHERTYPE_IPV6, ETHERTYPE_ARP].includes(etherType); }

export function passesUnfiltered(etherType: number): boolean { return isBridgeProtocolFrame(etherType) || escapesImplicitDeny(etherType); }

export function etherTypeMatches(match: EtherTypeMatch, etherType: number): boolean {
  if (match.kind === 'any') return true;
  if (match.kind === 'dsap') return match.value === DSAP_BPDU && isBridgeProtocolFrame(etherType);
  return match.value === etherType;
}
