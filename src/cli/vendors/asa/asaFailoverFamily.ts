import type { ArgumentSpec, EnumValue } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaFailoverHost {
  failover(text: string | undefined, present: boolean): string;
  switchRole(active: boolean): string;
  resetFailover(): string;
  reloadStandby(): string;
  executeOn(text: string): string;
  monitorInterface(nameif: string, on: boolean): string;
  setPrompt(text: string | undefined): string;
  writeStandby(): string;
  showFailover(): string;
  showFailoverState(): string;
  showFailoverHistory(): string;
  showFailoverInterface(): string;
  showFailoverStatistics(): string;
  showFailoverExec(text: string): string;
  showMonitorInterface(): string;
}

type Args = Readonly<Record<string, string | undefined>>;

const text = (alternatives: readonly EnumValue[], optional = false): ArgumentSpec => (
  { name: 'text', type: 'REST', description: 'Failover setting', alternatives, optional, leadingOnly: true, formsAreExhaustive: true });

const SETTINGS: readonly EnumValue[] = [
  { keyword: 'health-check', description: 'Configure BFD unit health monitoring' },
  { keyword: 'interface', description: 'Configure the IP address of a failover interface' },
  { keyword: 'interface-policy', description: 'Set the policy for failover due to interface failures' },
  { keyword: 'ipsec', description: 'Protect the failover links with a pre-shared key' },
  { keyword: 'key', description: 'Configure the failover shared secret or key' },
  { keyword: 'lan', description: 'Specify the unit and the interface used for failover communication' },
  { keyword: 'link', description: 'Configure the interface used for Stateful Failover' },
  { keyword: 'mac', description: 'Specify the virtual MAC addresses of a physical interface' },
  { keyword: 'polltime', description: 'Configure the failover poll and hold times' },
  { keyword: 'replication', description: 'Enable HTTP connection replication, or set the bulk-sync replication rate' },
  { keyword: 'standby', description: 'Lock the configuration of the standby unit' },
  { keyword: 'timeout', description: 'Specify the failover reconnect timeout for asymmetrically routed sessions' },
  { keyword: 'wait-disable', description: 'Do not wait for the peer before passing traffic' },
];

const UNITS: readonly EnumValue[] = [
  { keyword: 'active', description: 'Execute the command on the active unit' },
  { keyword: 'mate', description: 'Execute the command on the peer unit' },
  { keyword: 'standby', description: 'Execute the command on the standby unit' },
];

const PROMPT_WORDS: readonly EnumValue[] = [
  { keyword: 'context', description: 'Display the context in the session prompt' },
  { keyword: 'domain', description: 'Display the domain in the session prompt' },
  { keyword: 'hostname', description: 'Display the hostname in the session prompt' },
  { keyword: 'priority', description: 'Display the failover priority in the session prompt' },
  { keyword: 'state', description: 'Display the traffic passing state in the session prompt' },
];

const spec = (id: string, path: CommandStep[], description: string, modes: readonly string[], run: (args: Args) => string, undo?: (args: Args) => string): CommandSpec => ({
  id, path, description, modes, minPrivilege: 15,
  run: (_session, args) => run(args),
  ...(undo === undefined ? {} : { undo: (_session: unknown, args: Args) => undo(args), undoOmitsArguments: false }),
} as CommandSpec);

export function asaFailoverFamily(host: () => AsaFailoverHost): CommandSpec[] {
  const show = (word: string, description: string, run: () => string): CommandSpec => spec(`show-failover-${word}`, ['show', 'failover', word], description, ASA_ENABLED_MODES, run);
  return [
    spec('failover', ['failover', text(SETTINGS, true)], 'Enable or configure failover', ['config'],
      (args) => host().failover(args.text, true), (args) => host().failover(args.text, false)),
    spec('failover-active', ['failover', 'active'], 'Make this system the active unit of the failover pair', ASA_ENABLED_MODES,
      () => host().switchRole(true), () => host().switchRole(false)),
    spec('failover-reset', ['failover', 'reset'], 'Force a unit to an unfailed state', ASA_ENABLED_MODES, () => host().resetFailover()),
    spec('failover-reload-standby', ['failover', 'reload-standby'], 'Force the standby unit to reboot', ASA_ENABLED_MODES, () => host().reloadStandby()),
    spec('failover-exec', ['failover', 'exec', text(UNITS)], 'Execute a command on a unit of the failover pair', ASA_ENABLED_MODES, (args) => host().executeOn(args.text ?? '')),
    spec('monitor-interface', ['monitor-interface', { name: 'nameif', type: 'WORD', description: 'Name of the interface' }], 'Enable failover monitoring on an interface', ['config'],
      (args) => host().monitorInterface(args.nameif ?? '', true), (args) => host().monitorInterface(args.nameif ?? '', false)),
    { ...spec('prompt', ['prompt', text(PROMPT_WORDS)], 'Configure the session prompt display', ['config'],
      (args) => host().setPrompt(args.text), () => host().setPrompt(undefined)), undoOmitsArguments: true } as CommandSpec,
    spec('write-standby', ['write', 'standby'], 'Copy the running configuration to the standby unit', ASA_ENABLED_MODES, () => host().writeStandby()),
    spec('show-failover', ['show', 'failover'], 'Display information about the failover status of the unit', ASA_ENABLED_MODES, () => host().showFailover()),
    show('state', 'Display the failover state of both units', () => host().showFailoverState()),
    show('history', 'Display failover switching history', () => host().showFailoverHistory()),
    show('interface', 'Display failover command interface information', () => host().showFailoverInterface()),
    show('statistics', 'Display failover command interface statistics', () => host().showFailoverStatistics()),
    spec('show-failover-exec', ['show', 'failover', 'exec', text(UNITS)], 'Display the command mode of failover exec', ASA_ENABLED_MODES, (args) => host().showFailoverExec(args.text ?? '')),
    spec('show-monitor-interface', ['show', 'monitor-interface'], 'Display the interfaces monitored for failover', ASA_ENABLED_MODES, () => host().showMonitorInterface()),
  ];
}
