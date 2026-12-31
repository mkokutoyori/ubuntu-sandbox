import type { AsaUtilityHost } from '@/cli/vendors/asa/asaUtilityFamily';
import { MACAddress } from '@/network/core/types';
import { datedBoundMs } from '@/network/core/time/DeviceClock';
import type { CommandInteractionPlan } from '@/shell/interaction/CommandInteraction';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { confirmation } from '../files/AsaCopy';
import type { ResetWay } from '../utilities/AsaResets';
import { DEFAULT_HISTORY_DAYS, type LoginAttempt } from '../utilities/AsaLoginHistory';
import { DEFAULT_AGGREGATE_QUOTA, DEFAULT_ALIASES, DEFAULT_ARP_TIMEOUT_SEC, DEFAULT_MAXIMUM_SEGMENT, DEFAULT_QUOTA, type AliasMode, type QuotaKind } from '../utilities/AsaHousekeeping';
import type { PortTotals } from '../utilities/AsaPerformance';
import { DEFAULT_FRAGMENT_LIMITS, type FragmentLimits } from '../utilities/AsaFragments';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const LONGEST_REASON = 255;
const FRAGMENT_SETTINGS = ['size', 'chain', 'timeout'] as const;
const FRAGMENT_BOUNDS: Readonly<Record<typeof FRAGMENT_SETTINGS[number], readonly [number, number]>> = { size: [1, 30000], chain: [1, 8200], timeout: [1, 30] };

const whole = (least: number, most: number) => (word: string): number | undefined => (/^\d{1,10}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);
const counted = (count: number, unit: string): string => `${count} ${unit}${count === 1 ? '' : 's'}`;
const delayTyped = (word: string): number | undefined => {
  const typed = /^(?:(\d{1,2}):)?(\d{1,4})$/.exec(word);
  const minutes = typed === null ? 0 : Number(typed[1] ?? 0) * 60 + Number(typed[2]);
  return minutes < 1 || minutes > 1440 || (typed?.[1] !== undefined && Number(typed[2]) > 59) ? undefined : minutes;
};

interface ReloadRequest { readonly cancel: boolean; readonly atMs?: number; readonly saves: boolean; readonly unasked: boolean; readonly reason?: string }

export interface AsaUtilityPorts {
  save(): string;
  hasUnsavedChanges(): boolean;
  monitors(): boolean;
  aliasMode(): AliasMode | undefined;
  selectedPort(): string;
}

export class AsaUtilityCommands implements AsaUtilityHost {
  constructor(private readonly fw: AsaFirewall, private readonly ports: AsaUtilityPorts) {}

  private get kept() { return this.fw.runningState().housekeeping; }

  private reloadRequest(text: string | undefined): ReloadRequest {
    const words = WordCursor.of(text);
    const request: { cancel: boolean; atMs?: number; saves: boolean; unasked: boolean; reason?: string } = { cancel: false, saves: false, unasked: false };
    if (words.accept('cancel')) { words.finish(); return { ...request, cancel: true }; }
    while (!words.done()) {
      if (words.accept('in')) request.atMs = this.fw.getSystemClockMs() + words.require(delayTyped) * MINUTE_MS;
      else if (words.accept('at')) request.atMs = this.momentTyped(words);
      else if (words.accept('noconfirm')) request.unasked = true;
      else if (words.accept('save-config')) request.saves = true;
      else if (words.accept('max-hold-time')) words.require(delayTyped);
      else if (words.accept('reason')) request.reason = words.rest();
      else if (!words.accept('quick')) words.refuse();
    }
    if (request.reason !== undefined && (request.reason === '' || request.reason.length > LONGEST_REASON)) words.refuse();
    return request;
  }

  private momentTyped(words: WordCursor): number {
    const time = words.require((word) => (/^([01]?\d|2[0-3]):[0-5]\d$/.test(word) ? word : undefined));
    const clock = this.fw.deviceClock();
    const nowMs = this.fw.getSystemClockMs();
    const local = new Date(clock.localMs(nowMs));
    const [hours, minutes] = time.split(':').map(Number);
    const dated = /^(\d{1,2}|[A-Za-z]{3,9})$/.test(words.peek() ?? '') && !['noconfirm', 'quick', 'reason'].includes(words.peek()!);
    if (!dated) {
      const today = clock.utcMs(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hours, minutes));
      return today > nowMs ? today : today + DAY_MS;
    }
    const date = [words.take(), words.take()];
    const midnight = datedBoundMs([...date, String(local.getUTCFullYear()), '0:00']) ?? words.refuse();
    const moment = clock.utcMs(midnight + (hours * 60 + minutes) * MINUTE_MS);
    return moment > nowMs && moment - nowMs <= DAY_MS ? moment : words.refuse();
  }

  reload(text: string | undefined): string {
    const request = this.reloadRequest(text);
    if (request.cancel) return this.fw.cancelReload() ? '' : ASA_INVALID_INPUT;
    if (request.saves) this.ports.save();
    if (request.atMs === undefined) { this.fw.rebootNow(); return ''; }
    this.fw.scheduleReload(request.atMs);
    return this.showReload();
  }

  reloadDialogue(text: string): CommandInteractionPlan | null {
    let request: ReloadRequest;
    try { request = this.reloadRequest(text); } catch { return null; }
    if (request.cancel || request.unasked) return null;
    const asksToSave = !request.saves && this.ports.hasUnsavedChanges();
    return {
      steps: [
        ...(asksToSave ? [
          { kind: 'text' as const, prompt: 'System config has been modified. Save? [Y]es/[N]o: ', storeAs: 'save', allowEmpty: true },
          { kind: 'run' as const, run: async ({ output, values }: { output(line: string): void; values: Map<string, string> }) => { if (!/^n/i.test((values.get('save') ?? '').trim())) output(this.ports.save()); } },
        ] : []),
        ...confirmation(() => 'Proceed with reload? [confirm] ', 'confirmed'),
        { kind: 'run', run: async ({ output, exec }) => { const said = await exec(`reload ${text} noconfirm`.replace(/ +/g, ' ')); if (said !== '') output(said); } },
        { kind: 'label', name: 'over' },
      ],
    };
  }

  showReload(): string {
    const atMs = this.fw.scheduledReload();
    if (atMs === undefined) return 'No reload is scheduled.';
    const minutes = Math.ceil((atMs - this.fw.getSystemClockMs()) / MINUTE_MS);
    const [time, zone, weekday, month, day] = this.fw.deviceClock().weekdayStamp(atMs).split(' ');
    const left = [...(minutes >= 60 ? [counted(Math.floor(minutes / 60), 'hour')] : []), ...(minutes % 60 > 0 || minutes < 60 ? [counted(minutes % 60, 'minute')] : [])];
    return `Reload scheduled for ${time} ${zone} ${weekday} ${month} ${day} (in ${left.join(' and ')})`;
  }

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

  segment(minimum: boolean, bytes: string | undefined): string {
    if (minimum) this.kept.minimumSegment = Number(bytes ?? 0);
    else this.kept.maximumSegment = bytes === undefined ? DEFAULT_MAXIMUM_SEGMENT : Number(bytes);
    return '';
  }

  private fragmentPorts(nameif: string | undefined): readonly string[] {
    const named = this.fw.interfaceNames().filter((port) => this.fw.getZoneTable().zoneOf(port) !== undefined);
    return nameif === undefined ? named : named.filter((port) => this.fw.getZoneTable().zoneOf(port) === nameif);
  }

  fragment(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const change: Partial<Record<keyof FragmentLimits, number | string>> = {};
    if (words.accept('reassembly')) change.reassembly = words.require((word) => (word === 'full' || word === 'virtual' ? word : undefined));
    else {
      const setting = words.require((word) => FRAGMENT_SETTINGS.find((each) => each === word));
      const limit = whole(...FRAGMENT_BOUNDS[setting]);
      const typed = present || limit(words.peek() ?? '') !== undefined ? words.require(limit) : undefined;
      change[setting] = typed ?? DEFAULT_FRAGMENT_LIMITS[setting];
    }
    const nameif = words.done() ? undefined : words.take();
    words.finish();
    const ports = this.fragmentPorts(nameif);
    if (ports.length === 0) return ASA_INVALID_INPUT;
    for (const port of ports) {
      const held: Record<string, unknown> = { ...this.kept.fragments.get(port), ...change };
      for (const key of Object.keys(change)) if (!present || held[key] === DEFAULT_FRAGMENT_LIMITS[key as keyof FragmentLimits]) delete held[key];
      this.kept.fragments.set(port, held);
    }
    return '';
  }

  showFragments(nameif: string | undefined): string {
    const ports = this.fragmentPorts(nameif);
    if (nameif !== undefined && ports.length === 0) return ASA_INVALID_INPUT;
    return ports.flatMap((port) => {
      const { size, chain, timeout, reassembly } = this.fw.fragmentLimits(port);
      const { queued, assembled, drops } = this.fw.fragmentGate().statistics(port);
      return [
        `Interface: ${this.fw.getZoneTable().zoneOf(port)}`,
        `    Configuration: Size: ${size}, Chain: ${chain}, Timeout: ${timeout}, Reassembly: ${reassembly}`,
        `    Run-time stats: Queue: ${queued}, Full assembly: ${assembled}`,
        `    Drops: Size overflow: ${drops.size}, Timeout: ${drops.timeout},`,
        `           Chain overflow: ${drops.chain}, Fragment queue threshold exceeded: ${drops.threshold},`,
        '           Small fragments: 0, Invalid IP len: 0,', '           Reassembly overlap: 0, Fraghead alloc failed: 0,',
        '           SGT mismatch: 0, Block alloc failed: 0,', '           Invalid IPV6 header: 0',
      ];
    }).join('\n');
  }

  clearFragments(): string { this.fw.fragmentGate().clearStatistics(); return ''; }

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

  service(way: string, nameif: string | undefined, present: boolean): string {
    if (nameif !== undefined && this.fw.portNamed(nameif) === undefined) return ASA_INVALID_INPUT;
    this.kept.resets.set(way as ResetWay, present, nameif);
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

  testRegex(input: string, pattern: string): string {
    if (pattern.length > 100) return ASA_INVALID_INPUT;
    try {
      return `INFO: Regular expression match ${new RegExp(pattern).test(input) ? 'succeeded' : 'failed'}.`;
    } catch { return ASA_INVALID_INPUT; }
  }

  private trafficTotals(): ReadonlyMap<string, PortTotals> {
    return new Map(this.fw.getPorts().map((port) => [port.getName(), port.getCounters()]));
  }

  showTraffic(): string {
    const performance = this.fw.performance();
    const seconds = performance.secondsMeasured();
    const rows = (name: string, totals: PortTotals): string[] => {
      const way = (title: string, packets: number, bytes: number): string[] => [
        `\t${title} (in ${seconds.toFixed(3)} secs):`, `\t\t${packets} packets\t${bytes} bytes`, `\t\t${Math.floor(packets / seconds)} pkts/sec\t${Math.floor(bytes / seconds)} bytes/sec`,
      ];
      return [`${name}:`, ...way('received', totals.framesIn, totals.bytesIn), ...way('transmitted', totals.framesOut, totals.bytesOut)];
    };
    const measured = [...this.trafficTotals()].map(([name, totals]) => [name, performance.sinceBaseline(name, totals)] as const);
    const named = measured.flatMap(([name, totals]) => { const nameif = this.fw.getZoneTable().zoneOf(name); return nameif === undefined ? [] : [rows(nameif, totals)]; });
    return [...named, ...measured.map(([name, totals]) => rows(name, totals))].flat().join('\n');
  }

  clearTraffic(): string { this.fw.performance().restartTraffic(this.trafficTotals()); return ''; }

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
    const { aliases, maximumSegment, minimumSegment, arpTimeoutSec, fragments } = this.kept;
    return {
      aliases: aliases.map(({ mode, alias, original }) => `command-alias ${mode} ${alias} ${original}`),
      network: [
        ...[...fragments].flatMap(([port, limits]) => { const nameif = this.fw.getZoneTable().zoneOf(port); return nameif === undefined ? [] : Object.entries(limits).map(([key, value]) => `fragment ${key} ${value} ${nameif}`); }),
        ...(arpTimeoutSec === DEFAULT_ARP_TIMEOUT_SEC ? [] : [`arp timeout ${arpTimeoutSec}`]),
        ...(maximumSegment === DEFAULT_MAXIMUM_SEGMENT ? [] : [`sysopt connection tcpmss ${maximumSegment}`]),
        ...this.kept.resets.lines(),
        ...(minimumSegment === 0 ? [] : [`sysopt connection tcpmss minimum ${minimumSegment}`]),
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

