import { abbreviates, IprouteArguments } from './IprouteArguments';
import { duplicateArgument, duplicateOrGarbage, failure, invalidArgument, IprouteError } from './IprouteFailure';
import { ADDRESS_USAGE } from './IprouteUsage';
import type { AddressFamily, InetPrefix } from './InetPrefix';
import { routingScope } from './RoutingNames';

export interface AddressChange {
  readonly local: InetPrefix | null;
  readonly localWord: string;
  readonly device: string;
  readonly broadcast: InetPrefix | '+' | '-' | null;
  readonly scope: string | null;
  readonly label: string | null;
  readonly unsupported: readonly string[];
}

const SETTABLE_FLAGS: Readonly<Record<string, { readonly readonly: boolean; readonly v6only: boolean } | undefined>> = {
  secondary: { readonly: true, v6only: false }, temporary: { readonly: true, v6only: false },
  nodad: { readonly: false, v6only: true }, optimistic: { readonly: false, v6only: true },
  dadfailed: { readonly: true, v6only: true }, home: { readonly: false, v6only: true },
  deprecated: { readonly: true, v6only: true }, tentative: { readonly: true, v6only: true },
  permanent: { readonly: true, v6only: true }, mngtmpaddr: { readonly: false, v6only: true },
  noprefixroute: { readonly: false, v6only: false }, autojoin: { readonly: false, v6only: false },
  'stable-privacy': { readonly: true, v6only: true },
};

export function parseAddressChange(words: readonly string[], preferred: AddressFamily, warn: (line: string) => void): AddressChange {
  const args = new IprouteArguments(words);
  const unsupported: string[] = [];
  let family = preferred;
  let local: InetPrefix | null = null;
  let localWord = '';
  let device: string | null = null;
  let broadcast: AddressChange['broadcast'] = null;
  let scope: string | null = null;
  let label: string | null = null;
  const adopt = (prefix: InetPrefix): InetPrefix => {
    if (family === 'any') family = prefix.family;
    return prefix;
  };
  while (args.remaining) {
    const word = args.take();
    const flag = SETTABLE_FLAGS[word];
    if (word === 'peer' || word === 'remote') {
      adopt(args.inetPrefix(family));
      unsupported.push(word);
    } else if (abbreviates(word, 'broadcast') || word === 'brd') {
      const value = args.take();
      if (broadcast !== null) throw duplicateArgument('broadcast', value);
      broadcast = value === '+' || value === '-' ? value : adopt(new IprouteArguments([value]).address(family));
    } else if (word === 'anycast') {
      adopt(args.address(family));
      unsupported.push(word);
    } else if (word === 'scope') {
      const value = args.take();
      scope = routingScope(value);
      if (scope === null) throw invalidArgument('invalid scope value.', value);
    } else if (word === 'dev') device = args.take();
    else if (word === 'label') label = args.take();
    else if (abbreviates(word, 'metric') || abbreviates(word, 'priority') || abbreviates(word, 'preference')) {
      args.number('"metric" value is invalid\n');
      unsupported.push('metric');
    } else if (abbreviates(word, 'valid_lft') || abbreviates(word, 'preferred_lft')) {
      const value = args.take();
      if (value !== 'forever') {
        new IprouteArguments([value]).number(abbreviates(word, 'valid_lft') ? 'valid_lft value' : 'preferred_lft value');
        unsupported.push(word);
      }
    } else if (flag !== undefined) {
      if (flag.readonly) warn(`Warning: ${word} option is not mutable from userspace`);
      else if (flag.v6only && family !== 'inet6') warn(`Warning: ${word} option can be set only for IPv6 addresses`);
      else unsupported.push(word);
    } else {
      const value = word === 'local' ? args.take() : word;
      if (abbreviates(value, 'help')) throw new IprouteError(ADDRESS_USAGE);
      if (local !== null) throw duplicateOrGarbage('local', value);
      local = adopt(new IprouteArguments([value]).inetPrefix(family));
      localWord = value;
    }
  }
  if (device === null) throw failure('Not enough information: "dev" argument is required.');
  return { local, localWord, device, broadcast, scope, label, unsupported };
}

export interface AddressFilter {
  readonly device: string | null;
  readonly up: boolean;
  readonly covering: InetPrefix | null;
  readonly scope: string | null;
  readonly label: string | null;
  readonly flags: ReadonlyMap<string, boolean>;
  readonly master: string | false | null;
  readonly kind: string | null;
}

export function selectsAddresses(filter: AddressFilter): boolean {
  return filter.covering !== null || filter.scope !== null || filter.label !== null || filter.flags.size > 0;
}

const FLAG_FAMILIES: Readonly<Record<string, readonly [string, boolean] | undefined>> = {
  dynamic: ['permanent', false], primary: ['secondary', false],
};

function filteredFlag(word: string): readonly [string, boolean] | null {
  const inverted = word.startsWith('-');
  const name = inverted ? word.slice(1) : word;
  const [flag, wanted] = FLAG_FAMILIES[name] ?? [name, true];
  return SETTABLE_FLAGS[flag] === undefined ? null : [flag, wanted !== inverted];
}

export function parseAddressFilter(words: readonly string[], preferred: AddressFamily, hasDevice: (name: string) => boolean, usage: string = ADDRESS_USAGE): AddressFilter {
  const args = new IprouteArguments(words);
  const flags = new Map<string, boolean>();
  let device: string | null = null;
  let up = false;
  let covering: InetPrefix | null = null;
  let scope: string | null = null;
  let label: string | null = null;
  let master: string | false | null = null;
  let kind: string | null = null;
  while (args.remaining) {
    const word = args.take();
    const flag = filteredFlag(word);
    if (word === 'to') covering = args.inetPrefix(preferred);
    else if (word === 'scope') {
      const value = args.take();
      scope = value === 'all' ? null : routingScope(value);
      if (scope === null && value !== 'all') throw invalidArgument('invalid "scope"\n', value);
    } else if (word === 'up') up = true;
    else if (flag !== null) flags.set(flag[0], flag[1]);
    else if (word === 'label') label = args.take();
    else if (word === 'group') {
      const value = args.take();
      if (value !== 'default' && value !== '0') throw invalidArgument('Invalid "group" value\n', value);
    } else if (word === 'master') {
      const value = args.take();
      if (!hasDevice(value)) throw invalidArgument('Device does not exist\n', value);
      master = value;
    } else if (word === 'vrf') throw invalidArgument('Not a valid VRF name\n', args.take());
    else if (word === 'nomaster') master = false;
    else if (word === 'type') kind = args.take();
    else {
      const value = word === 'dev' ? args.take() : word;
      if (word !== 'dev' && abbreviates(value, 'help')) throw new IprouteError(usage);
      if (device !== null) throw duplicateOrGarbage('dev', value);
      device = value;
    }
  }
  if (device !== null && !hasDevice(device)) throw failure(`Device "${device}" does not exist.`);
  return { device, up, covering, scope, label, flags, master, kind };
}
