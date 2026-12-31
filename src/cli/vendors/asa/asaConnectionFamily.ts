import type { ArgumentSpec, EnumValue } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaConnectionHost {
  showConn(text: string | undefined): string;
  clearConn(text: string | undefined): string;
  showLocalHosts(text: string | undefined): string;
  clearLocalHosts(text: string | undefined): string;
  showTraffic(): string;
  clearTraffic(): string;
}

type Args = Readonly<Record<string, string | undefined>>;

const rest = (name: string, description: string, alternatives: readonly EnumValue[]): ArgumentSpec => (
  { name, type: 'REST', description, alternatives, leadingOnly: true, optional: true });

const ENDS: readonly EnumValue[] = [
  { keyword: 'address', description: 'Enter this keyword to specify IP address' },
  { keyword: 'all', description: 'Enter this keyword to include conns that are to-the-box or from-the-box' },
  { keyword: 'port', description: 'Enter this keyword to specify port' },
];

const SHOW_CONN: readonly EnumValue[] = [
  ...ENDS,
  { keyword: 'count', description: 'Enter this keyword to show conn count only' },
  { keyword: 'detail', description: 'Enter this keyword to show conn in detail' },
  { keyword: 'protocol', description: 'Enter this keyword to specify conn protocol' },
  { keyword: 'state', description: 'Enter this keyword to specify conn state' },
];

const CLEAR_CONN: readonly EnumValue[] = [...ENDS, { keyword: 'protocol', description: 'Enter this keyword to specify conn protocol' }];

const CLEAR_HOSTS: readonly EnumValue[] = [{ keyword: 'all', description: 'Include the hosts that connect to the ASA' }];

const SHOW_HOSTS: readonly EnumValue[] = [
  ...CLEAR_HOSTS, { keyword: 'brief', description: 'Display the number of hosts of each interface' }, { keyword: 'connection', description: 'Only the hosts with a number of connections' },
  { keyword: 'detail', description: 'Display the detailed states of the connections' },
];

export function asaConnectionFamily(host: () => AsaConnectionHost): CommandSpec[] {
  const spec = (id: string, path: readonly CommandStep[], description: string, minPrivilege: number, run: (args: Args) => string): CommandSpec => ({
    id, path, description, modes: ASA_ENABLED_MODES, minPrivilege, run: (_session: unknown, args: Args) => run(args),
  } as unknown as CommandSpec);
  return [
    spec('show-conn', ['show', 'conn', rest('filter', 'Which connections to display', SHOW_CONN)], 'Display the connection table', 1, (args) => host().showConn(args.filter)),
    spec('show-local-host', ['show', 'local-host', rest('hosts', 'Which hosts to display', SHOW_HOSTS)], 'Display the local hosts', 15, (args) => host().showLocalHosts(args.hosts)),
    spec('clear-local-host', ['clear', 'local-host', rest('hosts', 'Which hosts to clear', CLEAR_HOSTS)], 'Clear the connections of local hosts', 15, (args) => host().clearLocalHosts(args.hosts)),
    spec('show-traffic', ['show', 'traffic'], 'Display the traffic of the interfaces', 15, () => host().showTraffic()),
    spec('clear-traffic', ['clear', 'traffic'], 'Clear the traffic counters', 15, () => host().clearTraffic()),
    spec('clear-conn', ['clear', 'conn', rest('filter', 'Which connections to clear', CLEAR_CONN)], 'Clear connections', 15, (args) => host().clearConn(args.filter)),
  ];
}
