import type { IPAddress } from '@/network/core/types';
import { strtolWhole } from '@/network/core/CRuntime';
import { abbreviates, IprouteArguments } from './IprouteArguments';
import { duplicateOrGarbage, failure, IprouteError, unknownDevice } from './IprouteFailure';
import { TUNNEL_USAGE } from './IprouteUsage';
import { expectIpv4 } from './InetPrefix';

export type TunnelMode = 'gre' | 'ipip' | 'sit' | 'isatap' | 'vti';

export interface TunnelWords {
  readonly name: string;
  readonly mode: TunnelMode | null;
  readonly local: IPAddress | null;
  readonly remote: IPAddress | null;
  readonly key: number | null;
  readonly ttl: number | null;
  readonly unsupported: readonly string[];
}

const MODE_WORDS: Readonly<Record<string, TunnelMode | undefined>> = {
  ipip: 'ipip', 'ip/ip': 'ipip', gre: 'gre', 'gre/ip': 'gre', sit: 'sit', 'ipv6/ip': 'sit', isatap: 'isatap', vti: 'vti',
};
const NAMED_MODES = ['gre', 'ipip', 'sit', 'isatap', 'vti'] as const;
const GRE_FLAGS: ReadonlySet<string> = new Set(['seq', 'iseq', 'oseq', 'csum', 'icsum', 'ocsum', 'nopmtudisc']);

function readKey(args: IprouteArguments, name: string): number {
  const word = args.take();
  if (word.includes('.')) return expectIpv4(word).toUint32();
  const value = strtolWhole(word, 0);
  if (value === null || value < 0 || value > 0xffffffff) {
    throw new IprouteError(`invalid value for "${name}": "${word}"; it should be an unsigned integer`);
  }
  return value;
}

const addressOrAny = (word: string): IPAddress | null => (word === 'any' ? null : expectIpv4(word));

export function parseTunnel(words: readonly string[], hasDevice: (name: string) => boolean): TunnelWords {
  const args = new IprouteArguments(words);
  const unsupported: string[] = [];
  let name = '';
  let mode: TunnelMode | null = null;
  let local: IPAddress | null = null;
  let remote: IPAddress | null = null;
  let key: number | null = null;
  let ttl: number | null = null;
  let medium: string | null = null;
  while (args.remaining) {
    const word = args.take();
    if (word === 'mode') {
      const value = args.take();
      mode = MODE_WORDS[value] ?? null;
      if (mode === null) throw new IprouteError(`Unknown tunnel mode "${value}"`);
    } else if (word === 'key') key = readKey(args, word);
    else if (word === 'ikey' || word === 'okey') {
      readKey(args, word);
      unsupported.push(word);
    } else if (GRE_FLAGS.has(word)) unsupported.push(word);
    else if (word === 'pmtudisc') continue;
    else if (word === 'remote') remote = addressOrAny(args.take());
    else if (word === 'local') local = addressOrAny(args.take());
    else if (word === 'dev') medium = args.take();
    else if (word === 'ttl' || word === 'hoplimit' || word === 'hlim') {
      if (args.peek() === 'inherit') args.take();
      else ttl = args.number('invalid TTL\n', 255);
    } else if (word === 'tos' || word === 'tclass' || abbreviates(word, 'dsfield')) {
      if (args.take() !== 'inherit') unsupported.push('tos');
    } else {
      if (abbreviates(word, 'help')) throw new IprouteError(TUNNEL_USAGE);
      const value = word === 'name' ? args.take() : word;
      if (name !== '') throw duplicateOrGarbage('name', value);
      name = new IprouteArguments([value]).interfaceName('"name" not a valid ifname');
    }
  }
  mode ??= NAMED_MODES.find((known) => name.startsWith(known)) ?? null;
  if (key !== null && mode !== 'gre' && mode !== 'vti') throw failure('Keys are not allowed with ipip and sit tunnels');
  if (medium !== null && !hasDevice(medium)) throw unknownDevice(medium);
  if (medium !== null) unsupported.push('dev');
  return { name, mode, local, remote, key, ttl, unsupported };
}
