import { belongsToClass, DEBUGGING_LEVEL } from './AsaSyslogMessages';

export const DEFAULT_FLASH_ALLOCATION_KB = 1024;
export const DEFAULT_FLASH_RESERVE_KB = 3072;
export const LOG_DESTINATIONS = ['console', 'monitor', 'buffered', 'trap', 'history', 'asdm', 'mail'] as const;
export type LogDestination = typeof LOG_DESTINATIONS[number];

export const DEFAULT_FACILITY = 20;
export const DEFAULT_QUEUE = 512;
export const DEFAULT_BUFFER_BYTES = 4096;
export const DEFAULT_ASDM_ENTRIES = 100;
export const SYSLOG_PORTS: Readonly<Record<'tcp' | 'udp', number>> = Object.freeze({ tcp: 1470, udp: 514 });
const PROTOCOL_NUMBERS: Readonly<Record<'tcp' | 'udp', number>> = Object.freeze({ tcp: 6, udp: 17 });

export type LogFilter = { readonly level: number } | { readonly list: string };
export type TimestampFormat = 'legacy' | 'rfc5424';

export interface MessageRange { readonly from: number; readonly to: number }
export interface LevelCriterion { readonly level: number; readonly className?: string }
export interface MessageList { readonly levels: LevelCriterion[]; readonly messages: MessageRange[] }
export interface MessageOverride { enabled: boolean; onStandby: boolean; level?: number }
export interface MessageRateLimit { readonly count: number; readonly seconds: number; readonly target: { readonly message: string } | { readonly level: number } }

export type DeviceIdSource =
  | { readonly kind: 'hostname' } | { readonly kind: 'string'; readonly text: string } | { readonly kind: 'ipaddress'; readonly nameif: string };

export const MOST_RECIPIENTS = 5;
export const DEFAULT_RECIPIENT_LEVEL = 3;

export interface MailRecipient { readonly address: string; readonly level: number }
export interface LogFtpServer { readonly host: string; readonly path: string; readonly user: string; readonly password: string }
export interface SmtpServer { readonly nameif?: string; readonly host: string }

export interface AsaLogHost {
  readonly nameif: string;
  readonly address: string;
  readonly transport: 'tcp' | 'udp';
  readonly port: number;
  readonly emblem: boolean;
  readonly timestamp?: TimestampFormat;
  readonly secure: boolean;
}

export function hostWords({ nameif, address, transport, port, emblem, timestamp, secure }: AsaLogHost): string {
  const socket = transport === 'udp' && port === SYSLOG_PORTS.udp ? '' : ` ${PROTOCOL_NUMBERS[transport]}/${port}`;
  return `${nameif} ${address}${socket}${emblem ? ' format emblem' : ''}${timestamp === undefined ? '' : ` timestamp ${timestamp}`}${secure ? ' secure' : ''}`;
}

export class AsaLoggingSettings {
  timestamp?: TimestampFormat;
  standby = false;
  emblem = false;
  debugTrace = false;
  permitHostdown = false;
  hidesUsernames = true;
  facility = DEFAULT_FACILITY;
  queue = DEFAULT_QUEUE;
  bufferBytes = DEFAULT_BUFFER_BYTES;
  wrapsToFlash = false;
  wrapsToFtp = false;
  ftpServer?: LogFtpServer;
  fromAddress?: string;
  readonly recipients: MailRecipient[] = [];
  flashAllocationKb = DEFAULT_FLASH_ALLOCATION_KB;
  flashReserveKb = DEFAULT_FLASH_RESERVE_KB;
  asdmEntries = DEFAULT_ASDM_ENTRIES;
  deviceId?: DeviceIdSource;
  readonly destinations = new Map<LogDestination, LogFilter>();
  readonly classes = new Map<string, Map<LogDestination, number>>();
  readonly lists = new Map<string, MessageList>();
  readonly messages = new Map<string, MessageOverride>();
  readonly rateLimits: MessageRateLimit[] = [];
  readonly hosts: AsaLogHost[] = [];

  accepts(destination: LogDestination, id: string, level: number): boolean {
    const highest = this.classLevel(destination, id);
    if (highest !== undefined) return level <= highest;
    const filter = this.destinations.get(destination);
    if (filter === undefined) return false;
    return 'level' in filter ? level <= filter.level : this.listed(filter.list, id, level);
  }

  private classLevel(destination: LogDestination, id: string): number | undefined {
    for (const [name, levels] of this.classes) {
      const highest = levels.get(destination);
      if (highest !== undefined && belongsToClass(id, name)) return highest;
    }
    return undefined;
  }

  mailedTo(id: string, level: number): string[] {
    const filter = this.destinations.get('mail');
    const overridden = filter !== undefined && 'level' in filter && this.classLevel('mail', id) === undefined;
    if (!overridden && !this.accepts('mail', id, level)) return [];
    return this.recipients.filter((recipient) => level <= recipient.level).map(({ address }) => address);
  }

  private listed(name: string, id: string, level: number): boolean {
    const list = this.lists.get(name);
    if (list === undefined) return false;
    return list.levels.some((criterion) => level <= criterion.level && (criterion.className === undefined || belongsToClass(id, criterion.className)))
      || list.messages.some(({ from, to }) => Number(id) >= from && Number(id) <= to);
  }

  listInUse(name: string): boolean { return [...this.destinations.values()].some((filter) => 'list' in filter && filter.list === name); }

  overrideOf(id: string): MessageOverride {
    const known = this.messages.get(id);
    if (known !== undefined) return known;
    const fresh: MessageOverride = { enabled: true, onStandby: true };
    this.messages.set(id, fresh);
    return fresh;
  }

  settle(id: string): void {
    const override = this.messages.get(id);
    if (override !== undefined && override.enabled && override.onStandby && override.level === undefined) this.messages.delete(id);
  }

  lines(enabled: boolean, nameOf: (level: number) => string): string[] {
    const filter = (chosen: LogFilter): string => ('level' in chosen ? nameOf(chosen.level) : chosen.list);
    const flag = (on: boolean, words: string): string[] => (on ? [`logging ${words}`] : []);
    return [
      ...flag(enabled, 'enable'),
      ...flag(this.timestamp !== undefined, `timestamp${this.timestamp === 'rfc5424' ? ' rfc5424' : ''}`),
      ...flag(this.standby, 'standby'),
      ...flag(this.emblem, 'emblem'),
      ...[...this.lists].flatMap(([name, { levels, messages }]) => [
        ...levels.map(({ level, className }) => `logging list ${name} level ${nameOf(level)}${className === undefined ? '' : ` class ${className}`}`),
        ...messages.map(({ from, to }) => `logging list ${name} message ${from}${to === from ? '' : `-${to}`}`),
      ]),
      ...flag(this.bufferBytes !== DEFAULT_BUFFER_BYTES, `buffer-size ${this.bufferBytes}`),
      ...flag(this.wrapsToFlash, 'flash-bufferwrap'),
      ...flag(this.flashReserveKb !== DEFAULT_FLASH_RESERVE_KB, `flash-minimum-free ${this.flashReserveKb}`),
      ...flag(this.flashAllocationKb !== DEFAULT_FLASH_ALLOCATION_KB, `flash-maximum-allocation ${this.flashAllocationKb}`),
      ...flag(this.asdmEntries !== DEFAULT_ASDM_ENTRIES, `asdm-buffer-size ${this.asdmEntries}`),
      ...LOG_DESTINATIONS.flatMap((name) => { const chosen = this.destinations.get(name); return chosen === undefined ? [] : [`logging ${name} ${filter(chosen)}`]; }),
      ...flag(this.fromAddress !== undefined, `from-address ${this.fromAddress}`),
      ...this.recipients.map(({ address, level }) => `logging recipient-address ${address} level ${nameOf(level)}`),
      ...flag(this.facility !== DEFAULT_FACILITY, `facility ${this.facility}`),
      ...flag(this.queue !== DEFAULT_QUEUE, `queue ${this.queue}`),
      ...(this.deviceId === undefined ? [] : [`logging device-id ${deviceIdWords(this.deviceId)}`]),
      ...this.hosts.map((host) => `logging host ${hostWords(host)}`),
      ...flag(this.wrapsToFtp, 'ftp-bufferwrap'),
      ...(this.ftpServer === undefined ? [] : [`logging ftp-server ${this.ftpServer.host} ${this.ftpServer.path} ${this.ftpServer.user} ${this.ftpServer.password}`]),
      ...flag(this.debugTrace, 'debug-trace'),
      ...flag(this.permitHostdown, 'permit-hostdown'),
      ...(this.hidesUsernames ? [] : ['no logging hide username']),
      ...[...this.classes].map(([name, levels]) => `logging class ${name} ${[...levels].map(([destination, level]) => `${destination} ${nameOf(level)}`).join(' ')}`),
      ...[...this.messages].flatMap(([id, { enabled: on, onStandby, level }]) => [
        ...(on ? [] : [`no logging message ${id}`]),
        ...(onStandby ? [] : [`no logging message ${id} standby`]),
        ...(level === undefined ? [] : [`logging message ${id} level ${nameOf(level)}`]),
      ]),
      ...this.rateLimits.map(({ count, seconds, target }) => `logging rate-limit ${count} ${seconds} ${'message' in target ? `message ${target.message}` : `level ${target.level}`}`),
    ];
  }

  clear(): void { Object.assign(this, new AsaLoggingSettings()); }
}

export const everything: LogFilter = Object.freeze({ level: DEBUGGING_LEVEL });

function deviceIdWords(source: DeviceIdSource): string {
  if (source.kind === 'hostname') return 'hostname';
  return source.kind === 'string' ? `string ${source.text}` : `ipaddress ${source.nameif}`;
}
