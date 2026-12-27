import { strtolWhole } from '@/network/core/CRuntime';
import { abbreviates } from './IprouteArguments';

const PROTOCOLS: readonly (readonly [number, string])[] = [
  [0, 'unspec'], [1, 'redirect'], [2, 'kernel'], [3, 'boot'], [4, 'static'], [8, 'gated'], [9, 'ra'], [10, 'mrt'], [11, 'zebra'],
  [12, 'bird'], [13, 'dnrouted'], [14, 'xorp'], [15, 'ntk'], [16, 'dhcp'], [18, 'keepalived'], [42, 'babel'], [99, 'openr'],
  [186, 'bgp'], [187, 'isis'], [188, 'ospf'], [189, 'rip'], [192, 'eigrp'],
];
const SCOPES: readonly (readonly [number, string])[] = [[0, 'global'], [255, 'nowhere'], [254, 'host'], [253, 'link'], [200, 'site']];
const HIGHEST_BYTE = 255;

function namedIn(table: readonly (readonly [number, string])[], word: string): string | null {
  if (table.some(([, name]) => name === word)) return word;
  const id = strtolWhole(word, 0);
  if (id === null || id < 0 || id > HIGHEST_BYTE) return null;
  return table.find(([known]) => known === id)?.[1] ?? String(id);
}

export const routingProtocol = (word: string): string | null => namedIn(PROTOCOLS, word);
export const routingScope = (word: string): string | null => namedIn(SCOPES, word);

export type RouteType = 'local' | 'nat' | 'broadcast' | 'anycast' | 'multicast' | 'prohibit' | 'unreachable' | 'blackhole' | 'xresolve' | 'unicast' | 'throw';
const ROUTE_TYPE_NUMBERS: readonly (RouteType | null)[] = [
  null, 'unicast', 'local', 'broadcast', 'anycast', 'multicast', 'blackhole', 'unreachable', 'prohibit', 'throw', 'nat', 'xresolve',
];

export function routeTypeOf(word: string): RouteType | null {
  if (word === 'local' || word === 'nat') return word;
  if (abbreviates(word, 'broadcast') || word === 'brd') return 'broadcast';
  const abbreviated = (['anycast', 'multicast', 'prohibit', 'unreachable', 'blackhole', 'xresolve', 'unicast'] as const)
    .find((type) => abbreviates(word, type));
  if (abbreviated !== undefined) return abbreviated;
  if (word === 'throw') return word;
  const id = strtolWhole(word, 0);
  return id === null ? null : ROUTE_TYPE_NUMBERS[id] ?? null;
}

export type NeighbourState = 'PERMANENT' | 'REACHABLE' | 'NOARP' | 'NONE' | 'STALE' | 'INCOMPLETE' | 'DELAY' | 'PROBE' | 'FAILED';
const NEIGHBOUR_STATE_BITS: Readonly<Record<number, NeighbourState | undefined>> = {
  0: 'NONE', 0x01: 'INCOMPLETE', 0x02: 'REACHABLE', 0x04: 'STALE', 0x08: 'DELAY', 0x10: 'PROBE', 0x20: 'FAILED', 0x40: 'NOARP', 0x80: 'PERMANENT',
};
const WHOLE_STATE_WORDS: ReadonlySet<string> = new Set(['noarp', 'none', 'stale', 'incomplete', 'delay', 'probe']);

export function neighbourStateOf(word: string): NeighbourState | null {
  if (abbreviates(word, 'permanent')) return 'PERMANENT';
  if (abbreviates(word, 'reachable')) return 'REACHABLE';
  if (WHOLE_STATE_WORDS.has(word)) return word.toUpperCase() as NeighbourState;
  if (abbreviates(word, 'failed')) return 'FAILED';
  const bits = strtolWhole(word, 0);
  return bits === null ? null : NEIGHBOUR_STATE_BITS[bits] ?? null;
}
