import { LoggingConfig, LOGGING_SEVERITIES, type SavedLogBuffer, type SavedLogLine, type Severity } from '../../../../inspection/config/LoggingConfig';
import { AsaLoggingSettings, type AsaLogHost, type LogDestination, type MessageRateLimit, type TimestampFormat } from './AsaLoggingSettings';
import { belongsToClass, classOf, levelOf } from './AsaSyslogMessages';

export interface AsaLoggingHost {
  utcMs(): number;
  localMs(): number;
  zoneName(): string;
  trap(level: number, id: string, text: string): void;
  hostname(): string;
  addressOf(nameif: string): string | undefined;
  isStandby(): boolean;
  saveBuffer(): void;
  mail(recipients: readonly string[], line: string): void;
  send(host: AsaLogHost, severity: Severity, line: string): boolean;
}

export interface HostTraffic { sent: number; errors: number; dropped: number }

interface SavedAsaLog extends SavedLogBuffer {
  readonly counted?: ReadonlyArray<readonly [LogDestination, number]>;
  readonly traffic?: ReadonlyArray<readonly [string, HostTraffic]>;
  readonly asdm?: readonly string[];
}

const NUMBERED = /^[1-9]\d{5}$/;
const HIGHEST_FACILITY_CODE = 23;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dateParts(epochMs: number): { readonly month: string; readonly day: string; readonly year: number; readonly time: string } {
  const at = new Date(epochMs);
  return { month: MONTHS[at.getUTCMonth()], day: String(at.getUTCDate()).padStart(2, '0'), year: at.getUTCFullYear(), time: at.toISOString().slice(11, 19) };
}

export class AsaLogging extends LoggingConfig {
  readonly settings = new AsaLoggingSettings();
  private readonly lines: SavedLogLine[] = [];
  private readonly asdmLines: string[] = [];
  private readonly counters = new Map<LogDestination, number>();
  private readonly traffic = new Map<string, HostTraffic>();
  private readonly windows = new Map<string, { since: number; count: number }>();
  private sequence = 0;
  private machine?: AsaLoggingHost;

  constructor() {
    super();
    this.enabled = false;
  }

  attachTo(machine: AsaLoggingHost): void { this.machine = machine; }

  override get hosts(): string[] { return this.settings.hosts.map(({ address }) => address); }

  override append(severity: Severity, _tag: string, text: string, _republish: boolean, id: string): void {
    if (this.savedLinesToCome || !this.enabled || this.machine === undefined || !NUMBERED.test(id)) return;
    const override = this.settings.messages.get(id);
    if (override?.enabled === false || !this.generatedByThisUnit(id, override?.onStandby !== false)) return;
    const level = override?.level ?? levelOf(severity);
    if (!this.withinRate(id, level)) return;
    this.distribute(id, level, text, severity);
  }

  private generatedByThisUnit(id: string, onStandby: boolean): boolean {
    if (this.machine?.isStandby() !== true) return true;
    return onStandby && (this.settings.standby || belongsToClass(id, 'ha'));
  }

  private distribute(id: string, level: number, text: string, severity: Severity): void {
    const local = this.settings.emblem ? this.emblemLine(id, level, text, this.settings.timestamp) : this.plainLine(id, level, text, this.settings.timestamp);
    const reaches = (destination: LogDestination): boolean => {
      if (!this.settings.accepts(destination, id, level)) return false;
      this.counters.set(destination, this.messagesLogged(destination) + 1);
      return true;
    };
    if (reaches('console')) this.fanConsole(local);
    if (reaches('monitor')) this.fanMonitor(local);
    if (reaches('buffered')) this.keep({ ts: this.machine!.utcMs(), severity, tag: 'asa', text, mnemonic: id, rendu: local });
    if (reaches('asdm')) this.keepForAsdm(local);
    if (reaches('history')) this.machine!.trap(level, id, text);
    const recipients = this.settings.mailedTo(id, level);
    if (!reaches('mail') && recipients.length > 0) this.counters.set('mail', this.messagesLogged('mail') + 1);
    this.machine!.mail(recipients, local);
    if (this.settings.hosts.length > 0 && reaches('trap')) for (const host of this.settings.hosts) this.transmit(host, id, level, text);
  }

  private transmit(host: AsaLogHost, id: string, level: number, text: string): void {
    const priority = `<${this.settings.facility * 8 + level}>`;
    const stamp = host.timestamp ?? this.settings.timestamp;
    const line = `${priority}${host.emblem ? this.emblemLine(id, level, text, stamp) : this.plainLine(id, level, text, stamp)}`;
    const traffic = this.trafficOf(host.address);
    if (this.machine!.send(host, LOGGING_SEVERITIES[level], line)) traffic.sent++;
    else traffic.dropped++;
  }

  private plainLine(id: string, level: number, text: string, stamp: TimestampFormat | undefined): string {
    const device = this.deviceName();
    const when = this.stamped(stamp);
    const separator = stamp === 'rfc5424' ? ': ' : ' : ';
    const head = device === undefined ? when === '' ? '' : `${when}: ` : `${when === '' ? '' : `${when} `}${device}${separator}`;
    return `${head}%ASA-${level}-${id}: ${text}`;
  }

  private emblemLine(id: string, level: number, text: string, stamp: TimestampFormat | undefined): string {
    const { month, day, time } = dateParts(this.machine!.localMs());
    const when = stamp === undefined ? '' : `${stamp === 'rfc5424' ? this.stamped(stamp) : `${month} ${day} ${time} ${this.machine!.zoneName()}`}: `;
    const family = classOf(id);
    return `:${when}%ASA-${family === undefined ? '' : `${family}-`}${level}-${id}: ${text}`;
  }

  private stamped(format: TimestampFormat | undefined): string {
    if (format === undefined) return '';
    if (format === 'rfc5424') return `${new Date(this.machine!.utcMs()).toISOString().slice(0, 19)}Z`;
    const { month, day, year, time } = dateParts(this.machine!.localMs());
    return `${month} ${day} ${year} ${time}`;
  }

  deviceName(): string | undefined {
    const source = this.settings.deviceId;
    if (source === undefined) return undefined;
    if (source.kind === 'hostname') return this.machine?.hostname();
    return source.kind === 'string' ? source.text : this.machine?.addressOf(source.nameif);
  }

  private withinRate(id: string, level: number): boolean {
    const mine = (limit: MessageRateLimit): boolean => ('message' in limit.target ? limit.target.message === id : limit.target.level === level);
    const limit = this.settings.rateLimits.find((each) => 'message' in each.target && mine(each)) ?? this.settings.rateLimits.find(mine);
    if (limit === undefined || limit.seconds === 0) return true;
    const now = this.machine!.utcMs();
    const window = this.windows.get(id);
    if (window === undefined || now - window.since >= limit.seconds * 1000) {
      this.windows.set(id, { since: now, count: 1 });
      return limit.count > 0;
    }
    window.count++;
    return window.count <= limit.count;
  }

  private keep(line: SavedLogLine): void {
    this.sequence++;
    const full = (this.settings.wrapsToFlash || this.settings.wrapsToFtp) && this.size() + line.rendu.length + 1 > this.settings.bufferBytes;
    if (full && this.sequence - this.lines.length > this.savedThrough) this.machine?.saveBuffer();
    this.lines.push(line);
    this.fitBuffer();
  }

  private savedThrough = 0;

  markSaved(): void { this.savedThrough = this.sequence; }

  private size(): number { return this.lines.reduce((total, { rendu }) => total + rendu.length + 1, 0); }

  fitBuffer(): void {
    let size = this.size();
    while (size > this.settings.bufferBytes && this.lines.length > 0) size -= this.lines.shift()!.rendu.length + 1;
  }

  private keepForAsdm(line: string): void {
    this.asdmLines.push(line);
    this.fitAsdm();
  }

  fitAsdm(): void { this.asdmLines.splice(0, Math.max(0, this.asdmLines.length - this.settings.asdmEntries)); }

  bufferedLines(): readonly string[] { return this.lines.map(({ rendu }) => rendu); }

  asdmBuffer(): readonly string[] { return this.asdmLines; }

  messagesLogged(destination: LogDestination): number { return this.counters.get(destination) ?? 0; }

  clearCounters(destinations: readonly LogDestination[]): void { for (const destination of destinations) this.counters.delete(destination); }

  trafficOf(address: string): HostTraffic {
    const known = this.traffic.get(address);
    if (known !== undefined) return known;
    const fresh: HostTraffic = { sent: 0, errors: 0, dropped: 0 };
    this.traffic.set(address, fresh);
    return fresh;
  }

  forgetHost(address: string): void { this.traffic.delete(address); }

  override clearBuffer(): void { this.lines.length = 0; }

  clearAsdm(): void { this.asdmLines.length = 0; }

  override savedBuffer(): SavedAsaLog | undefined {
    if (this.lines.length === 0 && this.counters.size === 0) return undefined;
    return {
      lines: this.lines.map((line) => ({ ...line })), sequence: this.sequence,
      counted: [...this.counters], traffic: [...this.traffic].map(([address, sent]) => [address, { ...sent }] as const), asdm: [...this.asdmLines],
    };
  }

  override restoreBuffer(saved: SavedAsaLog): void {
    this.lines.unshift(...saved.lines);
    this.sequence += saved.sequence;
    this.counters.set('buffered', this.messagesLogged('buffered') + saved.lines.length);
    if (this.savedLinesToCome) this.goOnFrom(saved);
    this.fitBuffer();
  }

  private goOnFrom({ counted = [], traffic = [], asdm = [] }: SavedAsaLog): void {
    for (const [destination, count] of counted) this.counters.set(destination, count);
    for (const [address, sent] of traffic) this.traffic.set(address, { ...sent });
    this.asdmLines.unshift(...asdm);
    this.fitAsdm();
  }

  override asRunningConfigLines(): string[] { return this.settings.lines(this.enabled, (level) => LOGGING_SEVERITIES[level]); }

  override reset(): void {
    super.reset();
    this.enabled = false;
    this.settings?.clear();
  }
}

export const SYSLOG_FACILITIES = Object.freeze({ lowest: 16, highest: HIGHEST_FACILITY_CODE });
