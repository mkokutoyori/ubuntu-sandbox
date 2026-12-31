import type { CommandSpec } from '../../CommandTable';
import { asaSpec, choice, number, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaUtilityHost {
  reload(text: string | undefined): string;
  showReload(): string;
  alias(mode: string, alias: string, original: string, present: boolean): string;
  arpTimeout(seconds: string | undefined): string;
  segment(minimum: boolean, bytes: string | undefined): string;
  fragment(text: string, present: boolean): string;
  showFragments(nameif: string | undefined): string;
  clearFragments(): string;
  macAddress(typed: string | undefined): string;
  service(way: string, nameif: string | undefined, present: boolean): string;
  loginHistory(days: string | undefined, present: boolean): string;
  showLoginHistory(user: string | undefined): string;
  quota(kind: string | undefined, most: string, present: boolean): string;
  showQuota(kind: string | undefined, user: string | undefined): string;
  showTerminal(): string;
  testRegex(input: string, pattern: string): string;
  showTraffic(): string;
  clearTraffic(): string;
  showPerformance(): string;
  performance(text: string): string;
}

const kept = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false }) as CommandSpec;
const RESETS = [['resetinbound', 'Send TCP resets for denied inbound connections'], ['resetoutbound', 'Send TCP resets for denied outbound connections']] as const;
const ALIAS_MODES = [['exec', 'User and privileged EXEC modes'], ['configure', 'Global configuration mode'], ['interface', 'Interface configuration mode']] as const;

export function asaUtilityFamily(host: () => AsaUtilityHost): CommandSpec[] {
  return [
    asaSpec('reload', ['reload', rest('text', 'at, cancel, in, max-hold-time, noconfirm, quick, reason, save-config', [
      { keyword: 'at', description: 'Reload at a specific time/date' }, { keyword: 'cancel', description: 'Cancel pending reload' }, { keyword: 'in', description: 'Reload after a time interval' },
      { keyword: 'max-hold-time', description: 'Maximum hold time' }, { keyword: 'noconfirm', description: 'Do not ask for confirmation' }, { keyword: 'quick', description: 'Quick reload, without notifying the subsystems' },
      { keyword: 'reason', description: 'Reason for the reload' }, { keyword: 'save-config', description: 'Save the configuration before the reload' },
    ], true)], 'Halt and reload system', ASA_ENABLED_MODES, ({ text }) => host().reload(text)),
    asaSpec('show-reload', ['show', 'reload'], 'Display the scheduled reload', ASA_ENABLED_MODES, () => host().showReload()),
    kept(asaSpec('command-alias', ['command-alias', choice(ALIAS_MODES, 'mode'), word('alias', 'New name of the command'), rest('original', 'Existing command, with its keywords')], 'Create an alias for a command', ['config'],
      ({ mode, alias, original }) => host().alias(mode ?? '', alias ?? '', original ?? '', true), ({ mode, alias, original }) => host().alias(mode ?? '', alias ?? '', original ?? '', false))),
    asaSpec('arp-timeout', ['arp', 'timeout', number('seconds', 'Seconds between ARP table rebuilds', [60, 4294967])], 'Configure the ARP timeout', ['config'], ({ seconds }) => host().arpTimeout(seconds), () => host().arpTimeout(undefined)),
    asaSpec('sysopt-tcpmss', ['sysopt', 'connection', 'tcpmss', number('bytes', 'Maximum TCP segment size, 0 for no limit', [0, 65535])], 'Limit the TCP segment size', ['config'],
      ({ bytes }) => (Number(bytes) > 0 && Number(bytes) < 48 ? 'ERROR: % Invalid input detected at \'^\' marker.' : host().segment(false, bytes)), () => host().segment(false, undefined)),
    asaSpec('sysopt-tcpmss-minimum', ['sysopt', 'connection', 'tcpmss', 'minimum', number('bytes', 'Smallest maximum segment size', [48, 65535])], 'Smallest maximum TCP segment size', ['config'], ({ bytes }) => host().segment(true, bytes), () => host().segment(true, undefined)),
    kept(asaSpec('fragment', ['fragment', rest('text', 'Limit, value and interface', [
      { keyword: 'chain', description: 'Maximum number of fragments of a packet' }, { keyword: 'reassembly', description: 'Full or virtual reassembly' }, { keyword: 'size', description: 'Maximum number of fragments waiting' }, { keyword: 'timeout', description: 'Seconds to wait for a whole packet' },
    ])], 'Configure the IP fragment database', ['config'], ({ text }) => host().fragment(text ?? '', true), ({ text }) => host().fragment(text ?? '', false))),
    asaSpec('show-fragment', ['show', 'fragment', word('nameif', 'Name of the interface', true)], 'Display the IP fragment database', ASA_ENABLED_MODES, ({ nameif }) => host().showFragments(nameif)),
    asaSpec('clear-fragment', ['clear', 'fragment', { ...choice([['statistics', 'Clear the statistics']], 'what') }], 'Clear the IP fragment statistics', ASA_ENABLED_MODES, () => host().clearFragments()),
    asaSpec('mac-address', ['mac-address', word('address', 'MAC address, H.H.H')], 'Assign a MAC address to the interface', ['config-if', 'config-subif'], ({ address }) => host().macAddress(address), () => host().macAddress(undefined)),
    ...RESETS.flatMap(([way, description]) => [
      asaSpec(`service-${way}`, ['service', way], description, ['config'], () => host().service(way, undefined, true), () => host().service(way, undefined, false)),
      kept(asaSpec(`service-${way}-interface`, ['service', way, 'interface', word('nameif', 'Name of the interface')], description, ['config'], ({ nameif }) => host().service(way, nameif, true), ({ nameif }) => host().service(way, nameif, false))),
    ]),
    asaSpec('aaa-login-history', ['aaa', 'authentication', 'login-history', 'duration', number('days', 'Days of login history', [1, 365])], 'Set the duration of the login history', ['config'], ({ days }) => host().loginHistory(days, true), () => host().loginHistory(undefined, false)),
    asaSpec('aaa-login-history-default', ['aaa', 'authentication', 'login-history'], 'Keep the login history', ['config'], () => host().loginHistory(undefined, true), () => host().loginHistory(undefined, false)),
    asaSpec('show-login-history', ['show', 'aaa', 'login-history', word('user', 'Name of the user', true)], 'Display the login history', ASA_ENABLED_MODES, ({ user }) => host().showLoginHistory(user)),
    kept(asaSpec('quota', ['quota', 'management-session', number('most', 'Maximum number of sessions', [1, 15])], 'Limit the administrative sessions', ['config'], ({ most }) => host().quota(undefined, most ?? '', true), ({ most }) => host().quota(undefined, most ?? '', false))),
    ...(['ssh', 'telnet', 'user'] as const).map((kind) => kept(asaSpec(`quota-${kind}`, ['quota', 'management-session', kind, number('most', 'Maximum number of sessions', [1, 5])], `Limit the sessions ${kind === 'user' ? 'of a user' : `in ${kind}`}`, ['config'],
      ({ most }) => host().quota(kind, most ?? '', true), ({ most }) => host().quota(kind, most ?? '', false)))),
    asaSpec('show-quota', ['show', 'quota', 'management-session', { ...choice([['ssh', 'SSH sessions'], ['telnet', 'Telnet sessions']], 'kind'), optional: true }], 'Display the administrative sessions', ASA_ENABLED_MODES, ({ kind }) => host().showQuota(kind, undefined)),
    asaSpec('show-quota-user', ['show', 'quota', 'management-session', 'username', word('user', 'Name of the user')], 'Display the sessions of a user', ASA_ENABLED_MODES, ({ user }) => host().showQuota('username', user)),
    asaSpec('show-terminal', ['show', 'terminal'], 'Display the terminal settings', ASA_ENABLED_MODES, () => host().showTerminal()),
    asaSpec('test-regex', ['test', 'regex', word('input', 'Text to match'), word('pattern', 'Regular expression')], 'Test a regular expression', ASA_ENABLED_MODES, ({ input, pattern }) => host().testRegex(input ?? '', pattern ?? '')),
    asaSpec('show-traffic', ['show', 'traffic'], 'Display the interface traffic', ASA_ENABLED_MODES, () => host().showTraffic()),
    asaSpec('clear-traffic', ['clear', 'traffic'], 'Reset the interface traffic counters', ASA_ENABLED_MODES, () => host().clearTraffic()),
    asaSpec('show-perfmon', ['show', 'perfmon'], 'Display the performance information', ASA_ENABLED_MODES, () => host().showPerformance()),
    asaSpec('perfmon', ['perfmon', rest('text', 'interval, quiet, settings or verbose', [
      { keyword: 'interval', description: 'Seconds between two displays' }, { keyword: 'quiet', description: 'Do not display on the console' }, { keyword: 'settings', description: 'Display the settings' }, { keyword: 'verbose', description: 'Display on the console' },
    ])], 'Monitor the performance', ASA_ENABLED_MODES, ({ text }) => host().performance(text ?? '')),
  ];
}
