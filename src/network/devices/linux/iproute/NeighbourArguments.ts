import { abbreviates, IprouteArguments } from './IprouteArguments';
import { duplicateArgument, duplicateOrGarbage, failure, invalidArgument, IprouteError, unknownDevice } from './IprouteFailure';
import { NEIGHBOUR_USAGE } from './IprouteUsage';
import type { AddressFamily, InetPrefix } from './InetPrefix';
import { neighbourStateOf, routingProtocol, type NeighbourState } from './RoutingNames';

export interface NeighbourChange {
  readonly destination: InetPrefix;
  readonly device: string;
  readonly hardwareWord: string | null;
  readonly state: NeighbourState;
  readonly unsupported: readonly string[];
}

export function parseNeighbourChange(words: readonly string[], family: AddressFamily, hasDevice: (name: string) => boolean): NeighbourChange {
  const args = new IprouteArguments(words);
  const unsupported: string[] = [];
  let destination: InetPrefix | null = null;
  let device: string | null = null;
  let deviceGiven = false;
  let hardwareWord: string | null = null;
  let state: NeighbourState = 'PERMANENT';
  while (args.remaining) {
    const word = args.take();
    if (abbreviates(word, 'lladdr')) {
      const value = args.take();
      if (hardwareWord !== null) throw duplicateArgument('lladdr', value);
      hardwareWord = value;
    } else if (word === 'nud') {
      const value = args.take();
      const known = neighbourStateOf(value);
      if (known === null) throw invalidArgument('nud state is bad', value);
      state = known;
    } else if (abbreviates(word, 'proxy')) {
      const value = args.take();
      if (abbreviates(value, 'help')) throw new IprouteError(NEIGHBOUR_USAGE);
      if (destination !== null) throw duplicateArgument('address', value);
      destination = new IprouteArguments([value]).address(family);
      deviceGiven = true;
      unsupported.push('proxy');
    } else if (word === 'router' || word === 'use' || word === 'managed') unsupported.push(word);
    else if (abbreviates(word, 'extern_learn')) unsupported.push(word);
    else if (word === 'dev') {
      device = args.take();
      deviceGiven = true;
    } else if (abbreviates(word, 'protocol')) {
      const value = args.take();
      if (routingProtocol(value) === null) throw invalidArgument('"protocol" value is invalid\n', value);
      unsupported.push('protocol');
    } else {
      let value = word === 'to' ? args.take() : word;
      if (abbreviates(value, 'help')) value = args.take();
      if (destination !== null) throw duplicateOrGarbage('to', value);
      destination = new IprouteArguments([value]).address(family);
    }
  }
  if (!deviceGiven || destination === null || destination.family === 'any') {
    throw new IprouteError('Device and destination are required arguments.');
  }
  if (device !== null && !hasDevice(device)) throw unknownDevice(device);
  return { destination, device: device ?? '', hardwareWord: hardwareWord === 'null' ? null : hardwareWord, state, unsupported };
}

export interface NeighbourFilter {
  readonly device: string | null;
  readonly to: InetPrefix | null;
  readonly states: ReadonlySet<string> | 'all' | null;
}

export function parseNeighbourFilter(words: readonly string[], family: AddressFamily, flushing: boolean, hasDevice: (name: string) => boolean): NeighbourFilter {
  const args = new IprouteArguments(words);
  if (flushing && !args.remaining) throw failure('Flush requires arguments.');
  const states = new Set<string>();
  let everyState = false;
  let device: string | null = null;
  let to: InetPrefix | null = null;
  while (args.remaining) {
    const word = args.take();
    if (word === 'dev') {
      const value = args.take();
      if (device !== null) throw duplicateArgument('dev', value);
      device = value;
    } else if (word === 'master' || word === 'vrf') {
      const value = args.take();
      throw invalidArgument(word === 'vrf' ? 'Not a valid VRF name\n' : 'Device does not exist\n', value);
    } else if (word === 'nomaster' || word === 'unused') continue;
    else if (word === 'nud') {
      const value = args.take();
      const state = neighbourStateOf(value);
      if (state === null && value !== 'all') throw invalidArgument('nud state is bad', value);
      if (state === null) everyState = true;
      else states.add(state);
    } else if (word === 'proxy') states.add('PROXY');
    else if (abbreviates(word, 'protocol')) {
      const value = args.take();
      if (routingProtocol(value) === null && value !== 'all') throw invalidArgument('invalid "protocol"\n', value);
    } else {
      const value = word === 'to' ? args.take() : word;
      if (abbreviates(value, 'help')) throw new IprouteError(NEIGHBOUR_USAGE);
      to = new IprouteArguments([value]).inetPrefix(family);
    }
  }
  if (device !== null && !hasDevice(device)) throw unknownDevice(device);
  return { device, to, states: everyState ? 'all' : states.size === 0 ? null : states };
}

export interface NeighbourLookup { readonly destination: InetPrefix; readonly device: string }

export function parseNeighbourLookup(words: readonly string[], family: AddressFamily, hasDevice: (name: string) => boolean): NeighbourLookup {
  const args = new IprouteArguments(words);
  let destination: InetPrefix | null = null;
  let device: string | null = null;
  while (args.remaining) {
    const word = args.take();
    if (word === 'dev') device = args.take();
    else {
      const value = word === 'to' ? args.take() : word;
      if (abbreviates(value, 'help')) throw new IprouteError(NEIGHBOUR_USAGE);
      if (destination !== null) throw duplicateOrGarbage('to', value);
      destination = new IprouteArguments([value]).address(family);
    }
  }
  if (device === null || destination === null || destination.family === 'any') throw failure('Device and address are required arguments.');
  if (!hasDevice(device)) throw unknownDevice(device);
  return { destination, device };
}
