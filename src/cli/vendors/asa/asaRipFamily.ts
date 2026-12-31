import type { CommandSpec, CommandStep } from '../../CommandTable';
import type { OptionSpec } from '../../OptionBag';
import { ROUTE_MAP, address, asaSpec, choice, mask, number, word, type AsaArgs } from './asaCommandSpec';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';
import { distributionSpecs } from './asaEigrpFamily';
import { OSPF_ROUTE_MATCH } from './asaOspfFamily';

export interface AsaRipHost {
  routerRip(present: boolean): string;
  ripNetwork(network: string, present: boolean): string;
  ripVersion(version: string | undefined): string;
  ripAutoSummary(on: boolean): string;
  ripPassive(nameif: string, passive: boolean): string;
  ripDefaultInformation(routeMap: string | undefined, present: boolean): string;
  ripDistributeList(args: AsaArgs, direction: 'in' | 'out', present: boolean): string;
  ripRedistribute(source: string, args: AsaArgs, present: boolean): string;
  ripInterfaceVersions(direction: AsaRipDirection, versions: readonly string[] | undefined): string;
  ripAuthenticationMode(mode: string | undefined): string;
  ripAuthenticationKey(key: string | undefined, id: number | undefined): string;
  showRipDatabase(network: string | undefined, mask: string | undefined): string;
}

export type AsaRipDirection = 'send' | 'receive';

const MODE = ['config-router-rip'] as const;
const VERSION_ONE = ['1', 'RIP version 1'] as const;
const VERSION_TWO = ['2', 'RIP version 2'] as const;

const METRICS: readonly OptionSpec[] = [
  { keyword: 'metric', description: 'Metric for redistributed routes', argument: word('metric', 'Metric from 0 to 16, or transparent') },
  ROUTE_MAP,
];

export function asaRipFamily(host: () => AsaRipHost): CommandSpec[] {
  const router = (id: string, path: readonly CommandStep[], description: string, run: (args: AsaArgs) => string, undo?: (args: AsaArgs) => string, options?: readonly OptionSpec[]) =>
    asaSpec(`rip-${id}`, path, description, MODE, run, undo, options);
  const redistribution = (source: string, path: readonly CommandStep[], description: string, options: readonly OptionSpec[] = METRICS) =>
    router(`redistribute-${source}`, ['redistribute', source, ...path], description,
      (args) => host().ripRedistribute(source, args, true), (args) => host().ripRedistribute(source, args, false), options);
  const versions = (direction: AsaRipDirection, help: string) => asaSpec(`rip-if-${direction}`,
    ['rip', direction, 'version', choice([VERSION_ONE, VERSION_TWO], 'version'), { ...choice([VERSION_TWO], 'other'), optional: true }], help, INTERFACE_MODES,
    (args) => host().ripInterfaceVersions(direction, [args.version, args.other].filter((each): each is string => each !== undefined)),
    () => host().ripInterfaceVersions(direction, undefined));
  return [
    asaSpec('router-rip', ['router', 'rip'], 'Routing Information Protocol (RIP)', ['config'], () => host().routerRip(true), () => host().routerRip(false)),
    router('network', ['network', address('network', 'Network number')], 'Enable routing on an IP network',
      (args) => host().ripNetwork(args.network!, true), (args) => host().ripNetwork(args.network ?? '', false)),
    router('version', ['version', choice([VERSION_ONE, VERSION_TWO], 'version')], 'Set routing protocol version', (args) => host().ripVersion(args.version), () => host().ripVersion(undefined)),
    router('auto-summary', ['auto-summary'], 'Enable automatic network number summarization', () => host().ripAutoSummary(true), () => host().ripAutoSummary(false)),
    router('passive-interface', ['passive-interface', word('interface', 'Name of interface, or default', true)], 'Suppress routing updates on an interface',
      (args) => host().ripPassive(args.interface ?? 'default', true), (args) => host().ripPassive(args.interface ?? 'default', false)),
    router('default-information', ['default-information', 'originate'], 'Distribute a default route', (args) => host().ripDefaultInformation(args['route-map'], true), (args) => host().ripDefaultInformation(args['route-map'], false), [ROUTE_MAP]),
    ...distributionSpecs('rip', MODE, (args, direction, present) => host().ripDistributeList(args, direction, present)),
    redistribution('connected', [], 'Connected'),
    redistribution('static', [], 'Static routes'),
    redistribution('eigrp', [number('source-pid', 'Autonomous system number', [1, 65535])], 'Enhanced Interior Gateway Routing Protocol (EIGRP)'),
    redistribution('ospf', [number('source-pid', 'Process ID', [1, 65535])], 'Open Shortest Path First (OSPF)', [...OSPF_ROUTE_MATCH, ...METRICS]),
    versions('send', 'Set the RIP version of the updates sent'),
    versions('receive', 'Set the RIP version of the updates accepted'),
    asaSpec('rip-if-authentication-mode', ['rip', 'authentication', 'mode', choice([['md5', 'Keyed message digest'], ['text', 'Clear text authentication']], 'mode')], 'Authentication mode', INTERFACE_MODES,
      (args) => host().ripAuthenticationMode(args.mode), () => host().ripAuthenticationMode(undefined)),
    asaSpec('rip-if-authentication-key', ['rip', 'authentication', 'key', word('key', 'The key, up to 16 characters'), 'key_id', number('id', 'Key ID', [1, 255])], 'Authentication key', INTERFACE_MODES,
      (args) => host().ripAuthenticationKey(args.key, Number(args.id)), () => host().ripAuthenticationKey(undefined, undefined)),
    asaSpec('rip-if-authentication-clear-key', ['rip', 'authentication', 'key', '0', word('key', 'The key, up to 16 characters'), 'key_id', number('id', 'Key ID', [1, 255])], 'An unencrypted key follows', INTERFACE_MODES,
      (args) => host().ripAuthenticationKey(args.key, Number(args.id))),
    asaSpec('show-rip-database', ['show', 'rip', 'database', address('network', 'Network address', true), mask('mask', 'Network mask', true)], 'RIP database', ASA_ENABLED_MODES,
      (args) => host().showRipDatabase(args.network, args.mask)),
  ];
}
