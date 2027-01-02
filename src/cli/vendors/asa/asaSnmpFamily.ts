import type { CommandSpec } from '../../CommandTable';
import { asaSpec, number, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaSnmpHostCommands {
  serverEnable(on: boolean): string;
  communityString(text: string | undefined): string;
  text(which: 'contact' | 'location', value: string | undefined): string;
  listenPort(port: string | undefined): string;
  host(text: string, present: boolean): string;
  hostGroup(text: string, present: boolean): string;
  userList(text: string, present: boolean): string;
  clearUserLists(): string;
  group(text: string, present: boolean): string;
  user(text: string, present: boolean): string;
  traps(text: string | undefined, present: boolean): string;
  cpuThreshold(text: string | undefined, present: boolean): string;
  interfaceThreshold(text: string | undefined, present: boolean): string;
  sessionThreshold(sessions: string | undefined): string;
  showEngineId(): string;
  showGroups(): string;
  showHosts(): string;
  showUsers(name: string | undefined): string;
  showStatistics(): string;
  clearStatistics(): string;
}

const TRAPS = [
  ['all', 'Enable all traps'], ['config', 'Enable configuration traps'], ['connection-limit-reached', 'Enable connection limit reached traps'], ['cpu', 'Enable CPU threshold rising traps'],
  ['cluster-state', 'Enable cluster related traps'], ['peer-flap', 'Enable BGP or OSPF peer MAC address flapping related traps'],
  ['entity', 'Enable entity traps'], ['failover-state', 'Enable failover related traps'], ['ikev2', 'Enable IKEv2 traps'], ['ipsec', 'Enable IPsec traps'], ['link-threshold', 'Enable link threshold reached traps'],
  ['memory-threshold', 'Enable memory threshold reached traps'], ['nat', 'Enable NAT traps'], ['remote-access', 'Enable remote access traps'], ['snmp', 'Enable SNMP traps'], ['syslog', 'Enable syslog message traps'],
].map(([keyword, description]) => ({ keyword, description }));

const MOST_SESSIONS = 2147483647;

const kept = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false } as CommandSpec);

export function asaSnmpFamily(host: () => AsaSnmpHostCommands): CommandSpec[] {
  const listed = (id: string, keyword: string, argument: string, description: string, run: (text: string, present: boolean) => string): CommandSpec => kept(
    asaSpec(id, ['snmp-server', keyword, rest('text', argument)], description, ['config'], ({ text }) => run(text ?? '', true), ({ text }) => run(text ?? '', false)),
  );
  const view = (id: string, what: string, description: string, run: () => string): CommandSpec => asaSpec(id, ['show', 'snmp-server', what], description, ASA_ENABLED_MODES, run);
  return [
    asaSpec('snmp-enable', ['snmp-server', 'enable'], 'Enable the SNMP server', ['config'], () => host().serverEnable(true), () => host().serverEnable(false)),
    kept(asaSpec('snmp-traps', ['snmp-server', 'enable', 'traps', rest('text', 'Traps to send', TRAPS, true)], 'Enable the traps', ['config'],
      ({ text }) => host().traps(text, true), ({ text }) => host().traps(text, false))),
    kept(asaSpec('snmp-cpu-threshold', ['snmp', 'cpu', 'threshold', 'rising', rest('text', 'Threshold level as a percentage of CPU usage, 10 to 94, then the monitoring period in minutes, 1 to 60', [], true)], 'Configure the high CPU threshold', ['config'],
      ({ text }) => host().cpuThreshold(text, true), ({ text }) => host().cpuThreshold(text, false))),
    kept(asaSpec('snmp-interface-threshold', ['snmp', 'interface', 'threshold', rest('text', 'Threshold value as a percentage of interface bandwidth utilization, 30 to 99', [], true)], 'Configure the threshold of the physical interfaces', ['config'],
      ({ text }) => host().interfaceThreshold(text, true), ({ text }) => host().interfaceThreshold(text, false))),
    asaSpec('remote-access-threshold', ['remote-access', 'threshold', 'session-threshold-exceeded', number('sessions', 'Number of active remote access sessions', [1, MOST_SESSIONS])], 'Set the number of sessions at which the ASA sends traps', ['config'],
      ({ sessions }) => host().sessionThreshold(sessions), () => host().sessionThreshold(undefined)),
    asaSpec('snmp-community', ['snmp-server', 'community', rest('text', 'Community string, up to 32 characters')], 'Set the community string', ['config'],
      ({ text }) => host().communityString(text ?? ''), () => host().communityString(undefined)),
    ...(['contact', 'location'] as const).map((which) => asaSpec(`snmp-${which}`, ['snmp-server', which, rest('text', `Text of the ${which}, up to 127 characters`)], `Set the ${which}`, ['config'],
      ({ text }) => host().text(which, text ?? ''), () => host().text(which, undefined))),
    asaSpec('snmp-listen-port', ['snmp-server', 'listen-port', number('port', 'Port of the requests', [1, 65535])], 'Set the listening port', ['config'], ({ port }) => host().listenPort(port), () => host().listenPort(undefined)),
    listed('snmp-host', 'host', 'Interface, address, then poll or trap, community, version and udp-port', 'Specify the management station', (text, present) => host().host(text, present)),
    listed('snmp-host-group', 'host-group', 'Interface, network object, then poll or trap, community, version and udp-port', 'Specify the management stations of a network object', (text, present) => host().hostGroup(text, present)),
    listed('snmp-user-list', 'user-list', 'Name of the list, then username and the user', 'Configure an SNMP user list', (text, present) => host().userList(text, present)),
    listed('snmp-group', 'group', 'Name, then v3 and auth, noauth or priv', 'Configure an SNMP group', (text, present) => host().group(text, present)),
    listed('snmp-user', 'user', 'Name, group, then v3, auth and priv', 'Configure an SNMP user', (text, present) => host().user(text, present)),
    view('show-snmp-engineid', 'engineid', 'Display the SNMP engine ID', () => host().showEngineId()),
    view('show-snmp-group', 'group', 'Display the SNMP groups', () => host().showGroups()),
    view('show-snmp-host', 'host', 'Display the SNMP hosts', () => host().showHosts()),
    view('show-snmp-statistics', 'statistics', 'Display the SNMP server statistics', () => host().showStatistics()),
    asaSpec('show-snmp-user', ['show', 'snmp-server', 'user', word('name', 'Name of the user', true)], 'Display the SNMP users', ASA_ENABLED_MODES, ({ name }) => host().showUsers(name)),
    asaSpec('clear-snmp-user-list', ['clear', 'snmp-server', 'user-list'], 'Clear the SNMP user lists', ['privileged'], () => host().clearUserLists()),
    asaSpec('clear-snmp-statistics', ['clear', 'snmp-server', 'statistics'], 'Clear the SNMP server statistics', ['privileged'], () => host().clearStatistics()),
  ];
}
