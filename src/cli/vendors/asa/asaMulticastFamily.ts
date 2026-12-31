import type { CommandSpec, CommandStep } from '../../CommandTable';
import { address, asaSpec, choice, mask, number, rest, word } from './asaCommandSpec';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';

export type AsaMulticastNumber = 'limit' | 'queryIntervalSec' | 'maxResponseSec' | 'queryTimeoutSec' | 'drPriority' | 'helloIntervalSec' | 'joinPruneIntervalSec' | 'version';
export type AsaMulticastList = 'accessGroup' | 'neighborFilter' | 'boundary';

export interface AsaMulticastHost {
  routing(on: boolean): string;
  protocol(which: 'igmp' | 'pim', on: boolean): string;
  value(which: AsaMulticastNumber, value: string | undefined): string;
  list(which: AsaMulticastList, acl: string | undefined): string;
  group(kind: 'joined' | 'fixed', group: string, present: boolean): string;
  bsrBorder(on: boolean): string;
  rendezvousPoint(address: string, acl: string | undefined, present: boolean): string;
  bsrCandidate(nameif: string | undefined, hashLength: string | undefined, priority: string | undefined): string;
  sharedTree(acl: string | undefined, present: boolean): string;
  staticRoute(source: string, mask: string, text: string, present: boolean): string;
  showGroups(text: string | undefined): string;
  showIgmpInterface(nameif: string | undefined): string;
  showIgmpTraffic(): string;
  clearIgmp(what: 'group' | 'traffic', subject: string | undefined): string;
  showRoutes(group: string | undefined): string;
  showPimInterface(nameif: string | undefined): string;
  showPimNeighbors(nameif: string | undefined): string;
  showGroupMap(group: string | undefined): string;
  showTopology(group: string | undefined): string;
  showBsr(): string;
  acceptRegister(kind: 'list' | 'route-map' | undefined, name: string | undefined): string;
  showPimTraffic(): string;
  clearPimTraffic(): string;
  showPimTunnel(): string;
  showRangeList(address: string | undefined): string;
  showForwarding(group: string | undefined): string;
}

const NAMEIF = word('nameif', 'Interface name', true);
const GROUP = address('group', 'Multicast group address', true);

export function asaMulticastFamily(host: () => AsaMulticastHost): CommandSpec[] {
  const kept = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false }) as CommandSpec;
  const value = (path: readonly string[], which: AsaMulticastNumber, description: string, range: readonly [number, number]): CommandSpec =>
    asaSpec(path.join('-'), [...path, number('value', description, range)], description, INTERFACE_MODES, (args) => host().value(which, args.value), () => host().value(which, undefined));
  const list = (path: readonly string[], which: AsaMulticastList, description: string): CommandSpec =>
    asaSpec(path.join('-'), [...path, word('acl', 'Access list name')], description, INTERFACE_MODES, ({ acl }) => host().list(which, acl), () => host().list(which, undefined));
  const group = (path: string, kind: 'joined' | 'fixed', description: string): CommandSpec =>
    kept(asaSpec(`igmp-${path}`, ['igmp', path, address('group', 'Multicast group address')], description, INTERFACE_MODES, (args) => host().group(kind, args.group ?? '', true), (args) => host().group(kind, args.group ?? '', false)));
  const show = (path: readonly CommandStep[], description: string, run: (args: Readonly<Record<string, string | undefined>>) => string): CommandSpec =>
    asaSpec(['show', ...path.filter((step) => typeof step === 'string')].join('-'), ['show', ...path], description, ASA_ENABLED_MODES, run);
  return [
    asaSpec('multicast-routing', ['multicast-routing'], 'Enable IP multicast routing', ['config'], () => host().routing(true), () => host().routing(false)),
    asaSpec('igmp', ['igmp'], 'Enable IGMP on the interface', INTERFACE_MODES, () => host().protocol('igmp', true), () => host().protocol('igmp', false)),
    asaSpec('pim', ['pim'], 'Enable PIM on the interface', INTERFACE_MODES, () => host().protocol('pim', true), () => host().protocol('pim', false)),
    list(['igmp', 'access-group'], 'accessGroup', 'Groups the hosts can join'),
    group('join-group', 'joined', 'Join a multicast group'),
    group('static-group', 'fixed', 'Forward a multicast group without joining it'),
    value(['igmp', 'limit'], 'limit', 'Number of IGMP states allowed', [0, 5000]),
    value(['igmp', 'query-interval'], 'queryIntervalSec', 'Interval between host queries, in seconds', [1, 3600]),
    value(['igmp', 'query-max-response-time'], 'maxResponseSec', 'Response time advertised in queries, in seconds', [1, 25]),
    value(['igmp', 'query-timeout'], 'queryTimeoutSec', 'Silence of the querier before taking over, in seconds', [60, 300]),
    value(['igmp', 'version'], 'version', 'IGMP version', [1, 2]),
    value(['pim', 'dr-priority'], 'drPriority', 'Priority for the designated router election', [0, 4294967294]),
    value(['pim', 'hello-interval'], 'helloIntervalSec', 'Interval between hello messages, in seconds', [1, 3600]),
    value(['pim', 'join-prune-interval'], 'joinPruneIntervalSec', 'Interval between join/prune messages, in seconds', [10, 600]),
    list(['pim', 'neighbor-filter'], 'neighborFilter', 'Routers that can take part in PIM'),
    asaSpec('pim-bsr-border', ['pim', 'bsr-border'], 'Stop bootstrap messages at this interface', INTERFACE_MODES, () => host().bsrBorder(true), () => host().bsrBorder(false)),
    list(['multicast', 'boundary'], 'boundary', 'Groups allowed across the interface'),
    kept(asaSpec('pim-rp-address', ['pim', 'rp-address', address('address', 'Address of the rendezvous point'), word('acl', 'Standard access list of the groups it serves', true)], 'Configure a rendezvous point', ['config'],
      (args) => host().rendezvousPoint(args.address ?? '', args.acl, true), (args) => host().rendezvousPoint(args.address ?? '', args.acl, false))),
    asaSpec('pim-bsr-candidate', ['pim', 'bsr-candidate', word('nameif', 'Interface name'), number('hash', 'Hash mask length', [0, 32], true), number('priority', 'Priority of the candidate', [0, 255], true)], 'Announce a candidate bootstrap router', ['config'],
      ({ nameif, hash, priority }) => host().bsrCandidate(nameif, hash, priority), () => host().bsrCandidate(undefined, undefined, undefined)),
    asaSpec('pim-spt-threshold', ['pim', 'spt-threshold', 'infinity'], 'Always use the shared tree', ['config'], ({ 'group-list': acl }) => host().sharedTree(acl, true), () => host().sharedTree(undefined, false),
      [{ keyword: 'group-list', description: 'Groups concerned', argument: word('group-list', 'Standard access list') }]),
    kept(asaSpec('mroute', ['mroute', address('source', 'Multicast source'), mask('mask', 'Mask of the source'), rest('text', 'Interface name or RPF address, then the distance')], 'Configure a static multicast route', ['config'],
      (args) => host().staticRoute(args.source ?? '', args.mask ?? '', args.text ?? '', true), (args) => host().staticRoute(args.source ?? '', args.mask ?? '', args.text ?? '', false))),
    show(['igmp', 'groups', rest('text', 'Group address, interface name, or summary', [], true)], 'Display the groups with members', ({ text }) => host().showGroups(text)),
    show(['igmp', 'interface', NAMEIF], 'Display the IGMP interfaces', ({ nameif }) => host().showIgmpInterface(nameif)),
    show(['igmp', 'traffic'], 'Display the IGMP counters', () => host().showIgmpTraffic()),
    asaSpec('clear-igmp-group', ['clear', 'igmp', 'group', word('subject', 'Group address or interface name', true)], 'Clear the groups learned by IGMP', ASA_ENABLED_MODES, ({ subject }) => host().clearIgmp('group', subject)),
    asaSpec('clear-igmp-traffic', ['clear', 'igmp', { ...choice([['traffic', 'Traffic counters'], ['counters', 'All the counters']], 'what') }], 'Clear the IGMP counters', ASA_ENABLED_MODES, () => host().clearIgmp('traffic', undefined)),
    show(['mroute', GROUP], 'Display the multicast routing table', (args) => host().showRoutes(args.group)),
    show(['pim', 'interface', NAMEIF], 'Display the PIM interfaces', ({ nameif }) => host().showPimInterface(nameif)),
    show(['pim', 'neighbor', NAMEIF], 'Display the PIM neighbors', ({ nameif }) => host().showPimNeighbors(nameif)),
    show(['pim', 'group-map', GROUP], 'Display the rendezvous point of each group', (args) => host().showGroupMap(args.group)),
    show(['pim', 'topology', GROUP], 'Display the PIM topology table', (args) => host().showTopology(args.group)),
    asaSpec('pim-accept-register-list', ['pim', 'accept-register', 'list', word('acl', 'Extended access list of the sources and groups accepted')], 'Filter the register messages', ['config'], ({ acl }) => host().acceptRegister('list', acl), () => host().acceptRegister(undefined, undefined)),
    asaSpec('pim-accept-register-map', ['pim', 'accept-register', 'route-map', word('map', 'Route map name')], 'Filter the register messages', ['config'], ({ map }) => host().acceptRegister('route-map', map), () => host().acceptRegister(undefined, undefined)),
    { ...asaSpec('pim-accept-register', ['pim', 'accept-register'], 'Filter the register messages', ['config'], () => '', () => host().acceptRegister(undefined, undefined)), existsOnlyNegated: true } as CommandSpec,
    show(['pim', 'traffic'], 'Display the PIM counters', () => host().showPimTraffic()),
    asaSpec('clear-pim-counters', ['clear', 'pim', 'counters'], 'Clear the PIM counters', ASA_ENABLED_MODES, () => host().clearPimTraffic()),
    show(['pim', 'tunnel'], 'Display the register tunnels', () => host().showPimTunnel()),
    show(['pim', 'range-list', address('address', 'Rendezvous point address', true)], 'Display the group ranges', (args) => host().showRangeList(args.address)),
    show(['mfib', GROUP], 'Display the multicast forwarding entries', (args) => host().showForwarding(args.group)),
    show(['pim', 'bsr-router'], 'Display the bootstrap router', () => host().showBsr()),
  ];
}
