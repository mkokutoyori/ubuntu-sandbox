import { buildRecord, distinctPayloads, type JournalFile } from './JournalFileSet';
import { JournalStorage, type JournalOnDisk, type SpaceInfo } from './JournalStorage';
import { defaultJournaldSettings, JournaldServer, type JournaldHost, type JournaldSettings, type ProcessFacts, type Ucred, type StdoutStream, type WriteTarget } from './JournaldServer';
import { type JournalFileInfo, type VacuumResult, type VacuumSpec } from './JournalctlTool';
import { type JournalRecord } from './JournalRecord';
import { formatBytes, utf8 } from './JournalText';
import type { JournalFormat } from './format/JournalLayout';
import type { SealKey } from './seal/SealChain';
import type { ForwardedMessage } from './JournalForwarders';
import { concatBytes } from '@/crypto/encoding';

export interface JournaldPlatform {
  nowUsec(): number;
  bootUsec(): number;
  bootId(): string;
  machineId(): string;
  hostname(): string;
  probe(pid: number): ProcessFacts | null;
  journaldPid(): number | null;
  persistentStorage(): boolean;
  filesystem(): { sizeBytes: number; availableBytes: number };
  trustedClock(): boolean;
  fileFormat?: JournalFormat;
  filesChanged?(): void;
  sealingKey?(): SealKey | null;
  schedule?(delayMs: number, callback: () => void): () => void;
  syslogTimestamp?(seconds: number): string;
  forwardSyslog?(datagram: Uint8Array, ucred: Ucred | null, realtimeUsec: number): void;
  forwardKmsg?(message: ForwardedMessage): void;
  forwardConsole?(message: ForwardedMessage): void;
  forwardWall?(message: ForwardedMessage, realtimeUsec: number): void;
}

export interface KernelMessage {
  priority: number;
  message: string;
  monotonicUsec: number;
  realtimeUsec?: number;
  serial?: number;
}

const JOURNAL_STARTED = 'f77379a8490b408bbe5f6940505a777b';
const JOURNAL_STOPPED = 'd93fb3c9c24d451a97cea615ce59c00b';
const SPACE_USAGE = 'ec387f577b844b8fa948f33cad9a75e6';

function hex128(seed: string): string {
  let a = 0xcbf29ce484222325n;
  let b = 0x84222325cbf29ce4n;
  const mask = (1n << 64n) - 1n;
  for (let i = 0; i < seed.length; i++) {
    const c = BigInt(seed.charCodeAt(i));
    a = ((a ^ c) * 0x100000001b3n) & mask;
    b = ((b ^ (c + BigInt(i))) * 0x100000001b3n) & mask;
  }
  return a.toString(16).padStart(16, '0') + b.toString(16).padStart(16, '0');
}

export class LinuxJournald {
  private readonly foundingBootId: string;
  private readonly storage: JournalStorage;
  private readonly server: JournaldServer;
  private readonly listeners = new Set<(record: JournalRecord) => void>();
  private stamp: { realtimeUsec: number } | null = null;
  private streamCounter = 0;
  private flushed = false;
  private kmsgSequence = 0;
  private unstoredSequence = 1;
  private hearsAudit = true;

  constructor(private readonly platform: JournaldPlatform, settings: JournaldSettings = defaultJournaldSettings(), firstSeqnum = 1) {
    this.foundingBootId = platform.bootId();
    const host: JournaldHost = {
      probe: pid => platform.probe(pid),
      identity: () => ({ bootId: this.bootId, machineId: platform.machineId(), hostname: platform.hostname() }),
      cgroupRoot: () => '/',
      newStreamId: () => hex128(`stream:${this.bootId}:${this.streamCounter++}`),
      write: (items, priority, target) => this.store(items, priority, target),
      monotonicUsec: () => Math.max(1, platform.nowUsec() - platform.bootUsec()),
      availableBytes: () => this.storage.availableBytes(),
      forwardSyslog: (priority, identifier, message, ucred, tvUsec) => this.forwardSyslog(priority, identifier, message, ucred, tvUsec),
      forwardRawSyslog: (_priority, raw, ucred) => platform.forwardSyslog?.(raw, ucred, this.realtimeNow()),
      forwardKmsg: (priority, identifier, message, ucred) => platform.forwardKmsg?.(this.forwarded(priority, identifier, message, ucred)),
      forwardConsole: (priority, identifier, message, ucred) => platform.forwardConsole?.(this.forwarded(priority, identifier, message, ucred)),
      forwardWall: (priority, identifier, message, ucred) => platform.forwardWall?.(this.forwarded(priority, identifier, message, ucred), this.realtimeNow()),
    };
    this.server = new JournaldServer(host, structuredClone(settings));
    this.server.selfContext = null;
    this.storage = new JournalStorage({
      nowUsec: () => platform.nowUsec(),
      monotonicUsec: () => host.monotonicUsec(),
      directory: () => this.directory,
      persistent: () => platform.persistentStorage(),
      trustedClock: () => platform.trustedClock(),
      filesystem: () => platform.filesystem(),
      fileIds: (stem, serial) => ({ fileId: hex128(`file:${this.foundingBootId}:${stem}:${serial}`), seqnumId: hex128(`seqnum:${this.foundingBootId}`), machineId: platform.machineId(), bootId: this.bootId }),
      filesChanged: () => platform.filesChanged?.(),
      format: platform.fileFormat,
      sealingKey: platform.sealingKey === undefined ? undefined : () => platform.sealingKey!(),
      schedule: platform.schedule === undefined ? undefined : (delayMs, callback) => platform.schedule!(delayMs, callback),
      announceSpace: (space) => this.spaceUsageMessage(space),
    }, () => this.server.settings, firstSeqnum);
  }

  reconfigure(): void {
    this.storage.reconfigure();
  }

  awaitSavedFiles(): void {
    this.storage.awaitSavedFiles();
  }

  get savedFilesAwaited(): boolean {
    return this.storage.savedFilesAwaited;
  }

  adopt(onDisk: readonly JournalOnDisk[]): void {
    this.storage.adopt(onDisk);
  }

  private realtimeNow(): number {
    return Math.floor(this.stamp !== null ? this.stamp.realtimeUsec : this.platform.nowUsec());
  }

  private identifierOf(identifier: string | Uint8Array | null, ucred: Ucred | null): string | null {
    if (identifier !== null) return typeof identifier === 'string' ? identifier : new TextDecoder().decode(identifier);
    return ucred === null ? null : this.platform.probe(ucred.pid)?.comm ?? null;
  }

  private forwardSyslog(priority: number, identifier: string | Uint8Array | null, message: Uint8Array, ucred: Ucred | null, tvUsec: number | null): void {
    if (this.savedFilesAwaited) return;
    if (this.platform.forwardSyslog === undefined || this.platform.syslogTimestamp === undefined) return;
    const realtime = tvUsec !== null ? Math.floor(tvUsec) : this.realtimeNow();
    const ident = this.identifierOf(identifier, ucred);
    const origin = ucred !== null ? `${ident ?? ''}[${ucred.pid}]: ` : ident !== null ? `${ident}: ` : '';
    const header = utf8(`<${priority}>${this.platform.syslogTimestamp(Math.floor(realtime / 1_000_000))} ${origin}`);
    this.platform.forwardSyslog(concatBytes([header, message]), ucred, realtime);
  }

  private forwarded(priority: number, identifier: string | Uint8Array | null, message: Uint8Array, ucred: Ucred | null): ForwardedMessage {
    return {
      priority: priority & 7,
      facility: priority >> 3,
      identifier: this.identifierOf(identifier, ucred) ?? '',
      pid: ucred?.pid ?? 0,
      message: new TextDecoder().decode(message),
      monotonicUsec: this.monotonicAt(this.realtimeNow()),
    };
  }

  get bootId(): string {
    return this.platform.bootId();
  }

  monotonicAt(realtimeUsec: number): number {
    return Math.max(0, realtimeUsec - Math.floor(this.platform.bootUsec()));
  }

  private store(items: Uint8Array[], priority: number, target: WriteTarget): void {
    if (this.savedFilesAwaited) return;
    const realtime = this.realtimeNow();
    const monotonic = this.monotonicAt(realtime);
    const stored = target.stored ? this.storage.write(items, priority, target.uid, realtime, monotonic, this.bootId) : null;
    const record = stored ?? buildRecord(distinctPayloads(items), realtime, monotonic, this.unstoredSequence++, this.storage.seqnumId, this.bootId);
    for (const listener of [...this.listeners]) listener(record);
  }

  withStamp<T>(realtimeUsec: number, action: () => T): T {
    this.stamp = { realtimeUsec };
    try {
      return action();
    } finally {
      this.stamp = null;
    }
  }

  bind(): void {
    this.selfContextRefresh();
    this.storage.vacuum(false);
    this.storage.patchMinUse();
  }

  start(): void {
    this.bind();
    this.server.driverMessage(JOURNAL_STARTED, 'Journal started');
    this.spaceUsageMessage(this.storage.spaceInfo());
  }

  copyEntry(fields: ReadonlyArray<readonly [string, Uint8Array]>, realtimeUsec: number, monotonicUsec: number, bootId: string): JournalRecord | null {
    const items = fields.map(([name, value]) => concatBytes([utf8(`${name}=`), value]));
    return this.storage.write(items, 6, 0, realtimeUsec, monotonicUsec, bootId);
  }

  stop(): void {
    this.server.driverMessage(JOURNAL_STOPPED, 'Journal stopped');
    this.storage.sync();
  }

  private selfContextRefresh(): void {
    const pid = this.platform.journaldPid();
    this.server.selfContext = pid === null ? null : this.server.acquireContext({ pid, uid: 0, gid: 0 }, null, null);
  }

  private spaceUsageMessage(space: SpaceInfo): void {
    const pretty = (n: number): string => formatBytes(n);
    this.server.driverMessage(SPACE_USAGE, `${space.name} (${space.path}) is ${pretty(space.vfsUsed)}, max ${pretty(space.limit)}, ${pretty(space.available)} free.`, [
      ['JOURNAL_NAME', space.name], ['JOURNAL_PATH', space.path], ['CURRENT_USE', String(space.vfsUsed)], ['CURRENT_USE_PRETTY', pretty(space.vfsUsed)],
      ['MAX_USE', String(space.metrics.maxUse)], ['MAX_USE_PRETTY', pretty(space.metrics.maxUse)], ['DISK_KEEP_FREE', String(space.metrics.keepFree)],
      ['DISK_KEEP_FREE_PRETTY', pretty(space.metrics.keepFree)], ['DISK_AVAILABLE', String(space.vfsAvailable)], ['DISK_AVAILABLE_PRETTY', pretty(space.vfsAvailable)],
      ['LIMIT', String(space.limit)], ['LIMIT_PRETTY', pretty(space.limit)], ['AVAILABLE', String(space.available)], ['AVAILABLE_PRETTY', pretty(space.available)],
    ]);
  }

  deliverSyslog(bytes: Uint8Array, ucred: Ucred | null, label: Uint8Array | null = null, tvUsec: number | null = null): void {
    if (this.savedFilesAwaited) return;
    this.server.processSyslog(bytes, ucred, Math.floor(tvUsec ?? this.platform.nowUsec()), label);
  }

  deliverNative(bytes: Uint8Array, ucred: Ucred | null, label: Uint8Array | null = null, tvUsec: number | null = null): void {
    if (this.savedFilesAwaited) return;
    this.server.processNative(bytes, ucred, Math.floor(tvUsec ?? this.platform.nowUsec()), label);
  }

  listenToAudit(listening: boolean): void { this.hearsAudit = listening; }

  deliverAudit(type: number, typeName: string | null, data: string): void { if (this.hearsAudit && !this.savedFilesAwaited) this.server.processAudit(type, typeName, data); }

  openStdoutStream(ucred: Ucred, label: Uint8Array | null = null): StdoutStream {
    return this.server.openStdoutStream(ucred, label);
  }

  deliverKernel(message: KernelMessage): void {
    if (this.savedFilesAwaited) return;
    const escaped = Array.from(new TextEncoder().encode(message.message), byte => (byte >= 0x20 && byte < 0x7f && byte !== 0x5c ? String.fromCharCode(byte) : `\\x${byte.toString(16).padStart(2, '0')}`)).join('');
    const record = utf8(`${message.priority & 0x3ff},${message.serial ?? this.kmsgSequence++},${Math.floor(message.monotonicUsec)},-;${escaped}\n`);
    const run = (): void => this.server.processKmsg(record);
    if (message.realtimeUsec !== undefined) this.withStamp(message.realtimeUsec, run);
    else run();
  }

  onRecord(listener: (record: JournalRecord) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  lastRecord(): JournalRecord | undefined {
    return this.storage.lastRecord();
  }

  records(): readonly JournalRecord[] {
    return this.storage.records();
  }

  nextSeqnum(): number {
    return this.storage.nextSeqnum();
  }

  fileInfos(): JournalFileInfo[] {
    return this.storage.fileInfos();
  }

  files(): readonly JournalFile[] {
    return this.storage.files();
  }

  rotate(): void {
    this.storage.fullRotate();
  }

  vacuum(spec: VacuumSpec): VacuumResult[] {
    return this.storage.vacuumDirectory(spec);
  }

  markFlushed(): void {
    this.flushed = true;
  }

  isFlushed(): boolean {
    return this.flushed;
  }

  usageBytes(): number {
    return this.storage.usageBytes();
  }

  get directory(): string {
    const machineId = this.platform.machineId();
    return this.platform.persistentStorage() ? `/var/log/journal/${machineId}` : `/run/log/journal/${machineId}`;
  }

  get settings(): JournaldSettings {
    return this.server.settings;
  }
}
