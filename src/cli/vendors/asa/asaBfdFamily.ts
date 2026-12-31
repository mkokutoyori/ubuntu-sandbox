import type { BfdAuthenticationType } from '../../../network/bfd/types';
import type { AsaBfdHop } from '../../../network/devices/firewall/vendors/asa/bfd/AsaBfd';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import { address, asaSpec, choice, number, rest, word, type AsaArgs } from './asaCommandSpec';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaBfdNeighborFilter {
  readonly by?: 'client' | 'details' | 'interface' | 'ipv4' | 'ipv6' | 'multihop-ipv4' | 'multihop-ipv6';
  readonly value?: string;
}

export interface AsaBfdHost {
  interval(args: AsaArgs, present: boolean): string;
  interfaceTemplate(name: string | undefined, present: boolean): string;
  echo(on: boolean): string;
  slowTimers(milliseconds: string | undefined): string;
  map(family: 'ipv4' | 'ipv6', args: AsaArgs, present: boolean): string;
  template(hop: AsaBfdHop, name: string, present: boolean): string;
  templateInterval(text: string | undefined): string;
  templateAuthentication(type: BfdAuthenticationType | undefined, text: string | undefined): string;
  templateEcho(on: boolean): string;
  neighbors(filter: AsaBfdNeighborFilter): string;
  summary(by: 'client' | 'session' | undefined): string;
  showDrops(): string;
  showMaps(): string;
  clearCounters(args: AsaArgs): string;
}

const RATE = [50, 999] as const;
const SLOW_TIMERS = [1000, 30000] as const;
const DISCRIMINATOR = [1, 4294967295] as const;
const TEMPLATE_MODE = ['config-bfd'] as const;

const AUTHENTICATION_TYPES: ReadonlyArray<readonly [BfdAuthenticationType, string]> = [
  ['md5', 'Keyed MD5'], ['meticulous-md5', 'Meticulous keyed MD5'], ['meticulous-sha-1', 'Meticulous keyed SHA-1'], ['sha-1', 'Keyed SHA-1'],
];

const HOPS: ReadonlyArray<readonly [AsaBfdHop, string]> = [['single-hop', 'Single-hop BFD template'], ['multi-hop', 'Multi-hop BFD template']];

const NEIGHBOR_FILTERS: ReadonlyArray<readonly [NonNullable<AsaBfdNeighborFilter['by']>, string, CommandStep?]> = [
  ['client', 'Neighbors of a client', choice([['bgp', 'BGP client']])],
  ['details', 'All the parameters of each neighbor'],
  ['interface', 'Neighbors on an interface', word('value', 'Name of the interface')],
  ['ipv4', 'Single-hop IPv4 neighbor', address('value', 'Address of the neighbor')],
  ['ipv6', 'Single-hop IPv6 neighbor', word('value', 'Address of the neighbor')],
  ['multihop-ipv4', 'Multi-hop IPv4 neighbor', address('value', 'Address of the neighbor')],
  ['multihop-ipv6', 'Multi-hop IPv6 neighbor', word('value', 'Address of the neighbor')],
];

const keepingArguments = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false }) as CommandSpec;

export function asaBfdFamily(host: () => AsaBfdHost): CommandSpec[] {
  const show = (id: string, path: readonly CommandStep[], description: string, run: (args: AsaArgs) => string): CommandSpec =>
    asaSpec(`show-bfd-${id}`, ['show', 'bfd', ...path], description, ASA_ENABLED_MODES, run);
  const clear = (id: string, path: readonly CommandStep[], description: string): CommandSpec =>
    asaSpec(`clear-bfd-counters${id}`, ['clear', 'bfd', 'counters', ...path], description, ASA_ENABLED_MODES, (args) => host().clearCounters(args));
  return [
    asaSpec('bfd-interval', ['bfd', 'interval', number('tx', 'Rate of the control packets sent, in milliseconds', RATE), 'min_rx', number('rx', 'Rate of the control packets expected, in milliseconds', RATE), 'multiplier', number('multiplier', 'Packets missed before the peer is declared down', [3, 50])],
      'Configure the baseline BFD parameters', INTERFACE_MODES, (args) => host().interval(args, true), (args) => host().interval(args, false)),
    asaSpec('bfd-interface-template', ['bfd', 'template', word('name', 'Name of the single-hop template')], 'Bind a single-hop BFD template to the interface', INTERFACE_MODES,
      ({ name }) => host().interfaceTemplate(name, true), ({ name }) => host().interfaceTemplate(name, false)),
    asaSpec('bfd-echo', ['bfd', 'echo'], 'Enable BFD echo mode', INTERFACE_MODES, () => host().echo(true), () => host().echo(false)),
    asaSpec('bfd-slow-timers', ['bfd', 'slow-timers', number('milliseconds', 'BFD slow timers value, in milliseconds', SLOW_TIMERS, true)], 'Configure the BFD slow timers value', ['config'],
      ({ milliseconds }) => host().slowTimers(milliseconds), () => host().slowTimers(undefined)),
    ...(['ipv4', 'ipv6'] as const).map((family) => keepingArguments(asaSpec(`bfd-map-${family}`, ['bfd', 'map', family, word('destination', 'Destination prefix and length'), word('source', 'Source prefix and length'), word('template', 'Name of the multi-hop template')],
      'Associate addresses with a multi-hop BFD template', ['config'], (args) => host().map(family, args, true), (args) => host().map(family, args, false)))),
    ...HOPS.map(([hop, description]) => keepingArguments(asaSpec(`bfd-template-${hop}`, ['bfd-template', hop, word('name', 'Name of the template')], description, ['config', ...TEMPLATE_MODE],
      ({ name }) => host().template(hop, name!, true), ({ name }) => host().template(hop, name!, false)))),
    ...[['interval'], ['bfd', 'interval']].map((words) => asaSpec(`bfd-template-${words.join('-')}`, [...words, rest('text', 'Rates of the control packets, then the multiplier', [
      { keyword: 'both', description: 'Rate of the packets sent and received' }, { keyword: 'microseconds', description: 'Rates in microseconds' }, { keyword: 'min-tx', description: 'Rate of the packets sent' },
    ])], 'Configure the intervals of the template', TEMPLATE_MODE, ({ text }) => host().templateInterval(text), () => host().templateInterval(undefined))),
    ...AUTHENTICATION_TYPES.map(([type, description]) => asaSpec(`bfd-template-authentication-${type}`, ['authentication', type, rest('text', 'Key string, then key-id and the shared key identifier', [{ keyword: '0', description: 'Specifies an UNENCRYPTED password will follow' }])],
      description, TEMPLATE_MODE, ({ text }) => host().templateAuthentication(type, text), () => host().templateAuthentication(undefined, undefined))),
    asaSpec('bfd-template-echo', ['echo'], 'Enable echo in the single-hop template', TEMPLATE_MODE, () => host().templateEcho(true), () => host().templateEcho(false)),
    show('neighbors', ['neighbors'], 'Display the BFD adjacencies', () => host().neighbors({})),
    ...NEIGHBOR_FILTERS.map(([by, description, place]) => show(`neighbors-${by}`, ['neighbors', by, ...(place === undefined ? [] : [place])], description, ({ value }) => host().neighbors({ by, value }))),
    show('summary', ['summary', { ...choice([['client', 'Summary by client'], ['session', 'Summary by protocol']], 'by'), optional: true }], 'Display the BFD summary', ({ by }) => host().summary(by as 'client' | 'session' | undefined)),
    show('drops', ['drops'], 'Display the packets dropped by BFD', () => host().showDrops()),
    show('map', ['map'], 'Display the BFD maps', () => host().showMaps()),
    clear('', [], 'Clear the BFD counters'),
    clear('-ld', ['ld', number('ld', 'Local discriminator', DISCRIMINATOR)], 'Counters of a local discriminator'),
    clear('-interface', [word('nameif', 'Name of the interface')], 'Counters of an interface'),
    clear('-ipv4', ['ipv4', address('address', 'Address of the neighbor')], 'Counters of an IPv4 neighbor'),
    clear('-ipv6', ['ipv6', word('address6', 'Address of the neighbor')], 'Counters of an IPv6 neighbor'),
  ];
}
