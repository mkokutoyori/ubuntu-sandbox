import { AUPARSE_TABLES } from '../audit/tools/AuparseTables';

const ABSENT_FROM_POLICY = new Set(['decnet']);
const ADDED_BY_POLICY = ['unspec', 'unix', 'ib', 'mpls'];

export const NETWORK_FAMILIES: readonly string[] = [
  ...ADDED_BY_POLICY, ...AUPARSE_TABLES.fam.map(([, name]) => name).filter((name) => name !== 'local' && !ABSENT_FROM_POLICY.has(name)),
];

const SOCKET_TYPES = ['stream', 'dgram', 'seqpacket', 'rdm', 'raw', 'packet'];
const INTERNET_PROTOCOLS: Readonly<Record<string, string>> = { tcp: 'stream', udp: 'dgram', icmp: 'raw' };

export function socketTypeOf(family: string | null, word: string): string | undefined {
  if (SOCKET_TYPES.includes(word)) return word;
  if (family !== null && family !== 'inet' && !(family === 'inet6' && word !== 'icmp')) return undefined;
  return INTERNET_PROTOCOLS[word];
}
