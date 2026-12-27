import type { IpColorMode } from '../LinuxIpColor';
import { parseIpColorOption } from '../LinuxIpColor';
import { abbreviates } from './IprouteArguments';
import { familyOf, type AddressFamily } from './InetPrefix';
import { invalidArgument, IprouteError } from './IprouteFailure';
import { IP_USAGE } from './IprouteUsage';

export const IPROUTE_VERSION = 'iproute2-6.1.0';

export interface GlobalOptions {
  readonly family: AddressFamily;
  readonly stats: boolean;
  readonly json: boolean;
  readonly pretty: boolean;
  readonly oneline: boolean;
  readonly brief: boolean;
  readonly force: boolean;
  readonly everything: boolean;
  readonly color: IpColorMode;
  readonly namespace: string | null;
  readonly batch: string | null;
  readonly version: boolean;
}

export interface IpCommandLine {
  readonly options: GlobalOptions;
  readonly words: readonly string[];
}

const DEFAULTS: GlobalOptions = {
  family: 'any', stats: false, json: false, pretty: false, oneline: false, brief: false, force: false, everything: false,
  color: 'never', namespace: null, batch: null, version: false,
};
const LETTER_FAMILIES: Readonly<Record<string, AddressFamily | undefined>> = { '-4': 'inet', '-6': 'inet6', '-0': 'link', '-M': 'mpls', '-B': 'bridge' };
const SWITCHES: readonly (readonly [string, Partial<GlobalOptions>])[] = [
  ['-human-readable', {}], ['-iec', {}], ['-stats', { stats: true }], ['-statistics', { stats: true }], ['-details', {}], ['-resolve', {}],
  ['-oneline', { oneline: true }], ['-timestamp', {}], ['-tshort', {}], ['-Version', { version: true }], ['-force', { force: true }],
];

export function parseCommandLine(args: readonly string[]): IpCommandLine {
  let options = DEFAULTS;
  let at = 0;
  const value = (): string => {
    at++;
    if (at >= args.length) throw new IprouteError(IP_USAGE);
    return args[at];
  };
  for (; at < args.length; at++) {
    if (args[at] === '--') return { options, words: args.slice(at + 1) };
    if (!args[at].startsWith('-')) break;
    const option = args[at].startsWith('--') ? args[at].slice(1) : args[at];
    const letterFamily = LETTER_FAMILIES[option];
    const switched = SWITCHES.find(([full]) => abbreviates(option, full));
    const color = parseIpColorOption(option);
    if (abbreviates(option, '-loops')) value();
    else if (abbreviates(option, '-family')) {
      const word = value();
      if (word === 'help') throw new IprouteError(IP_USAGE);
      const family = familyOf(word);
      if (family === 'any') throw invalidArgument('invalid protocol family', word);
      options = { ...options, family };
    } else if (letterFamily !== undefined) options = { ...options, family: letterFamily };
    else if (switched !== undefined) options = { ...options, ...switched[1] };
    else if (abbreviates(option, '-batch')) options = { ...options, batch: value() };
    else if (abbreviates(option, '-brief')) options = { ...options, brief: true };
    else if (abbreviates(option, '-json')) options = { ...options, json: true };
    else if (abbreviates(option, '-pretty')) options = { ...options, pretty: true };
    else if (abbreviates(option, '-rcvbuf')) {
      const size = value();
      if (!/^(0x[0-9a-f]+|\d+)$/i.test(size)) throw new IprouteError(`Invalid rcvbuf size '${size}'`);
    } else if (color !== null && color !== 'invalid') options = { ...options, color };
    else if (abbreviates(option, '-help')) throw new IprouteError(IP_USAGE);
    else if (abbreviates(option, '-netns')) {
      if (at + 1 >= args.length) throw new IprouteError('Command line is not complete. Try option "help"');
      options = { ...options, namespace: value() };
    } else if (abbreviates(option, '-Numeric')) continue;
    else if (abbreviates(option, '-all')) options = { ...options, everything: true };
    else if (option !== '-echo') throw new IprouteError(`Option "${option}" is unknown, try "ip -help".`);
  }
  return { options, words: args.slice(at) };
}

export function withoutNamespace(args: readonly string[]): string[] {
  const at = args.findIndex((word) => {
    const option = word.startsWith('--') ? word.slice(1) : word;
    return option.startsWith('-n') && abbreviates(option, '-netns');
  });
  return [...args.slice(0, at), ...args.slice(at + 2)];
}

const OBJECTS = [
  'address', 'addrlabel', 'maddress', 'route', 'rule', 'neighbor', 'neighbour', 'ntable', 'ntbl', 'link', 'l2tp', 'fou', 'ila', 'macsec',
  'tunnel', 'tunl', 'tuntap', 'tap', 'token', 'tcpmetrics', 'tcp_metrics', 'monitor', 'xfrm', 'mroute', 'mrule', 'netns', 'netconf', 'vrf',
  'sr', 'nexthop', 'mptcp', 'ioam', 'help', 'stats',
] as const;
export type IpObject = (typeof OBJECTS)[number];

export const ipObject = (word: string): IpObject | null => OBJECTS.find((object) => abbreviates(word, object)) ?? null;
