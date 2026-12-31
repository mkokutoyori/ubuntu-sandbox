import type { AsaUtilityHost } from '@/cli/vendors/asa/asaUtilityFamily';
import { MACAddress } from '@/network/core/types';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { DEFAULT_HISTORY_DAYS, type LoginAttempt } from '../utilities/AsaLoginHistory';
import { DEFAULT_AGGREGATE_QUOTA, DEFAULT_ALIASES, DEFAULT_ARP_TIMEOUT_SEC, DEFAULT_QUOTA, type AliasMode, type QuotaKind } from '../utilities/AsaHousekeeping';

const whole = (least: number, most: number) => (word: string): number | undefined => (/^\d{1,10}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);
export interface AsaUtilityPorts {
  monitors(): boolean;
  selectedPort(): string;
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
    const { loginHistoryDays, quotas } = this.kept;
    return [
      ...(loginHistoryDays === DEFAULT_HISTORY_DAYS ? [] : [loginHistoryDays === null ? 'no aaa authentication login-history' : `aaa authentication login-history duration ${loginHistoryDays}`]),
      ...[...quotas].map(([kind, most]) => `quota management-session ${kind === 'aggregate' ? '' : `${kind} `}${most}`),
    ];
  }

  interfaceLines(port: string): readonly string[] {
    const mac = this.kept.macAddresses.get(port);
    return mac === undefined ? [] : [` mac-address ${mac}`];
  }
}

