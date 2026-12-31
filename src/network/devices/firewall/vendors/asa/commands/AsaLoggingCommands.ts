import type { AsaLoggingHostCommands } from '@/cli/vendors/asa/asaLoggingFamily';
import { isValidIPv4, isValidIPv6 } from '@/network/core/ip';
import { IPv6Address } from '@/network/core/types';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { SYSLOG_FACILITIES } from '../logging/AsaLogging';
import {
  DEFAULT_ASDM_ENTRIES, DEFAULT_BUFFER_BYTES, DEFAULT_FACILITY, DEFAULT_FLASH_ALLOCATION_KB, DEFAULT_FLASH_RESERVE_KB, DEFAULT_QUEUE, DEFAULT_RECIPIENT_LEVEL, everything, LOG_DESTINATIONS, MOST_RECIPIENTS, SYSLOG_PORTS,
  type AsaLogHost, type DeviceIdSource, type LogDestination, type LogFilter, type LogFtpServer, type MessageList, type MessageOverride, type MessageRange, type MessageRateLimit, type SmtpServer, type TimestampFormat,
} from '../logging/AsaLoggingSettings';
import { AsaLoggingViews } from '../logging/AsaLoggingViews';
import { levelTyped, NETFLOW_REDUNDANT, SYSLOG_CLASSES } from '../logging/AsaSyslogMessages';

type Commit = () => void;
type Setting = (words: WordCursor, present: boolean) => Commit;

const BUFFER_SIZE = [4096, 1048576] as const;
const FLASH_KB = [4, 2147483647] as const;
const ASDM_SIZE = [100, 512] as const;
const LONGEST_COUNT = 2147483647;
const DEVICE_NAME = /^[^\s&'"<>?]{1,32}$/;
const MAIL_ADDRESS = /^[^\s@]+@[^\s@]+$/;
const FTP_PASSWORD = /^(?!\d$)\S{1,64}$/;
const MOST_SMTP_SERVERS = 2;
const COUNTERS: Readonly<Record<string, readonly LogDestination[]>> = Object.freeze({
  all: LOG_DESTINATIONS, console: ['console'], monitor: ['monitor'], buffer: ['buffered'], trap: ['trap'], asdm: ['asdm'], mail: ['mail'],
});

const integer = (least: number, most: number) => (word: string): number | undefined => (
  /^\d{1,10}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);
const messageId = (word: string): string | undefined => (/^[1-9]\d{5}$/.test(word) ? word : undefined);
const mailAddress = (word: string): string | undefined => (MAIL_ADDRESS.test(word) ? word : undefined);
const collector = (word: string): string | undefined => (isValidIPv4(word) ? word : isValidIPv6(word) ? new IPv6Address(word).toString() : undefined);
const oneOf = <const T extends string>(values: readonly T[]) => (word: string): T | undefined => values.find((value) => value === word);

function socketTyped(word: string): Pick<AsaLogHost, 'transport' | 'port'> | undefined {
  const typed = /^(tcp|udp|6|17)(?:\/(\d{1,5}))?$/i.exec(word);
  if (typed === null) return undefined;
  const transport = typed[1] === '6' || typed[1].toLowerCase() === 'tcp' ? 'tcp' : 'udp';
  const port = typed[2] === undefined ? SYSLOG_PORTS[transport] : Number(typed[2]);
  return port === SYSLOG_PORTS[transport] || (port >= 1025 && port <= 65535) ? { transport, port } : undefined;
}

function rangeTyped(word: string): MessageRange | undefined {
  const typed = /^([1-9]\d{5})(?:-([1-9]\d{5}))?$/.exec(word);
  if (typed === null) return undefined;
  const [from, to] = [Number(typed[1]), Number(typed[2] ?? typed[1])];
  return to >= from ? { from, to } : undefined;
}

export class AsaLoggingCommands implements AsaLoggingHostCommands {
  private readonly views: AsaLoggingViews;

  constructor(private readonly fw: AsaFirewall) {
    this.views = new AsaLoggingViews(fw.getLoggingConfig(), () => fw.blockedBySyslog());
  }

  private get log() { return this.fw.getLoggingConfig(); }

  private get settings() { return this.log.settings; }

  logging(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const setting = this.words.get(words.take());
    if (setting === undefined) return ASA_INVALID_INPUT;
    const apply = setting(words, present);
    words.finish();
    apply();
    this.fw.syncSyslogAgent();
    return '';
  }

  saveLog(file: string | undefined): string {
    const path = file === undefined ? undefined : this.fw.flash().resolve(file, '');
    if (file !== undefined && !path) return ASA_INVALID_INPUT;
    return this.fw.saveLogBuffer(path) ? '' : '%Error writing the log file (No space left on device)';
  }

  private flag(store: (on: boolean) => void): Setting { return (_words, present) => () => { store(present); }; }

  private bounded(range: readonly [number, number], fallback: number, store: (value: number) => void): Setting {
    return (words, present) => {
      const typed = present || !words.done() ? words.require(integer(...range)) : fallback;
      return () => { store(present ? typed : fallback); };
    };
  }

  private readonly words: ReadonlyMap<string, Setting> = new Map<string, Setting>([
    ['enable', this.flag((on) => { this.log.enabled = on; })],
    ['standby', this.flag((on) => { this.settings.standby = on; })],
    ['emblem', this.flag((on) => { this.settings.emblem = on; })],
    ['permit-hostdown', this.flag((on) => { this.settings.permitHostdown = on; })],
    ['debug-trace', this.flag((on) => { this.settings.debugTrace = on; })],
    ['hide', (words, present) => {
      words.expect('username');
      return () => { this.settings.hidesUsernames = present; };
    }],
    ['timestamp', (words, present) => {
      const format: TimestampFormat = words.accept('rfc5424') ? 'rfc5424' : 'legacy';
      return () => { this.settings.timestamp = present ? format : undefined; };
    }],
    ['facility', this.bounded([SYSLOG_FACILITIES.lowest, SYSLOG_FACILITIES.highest], DEFAULT_FACILITY, (value) => { this.settings.facility = value; })],
    ['queue', this.bounded([0, 8192], DEFAULT_QUEUE, (value) => { this.settings.queue = value; })],
    ['buffer-size', this.bounded(BUFFER_SIZE, DEFAULT_BUFFER_BYTES, (value) => { this.settings.bufferBytes = value; this.log.fitBuffer(); })],
    ['flash-bufferwrap', this.flag((on) => { this.settings.wrapsToFlash = on; })],
    ['ftp-bufferwrap', this.flag((on) => { this.settings.wrapsToFtp = on; })],
    ['ftp-server', (words, present) => this.ftpServer(words, present)],
    ['from-address', (words, present) => {
      const typed = present || !words.done() ? words.require(mailAddress) : undefined;
      return () => { this.settings.fromAddress = present ? typed : undefined; };
    }],
    ['recipient-address', (words, present) => this.recipient(words, present)],
    ['flash-maximum-allocation', this.bounded(FLASH_KB, DEFAULT_FLASH_ALLOCATION_KB, (value) => { this.settings.flashAllocationKb = value; })],
    ['flash-minimum-free', this.bounded(FLASH_KB, DEFAULT_FLASH_RESERVE_KB, (value) => { this.settings.flashReserveKb = value; })],
    ['asdm-buffer-size', this.bounded(ASDM_SIZE, DEFAULT_ASDM_ENTRIES, (value) => { this.settings.asdmEntries = value; this.log.fitAsdm(); })],
    ...LOG_DESTINATIONS.map((name): [string, Setting] => [name, (words, present) => this.destination(name, words, present)]),
    ['class', (words, present) => this.classLevels(words, present)],
    ['list', (words, present) => this.list(words, present)],
    ['message', (words, present) => this.message(words, present)],
    ['rate-limit', (words, present) => this.rateLimit(words, present)],
    ['device-id', (words, present) => this.deviceId(words, present)],
    ['host', (words, present) => this.host(words, present)],
    ['flow-export-syslogs', (words, present) => {
      if (!present) words.refuse();
      const enabled = words.require(oneOf(['enable', 'disable'])) === 'enable';
      return () => { for (const [id] of NETFLOW_REDUNDANT) this.override(id, (override) => { override.enabled = enabled; }); };
    }],
  ]);

  private filter(words: WordCursor): LogFilter {
    return words.require((word) => {
      if (this.settings.lists.has(word)) return { list: word };
      const level = levelTyped(word);
      return level === undefined ? undefined : { level };
    });
  }

  private destination(name: LogDestination, words: WordCursor, present: boolean): Commit {
    const filter = words.done() ? everything : this.filter(words);
    return () => {
      if (present) this.settings.destinations.set(name, filter);
      else this.settings.destinations.delete(name);
    };
  }

  private classLevels(words: WordCursor, present: boolean): Commit {
    const name = words.require(oneOf(SYSLOG_CLASSES));
    const levels = new Map(present || !words.done() ? this.settings.classes.get(name) : undefined);
    while (!words.done() || (present && levels.size === 0)) {
      const destination = words.require(oneOf(LOG_DESTINATIONS));
      if (present) levels.set(destination, words.require(levelTyped));
      else {
        levels.delete(destination);
        if (!words.done() && levelTyped(words.peek()!) !== undefined) words.take();
      }
    }
    return () => {
      if (levels.size > 0) this.settings.classes.set(name, levels);
      else this.settings.classes.delete(name);
    };
  }

  private list(words: WordCursor, present: boolean): Commit {
    const { lists } = this.settings;
    const name = words.require((word) => (levelTyped(word) === undefined && (present || lists.has(word)) ? word : undefined));
    const known = lists.get(name) ?? { levels: [], messages: [] };
    const whole = !present && words.done();
    const next: MessageList = whole ? { levels: [], messages: [] } : this.revised(known, words, present);
    const empty = next.levels.length + next.messages.length === 0;
    if (empty && this.settings.listInUse(name)) words.refuse();
    return () => {
      if (empty) lists.delete(name);
      else lists.set(name, next);
    };
  }

  private revised({ levels, messages }: MessageList, words: WordCursor, present: boolean): MessageList {
    if (words.require(oneOf(['level', 'message'])) === 'message') return { levels, messages: this.listed(messages, words.require(rangeTyped), present, words) };
    const level = words.require(levelTyped);
    const className = words.accept('class') ? words.require(oneOf(SYSLOG_CLASSES)) : undefined;
    return { levels: this.listed(levels, { level, ...(className === undefined ? {} : { className }) }, present, words), messages };
  }

  private listed<T>(criteria: readonly T[], wanted: T, present: boolean, words: WordCursor): T[] {
    const others = criteria.filter((each) => JSON.stringify(each) !== JSON.stringify(wanted));
    if (present) return others.length === criteria.length ? [...criteria, wanted] : [...criteria];
    return others.length === criteria.length ? words.refuse() : others;
  }

  private override(id: string, change: (override: MessageOverride) => void): void {
    change(this.settings.overrideOf(id));
    this.settings.settle(id);
  }

  private message(words: WordCursor, present: boolean): Commit {
    const id = words.require(messageId);
    if (words.accept('standby')) return () => { this.override(id, (override) => { override.onStandby = present; }); };
    if (!words.accept('level')) return () => { this.override(id, (override) => { override.enabled = present; }); };
    const level = present || !words.done() ? words.require(levelTyped) : undefined;
    return () => { this.override(id, (override) => { override.level = present ? level : undefined; }); };
  }

  private rateLimit(words: WordCursor, present: boolean): Commit {
    const unlimited = words.accept('unlimited');
    const count = unlimited ? 0 : words.require(integer(0, LONGEST_COUNT));
    const seconds = unlimited || !/^\d+$/.test(words.peek() ?? '') ? 1 : words.require(integer(0, LONGEST_COUNT));
    const target: MessageRateLimit['target'] = words.require(oneOf(['message', 'level'])) === 'message'
      ? { message: words.require(messageId) } : { level: words.require(integer(1, 7)) };
    return () => {
      const { rateLimits } = this.settings;
      const same = rateLimits.findIndex((each) => JSON.stringify(each.target) === JSON.stringify(target));
      if (same >= 0) rateLimits.splice(same, 1);
      if (present && !unlimited) rateLimits.push({ count, seconds, target });
    };
  }

  private deviceId(words: WordCursor, present: boolean): Commit {
    const source = present ? this.deviceIdTyped(words) : undefined;
    if (!present) words.rest();
    return () => { this.settings.deviceId = source; };
  }

  private deviceIdTyped(words: WordCursor): DeviceIdSource {
    const kind = words.require(oneOf(['hostname', 'ipaddress', 'string']));
    if (kind === 'hostname') return { kind };
    return kind === 'string' ? { kind, text: words.require((word) => (DEVICE_NAME.test(word) ? word : undefined)) } : { kind, nameif: words.require(this.nameif) };
  }

  private readonly nameif = (word: string): string | undefined => (this.fw.portNamed(word) === undefined ? undefined : word);

  private ftpServer(words: WordCursor, present: boolean): Commit {
    if (!present && words.done()) return () => { this.settings.ftpServer = undefined; };
    const [host, path, user] = [words.take(), words.take(), words.take()];
    if (words.after(1) !== undefined) words.expect('0');
    const server: LogFtpServer = { host, path, user, password: words.require((word) => (FTP_PASSWORD.test(word) ? word : undefined)) };
    return () => { this.settings.ftpServer = present ? server : undefined; };
  }

  private recipient(words: WordCursor, present: boolean): Commit {
    const address = words.require(mailAddress);
    const level = words.accept('level') ? words.require(levelTyped) : DEFAULT_RECIPIENT_LEVEL;
    const { recipients } = this.settings;
    const at = recipients.findIndex((known) => known.address === address);
    if (present ? at < 0 && recipients.length >= MOST_RECIPIENTS : at < 0) words.refuse();
    return () => {
      if (!present) recipients.splice(at, 1);
      else if (at >= 0) recipients[at] = { address, level };
      else recipients.push({ address, level });
    };
  }

  smtpServer(text: string | undefined, present: boolean): string {
    const words = WordCursor.of(text);
    const servers: SmtpServer[] = [];
    if (!present) words.rest();
    while (present && (servers.length === 0 || (!words.done() && servers.length < MOST_SMTP_SERVERS))) {
      const nameif = words.after(1) === undefined ? undefined : this.nameif(words.peek()!);
      if (nameif !== undefined) words.take();
      servers.push({ ...(nameif === undefined ? {} : { nameif }), host: words.take() });
    }
    words.finish();
    this.fw.runningState().smtpServers = servers;
    return '';
  }

  smtpLines(): string[] {
    const { smtpServers } = this.fw.runningState();
    return smtpServers.length === 0 ? [] : [`smtp-server ${smtpServers.map(({ nameif, host }) => [nameif, host].filter(Boolean).join(' ')).join(' ')}`];
  }

  private host(words: WordCursor, present: boolean): Commit {
    const nameif = words.require(this.nameif);
    const address = words.require(collector);
    const socket = /^(tcp|udp|\d)/i.test(words.peek() ?? '') ? words.require(socketTyped) : { transport: 'udp' as const, port: SYSLOG_PORTS.udp };
    const emblem = socket.transport === 'udp' && words.accept('format');
    if (emblem) words.expect('emblem');
    const timestamp = !words.accept('timestamp') ? undefined : words.done() ? 'legacy' : words.peek() === 'secure' ? 'legacy' : words.require(oneOf(['legacy', 'rfc5424']));
    const secure = words.accept('secure');
    if (secure && socket.transport !== 'tcp') words.refuse();
    const { hosts } = this.settings;
    const at = hosts.findIndex((host) => host.address === address);
    if (!present && at < 0) words.refuse();
    return () => {
      if (at >= 0) hosts.splice(at, 1);
      if (present) hosts.push({ nameif, address, ...socket, emblem, secure, ...(timestamp === undefined ? {} : { timestamp }) });
      else this.log.forgetHost(address);
    };
  }

  showLogging(text: string | undefined): string {
    const words = WordCursor.of(text);
    if (words.done()) return this.views.everything();
    const view = words.require(oneOf(['asdm', 'flow-export-syslogs', 'message', 'queue', 'setting']));
    if (view === 'message') {
      if (words.done()) return this.views.changedMessages();
      if (words.accept('all')) { words.finish(); return this.views.everyMessage(); }
      const id = words.require(messageId);
      words.finish();
      return this.views.message(id);
    }
    words.finish();
    if (view === 'asdm') return this.views.asdm();
    if (view === 'queue') return this.views.queue();
    return view === 'setting' ? this.views.setting() : this.views.flowExport();
  }

  clearLogging(text: string): string {
    const words = WordCursor.of(text);
    const what = words.require(oneOf(['asdm', 'buffer', 'counter']));
    if (what === 'counter') this.log.clearCounters(words.require((word) => COUNTERS[word]));
    words.finish();
    if (what === 'asdm') this.log.clearAsdm();
    if (what === 'buffer') this.log.clearBuffer();
    return '';
  }

  clearConfiguration(): void {
    this.log.reset();
    this.fw.syncSyslogAgent();
  }
}
