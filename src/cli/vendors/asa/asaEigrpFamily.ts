import { ASA_EIGRP_STUB_OPTIONS, type AsaEigrpStubOption } from '../../../network/devices/firewall/vendors/asa/routing/AsaEigrpState';
import type { ArgumentSpec } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import type { OptionSpec } from '../../OptionBag';
import { ROUTE_MAP, address, asaSpec, choice, mask, number, word, type AsaArgs } from './asaCommandSpec';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';
import { OSPF_ROUTE_MATCH } from './asaOspfFamily';

export interface AsaEigrpHost {
  routerEigrp(asn: number, present: boolean): string;
  eigrpNetwork(network: string, mask: string | undefined, present: boolean): string;
  eigrpRouterId(id: string | undefined): string;
  eigrpPassive(nameif: string, passive: boolean): string;
  eigrpAutoSummary(on: boolean): string;
  eigrpLogging(on: boolean): string;
  eigrpDefaultMetric(args: AsaArgs | undefined): string;
  eigrpDistance(internal: number | undefined, external: number | undefined): string;
  eigrpDefaultInformation(direction: 'in' | 'out', acl: string | undefined, allowed: boolean): string;
  eigrpStub(options: readonly AsaEigrpStubOption[] | undefined): string;
  eigrpNeighborWarnings(setting: number | boolean): string;
  eigrpNeighbor(address: string | undefined, nameif: string | undefined, present: boolean): string;
  eigrpDistributeList(args: AsaArgs, direction: 'in' | 'out', present: boolean): string;
  eigrpSummaryAddress(asn: number, network: string | undefined, mask: string | undefined, distance: number | undefined, present: boolean): string;
  showEigrpNeighborDetails(asn: number | undefined, nameif: string | undefined): string;
  showEigrpStaticNeighbors(asn: number | undefined, nameif: string | undefined): string;
  showEigrpTraffic(asn: number | undefined): string;
  clearEigrpTraffic(asn: number | undefined): string;
  showEigrpTopologyEntry(asn: number | undefined, network: string, mask: string | undefined): string;
  eigrpRedistribute(source: string, args: AsaArgs, present: boolean): string;
  eigrpInterfaceNumber(setting: AsaEigrpNumber, asn: number, seconds: number | undefined): string;
  eigrpSplitHorizon(asn: number, on: boolean): string;
  eigrpAuthenticationMode(asn: number, on: boolean): string;
  eigrpAuthenticationKey(asn: number, key: string | undefined, id: number | undefined): string;
  interfaceDelay(tensOfMicroseconds: number | undefined): string;
  showEigrpNeighbors(asn: number | undefined, nameif: string | undefined): string;
  showEigrpInterfaces(asn: number | undefined, nameif: string | undefined): string;
  showEigrpTopology(asn: number | undefined, selection: AsaEigrpTopologySelection): string;
  clearEigrpNeighbors(asn: number | undefined, selector: string | undefined): string;
}

export type AsaEigrpNumber = 'helloSec' | 'holdSec';
export type AsaEigrpTopologySelection = 'feasible' | 'all-links' | 'active' | 'pending';

const MODE = ['config-router-eigrp'] as const;
const ASN = number('asn', 'Autonomous system number', [1, 65535]);
const LARGEST_METRIC = 4294967295;

const METRIC_PLACES: readonly ArgumentSpec[] = [
  number('bandwidth', 'Bandwidth in Kbits per second', [1, LARGEST_METRIC]),
  number('delay', 'Delay metric, in 10 microsecond units', [0, LARGEST_METRIC]),
  number('reliability', 'Reliability metric where 255 is 100% reliable', [0, 255]),
  number('load', 'Effective bandwidth metric (Loading) where 255 is 100% loaded', [1, 255]),
  number('mtu', 'Maximum Transmission Unit metric of the path', [1, 65535]),
];
const METRIC: OptionSpec = {
  keyword: 'metric', description: 'Metric for redistributed routes', argument: METRIC_PLACES[0], moreArguments: METRIC_PLACES.slice(1),
};

const numeric = (text: string | undefined): number | undefined => (text === undefined ? undefined : Number(text));

const STUB_OPTIONS: readonly OptionSpec[] = [
  { keyword: 'connected', description: 'Do advertise connected routes' }, { keyword: 'receive-only', description: 'Set IP-EIGRP as receive only neighbor' },
  { keyword: 'redistributed', description: 'Do advertise redistributed routes' }, { keyword: 'static', description: 'Do advertise static routes' },
  { keyword: 'summary', description: 'Do advertise summary routes' },
];

const FILTERED_SOURCES = [
  ['connected', 'Connected'], ['eigrp', 'Enhanced Interior Gateway Routing Protocol (EIGRP)'], ['ospf', 'Open Shortest Path First (OSPF)'],
  ['rip', 'Routing Information Protocol (RIP)'], ['static', 'Static routes'],
] as const;

function typedFilter(args: AsaArgs): AsaArgs {
  const source = FILTERED_SOURCES.map(([keyword]) => keyword).find((keyword) => args[keyword] !== undefined || args[`${keyword}-instance`] !== undefined);
  return { ...args, source, instance: args[`${source}-instance`] };
}

export function distributionSpecs(protocol: string, modes: readonly string[], apply: (args: AsaArgs, direction: 'in' | 'out', present: boolean) => string): CommandSpec[] {
  const interfaceOption: OptionSpec = { keyword: 'interface', description: 'Interface on which to apply the filter', argument: word('interface', 'Name of the interface') };
  return (['in', 'out'] as const).map((direction) => ({
    ...asaSpec(`${protocol}-distribute-list-${direction}`, ['distribute-list', word('acl', 'Access list name'), direction], `Filter networks in routing updates`, modes,
      (args) => apply(typedFilter(args), direction, true), (args) => apply(typedFilter(args), direction, false),
      direction === 'in' ? [interfaceOption] : [interfaceOption, ...FILTERED_SOURCES.map(([source, help]): OptionSpec => ({
        keyword: source, description: help, ...(source === 'ospf' || source === 'eigrp' ? { argument: number(`${source}-instance`, 'Process or autonomous system number', [1, 65535]) } : {}),
      }))]),
    undoOmitsArguments: false,
  }) as CommandSpec);
}

export function asaEigrpFamily(host: () => AsaEigrpHost): CommandSpec[] {
  const router = (id: string, path: readonly CommandStep[], description: string, run: (args: AsaArgs) => string, undo?: (args: AsaArgs) => string, options?: readonly OptionSpec[]) =>
    asaSpec(`eigrp-${id}`, path, description, MODE, run, undo, options);
  const redistribution = (source: string, path: readonly CommandStep[], description: string, options: readonly OptionSpec[]) =>
    router(`redistribute-${source}`, ['redistribute', source, ...path], description,
      (args) => host().eigrpRedistribute(source, args, true), (args) => host().eigrpRedistribute(source, args, false), options);
  const timing = (keyword: string, setting: AsaEigrpNumber, help: string) =>
    asaSpec(`eigrp-if-${keyword}`, [keyword, 'eigrp', ASN, number('seconds', help, [1, 65535])], help, INTERFACE_MODES,
      (args) => host().eigrpInterfaceNumber(setting, Number(args.asn), Number(args.seconds)),
      (args) => host().eigrpInterfaceNumber(setting, Number(args.asn), undefined));
  const views = (prefix: 'any' | 'process', lead: readonly CommandStep[]): CommandSpec[] => {
    const show = (id: string, path: readonly CommandStep[], description: string, run: (args: AsaArgs) => string) =>
      asaSpec(`show-eigrp-${prefix}-${id}`, ['show', 'eigrp', ...lead, ...path], description, ASA_ENABLED_MODES, run);
    const topology = (selection: AsaEigrpTopologySelection, path: readonly CommandStep[], help: string) =>
      show(`topology-${selection}`, ['topology', ...path], help, (args) => host().showEigrpTopology(numeric(args.asn), selection));
    return [
      show('neighbors', ['neighbors', word('interface', 'Interface name', true)], 'IPv4 EIGRP neighbors', (args) => host().showEigrpNeighbors(numeric(args.asn), args.interface)),
      show('neighbors-detail', ['neighbors', 'detail', word('interface', 'Interface name', true)], 'Show detailed peer information', (args) => host().showEigrpNeighborDetails(numeric(args.asn), args.interface)),
      show('neighbors-static', ['neighbors', 'static', word('interface', 'Interface name', true)], 'Show static peer information', (args) => host().showEigrpStaticNeighbors(numeric(args.asn), args.interface)),
      show('traffic', ['traffic'], 'IPv4 EIGRP traffic statistics', (args) => host().showEigrpTraffic(numeric(args.asn))),
      show('topology-entry', ['topology', address('network', 'Network to display information about'), mask('mask', 'Network mask', true)], 'Entry of the topology table',
        (args) => host().showEigrpTopologyEntry(numeric(args.asn), args.network!, args.mask)),
      asaSpec(`clear-eigrp-${prefix}-traffic`, ['clear', 'eigrp', ...lead, 'traffic'], 'Clear EIGRP traffic statistics', ASA_ENABLED_MODES, (args) => host().clearEigrpTraffic(numeric(args.asn))),
      show('interfaces', ['interfaces', word('interface', 'Interface name', true)], 'IPv4 EIGRP interfaces', (args) => host().showEigrpInterfaces(numeric(args.asn), args.interface)),
      topology('feasible', [], 'IPv4 EIGRP topology table'),
      topology('all-links', ['all-links'], 'Show all links in topology table'),
      topology('active', ['active'], 'Show only active entries'),
      topology('pending', ['pending'], 'Show only entries pending transmission'),
      asaSpec(`clear-eigrp-${prefix}-neighbors`, ['clear', 'eigrp', ...lead, 'neighbors', word('selector', 'Neighbor address or interface name', true)], 'Clear EIGRP neighbors', ASA_ENABLED_MODES,
        (args) => host().clearEigrpNeighbors(numeric(args.asn), args.selector)),
    ];
  };
  return [
    asaSpec('router-eigrp', ['router', 'eigrp', ASN], 'Enhanced Interior Gateway Routing Protocol (EIGRP)', ['config'],
      (args) => host().routerEigrp(Number(args.asn), true), (args) => host().routerEigrp(Number(args.asn), false)),
    router('network', ['network', address('network', 'Network number'), mask('mask', 'Network mask', true)], 'Enable routing on an IP network',
      (args) => host().eigrpNetwork(args.network!, args.mask, true), (args) => host().eigrpNetwork(args.network ?? '', args.mask, false)),
    router('router-id', ['eigrp', 'router-id', address('id', 'EIGRP Router-ID in IP address format')], 'Router id for this EIGRP process',
      (args) => host().eigrpRouterId(args.id), () => host().eigrpRouterId(undefined)),
    router('log-neighbor-changes', ['eigrp', 'log-neighbor-changes'], 'Enable/Disable IP-EIGRP neighbor logging', () => host().eigrpLogging(true), () => host().eigrpLogging(false)),
    router('passive-interface', ['passive-interface', word('interface', 'Name of interface, or default')], 'Suppress routing updates on an interface',
      (args) => host().eigrpPassive(args.interface!, true), (args) => host().eigrpPassive(args.interface ?? '', false)),
    router('auto-summary', ['auto-summary'], 'Enable automatic network number summarization', () => host().eigrpAutoSummary(true), () => host().eigrpAutoSummary(false)),
    router('default-metric', ['default-metric', ...METRIC_PLACES], 'Set metric of redistributed routes', (args) => host().eigrpDefaultMetric(args), () => host().eigrpDefaultMetric(undefined)),
    router('distance', ['distance', 'eigrp', number('internal', 'Distance for internal routes', [1, 255]), number('external', 'Distance for external routes', [1, 255])],
      'IP-EIGRP distance', (args) => host().eigrpDistance(Number(args.internal), Number(args.external)), () => host().eigrpDistance(undefined, undefined)),
    ...(['in', 'out'] as const).map((direction) => router(`default-information-${direction}`, ['default-information', direction, word('acl', 'Access list name', true)],
      direction === 'in' ? 'Accept default routing information' : 'Output default routing information',
      (args) => host().eigrpDefaultInformation(direction, args.acl, true), () => host().eigrpDefaultInformation(direction, undefined, false))),
    router('stub', ['eigrp', 'stub'], 'Set IP-EIGRP as stubbed router', (args) => host().eigrpStub(ASA_EIGRP_STUB_OPTIONS.filter((option) => args[option] !== undefined)),
      () => host().eigrpStub(undefined), STUB_OPTIONS),
    router('log-neighbor-warnings', ['eigrp', 'log-neighbor-warnings', number('seconds', 'Neighbor warning interval in seconds', [1, 65535], true)], 'Enable/Disable IP-EIGRP neighbor warnings',
      (args) => host().eigrpNeighborWarnings(args.seconds === undefined ? true : Number(args.seconds)), () => host().eigrpNeighborWarnings(false)),
    router('neighbor', ['neighbor', address('address', 'Neighbor address'), 'interface', word('interface', 'Name of the interface')], 'Specify a neighbor router',
      (args) => host().eigrpNeighbor(args.address, args.interface, true), (args) => host().eigrpNeighbor(args.address, args.interface, false)),
    ...distributionSpecs('eigrp', MODE, (args, direction, present) => host().eigrpDistributeList(args, direction, present)),
    asaSpec('eigrp-if-summary-address', ['summary-address', 'eigrp', ASN, address('network', 'IP address'), mask('mask', 'IP network mask'), number('distance', 'Administrative distance', [0, 255], true)],
      'Perform address summarization', INTERFACE_MODES,
      (args) => host().eigrpSummaryAddress(Number(args.asn), args.network, args.mask, numeric(args.distance), true),
      (args) => host().eigrpSummaryAddress(Number(args.asn), args.network, args.mask, undefined, false)),
    redistribution('connected', [], 'Connected', [METRIC, ROUTE_MAP]),
    redistribution('static', [], 'Static routes', [METRIC, ROUTE_MAP]),
    redistribution('rip', [], 'Routing Information Protocol (RIP)', [METRIC, ROUTE_MAP]),
    redistribution('bgp', [number('source-pid', 'Autonomous system number', [1, 4294967295])], 'Border Gateway Protocol (BGP)', [METRIC, ROUTE_MAP]),
    redistribution('ospf', [number('source-pid', 'Process ID', [1, 65535])], 'Open Shortest Path First (OSPF)', [...OSPF_ROUTE_MATCH, METRIC, ROUTE_MAP]),
    timing('hello-interval', 'helloSec', 'Seconds between hello transmissions'),
    timing('hold-time', 'holdSec', 'Seconds before neighbor is considered down'),
    asaSpec('eigrp-if-split-horizon', ['split-horizon', 'eigrp', ASN], 'Perform split horizon', INTERFACE_MODES,
      (args) => host().eigrpSplitHorizon(Number(args.asn), true), (args) => host().eigrpSplitHorizon(Number(args.asn), false)),
    asaSpec('eigrp-if-authentication-mode', ['authentication', 'mode', 'eigrp', ASN, choice([['md5', 'Keyed message digest']], 'digest')], 'Mode', INTERFACE_MODES,
      (args) => host().eigrpAuthenticationMode(Number(args.asn), true), (args) => host().eigrpAuthenticationMode(Number(args.asn), false)),
    asaSpec('eigrp-if-authentication-key', ['authentication', 'key', 'eigrp', ASN, word('key', 'The key, up to 16 characters'), 'key-id', number('id', 'Key ID', [1, 255])],
      'Key', INTERFACE_MODES, (args) => host().eigrpAuthenticationKey(Number(args.asn), args.key, Number(args.id)),
      (args) => host().eigrpAuthenticationKey(Number(args.asn), undefined, undefined)),
    asaSpec('interface-delay', ['delay', number('delay', 'Throughput delay (tens of microseconds)', [1, 16777215])], 'Specify interface throughput delay', INTERFACE_MODES,
      (args) => host().interfaceDelay(Number(args.delay)), () => host().interfaceDelay(undefined)),
    ...views('any', []),
    ...views('process', [ASN]),
  ];
}
