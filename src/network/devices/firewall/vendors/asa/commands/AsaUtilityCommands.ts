import type { AsaUtilityHost } from '@/cli/vendors/asa/asaUtilityFamily';
import { MACAddress } from '@/network/core/types';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import type { CommandSpec } from '@/cli/CommandTable';
import type { StackCounter } from '../utilities/AsaStackCounters';
import { commandHelp } from '../utilities/AsaCommandHelp';
import { ABSENT, flashFailure } from '../files/AsaCopy';
import { DEFAULT_HISTORY_DAYS, type LoginAttempt } from '../utilities/AsaLoginHistory';
import { DEFAULT_AGGREGATE_QUOTA, DEFAULT_ALIASES, DEFAULT_ARP_TIMEOUT_SEC, DEFAULT_QUOTA, type AliasMode, type QuotaKind } from '../utilities/AsaHousekeeping';

const DATA_PATH = 'DATAPATH-0-2332';
const SINGLE_CONTEXT = 'single_vf';
const CONFIGURATION_VIEW = 'show running-config';
const SUPPORT_VIEWS: readonly string[] = [
  'show version', 'show clock', 'show memory', 'show conn count', 'show xlate count', 'show cpu usage', 'show interface', 'show failover', 'show traffic', 'show perfmon', 'show counters',
  'show aaa-server', 'show fragment', 'show ipv6 interface', 'show route', 'show arp', CONFIGURATION_VIEW,
];

const whole = (least: number, most: number) => (word: string): number | undefined => (/^\d{1,10}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);
export interface AsaUtilityPorts {
  monitors(): boolean;
  selectedPort(): string;
  show(line: string): string;
  commandSpecs(command: string): { readonly command: string; readonly specs: readonly CommandSpec[] } | undefined;
  availableCommands(): string;
}

export class AsaUtilityCommands implements AsaUtilityHost {
  constructor(private readonly fw: AsaFirewall, private readonly ports: AsaUtilityPorts) {}

  private get kept() { return this.fw.runningState().housekeeping; }

  alias(mode: string, alias: string, original: string, present: boolean): string {
    const { aliases } = this.kept;
    const at = aliases.findIndex((each) => each.mode === mode && each.alias === alias.toLowerCase());
    if (!present) {
      if (at < 0 || aliases[at].original !== original) return ASA_INVALID_INPUT;
      aliases.splice(at, 1);
      return '';
    }
    if (DEFAULT_ALIASES.some((each) => each.mode === mode && each.alias === alias.toLowerCase())) return ASA_INVALID_INPUT;
    const kept = { mode: mode as AliasMode, alias: alias.toLowerCase(), original };
    if (at >= 0) aliases[at] = kept; else aliases.push(kept);
    return '';
  }

  arpTimeout(seconds: string | undefined): string {
    this.kept.arpTimeoutSec = seconds === undefined ? DEFAULT_ARP_TIMEOUT_SEC : Number(seconds);
    this.fw.applyArpTimeout();
    return '';
  }

  macAddress(typed: string | undefined): string {
    const port = this.ports.selectedPort();
    if (typed === undefined) return this.kept.macAddresses.delete(port) ? (this.fw.applyMacAddress(port), '') : ASA_INVALID_INPUT;
    const digits = /^([0-9a-f]{1,4})\.([0-9a-f]{1,4})\.([0-9a-f]{1,4})$/i.exec(typed);
    if (digits === null) return ASA_INVALID_INPUT;
    const mac = new MACAddress(digits.slice(1).map((part) => part.padStart(4, '0')).join('').match(/../g)!.join(':'));
    const [first] = mac.getOctets();
    if ((first & 1) === 1 || mac.toString() === '00:00:00:00:00:00') return ASA_INVALID_INPUT;
    this.kept.macAddresses.set(port, mac.toCiscoString());
    this.fw.applyMacAddress(port);
    return '';
  }

  loginHistory(days: string | undefined, present: boolean): string {
    this.kept.loginHistoryDays = present ? Number(days ?? DEFAULT_HISTORY_DAYS) : null;
    return '';
  }

  showLoginHistory(user: string | undefined): string {
    const history = this.fw.loginHistory();
    const clock = this.fw.deviceClock();
    const row = (title: string, value: string | number): string => `${title.padEnd(64)}${value}`;
    const seen = (attempt: LoginAttempt | undefined): string => (attempt === undefined ? 'None' : `${clock.stamp(attempt.atMs)} from ${attempt.from}`);
    return history.users().filter((each) => user === undefined || each === user).map((each) => {
      const { logins, lastSuccess, failuresSince, lastFailure, privilege, changed } = history.summary(each);
      return [
        row('Login history for user:', each), row(`Logins in last ${String(this.kept.loginHistoryDays).padStart(3)} days:`, logins), row('Last successful login:', seen(lastSuccess)),
        row('Failures since last login:', failuresSince), row('Last failed login:', seen(lastFailure)), ...(privilege === undefined ? [] : [row('Privilege level:', privilege)]),
        ...(changed === undefined ? [] : [row(`Privilege level changed from ${changed.from} to ${changed.to} at:`, clock.stamp(changed.atMs))]),
      ].join('\n');
    }).join('\n\n');
  }

  quota(kind: string | undefined, most: string, present: boolean): string {
    const named = (kind ?? 'aggregate') as QuotaKind;
    if (Number(most) > (named === 'aggregate' ? DEFAULT_AGGREGATE_QUOTA : DEFAULT_QUOTA)) return ASA_INVALID_INPUT;
    if (!present) return this.kept.quotas.delete(named) ? '' : ASA_INVALID_INPUT;
    this.kept.quotas.set(named, Number(most));
    return '';
  }

  showQuota(kind: string | undefined, user: string | undefined): string {
    const sessions = (['ssh', 'telnet'] as const).filter((each) => kind === undefined || kind === 'username' || each === kind).flatMap((each) => this.fw.administrativeSessions(each)).filter((each) => user === undefined || each.username === user);
    const counts = new Map<string, number>();
    for (const { transport, username } of sessions) { const key = `${transport.toUpperCase()} ${username}`; counts.set(key, (counts.get(key) ?? 0) + 1); }
    const row = (count: string, type: string, name: string): string => `${count.padEnd(24)}${type.padEnd(37)}${name}`.trimEnd();
    return [row('#Sessions', 'ConnectionType', 'Username'), ...[...counts].map(([key, count]) => { const [type, name = ''] = key.split(' '); return row(String(count), type, name); })].join('\n');
  }

  showTerminal(): string { return `Width = ${this.fw.runningState().terminalWidth}, ${this.ports.monitors() ? 'monitor' : 'no monitor'}\nterminal interactive`; }

  consoleTimeout(minutes: string | undefined): string { this.kept.consoleTimeoutMinutes = Number(minutes ?? 0); return ''; }

  processorUse(text: string | undefined): string {
    const words = WordCursor.of(text);
    while (words.accept('sorted') || words.accept('non-zero')) continue;
    words.finish();
    const use = `${this.fw.getSystemLoad().cpuUsagePercent().toFixed(1)}%`;
    const row = (...[pc, thread, five, one, last, name]: string[]): string => `${pc.padEnd(21)}${thread.padEnd(21)}${five.padStart(6)}${one.padStart(9)}${last.padStart(9)}     ${name}`;
    const idle = use === '0.0%' && /non-zero/.test(text ?? '');
    return [row('PC', 'Thread', '5Sec', '1Min', '5Min', 'Process'), ...(idle ? [] : [row('-', '-', use, use, use, DATA_PATH)])].join('\n');
  }

  private countersIn(text: string | undefined): { readonly chosen: readonly StackCounter[]; readonly context: string } {
    const words = WordCursor.of(text);
    let context = 'Summary';
    let threshold = 1;
    let protocol: string | undefined;
    let counter: string | undefined;
    while (!words.done()) {
      if (words.accept('all')) context = SINGLE_CONTEXT;
      else if (words.accept('context')) { words.expect(SINGLE_CONTEXT); context = SINGLE_CONTEXT; }
      else if (words.accept('threshold') || words.accept('top')) threshold = words.require(whole(1, 4294967295));
      else if (words.accept('protocol')) [protocol, counter] = words.take().toUpperCase().split(':');
      else if (!words.accept('summary')) words.expect('detail');
    }
    const chosen = this.fw.protocolCounters().read().filter((each) => each.value >= threshold && (protocol === undefined || each.protocol === protocol) && (counter === undefined || each.name === counter));
    return { chosen, context };
  }

  showCounters(text: string | undefined): string {
    const { chosen, context } = this.countersIn(text);
    const row = (protocol: string, name: string, value: string, seenBy: string): string => `${protocol.padEnd(13)}${name}${value.padStart(33 - name.length)}      ${seenBy}`;
    return [row('Protocol', 'Counter', 'Value', 'Context'), ...chosen.map(({ protocol, name, value }) => row(protocol, name, String(value), context))].join('\n');
  }

  clearCounters(text: string | undefined): string { this.fw.protocolCounters().clear(this.countersIn(text).chosen); return ''; }

  technicalSupport(text: string | undefined): string {
    const words = WordCursor.of(text);
    let file: string | undefined;
    let views = SUPPORT_VIEWS;
    while (!words.done()) {
      if (words.accept('no-config')) views = SUPPORT_VIEWS.filter((view) => view !== CONFIGURATION_VIEW);
      else { words.expect('file'); file = words.take(); }
    }
    const report = views.map((view) => `------------------ ${view} ------------------\n\n${this.ports.show(view)}\n`).join('\n');
    if (file === undefined) return report;
    const path = this.fw.flash().resolve(file, '');
    if (path === undefined || path === '') return ASA_INVALID_INPUT;
    return this.fw.storeFile(path, report) ? '' : flashFailure('opening', path, ABSENT);
  }

  helpOn(typed: string | undefined): string {
    if (typed === undefined) return this.ports.availableCommands();
    const found = this.ports.commandSpecs(typed);
    return found === undefined ? ASA_INVALID_INPUT : commandHelp(found.command, found.specs);
  }

  showPerformance(): string { return this.fw.performance().lines().join('\n'); }

  performance(text: string): string {
    const performance = this.fw.performance();
    const words = WordCursor.of(text);
    if (words.accept('interval')) { performance.intervalSec = words.require(whole(1, 4294967295)); words.finish(); this.fw.watchPerformance(); return ''; }
    const what = words.require((word) => (['verbose', 'quiet', 'settings'] as const).find((each) => each === word));
    words.finish();
    if (what === 'settings') return `interval: ${performance.intervalSec} (seconds)\n${performance.verbose ? 'verbose' : 'quiet'}`;
    performance.verbose = what === 'verbose';
    this.fw.watchPerformance();
    return '';
  }

  lines(): { readonly aliases: readonly string[]; readonly network: readonly string[] } {
    const { aliases, arpTimeoutSec } = this.kept;
    return {
      aliases: aliases.map(({ mode, alias, original }) => `command-alias ${mode} ${alias} ${original}`),
      network: [
        ...(arpTimeoutSec === DEFAULT_ARP_TIMEOUT_SEC ? [] : [`arp timeout ${arpTimeoutSec}`]),
      ],
    };
  }

  administrationLines(): readonly string[] {
    const { loginHistoryDays, quotas, consoleTimeoutMinutes } = this.kept;
    return [
      ...(consoleTimeoutMinutes === 0 ? [] : [`console timeout ${consoleTimeoutMinutes}`]),
      ...(loginHistoryDays === DEFAULT_HISTORY_DAYS ? [] : [loginHistoryDays === null ? 'no aaa authentication login-history' : `aaa authentication login-history duration ${loginHistoryDays}`]),
      ...[...quotas].map(([kind, most]) => `quota management-session ${kind === 'aggregate' ? '' : `${kind} `}${most}`),
    ];
  }

  interfaceLines(port: string): readonly string[] {
    const mac = this.kept.macAddresses.get(port);
    return mac === undefined ? [] : [` mac-address ${mac}`];
  }
}

