import type { CommandSpec } from '../../CommandTable';
import { asaSpec, choice, number, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaUtilityHost {
  alias(mode: string, alias: string, original: string, present: boolean): string;
  arpTimeout(seconds: string | undefined): string;
  macAddress(typed: string | undefined): string;
  loginHistory(days: string | undefined, present: boolean): string;
  showLoginHistory(user: string | undefined): string;
  quota(kind: string | undefined, most: string, present: boolean): string;
  showQuota(kind: string | undefined, user: string | undefined): string;
  showTerminal(): string;
  showPerformance(): string;
  consoleTimeout(minutes: string | undefined): string;
  processorUse(text: string | undefined): string;
  showCounters(text: string | undefined): string;
  clearCounters(text: string | undefined): string;
  technicalSupport(text: string | undefined): string;
  helpOn(command: string | undefined): string;
  performance(text: string): string;
}

const kept = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false }) as CommandSpec;
const COUNTER_WORDS = [
  { keyword: 'all', description: 'Display the filter details' }, { keyword: 'context', description: 'Counters of a context' }, { keyword: 'detail', description: 'Additional counters information' },
  { keyword: 'protocol', description: 'Counters of a protocol' }, { keyword: 'summary', description: 'Counter summary' }, { keyword: 'threshold', description: 'Counters at or above a threshold' },
  { keyword: 'top', description: 'Counters at or above a threshold' },
];
const ALIAS_MODES = [['exec', 'User and privileged EXEC modes'], ['configure', 'Global configuration mode'], ['interface', 'Interface configuration mode']] as const;

export function asaUtilityFamily(host: () => AsaUtilityHost): CommandSpec[] {
  return [
    kept(asaSpec('command-alias', ['command-alias', choice(ALIAS_MODES, 'mode'), word('alias', 'New name of the command'), rest('original', 'Existing command, with its keywords')], 'Create an alias for a command', ['config'],
      ({ mode, alias, original }) => host().alias(mode ?? '', alias ?? '', original ?? '', true), ({ mode, alias, original }) => host().alias(mode ?? '', alias ?? '', original ?? '', false))),
    asaSpec('arp-timeout', ['arp', 'timeout', number('seconds', 'Seconds between ARP table rebuilds', [60, 4294967])], 'Configure the ARP timeout', ['config'], ({ seconds }) => host().arpTimeout(seconds), () => host().arpTimeout(undefined)),
    asaSpec('mac-address', ['mac-address', word('address', 'MAC address, H.H.H')], 'Assign a MAC address to the interface', ['config-if', 'config-subif'], ({ address }) => host().macAddress(address), () => host().macAddress(undefined)),
    asaSpec('aaa-login-history', ['aaa', 'authentication', 'login-history', 'duration', number('days', 'Days of login history', [1, 365])], 'Set the duration of the login history', ['config'], ({ days }) => host().loginHistory(days, true), () => host().loginHistory(undefined, false)),
    asaSpec('aaa-login-history-default', ['aaa', 'authentication', 'login-history'], 'Keep the login history', ['config'], () => host().loginHistory(undefined, true), () => host().loginHistory(undefined, false)),
    asaSpec('show-login-history', ['show', 'aaa', 'login-history', word('user', 'Name of the user', true)], 'Display the login history', ASA_ENABLED_MODES, ({ user }) => host().showLoginHistory(user)),
    kept(asaSpec('quota', ['quota', 'management-session', number('most', 'Maximum number of sessions', [1, 15])], 'Limit the administrative sessions', ['config'], ({ most }) => host().quota(undefined, most ?? '', true), ({ most }) => host().quota(undefined, most ?? '', false))),
    ...(['ssh', 'telnet', 'user'] as const).map((kind) => kept(asaSpec(`quota-${kind}`, ['quota', 'management-session', kind, number('most', 'Maximum number of sessions', [1, 5])], `Limit the sessions ${kind === 'user' ? 'of a user' : `in ${kind}`}`, ['config'],
      ({ most }) => host().quota(kind, most ?? '', true), ({ most }) => host().quota(kind, most ?? '', false)))),
    asaSpec('show-quota', ['show', 'quota', 'management-session', { ...choice([['ssh', 'SSH sessions'], ['telnet', 'Telnet sessions']], 'kind'), optional: true }], 'Display the administrative sessions', ASA_ENABLED_MODES, ({ kind }) => host().showQuota(kind, undefined)),
    asaSpec('show-quota-user', ['show', 'quota', 'management-session', 'username', word('user', 'Name of the user')], 'Display the sessions of a user', ASA_ENABLED_MODES, ({ user }) => host().showQuota('username', user)),
    asaSpec('console-timeout', ['console', 'timeout', number('minutes', 'Idle minutes before the console session ends, 0 for never', [0, 60], true)], 'Set the inactivity timeout of the console', ['config'],
      ({ minutes }) => host().consoleTimeout(minutes), () => host().consoleTimeout(undefined)),
    asaSpec('show-processes-cpu-usage', ['show', 'processes', 'cpu-usage', rest('text', 'non-zero or sorted', [
      { keyword: 'non-zero', description: 'Only the processes that use the CPU' }, { keyword: 'sorted', description: 'Sort the processes by use' },
    ], true)], 'Display the CPU use of the processes', ASA_ENABLED_MODES, ({ text }) => host().processorUse(text)),
    asaSpec('show-counters', ['show', 'counters', rest('text', 'Counters to display', COUNTER_WORDS, true)], 'Display the protocol stack counters', ASA_ENABLED_MODES, ({ text }) => host().showCounters(text)),
    asaSpec('clear-counters', ['clear', 'counters', rest('text', 'Counters to clear', COUNTER_WORDS, true)], 'Clear the protocol stack counters', ASA_ENABLED_MODES, ({ text }) => host().clearCounters(text)),
    asaSpec('show-tech-support', ['show', 'tech-support', rest('text', 'file or no-config', [
      { keyword: 'file', description: 'Write the output to a file' }, { keyword: 'no-config', description: 'Exclude the running configuration' },
    ], true)], 'Display the information for technical support', ASA_ENABLED_MODES, ({ text }) => host().technicalSupport(text)),
    { ...asaSpec('help', ['help', word('command', 'Command to describe', true)], 'Interactive help for commands', ['exec', ...ASA_ENABLED_MODES], ({ command }) => host().helpOn(command)), minPrivilege: 1 },
    asaSpec('show-terminal', ['show', 'terminal'], 'Display the terminal settings', ASA_ENABLED_MODES, () => host().showTerminal()),
    asaSpec('show-perfmon', ['show', 'perfmon'], 'Display the performance information', ASA_ENABLED_MODES, () => host().showPerformance()),
    asaSpec('perfmon', ['perfmon', rest('text', 'interval, quiet, settings or verbose', [
      { keyword: 'interval', description: 'Seconds between two displays' }, { keyword: 'quiet', description: 'Do not display on the console' }, { keyword: 'settings', description: 'Display the settings' }, { keyword: 'verbose', description: 'Display on the console' },
    ])], 'Monitor the performance', ASA_ENABLED_MODES, ({ text }) => host().performance(text ?? '')),
  ];
}
