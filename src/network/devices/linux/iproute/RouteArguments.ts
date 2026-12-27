import { abbreviates, IprouteArguments } from './IprouteArguments';
import { duplicateOrGarbage, failure, invalidArgument, IprouteError, unknownDevice } from './IprouteFailure';
import { ROUTE_USAGE } from './IprouteUsage';
import { familyBits, familyOf, type AddressFamily, type InetPrefix } from './InetPrefix';
import { routeTypeOf, routingProtocol, routingScope, type RouteType } from './RoutingNames';

export type TableLookup = (word: string) => number | null;

export interface RouteWords {
  readonly family: AddressFamily;
  readonly destination: InetPrefix;
  readonly type: RouteType;
  readonly gateway: InetPrefix | null;
  readonly device: string | null;
  readonly source: InetPrefix | null;
  readonly metric: number | null;
  readonly table: number | null;
  readonly protocol: string | null;
  readonly scope: string | null;
  readonly unsupported: readonly string[];
}

const LOCKABLE_METRICS: readonly (readonly [string, boolean, string])[] = [
  ['mtu', false, 'mtu'], ['hoplimit', false, 'hoplimit'], ['advmss', false, 'mss'], ['reordering', true, 'reordering'], ['rtt', false, 'rtt'],
  ['rto_min', false, 'rto_min'], ['window', true, 'window'], ['cwnd', true, 'cwnd'], ['initcwnd', true, 'initcwnd'],
  ['initrwnd', true, 'initrwnd'], ['rttvar', true, 'rttvar'], ['ssthresh', true, 'ssthresh'],
];
const PLAIN_METRICS: readonly (readonly [string, boolean, string])[] = [
  ['expires', false, 'expires'], ['quickack', true, 'quickack'], ['nhid', false, 'id'], ['fastopen_no_cookie', true, 'fastopen_no_cookie'],
];

function unmodelledAttribute(word: string, args: IprouteArguments): boolean {
  const named = ([full, abbreviable]: readonly [string, boolean, string]): boolean => (abbreviable ? abbreviates(word, full) : word === full);
  const lockable = LOCKABLE_METRICS.find(named);
  const plain = PLAIN_METRICS.find(named);
  if (lockable !== undefined || plain !== undefined) {
    if (lockable !== undefined && args.peek() === 'lock') args.take();
    const value = args.take();
    const digits = lockable?.[0].startsWith('rt') === true ? value.replace(/m?s$/, '') : value;
    if (!/^(0x[0-9a-f]+|\d+)$/i.test(digits)) throw invalidArgument(`"${(lockable ?? plain)![2]}" value is invalid\n`, value);
    return true;
  }
  if (word === 'onlink') return true;
  if (word === 'as' || word === 'encap' || word === 'ttl-propagate' || ['features', 'congctl', 'realms', 'dsfield'].some((full) => abbreviates(word, full))
    || word === 'tos') {
    args.take();
    return true;
  }
  return false;
}

export function parseRoute(words: readonly string[], preferred: AddressFamily, tableOf: TableLookup, hasDevice: (name: string) => boolean): RouteWords {
  const args = new IprouteArguments(words);
  const unsupported: string[] = [];
  let family = preferred;
  let destination: InetPrefix | null = null;
  let type: RouteType = 'unicast';
  let gateway: InetPrefix | null = null;
  let device: string | null = null;
  let source: InetPrefix | null = null;
  let metric: number | null = null;
  let table: number | null = null;
  let protocol: string | null = null;
  let scope: string | null = null;
  const adopt = (prefix: InetPrefix): InetPrefix => {
    if (family === 'any') family = prefix.family;
    return prefix;
  };
  while (args.remaining) {
    const word = args.take();
    if (word === 'src') source = adopt(args.address(family));
    else if (word === 'via') {
      if (gateway !== null) throw invalidArgument('use nexthop syntax to specify multiple via\n', word);
      const stated = familyOf(args.peek() ?? '');
      if (stated !== 'any') args.take();
      gateway = args.address(stated === 'any' ? family : stated);
      adopt(gateway);
    } else if (word === 'from') {
      adopt(args.inetPrefix(family));
      unsupported.push(word);
    } else if (abbreviates(word, 'metric') || abbreviates(word, 'priority') || word === 'preference') metric = args.number('"metric" value is invalid\n');
    else if (word === 'scope') {
      const value = args.take();
      scope = routingScope(value);
      if (scope === null) throw invalidArgument('invalid "scope" value\n', value);
    } else if (word === 'nexthop') {
      unsupported.push(word);
      break;
    } else if (abbreviates(word, 'protocol')) {
      const value = args.take();
      protocol = routingProtocol(value);
      if (protocol === null) throw invalidArgument('"protocol" value is invalid\n', value);
    } else if (abbreviates(word, 'table')) {
      const value = args.take();
      table = tableOf(value);
      if (table === null) throw invalidArgument('"table" value is invalid\n', value);
    } else if (abbreviates(word, 'vrf')) throw invalidArgument('Invalid VRF\n', args.take());
    else if (word === 'dev' || word === 'oif') device = args.take();
    else if (unmodelledAttribute(word, args)) unsupported.push(word);
    else if (abbreviates(word, 'pref')) {
      const value = args.take();
      if (!['low', 'medium', 'high'].includes(value) && !/^\d+$/.test(value)) throw invalidArgument('"pref" value is invalid\n', value);
      if (value !== 'medium') unsupported.push('pref');
    } else {
      let value = word === 'to' ? args.take() : word;
      const stated = /^\d/.test(value) ? null : routeTypeOf(value);
      if (stated !== null) {
        value = args.take();
        type = stated;
      }
      if (abbreviates(value, 'help')) throw new IprouteError(ROUTE_USAGE);
      if (destination !== null) throw duplicateOrGarbage('to', value);
      destination = adopt(new IprouteArguments([value]).inetPrefix(family));
    }
  }
  if (destination === null) throw new IprouteError(ROUTE_USAGE);
  if (device !== null && !hasDevice(device)) throw unknownDevice(device);
  return {
    family: family === 'any' ? 'inet' : family, destination, type, gateway, device, source, metric, table, protocol, scope, unsupported,
  };
}

export interface RouteFilter {
  readonly table: number | 'all' | 'cache' | null;
  readonly protocol: string | null;
  readonly scope: string | null;
  readonly type: RouteType | null;
  readonly device: string | null;
  readonly metric: number | null;
  readonly via: InetPrefix | null;
  readonly source: InetPrefix | null;
  readonly within: InetPrefix | null;
  readonly covering: InetPrefix | null;
  readonly unmatched: boolean;
}

const EVERY_ROUTE: RouteFilter = {
  table: null, protocol: null, scope: null, type: null, device: null, metric: null, via: null, source: null, within: null, covering: null, unmatched: false,
};

export function parseRouteFilter(words: readonly string[], family: AddressFamily, tableOf: TableLookup): RouteFilter {
  const args = new IprouteArguments(words);
  let filter = EVERY_ROUTE;
  const add = (part: Partial<RouteFilter>): void => { filter = { ...filter, ...part }; };
  const named = (value: string, known: string | null, reason: string): string | null => {
    if (known === null && value !== 'all') throw invalidArgument(reason, value);
    return known;
  };
  while (args.remaining) {
    const word = args.take();
    if (abbreviates(word, 'table')) {
      const value = args.take();
      const table = tableOf(value);
      if (table !== null) add({ table });
      else if (value === 'all' || value === 'cache') add({ table: value });
      else if (value === 'help') throw new IprouteError(ROUTE_USAGE);
      else throw invalidArgument('table id value is invalid\n', value);
    } else if (abbreviates(word, 'vrf')) throw invalidArgument('Invalid VRF\n', args.take());
    else if (abbreviates(word, 'cached') || abbreviates(word, 'cloned')) add({ table: 'cache' });
    else if (word === 'tos' || abbreviates(word, 'dsfield')) add({ unmatched: args.number('TOS value is invalid\n', 0xff) !== 0 });
    else if (abbreviates(word, 'protocol')) {
      const value = args.take();
      add({ protocol: named(value, routingProtocol(value), 'invalid "protocol"\n') });
    } else if (abbreviates(word, 'scope')) {
      const value = args.take();
      add({ scope: named(value, routingScope(value), 'invalid "scope"\n') });
    } else if (abbreviates(word, 'type')) {
      const value = args.take();
      const type = routeTypeOf(value);
      if (type === null) throw invalidArgument('node type value is invalid\n', value);
      add({ type });
    } else if (word === 'dev' || word === 'oif') add({ device: args.take() });
    else if (word === 'iif') {
      args.take();
      add({ unmatched: true });
    } else if (word === 'mark') add({ unmatched: args.number('invalid mark value') !== 0 });
    else if (abbreviates(word, 'metric') || abbreviates(word, 'priority') || word === 'preference') add({ metric: args.number('"metric" value is invalid\n') });
    else if (word === 'via') {
      const stated = familyOf(args.peek() ?? '');
      if (stated !== 'any') args.take();
      add({ via: args.inetPrefix(stated === 'any' ? family : stated) });
    } else if (word === 'src') add({ source: args.inetPrefix(family) });
    else if (abbreviates(word, 'realms')) {
      args.take();
      add({ unmatched: true });
    } else if (abbreviates(word, 'from')) {
      if (['root', 'match', 'exact'].some((mode) => abbreviates(args.peek() ?? '-', mode))) args.take();
      add({ unmatched: args.inetPrefix(family).bits !== 0 });
    } else {
      const next = abbreviates(word, 'to') ? args.take() : word;
      const mode = (['root', 'match', 'exact'] as const).find((name) => abbreviates(next, name));
      const prefix = new IprouteArguments([mode === undefined ? next : args.take()]).inetPrefix(family);
      if (mode !== 'match') add({ within: prefix });
      if (mode !== 'root') add({ covering: prefix });
    }
  }
  return filter;
}

export interface RouteLookup {
  readonly family: AddressFamily;
  readonly destination: InetPrefix;
  readonly from: InetPrefix | null;
  readonly outgoing: string | null;
  readonly incoming: string | null;
  readonly uid: number | null;
  readonly unsupported: readonly string[];
}

export function parseRouteLookup(words: readonly string[], preferred: AddressFamily, hasDevice: (name: string) => boolean, warn: (line: string) => void): RouteLookup {
  const args = new IprouteArguments(words);
  const unsupported: string[] = [];
  let family = preferred;
  let destination: InetPrefix | null = null;
  let from: InetPrefix | null = null;
  let outgoing: string | null = null;
  let incoming: string | null = null;
  let uid: number | null = null;
  const adopt = (prefix: InetPrefix): InetPrefix => {
    if (family === 'any') family = prefix.family;
    return prefix;
  };
  while (args.remaining) {
    const word = args.take();
    if (word === 'tos' || abbreviates(word, 'dsfield')) {
      args.number('TOS value is invalid\n', 0xff);
      unsupported.push('tos');
    } else if (abbreviates(word, 'from')) {
      if (abbreviates(args.peek() ?? '-', 'help')) throw new IprouteError(ROUTE_USAGE);
      from = adopt(args.inetPrefix(family));
    } else if (abbreviates(word, 'iif')) incoming = args.take();
    else if (abbreviates(word, 'mark')) {
      if (args.number('invalid mark value') !== 0) unsupported.push('mark');
    } else if (abbreviates(word, 'oif') || word === 'dev') outgoing = args.take();
    else if (abbreviates(word, 'notify')) continue;
    else if (abbreviates(word, 'connected') || abbreviates(word, 'fibmatch')) unsupported.push(word);
    else if (abbreviates(word, 'vrf')) throw invalidArgument('Invalid VRF\n', args.take());
    else if (abbreviates(word, 'uid')) uid = args.number('invalid UID\n');
    else if (word === 'as') {
      args.take();
      unsupported.push(word);
    } else if (abbreviates(word, 'sport') || abbreviates(word, 'dport')) args.number(`invalid ${abbreviates(word, 'sport') ? 'sport' : 'dport'}\n`, 0xffff);
    else if (abbreviates(word, 'ipproto')) args.take();
    else {
      const value = word === 'to' ? args.take() : word;
      if (abbreviates(value, 'help')) throw new IprouteError(ROUTE_USAGE);
      destination = adopt(new IprouteArguments([value]).inetPrefix(family));
      const whole = familyBits(family);
      if (family !== 'any' && destination.bits !== whole) {
        warn(`Warning: /${destination.bits} as prefix is invalid, only /${whole} (or none) is supported.`);
      }
    }
  }
  if (destination === null) throw failure('need at least a destination address');
  for (const device of [incoming, outgoing]) if (device !== null && !hasDevice(device)) throw unknownDevice(device);
  return { family: family === 'any' ? 'inet' : family, destination, from, outgoing, incoming, uid, unsupported };
}
