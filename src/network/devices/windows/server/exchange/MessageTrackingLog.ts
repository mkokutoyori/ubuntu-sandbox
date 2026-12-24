export const TRACKING_FIELDS = [
  'date-time', 'client-ip', 'client-hostname', 'server-ip', 'server-hostname', 'source-context', 'connector-id', 'source', 'event-id',
  'internal-message-id', 'message-id', 'network-message-id', 'recipient-address', 'recipient-status', 'total-bytes', 'recipient-count',
  'related-recipient-address', 'reference', 'message-subject', 'sender-address', 'return-path', 'message-info', 'directionality', 'tenant-id',
  'original-client-ip', 'original-server-ip', 'custom-data', 'transport-traffic-type', 'log-id', 'schema-version',
] as const;

export type TrackingEventId =
  | 'AGENTINFO' | 'BADMAIL' | 'CLIENTSUBMISSION' | 'DEFER' | 'DELIVER' | 'DELIVERFAIL' | 'DROP' | 'DSN' | 'DUPLICATEDELIVER' | 'DUPLICATEEXPAND'
  | 'DUPLICATEREDIRECT' | 'EXPAND' | 'FAIL' | 'HADISCARD' | 'HARECEIVE' | 'HAREDIRECT' | 'HAREDIRECTFAIL' | 'INITMESSAGECREATED' | 'LOAD'
  | 'MODERATIONEXPIRE' | 'MODERATORAPPROVE' | 'MODERATORREJECT' | 'MODERATORSALLNDR' | 'NOTIFYMAPI' | 'NOTIFYSHADOW' | 'POISONMESSAGE' | 'PROCESS'
  | 'PROCESSMEETINGMESSAGE' | 'RECEIVE' | 'REDIRECT' | 'RESOLVE' | 'RESUBMIT' | 'RESUBMITDEFER' | 'RESUBMITFAIL' | 'SEND' | 'SUBMIT' | 'SUBMITDEFER'
  | 'SUBMITFAIL' | 'SUPPRESSED' | 'THROTTLE' | 'TRANSFER';

export type TrackingSource =
  | 'ADMIN' | 'AGENT' | 'APPROVAL' | 'BOOTLOADER' | 'DNS' | 'DSN' | 'GATEWAY' | 'MAILBOXRULE' | 'MEETINGMESSAGEPROCESSOR' | 'ORAR' | 'PICKUP'
  | 'POISONMESSAGE' | 'PUBLICFOLDER' | 'QUEUE' | 'REDUNDANCY' | 'RESOLVER' | 'ROUTING' | 'SAFETYNET' | 'SMTP' | 'STOREDRIVER';

export interface TrackingEntry {
  readonly timestamp: number;
  readonly clientIp: string;
  readonly clientHostname: string;
  readonly serverIp: string;
  readonly serverHostname: string;
  readonly sourceContext: string;
  readonly connectorId: string;
  readonly source: TrackingSource;
  readonly eventId: TrackingEventId;
  readonly internalMessageId: string;
  readonly messageId: string;
  readonly networkMessageId: string;
  readonly recipients: readonly string[];
  readonly recipientStatus: readonly string[];
  readonly totalBytes: number;
  readonly relatedRecipientAddress: string;
  readonly reference: string;
  readonly messageSubject: string;
  readonly sender: string;
  readonly returnPath: string;
  readonly messageInfo: string;
  readonly directionality: string;
  readonly originalClientIp: string;
  readonly originalServerIp: string;
  readonly customData: string;
  readonly transportTrafficType: string;
}

export interface TrackingLogSettings {
  enabled: boolean;
  path: string | null;
  maxFileSizeBytes: number;
  maxDirectorySizeBytes: number;
  maxAgeMs: number;
  subjectLoggingEnabled: boolean;
}

export const DEFAULT_TRACKING_PATH = 'C:\\Program Files\\Microsoft\\Exchange Server\\V15\\TransportRoles\\Logs\\MessageTracking';
export const MEBIBYTE = 1024 * 1024;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const SCHEMA_VERSION = '15.01.0000.000';

export function defaultTrackingSettings(): TrackingLogSettings {
  return { enabled: true, path: DEFAULT_TRACKING_PATH, maxFileSizeBytes: 10 * MEBIBYTE, maxDirectorySizeBytes: 1000 * MEBIBYTE, maxAgeMs: 30 * DAY_MS, subjectLoggingEnabled: true };
}

export interface TrackingFileSink {
  list(directory: string): string[];
  size(path: string): number | null;
  append(path: string, text: string): void;
  create(path: string, text: string): void;
  remove(path: string): void;
  ensureDirectory(directory: string): void;
}

export interface TrackingFilter {
  readonly start?: number;
  readonly end?: number;
  readonly eventId?: string;
  readonly internalMessageId?: string;
  readonly messageId?: string;
  readonly messageSubject?: string;
  readonly recipients?: readonly string[];
  readonly reference?: string;
  readonly sender?: string;
  readonly networkMessageId?: string;
  readonly source?: string;
  readonly transportTrafficType?: string;
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function isoTimestamp(ms: number): string {
  return new Date(ms).toISOString();
}

function utcDay(ms: number): string {
  return isoTimestamp(ms).slice(0, 10).replace(/-/g, '');
}

function fileNameFor(prefix: string, ms: number, instance: number): string {
  return `${prefix}${utcDay(ms)}-${instance}.log`;
}

const FILE_PATTERN = /^MSGTRK(\d{8})-(\d+)\.log$/i;

export class MessageTrackingLog {
  readonly settings: TrackingLogSettings = defaultTrackingSettings();
  private readonly entries: TrackingEntry[] = [];
  private nextInternalId = 1;
  private nextLogId = 1;

  constructor(private readonly sink: TrackingFileSink, private readonly serverVersion: string = SCHEMA_VERSION) {}

  newInternalMessageId(): number { return 73014444033 + this.nextInternalId++; }

  record(entry: TrackingEntry): void {
    if (!this.settings.enabled) return;
    const stored: TrackingEntry = this.settings.subjectLoggingEnabled ? entry : { ...entry, messageSubject: '' };
    this.entries.push(stored);
    this.write(stored);
  }

  query(filter: TrackingFilter): TrackingEntry[] {
    return this.entries.filter(e => matches(e, filter));
  }

  private write(entry: TrackingEntry): void {
    const directory = this.settings.path;
    if (directory === null) return;
    this.sink.ensureDirectory(directory);
    const line = this.line(entry);
    const prefixDay = utcDay(entry.timestamp);
    const existing = this.sink.list(directory)
      .map(name => FILE_PATTERN.exec(name))
      .filter((m): m is RegExpExecArray => m !== null && m[1] === prefixDay)
      .map(m => Number(m[2]));
    let instance = existing.length === 0 ? 1 : Math.max(...existing);
    let path = `${directory}\\${fileNameFor('MSGTRK', entry.timestamp, instance)}`;
    const size = this.sink.size(path);
    if (size === null) {
      this.sink.create(path, this.header(entry.timestamp) + line);
    } else if (size + line.length > this.settings.maxFileSizeBytes) {
      instance += 1;
      path = `${directory}\\${fileNameFor('MSGTRK', entry.timestamp, instance)}`;
      this.sink.create(path, this.header(entry.timestamp) + line);
    } else {
      this.sink.append(path, line);
    }
    this.prune(directory, entry.timestamp);
  }

  private header(ms: number): string {
    return [
      '#Software: Microsoft Exchange Server',
      `#Version: ${this.serverVersion}`,
      '#Log-Type: Message Tracking Log',
      `#Date: ${isoTimestamp(ms)}`,
      `#Fields: ${TRACKING_FIELDS.join(',')}`,
    ].map(l => `${l}\r\n`).join('');
  }

  private line(entry: TrackingEntry): string {
    const cells = [
      isoTimestamp(entry.timestamp), entry.clientIp, entry.clientHostname, entry.serverIp, entry.serverHostname, entry.sourceContext, entry.connectorId,
      entry.source, entry.eventId, entry.internalMessageId, entry.messageId, entry.networkMessageId, entry.recipients.join(';'), entry.recipientStatus.join(';'),
      String(entry.totalBytes), String(entry.recipients.length), entry.relatedRecipientAddress, entry.reference, entry.messageSubject, entry.sender,
      entry.returnPath, entry.messageInfo, entry.directionality, '', entry.originalClientIp, entry.originalServerIp, entry.customData, entry.transportTrafficType,
      String(this.nextLogId++), this.serverVersion,
    ];
    return `${cells.map(csvCell).join(',')}\r\n`;
  }

  private prune(directory: string, now: number): void {
    const files = this.sink.list(directory)
      .map(name => ({ name, match: FILE_PATTERN.exec(name) }))
      .filter((f): f is { name: string; match: RegExpExecArray } => f.match !== null)
      .sort((a, b) => a.match[1].localeCompare(b.match[1]) || Number(a.match[2]) - Number(b.match[2]));
    if (this.settings.maxAgeMs > 0) {
      for (const file of files) {
        const day = Date.UTC(Number(file.match[1].slice(0, 4)), Number(file.match[1].slice(4, 6)) - 1, Number(file.match[1].slice(6, 8)));
        if (now - day > this.settings.maxAgeMs) this.sink.remove(`${directory}\\${file.name}`);
      }
    }
    let remaining = this.sink.list(directory).filter(name => FILE_PATTERN.test(name)).sort();
    const total = () => remaining.reduce((sum, name) => sum + (this.sink.size(`${directory}\\${name}`) ?? 0), 0);
    while (remaining.length > 1 && total() > this.settings.maxDirectorySizeBytes) {
      this.sink.remove(`${directory}\\${remaining[0]}`);
      remaining = remaining.slice(1);
    }
  }
}

function matches(entry: TrackingEntry, filter: TrackingFilter): boolean {
  if (filter.start !== undefined && entry.timestamp < filter.start) return false;
  if (filter.end !== undefined && entry.timestamp >= filter.end) return false;
  if (filter.eventId !== undefined && entry.eventId.toLowerCase() !== filter.eventId.toLowerCase()) return false;
  if (filter.internalMessageId !== undefined && entry.internalMessageId !== filter.internalMessageId) return false;
  if (filter.messageId !== undefined && entry.messageId.toLowerCase() !== filter.messageId.toLowerCase()) return false;
  if (filter.networkMessageId !== undefined && entry.networkMessageId.toLowerCase() !== filter.networkMessageId.toLowerCase()) return false;
  if (filter.messageSubject !== undefined && !entry.messageSubject.toLowerCase().includes(filter.messageSubject.toLowerCase())) return false;
  if (filter.reference !== undefined && entry.reference.toLowerCase() !== filter.reference.toLowerCase()) return false;
  if (filter.sender !== undefined && entry.sender.toLowerCase() !== filter.sender.toLowerCase()) return false;
  if (filter.source !== undefined && entry.source.toLowerCase() !== filter.source.toLowerCase()) return false;
  if (filter.transportTrafficType !== undefined && entry.transportTrafficType.toLowerCase() !== filter.transportTrafficType.toLowerCase()) return false;
  if (filter.recipients !== undefined) {
    const wanted = filter.recipients.map(r => r.toLowerCase());
    if (!entry.recipients.some(r => wanted.includes(r.toLowerCase()))) return false;
  }
  return true;
}
