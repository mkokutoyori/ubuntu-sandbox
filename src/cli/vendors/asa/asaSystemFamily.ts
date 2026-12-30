import type { ArgumentSpec } from '../../ArgumentTypes';
import type { CommandSpec } from '../../CommandTable';
import { asaSpec, number, rest, word } from './asaCommandSpec';
import { ASA_ALL_MODES, ASA_ENABLED_MODES } from './asaModes';

export interface AsaSystemHost {
  version(): string;
  inventory(): string;
  cpuUsage(): string;
  memory(): string;
  hostname(qualified: boolean): string;
  checksum(): string;
  commandHistory(): string;
  addresses(text: string | undefined): string;
  telnetSessions(address: string | undefined): string;
  kill(id: string): string;
  sshSessions(address: string | undefined): string;
  icmp(text: string, present: boolean): string;
  managementAccess(nameif: string | undefined): string;
}

export interface AsaPagerHost {
  sessionPager(lines: string): string;
  defaultPager(lines: string | undefined): string;
  showPager(): string;
  terminalWidth(columns: string | undefined): string;
}

const LONGEST_PAGE = 2147483647;
const flag = (keyword: string, description: string): ArgumentSpec => ({ name: keyword, type: 'ENUM', optional: true, description, values: [{ keyword, description }] });

export function asaSystemFamily(host: () => AsaSystemHost, pager: () => AsaPagerHost): CommandSpec[] {
  const page = number('count', 'Lines on a page, 0 means no page limit', [0, LONGEST_PAGE]);
  const setPager = (id: string, path: readonly string[], modes: readonly string[], run: (lines: string) => string, undo?: () => string): CommandSpec[] => [[], ['lines']].map((keyword) => asaSpec(
    `${id}${keyword.length}`, [...path, ...keyword, page], 'Control page length for pagination', modes, ({ count }) => run(count ?? ''), undo));
  return [
    asaSpec('show-version', ['show', 'version'], 'Display software version', ASA_ALL_MODES, () => host().version()),
    asaSpec('show-inventory', ['show', 'inventory'], 'Display the installed products', ASA_ALL_MODES, () => host().inventory()),
    asaSpec('show-cpu', ['show', 'cpu', flag('usage', 'Display the CPU usage')], 'Display the CPU usage', ASA_ENABLED_MODES, () => host().cpuUsage()),
    asaSpec('show-memory', ['show', 'memory'], 'Display the system memory', ASA_ENABLED_MODES, () => host().memory()),
    asaSpec('show-hostname', ['show', 'hostname', flag('fqdn', 'Display the fully-qualified domain name')], 'Display the host name', ASA_ENABLED_MODES, ({ fqdn }) => host().hostname(fqdn !== undefined)),
    asaSpec('show-checksum', ['show', 'checksum'], 'Display the configuration checksum', ASA_ALL_MODES, () => host().checksum()),
    asaSpec('show-history', ['show', 'history'], 'Display the session command history', ASA_ALL_MODES, () => host().commandHistory()),
    asaSpec('show-firewall', ['show', 'firewall'], 'Display the firewall mode', ASA_ENABLED_MODES, () => 'Firewall mode: Router'),
    asaSpec('show-mode', ['show', 'mode'], 'Display the security context mode', ASA_ENABLED_MODES, () => 'Security context mode: single'),
    asaSpec('show-ip-address', ['show', 'ip', 'address', rest('text', 'Interface', [], true)], 'Display the interface IP addresses', ASA_ENABLED_MODES, ({ text }) => host().addresses(text)),
    asaSpec('who', ['who', word('address', 'IP address of the client', true)], 'Display the active Telnet sessions', ASA_ENABLED_MODES, ({ address }) => host().telnetSessions(address)),
    asaSpec('kill', ['kill', number('id', 'Telnet session ID', [0, 65535])], 'Terminate a Telnet session', ASA_ENABLED_MODES, ({ id }) => host().kill(id ?? '')),
    asaSpec('show-ssh-sessions', ['show', 'ssh', 'sessions', word('address', 'IP address of the client', true)], 'Display the active SSH sessions', ASA_ENABLED_MODES, ({ address }) => host().sshSessions(address)),
    { ...asaSpec('icmp', ['icmp', rest('text', 'permit or deny, source, ICMP type and interface', [
      { keyword: 'deny', description: 'Specify packets to reject' }, { keyword: 'permit', description: 'Specify packets to permit' }, { keyword: 'unreachable', description: 'Configure the rate of the unreachable messages' },
    ])], 'Configure access rules for ICMP traffic to the ASA', ['config'], ({ text }) => host().icmp(text ?? '', true), ({ text }) => host().icmp(text ?? '', false)), undoOmitsArguments: false } as CommandSpec,
    asaSpec('management-access', ['management-access', word('nameif', 'Name of the interface')], 'Configure the management access interface', ['config'], ({ nameif }) => host().managementAccess(nameif), () => host().managementAccess(undefined)),
    ...setPager('terminal-pager', ['terminal', 'pager'], ASA_ENABLED_MODES, (lines) => pager().sessionPager(lines)),
    ...setPager('pager', ['pager'], ['config'], (lines) => pager().defaultPager(lines), () => pager().defaultPager(undefined)),
    asaSpec('show-pager', ['show', 'pager'], 'Display the page length', ASA_ENABLED_MODES, () => pager().showPager()),
    asaSpec('terminal-width', ['terminal', 'width', number('columns', 'Terminal width in columns', [40, 511])], 'Set the terminal width', ['config'], ({ columns }) => pager().terminalWidth(columns), () => pager().terminalWidth(undefined)),
  ];
}
