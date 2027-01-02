import type { CommandSpec, CommandStep } from '../../CommandTable';
import { asaSpec, number, rest, word } from './asaCommandSpec';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';

export type AsaRouteMapWhich = 'as-path' | 'community' | 'origin' | 'ip address' | 'ipv6 address' | 'ipv6 next-hop' | 'ip next-hop' | 'interface' | 'metric' | 'route-type'
  | 'metric-type' | 'local-preference' | 'weight' | 'as-path prepend' | 'ip df' | 'ip dscp' | 'ip default next-hop' | 'default interface' | 'adaptive-interface cost';

export interface AsaRouteMapHost {
  routeMap(text: string, present: boolean): string;
  match(which: AsaRouteMapWhich, text: string | undefined, present: boolean): string;
  set(which: AsaRouteMapWhich, text: string | undefined, present: boolean): string;
  policyRoute(name: string | undefined): string;
  policyRouteCost(cost: string | undefined): string;
  prefixList(family: 'ipv4' | 'ipv6', text: string, present: boolean): string;
  showPrefixLists(family: 'ipv4' | 'ipv6', text: string | undefined): string;
  clearPrefixLists(family: 'ipv4' | 'ipv6', name: string | undefined): string;
  showRouteMaps(name: string | undefined): string;
  showPolicyRoutes(): string;
}

const MODE = ['config-route-map'] as const;

const MATCHES: ReadonlyArray<readonly [AsaRouteMapWhich, string, string]> = [
  ['ip address', 'Match address of route or match packet', 'Access lists, or prefix-list and its names'],
  ['ip next-hop', 'Match next-hop address of route', 'Access lists, or prefix-list and its names'],
  ['ipv6 address', 'Match IPv6 address of route', 'Access lists, or prefix-list and its names'],
  ['interface', 'Match first hop interface of route', 'Interface names'],
  ['metric', 'Match metric of route', 'Metric value'],
  ['route-type', 'Match route-type of route', 'local, internal, external or nssa-external'],
  ['as-path', 'Match BGP AS path list', 'AS path access lists'],
  ['community', 'Match BGP community list', 'Community lists, and exact'],
];

const SETS: ReadonlyArray<readonly [AsaRouteMapWhich, string, string]> = [
  ['metric', 'Metric value for destination routing protocol', 'Metric value, or bandwidth, delay, reliability, loading and MTU'],
  ['metric-type', 'Type of metric for destination routing protocol', 'type-1 or type-2'],
  ['local-preference', 'BGP local preference path attribute', 'Preference value'],
  ['weight', 'BGP weight for routing table', 'Weight value'],
  ['community', 'BGP community attribute', 'Communities and additive, or none'],
  ['origin', 'BGP origin code', 'igp, egp and an autonomous system number, or incomplete'],
  ['as-path prepend', 'Prepend string for a BGP AS-path attribute', 'Autonomous system numbers'],
  ['ip next-hop', 'Next hop address', 'Addresses, peer-address, recursive or verify-availability'],
  ['ipv6 next-hop', 'IPv6 next hop address', 'Addresses'],
  ['interface', 'Output interface', 'Interface names, or Null0'],
  ['adaptive-interface cost', 'Output interface by its cost', 'Interface names'],
  ['ip default next-hop', 'Next hop used when no explicit route exists', 'Addresses'],
  ['default interface', 'Default output interface', 'Null0'],
  ['ip df', 'Set DF bit', '0 or 1'],
  ['ip dscp', 'Set DSCP', 'DSCP value or name'],
];

export function asaRouteMapFamily(host: () => AsaRouteMapHost): CommandSpec[] {
  const kept = (id: string, path: readonly CommandStep[], description: string, modes: readonly string[], run: (text: string | undefined, present: boolean) => string): CommandSpec => ({
    ...asaSpec(id, path, description, modes, ({ text }) => run(text, true), ({ text }) => run(text, false)), undoOmitsArguments: false,
  }) as CommandSpec;
  return [
    kept('route-map', ['route-map', rest('text', 'Route map tag, permit or deny, sequence')], 'Create route-map or enter route-map configuration mode', ['config', ...MODE], (text, present) => host().routeMap(text ?? '', present)),
    ...MATCHES.map(([which, description, place]) => kept(`route-map-match-${which.replace(/ /g, '-')}`, ['match', ...which.split(' '), rest('text', place, [], true)], description, MODE,
      (text, present) => host().match(which, text, present))),
    ...SETS.map(([which, description, place]) => kept(`route-map-set-${which.replace(/ /g, '-')}`, ['set', ...which.split(' '), rest('text', place, [], true)], description, MODE,
      (text, present) => host().set(which, text, present))),
    kept('prefix-list', ['prefix-list', rest('text', 'Name, seq, permit or deny, network/length, ge, le, or description')], 'Configure a prefix list', ['config'], (text, present) => host().prefixList('ipv4', text ?? '', present)),
    kept('ipv6-prefix-list', ['ipv6', 'prefix-list', rest('text', 'Name, seq, permit or deny, prefix/length, ge, le, or description')], 'Configure an IPv6 prefix list', ['config'], (text, present) => host().prefixList('ipv6', text ?? '', present)),
    asaSpec('policy-route', ['policy-route', 'route-map', word('name', 'Name of the route map')], 'Configure policy based routing', INTERFACE_MODES, ({ name }) => host().policyRoute(name), () => host().policyRoute(undefined)),
    asaSpec('policy-route-cost', ['policy-route', 'cost', number('cost', 'Cost of the interface', [1, 65535])], 'Set the cost of the interface', INTERFACE_MODES,
      ({ cost }) => host().policyRouteCost(cost), () => host().policyRouteCost(undefined)),
    asaSpec('show-prefix-list', ['show', 'prefix-list', rest('text', 'detail, summary, name and prefix', [], true)], 'Display the prefix lists', ASA_ENABLED_MODES, ({ text }) => host().showPrefixLists('ipv4', text)),
    asaSpec('show-ipv6-prefix-list', ['show', 'ipv6', 'prefix-list', rest('text', 'detail, summary, name and prefix', [], true)], 'Display the IPv6 prefix lists', ASA_ENABLED_MODES, ({ text }) => host().showPrefixLists('ipv6', text)),
    asaSpec('clear-ipv6-prefix-list', ['clear', 'ipv6', 'prefix-list', word('name', 'Name of the prefix list', true)], 'Clear the IPv6 prefix lists', ASA_ENABLED_MODES, ({ name }) => host().clearPrefixLists('ipv6', name)),
    asaSpec('show-route-map', ['show', 'route-map', word('name', 'Name of the route map', true)], 'Display the route maps', ASA_ENABLED_MODES, ({ name }) => host().showRouteMaps(name)),
    asaSpec('show-policy-route', ['show', 'policy-route'], 'Display the policy routes', ASA_ENABLED_MODES, () => host().showPolicyRoutes()),
  ];
}
