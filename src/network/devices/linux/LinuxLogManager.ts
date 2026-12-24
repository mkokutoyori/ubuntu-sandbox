/**
 * LinuxLogManager — manages the systemd journal, dmesg ring buffer,
 * and /var/log/ files for the Linux simulator.
 */

import { formatLocalTime } from './system/SystemInfo';
import { simulationNowMs } from '../../core/SystemClock';
import { kernelHostname } from './KernelHostname';
import { VirtualFileSystem } from './VirtualFileSystem';
import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import { LinuxJournald } from './journal/LinuxJournald';
import type { JournalOnDisk } from './journal/JournalStorage';
import type { JournaldStorage, ProcessFacts } from './journal/JournaldServer';
import { readJournaldConfig } from './journal/JournaldConfig';
import { consoleLine, kmsgLine, wallText, type ForwardedMessage } from './journal/JournalForwarders';
import { formatTimestamp, systemdClock } from './systemd/SystemdTime';
import { JOURNALD_CONF_PATH, JOURNALD_CONF_TEXT } from './journal/JournaldDefaults';
import type { JournalRecord } from './journal/JournalRecord';
import { fieldValues } from './journal/JournalRecord';
import { kernelBootMessages, kernelCommandLine, defaultKernelBootFacts, type KernelBootFacts } from './boot/KernelBootLog';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { SYSLOG_FACILITY, type SyslogFacilityName } from '@/network/syslog/types';
import { SyslogForwardSocket } from './syslog/SyslogForwardSocket';
import type { AppendCreation, AppendDescriptor, AppendFailure } from './VirtualFileSystem';
import { decodeSealingKey, encodeSealingKey } from './journal/seal/SealingKeyFile';
import type { SealKey } from './journal/seal/SealChain';
import type { JournalFile } from './journal/JournalFileSet';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { controlGroupOfUnit } from './systemd/ControlGroups';
import { systemdBootBanner } from './systemd/SystemdVersion';
import { BTMP_PATH, WTMP_PATH } from './network/UtmpSync';
import { LASTLOG_FILE } from './login/LastlogTool';
import type { Acl } from './acl/PosixAcl';

const LOGIN_ACCOUNTING_FILES: ReadonlySet<string> = new Set([WTMP_PATH, BTMP_PATH, LASTLOG_FILE]);

const ADM_GID = 4;
const SYSTEMD_JOURNAL_GID = 101;
const READ_AND_ENTER = 5;
const JOURNAL_DIRECTORY_ACL: Acl = [
  { tag: 'user-obj', id: null, perm: 7 }, { tag: 'group-obj', id: null, perm: READ_AND_ENTER }, { tag: 'group', id: ADM_GID, perm: READ_AND_ENTER },
  { tag: 'mask', id: null, perm: READ_AND_ENTER }, { tag: 'other', id: null, perm: READ_AND_ENTER },
];

// ── Priority levels (syslog) ─────────────────────────────────────
const PRIORITY_NAMES: Record<string, number> = {
  emerg: 0, emergency: 0, panic: 0, alert: 1, crit: 2, err: 3, error: 3,
  warning: 4, warn: 4, notice: 5, info: 6, debug: 7,
};
const FACILITY_NAMES: Record<string, number> = SYSLOG_FACILITY;

// ── Journal entry ────────────────────────────────────────────────
interface JournalEntry {
  timestamp: Date;
  monotonicUsec: number;  // microseconds since boot
  priority: number;
  displayPid?: boolean;
  facility: number;
  unit: string;
  tag: string;
  message: string;
  pid: number;
  hostname: string;
  transport: string;
  senderPid: number;
  senderUid: number;
  senderGid: number;
}

// ── Dmesg entry ──────────────────────────────────────────────────
interface DmesgEntry {
  offsetSec: number;  // seconds since boot (float)
  level: number;
  message: string;
}

type DmesgColorMode = 'auto' | 'always' | 'never';

const DMESG_LEVEL_COLORS: Readonly<Record<number, string>> = {
  1: '\x1b[7m\x1b[31m', 2: '\x1b[1m\x1b[31m', 3: '\x1b[31m', 4: '\x1b[1m',
};
const DMESG_TIME_COLOR = '\x1b[32m';
const DMESG_SUBSYSTEM_COLOR = '\x1b[33m';
const DMESG_SEGFAULT_COLOR = '\x1b[2m\x1b[31m';
const COLOR_RESET = '\x1b[0m';

function isDmesgColorMode(text: string): text is DmesgColorMode {
  return text === 'auto' || text === 'always' || text === 'never';
}

function coloredDmesgLine(stamp: string, { level, message }: DmesgEntry): string {
  const subsystemEnd = message.search(/:[ \t]/);
  const subsystem = subsystemEnd < 0 ? '' : `${DMESG_SUBSYSTEM_COLOR}${message.slice(0, subsystemEnd)}${COLOR_RESET}`;
  const body = subsystemEnd < 0 ? message : message.slice(subsystemEnd);
  const color = DMESG_LEVEL_COLORS[level] ?? (body.includes('segfault at') ? DMESG_SEGFAULT_COLOR : '');
  return `${DMESG_TIME_COLOR}${stamp}${COLOR_RESET}${subsystem}${color}${body}${color === '' ? '' : COLOR_RESET}`;
}

function procKmsgRecord(entry: KernelRingEntry): string {
  const seconds = Math.floor(entry.monotonicUsec / 1_000_000);
  const micro = String(Math.floor(entry.monotonicUsec % 1_000_000)).padStart(6, '0');
  const prefix = `<${entry.priority}>[${String(seconds).padStart(5)}.${micro}] `;
  return entry.text.split('\n').map((line) => `${prefix}${line}\n`).join('');
}

export function fmtSyslogTimestamp(d: Date, zone?: string): string {
  return formatLocalTime('%b %e %H:%M:%S', d.getTime(), zone);
}

export function fmtHumanDate(d: Date, zone?: string): string {
  return formatLocalTime('%a %b %e %H:%M:%S %Y', d.getTime(), zone);
}

export interface JournalTimers {
  schedule(callback: () => void, delayMs: number): () => void;
}

export interface JournalTerminals {
  sessions(): string[];
  write(tty: string, text: string): void;
}

interface KernelRingEntry {
  serial: number;
  priority: number;
  monotonicUsec: number;
  text: string;
}

const PRINTK_TIME = true;

export interface BootOnKeptLogs {
  readonly bootedAt: Date;
  readonly restoreLogs: () => void;
}

export interface HeldLog {
  readonly handle: AppendDescriptor;
  readonly descriptor?: number;
  release(): void;
}

export interface LogDescriptorSink {
  open(file: AppendDescriptor): { readonly descriptor?: number; close(): void };
}

export class LinuxLogManager {
  private currentJournald: LinuxJournald;
  get journald(): LinuxJournald { return this.currentJournald; }
  private readonly syntheticFacts = new Map<number, ProcessFacts>();
  private processProbe: ((pid: number) => ProcessFacts | null) | null = null;
  private seeding = true;
  private dmesgBuffer: DmesgEntry[] = [];
  private kernelRing: KernelRingEntry[] = [];
  private nextKernelSerial = 0;
  private kmsgReader: ((chunk: string) => void) | null = null;
  private kmsgReadSerial = 0;
  private terminals: JournalTerminals | null = null;
  private bootTime: Date;
  private nextPid = 100;
  private pidSource: (() => number) | null = null;
  readonly syslogSocket = new SyslogForwardSocket();
  consoleLogLevel = 4;
  private busUnsub: Unsubscribe[] = [];
  private attachedBus: IEventBus | null = null;
  private attachedDeviceId: string | null = null;
  private readonly SEVERITY_NAME = [
    'emergencies', 'alerts', 'critical', 'errors',
    'warnings', 'notifications', 'informational', 'debugging',
  ] as const;

  /**
   * Le noyau que les lignes d'amorcage de `dmesg` nomment. Elles en
   * portaient une copie ecrite en dur (`5.15.0-generic`), differente de
   * ce que `uname -r` annonce et de ce que `last` annoncait encore.
   */
  private kernelRelease = '5.15.0-130-generic';

  private readonly bootFacts: KernelBootFacts;

  private nowMs: () => number = simulationNowMs;

  setClock(now: () => number): void { this.nowMs = now; }

  private silent = false;

  whileSilent(run: () => void): void {
    this.silent = true;
    try {
      run();
    } finally {
      this.silent = false;
    }
  }

  endJournal(): void {
    this.journald.stop();
  }

  beginNextBoot(bootedAt: Date): void {
    this.seeding = true;
    this.bootTime = bootedAt;
    if (this.journald.directory.startsWith('/run/')) {
      this.currentJournald = this.openJournald();
      this.journald.onRecord((record) => this.onJournalRecord(record));
    }
    this.reloadJournaldConfig();
    this.kernelRing = [];
    this.dmesgBuffer = [];
    this.kmsgReadSerial = this.nextKernelSerial;
    this.populateBootMessages(false);
    this.seeding = false;
    this.syncJournalFiles();
  }

  private zoneName: () => string | undefined = () => undefined;
  setZone(zone: () => string | undefined): void { this.zoneName = zone; }

  registerProcessFacts(pid: number, facts: ProcessFacts): void { this.syntheticFacts.set(pid, facts); }

  attachTerminals(terminals: JournalTerminals): void { this.terminals = terminals; }

  private readonly journalPaths = new WeakMap<JournalFile, string>();
  private readonly journalContent = new WeakMap<JournalFile, { version: number; allocated: number; text: string }>();

  private provisionJournalDirectory(path: string): void {
    if (this.vfs.exists(path)) return;
    this.vfs.mkdirp(path, 0o2755, 0, SYSTEMD_JOURNAL_GID);
    for (const kind of ['access', 'default'] as const) this.vfs.setAcl(path, kind, JOURNAL_DIRECTORY_ACL);
  }

  syncJournalFiles(): void {
    const directory = this.journald.directory;
    this.provisionJournalDirectory(directory);
    const files = this.journald.files();
    const wanted = new Set(files.map((file) => file.path));
    for (const file of files) {
      const previous = this.journalPaths.get(file);
      if (previous !== undefined && previous !== file.path && this.vfs.lstat(previous) !== null && this.vfs.lstat(file.path) === null) this.vfs.rename(previous, file.path);
    }
    for (const entry of this.vfs.listDirectory(directory) ?? []) {
      const path = `${directory}/${entry.name}`;
      if (entry.name.endsWith('.journal') && !wanted.has(path)) this.vfs.deleteFile(path);
    }
    for (const file of files) {
      this.journalPaths.set(file, file.path);
      this.vfs.registerBackedFile(file.path, this.journalBacking(file), file.fileSize, 0o640, 0, SYSTEMD_JOURNAL_GID);
    }
  }

  private journalBacking(file: JournalFile): { read(): string; write(text: string): void } {
    return {
      read: () => {
        const cached = this.journalContent.get(file);
        if (cached !== undefined && cached.version === file.version && cached.allocated === file.fileSize) return cached.text;
        const used = file.usedBytes();
        const text = bytesToFileText(used) + '\0'.repeat(Math.max(0, file.fileSize - used.length));
        this.journalContent.set(file, { version: file.version, allocated: file.fileSize, text });
        return text;
      },
      write: (text) => file.loadBytes(fileTextToBytes(text)),
    };
  }

  private journalTimers: JournalTimers | null = null;

  attachJournalTimers(timers: JournalTimers): void { this.journalTimers = timers; }

  private pendingCgroup: string | null = null;

  private probeFacts(pid: number): ProcessFacts | null {
    const facts = this.processProbe?.(pid) ?? this.syntheticFacts.get(pid) ?? null;
    return facts !== null && this.pendingCgroup !== null ? { ...facts, cgroup: this.pendingCgroup } : facts;
  }

  writeKernelRing(content: string): boolean {
    let text = content;
    if (text.endsWith('\n')) text = text.slice(0, -1);
    text = text.slice(0, 1024);
    let priority = 4;
    const prefix = /^<(\d*)>/.exec(text);
    if (prefix !== null) {
      priority = (prefix[1] === '' ? 0 : Number(prefix[1])) & 0x3ff;
      text = text.slice(prefix[0].length);
    }
    if (priority >> 3 === 0) priority |= 8;
    this.appendToKernelRing(priority, text, this.nowMs());
    return true;
  }

  private appendToKernelRing(priority: number, text: string, atMs: number): void {
    const monotonicUsec = Math.max(0, atMs * 1000 - this.bootTime.getTime() * 1000);
    const serial = this.nextKernelSerial++;
    this.kernelRing.push({ serial, priority, monotonicUsec, text });
    const entry: DmesgEntry = { offsetSec: monotonicUsec / 1_000_000, level: priority & 7, message: text };
    this.dmesgBuffer.push(entry);
    if (!this.seeding) this.emitToDmesgFollowers(entry);
    const settings = this.journald.settings;
    const ignoredAsOwnForward = settings.forwardToKmsg && priority >> 3 !== 0;
    if (settings.readKmsg && !ignoredAsOwnForward) this.journald.deliverKernel({ priority, message: text, monotonicUsec, realtimeUsec: atMs * 1000, serial });
    this.drainKmsg();
  }

  openKmsg(onData: (chunk: string) => void): () => void {
    this.kmsgReader = onData;
    this.drainKmsg();
    return () => {
      if (this.kmsgReader === onData) this.kmsgReader = null;
    };
  }

  private drainKmsg(): void {
    const reader = this.kmsgReader;
    if (reader === null) return;
    const unread = this.kernelRing.filter((entry) => entry.serial >= this.kmsgReadSerial);
    if (unread.length === 0) return;
    this.kmsgReadSerial = unread[unread.length - 1].serial + 1;
    reader(unread.map((entry) => procKmsgRecord(entry)).join(''));
  }

  kernelRingRecords(): string {
    return this.kernelRing.map((entry) => `${entry.priority},${entry.serial},${Math.floor(entry.monotonicUsec)},-;${entry.text.replace(/\\/g, '\\x5c').replace(/\n/g, '\\x0a')}\n`).join('');
  }

  setProcessProbe(probe: (pid: number) => ProcessFacts | null): void { this.processProbe = probe; }

  constructor(private vfs: VirtualFileSystem, facts?: KernelBootFacts, private readonly machineId: () => string = () => '0'.repeat(32), private readonly bootId: () => string = () => '0'.repeat(32)) {
    this.bootFacts = facts ?? defaultKernelBootFacts();
    this.kernelRelease = this.bootFacts.kernelRelease;
    this.bootTime = new Date(simulationNowMs() - 30_000);
    this.provisionJournalDirectory('/var/log/journal');
    this.currentJournald = this.openJournald();
    this.seedJournaldConfiguration();
    this.reloadJournaldConfig();
    this.journald.onRecord((record) => this.onJournalRecord(record));
    this.populateBootMessages();
    this.seeding = false;
    this.syncJournalFiles();
    this.vfs.registerWritableGeneratedFile('/dev/kmsg', () => this.kernelRingRecords(), (content) => this.writeKernelRing(content), 0o644, 0, 0);
  }

  recordNewBoot(past?: BootOnKeptLogs): void {
    const previous = this.journald;
    this.seeding = true;
    if (past !== undefined) this.bootTime = past.bootedAt;
    for (const file of previous.files()) if (this.vfs.lstat(file.path) !== null) this.vfs.deleteFile(file.path);
    this.kernelRing = [];
    this.dmesgBuffer = [];
    this.kmsgReadSerial = this.nextKernelSerial;
    this.syslogSocket.reopen();
    this.emptyTextLogs();
    past?.restoreLogs();
    this.currentJournald = this.openJournald();
    if (past !== undefined) this.journald.adopt(this.journalsOnDisk());
    this.reloadJournaldConfig();
    this.journald.onRecord((record) => this.onJournalRecord(record));
    this.populateBootMessages(false);
    this.seeding = false;
    this.syncJournalFiles();
  }

  private journalsOnDisk(): JournalOnDisk[] {
    const directory = this.journald.directory;
    return (this.vfs.listDirectory(directory) ?? []).filter(({ inode }) => inode.type === 'file').map(({ name }) => {
      const path = `${directory}/${name}`;
      return { path, bytes: fileTextToBytes(this.vfs.readFile(path) ?? '') };
    });
  }

  private emptyTextLogs(directory = '/var/log'): void {
    for (const entry of this.vfs.listDirectory(directory) ?? []) {
      if (entry.name === '.' || entry.name === '..') continue;
      const path = `${directory}/${entry.name}`;
      if (entry.inode.type === 'directory' && path !== '/var/log/journal') this.emptyTextLogs(path);
      else if (entry.inode.type === 'file' && !LOGIN_ACCOUNTING_FILES.has(path)) this.vfs.writeFile(path, '', entry.inode.uid, entry.inode.gid, 0o022);
    }
  }

  private openJournald(): LinuxJournald {
    return new LinuxJournald({
      nowUsec: () => this.nowMs() * 1000,
      bootUsec: () => this.bootTime.getTime() * 1000,
      machineId: () => this.machineId(),
      bootId: () => this.bootId(),
      hostname: () => this.currentHostname(),
      probe: (pid) => this.probeFacts(pid),
      journaldPid: () => null,
      persistentStorage: () => this.persistentJournal(),
      filesystem: () => ({ sizeBytes: this.vfs.getCapacityBytes(), availableBytes: this.vfs.freeBytes() }),
      trustedClock: () => !this.seeding,
      filesChanged: () => this.syncJournalFiles(),
      sealingKey: () => this.loadSealingKey(),
      schedule: (delayMs, callback) => (this.journalTimers === null ? () => undefined : this.journalTimers.schedule(callback, delayMs)),
      syslogTimestamp: (seconds) => fmtSyslogTimestamp(new Date(seconds * 1000), this.zoneName()),
      forwardSyslog: (datagram, ucred, realtimeUsec) => this.syslogSocket.deliver({
        text: new TextDecoder().decode(datagram), pid: ucred?.pid ?? 0, uid: ucred?.uid ?? 0, gid: ucred?.gid ?? 0, receivedAtMs: Math.floor(realtimeUsec / 1000),
      }),
      forwardKmsg: (message) => this.writeKernelRing(kmsgLine(message)),
      forwardConsole: (message) => this.writeToConsole(message),
      forwardWall: (message, realtimeUsec) => this.writeToWall(message, realtimeUsec),
    });
  }

  private journaldStorage: JournaldStorage = 'auto';

  private loadSealingKey(): SealKey | null {
    const machineId = this.machineId();
    const path = `/var/log/journal/${machineId}/fss`;
    const text = this.vfs.readFile(path);
    if (text === null) return null;
    const decoded = decodeSealingKey(text, machineId);
    if (typeof decoded === 'string') return null;
    const key: SealKey = {
      startUsec: decoded.startUsec,
      intervalUsec: decoded.intervalUsec,
      state: decoded.state,
      persist: () => { this.vfs.writeFile(path, encodeSealingKey({ ...decoded, state: key.state }), 0, 0, 0o077); },
    };
    return key;
  }

  private persistentJournal(): boolean {
    if (this.journaldStorage === 'persistent') return true;
    if (this.journaldStorage === 'volatile') return false;
    return this.vfs.resolveInode('/var/log/journal') !== null;
  }

  private seedJournaldConfiguration(): void {
    if (!this.vfs.exists(JOURNALD_CONF_PATH)) this.vfs.writeFile(JOURNALD_CONF_PATH, JOURNALD_CONF_TEXT, 0, 0, 0o022);
  }

  reloadJournaldConfig(journaldPid = 0): void {
    const readout = readJournaldConfig(this.vfs, this.kernelCommandLine());
    Object.assign(this.journald.settings, readout.settings);
    this.journaldStorage = readout.settings.storage;
    this.journald.reconfigure();
    for (const diagnostic of readout.diagnostics) {
      this.submitLibcSyslog(SYSLOG_FACILITY.daemon << 3 | diagnostic.priority, 'systemd-journald', journaldPid, diagnostic.message, this.nowMs());
    }
  }

  /** La ligne de commande du noyau, celle que `/proc/cmdline` rend. */
  kernelCommandLine(): string {
    return kernelCommandLine(this.bootFacts.kernelRelease, this.bootFacts.rootPartition);
  }

  attachBus(bus: IEventBus, deviceId?: string): void {
    for (const off of this.busUnsub) off();
    this.busUnsub = [];
    this.attachedBus = bus;
    if (deviceId) this.attachedDeviceId = deviceId;
  }

  /**
   * Append a record at an explicit `facility.priority` spec (e.g.
   * `local0.info`) — the bridge a service uses when its syslog routing is
   * configurable. Oracle's AUDIT_SYSLOG_LEVEL is the first consumer.
   * Returns false when the spec is malformed (unknown facility/priority).
   */
  logAt(facilityPrioritySpec: string, tag: string, message: string, pid = 0): boolean {
    const parsed = this.parsePriority(facilityPrioritySpec);
    if (!parsed) return false;
    this.addEntry({
      priority: parsed.priority,
      facility: parsed.facility,
      unit: '',
      tag,
      message,
      pid,
      hostname: this.currentHostname(),
    });
    return true;
  }

  submitLibcSyslog(priority: number, ident: string, pid: number, message: string, atMs: number): void {
    this.addEntry({
      priority: priority & 7,
      facility: priority >> 3,
      unit: '',
      tag: ident,
      message,
      pid,
      displayPid: false,
      hostname: this.currentHostname(),
    }, atMs);
  }

  /**
   * Append an authentication-facility record — the bridge the IAM layer uses
   * to keep `/var/log/auth.log` (and the journal) coherent with account
   * changes. `tag` is the responsible program (`useradd`, `passwd`, …).
   */
  allocatePid(): number {
    const pid = this.pidSource?.() ?? this.nextPid++;
    this.syntheticFacts.delete(pid);
    return pid;
  }

  setPidSource(source: () => number): void { this.pidSource = source; }

  private readonly unnamedPids = new Map<string, number>();

  startUnnamed(tag: string): void {
    this.unnamedPids.set(tag, this.allocatePid());
  }

  private unnamedPidOf(tag: string): number {
    if (!this.unnamedPids.has(tag)) this.startUnnamed(tag);
    return this.unnamedPids.get(tag)!;
  }

  logAuth(tag: string, message: string, pid?: number, unit?: string, priority = 'info', facility: SyslogFacilityName = 'auth'): void {
    this.addEntry({
      priority: PRIORITY_NAMES[priority] ?? PRIORITY_NAMES.info,
      facility: FACILITY_NAMES[facility],
      // Ubuntu's systemd unit for sshd is `ssh.service`, even though
      // the binary identifies itself as `sshd` in syslog lines. Let
      // callers split the two so `journalctl -u ssh` works and the
      // file line still reads `sshd[<pid>]:`.
      unit: unit ?? tag,
      tag,
      message,
      // Daemons like sshd keep a stable PID across forked sessions; the
      // caller passes its own so `journalctl -u ssh` shows that single
      // pid instead of one per emitted line.
      pid: pid === undefined ? this.allocatePid() : pid === 0 ? this.unnamedPidOf(tag) : pid,
      displayPid: pid !== 0,
      hostname: this.currentHostname(),
    });
  }

  /**
   * Append a daemon-facility record — used by the port subsystem to log a
   * socket bind / release the way systemd-journald notes a daemon opening
   * or closing its listening port.
   */
  logDaemon(tag: string, message: string, pid?: number, unit?: string, priority = 'info', facility: SyslogFacilityName = 'daemon'): void {
    this.addEntry({
      priority: PRIORITY_NAMES[priority] ?? PRIORITY_NAMES.info,
      facility: FACILITY_NAMES[facility],
      unit: unit ?? tag,
      tag,
      message,
      pid: pid ?? this.allocatePid(),
      hostname: this.currentHostname(),
    });
  }

  /**
   * Append a systemd-facility record attributed to a specific unit — used by
   * the service-journal projection so `journalctl -u <unit>` shows the
   * "Started / Stopped …" lines systemd writes on every state change.
   */
  logLink(tag: string, iface: string, message: string, pid: number, unit: string): void {
    this.addEntry({
      priority: PRIORITY_NAMES.info,
      facility: FACILITY_NAMES.daemon,
      unit,
      tag,
      message,
      pid,
      hostname: this.currentHostname(),
      nativeFields: [`INTERFACE=${iface}`],
    });
  }

  logKernel(tag: string, message: string, priority = 'warning'): void {
    this.addEntry({
      priority: PRIORITY_NAMES[priority] ?? PRIORITY_NAMES.warning,
      facility: FACILITY_NAMES.kern,
      unit: tag,
      tag,
      message,
      pid: 0,
      hostname: this.currentHostname(),
    });
  }

  logSystemd(unit: string, message: string, priority: string | number = 'info'): void {
    this.addEntry({
      priority: typeof priority === 'number' ? priority : PRIORITY_NAMES[priority] ?? PRIORITY_NAMES.info,
      facility: FACILITY_NAMES.daemon,
      unit,
      tag: 'systemd',
      message,
      pid: 1,
      hostname: this.currentHostname(),
      ...(unit === 'systemd' ? {} : { nativeFields: [`UNIT=${unit.includes('.') ? unit : `${unit}.service`}`] }),
    });
  }

  // ── dmesg command ──────────────────────────────────────────────
  executeDmesg(args: string[], colorTerminal = false): string {
    let colorWhen: DmesgColorMode = 'auto';
    let humanTime = false;
    let clearBuf = false;      // -c: print then clear
    let clearOnly = false;     // -C: clear, no print
    let raw = false;
    let levelFilter: string[] = [];
    let setConsoleLevel: number | null = null;

    let i = 0;
    while (i < args.length) {
      const a = args[i];
      switch (a) {
        case '-T': case '--ctime': case '-H': case '--human': humanTime = true; i++; break;
        case '-c': case '--read-clear': clearBuf = true; i++; break;
        case '-C': case '--clear': clearOnly = true; i++; break;
        case '-r': case '--raw': raw = true; i++; break;
        case '-x': case '--decode': i++; break;
        case '-w': case '--follow': case '-d': case '--show-delta': i++; break;
        case '-h': case '--help':
          return 'Usage:\n dmesg [options]\n\nDisplay or control the kernel ring buffer.\n\nOptions:\n -C, --clear        clear the kernel ring buffer\n -c, --read-clear   read and clear all messages\n -T, --ctime        show human-readable timestamp\n -l, --level <list> restrict output to defined levels\n -n, --console-level <level> set level of messages printed to console\n -r, --raw          print the raw message buffer\n -x, --decode       decode facility and level\n -h, --help         display this help\n -V, --version      display version';
        case '-V': case '--version':
          return 'dmesg from util-linux 2.37.2';
        case '-n': case '--console-level': {
          const lvl = args[++i] ?? '';
          const n = /^\d+$/.test(lvl) ? parseInt(lvl, 10) : (PRIORITY_NAMES[lvl] ?? -1);
          if (n < 1 || n > 8) return `dmesg: invalid console level: ${lvl}`;
          setConsoleLevel = n; i++; break;
        }
        case '-l': case '--level': {
          levelFilter = (args[++i] || '').split(',').map(l => l.trim()).filter(Boolean);
          i++; break;
        }
        case '-f': case '--facility': i += 2; break;
        case '-L': case '--color': colorWhen = 'auto'; i++; break;
        default:
          if (/^(--color=|-L.)/.test(a)) {
            const asked = a.replace(/^(--color=|-L)/, '');
            if (!isDmesgColorMode(asked)) return `dmesg: unsupported color mode: '${asked}'`;
            colorWhen = asked;
          }
          if (a.startsWith('--level=')) levelFilter = a.slice(8).split(',').map(l => l.trim()).filter(Boolean);
          i++; break;
      }
    }

    if (setConsoleLevel !== null) {
      const fields = (this.vfs.readFile('/proc/sys/kernel/printk') ?? '').trim().split(/\s+/);
      if (fields.length === 4) this.vfs.writeFile('/proc/sys/kernel/printk', [setConsoleLevel, ...fields.slice(1)].join('\t') + '\n', 0, 0, 0o022);
      return '';
    }

    if (clearOnly) { this.dmesgBuffer = []; return ''; }

    // Validate level filter names.
    for (const l of levelFilter) {
      if (PRIORITY_NAMES[l] === undefined) return `dmesg: unknown level '${l}'`;
    }

    let entries = [...this.dmesgBuffer];
    if (levelFilter.length > 0) {
      const levelNums = levelFilter.map(l => PRIORITY_NAMES[l]);
      entries = entries.filter(e => levelNums.includes(e.level));
    }

    const lines = entries.map(e => this.formatDmesgEntry(e, { raw, humanTime, colored: colorWhen === 'always' || (colorWhen === 'auto' && colorTerminal) }));

    if (clearBuf) this.dmesgBuffer = [];

    return lines.join('\n');
  }

  private formatDmesgEntry(e: DmesgEntry, opts: { raw: boolean; humanTime: boolean; colored: boolean }): string {
    if (opts.raw) return e.message;
    const stamp = opts.humanTime
      ? `[${fmtHumanDate(new Date(this.bootTime.getTime() + e.offsetSec * 1000), this.zoneName())}] `
      : `[${padToWidth(e.offsetSec.toFixed(6), 12, 'right')}] `;
    return opts.colored ? coloredDmesgLine(stamp, e) : `${stamp}${e.message}`;
  }

  private readonly dmesgFollowSubs = new Set<{
    raw: boolean;
    humanTime: boolean;
    colored: boolean;
    levels: number[] | null;
    listener: (line: string) => void;
  }>();

  followDmesg(
    opts: { raw?: boolean; humanTime?: boolean; colored?: boolean; levelFilter?: readonly string[] },
    listener: (line: string) => void,
  ): () => void {
    const filter = opts.levelFilter && opts.levelFilter.length > 0
      ? opts.levelFilter
          .map((l) => PRIORITY_NAMES[l])
          .filter((n): n is number => typeof n === 'number')
      : null;
    const sub = {
      raw: !!opts.raw,
      humanTime: !!opts.humanTime,
      colored: !!opts.colored,
      levels: filter && filter.length > 0 ? filter : null,
      listener,
    };
    this.dmesgFollowSubs.add(sub);
    return () => { this.dmesgFollowSubs.delete(sub); };
  }

  private emitToDmesgFollowers(entry: DmesgEntry): void {
    if (this.dmesgFollowSubs.size === 0) return;
    for (const sub of this.dmesgFollowSubs) {
      if (sub.levels && !sub.levels.includes(entry.level)) continue;
      sub.listener(this.formatDmesgEntry(entry, { raw: sub.raw, humanTime: sub.humanTime, colored: sub.colored }));
    }
  }

  // ── Internal methods ───────────────────────────────────────────

  logService(unit: string, tag: string, message: string, pid: number, priority: number = PRIORITY_NAMES.info): void {
    this.addEntry({
      priority,
      facility: FACILITY_NAMES.daemon,
      unit,
      tag,
      message,
      pid,
      hostname: this.currentHostname(),
    });
  }

  private addEntry(opts: {
    priority: number; facility: number; unit: string;
    tag: string; message: string; pid: number; hostname: string;
    displayPid?: boolean; nativeFields?: readonly string[];
  }, atMs: number = this.nowMs()): void {
    if (this.silent) return;
    const run = (): void => {
      if (opts.facility === FACILITY_NAMES.kern) {
        this.appendToKernelRing((opts.facility << 3) | opts.priority, opts.message, atMs);
        return;
      }
      if (opts.nativeFields !== undefined) {
        this.deliverNativeMessage(opts, opts.nativeFields, atMs);
        return;
      }
      const pidPart = opts.pid > 0 && opts.displayPid !== false ? `[${opts.pid}]` : '';
      const datagram = `<${(opts.facility << 3) | opts.priority}>${fmtSyslogTimestamp(new Date(atMs), this.zoneName())} ${opts.tag}${pidPart}: ${opts.message}`;
      const known = opts.pid > 0 && this.probeFacts(opts.pid) !== null;
      if (opts.pid > 0 && !known) this.syntheticFacts.set(opts.pid, this.factsFor(opts.pid, opts.tag, opts.unit));
      this.pendingCgroup = opts.unit !== '' || opts.pid === 1 ? this.factsFor(opts.pid, opts.tag, opts.unit).cgroup : null;
      try {
        this.journald.deliverSyslog(new TextEncoder().encode(datagram), opts.pid > 0 ? { pid: opts.pid, uid: 0, gid: 0 } : null, null, atMs * 1000);
      } finally {
        this.pendingCgroup = null;
      }
    };
    this.journald.withStamp(atMs * 1000, run);
  }

  private deliverNativeMessage(opts: { priority: number; facility: number; unit: string; tag: string; message: string; pid: number }, fields: readonly string[], atMs: number): void {
    const lines = [`PRIORITY=${opts.priority}`, `SYSLOG_FACILITY=${opts.facility}`, `SYSLOG_IDENTIFIER=${opts.tag}`, ...fields, `MESSAGE=${opts.message}`];
    const known = this.probeFacts(opts.pid) !== null;
    if (!known) this.syntheticFacts.set(opts.pid, this.factsFor(opts.pid, opts.tag, ''));
    this.pendingCgroup = this.factsFor(opts.pid, opts.tag, opts.unit).cgroup;
    try {
      this.journald.deliverNative(new TextEncoder().encode(`${lines.join('\n')}\n`), { pid: opts.pid, uid: 0, gid: 0 }, null, atMs * 1000);
    } finally {
      this.pendingCgroup = null;
    }
  }

  private factsFor(pid: number, tag: string, unit: string): ProcessFacts {
    const service = unit.replace(/\.service$/, '');
    let cgroup: string | null = null;
    if (pid === 1) cgroup = '/init.scope';
    else if (service !== '') cgroup = controlGroupOfUnit(service);
    return { uid: 0, gid: 0, comm: tag.slice(0, 15), exe: null, cmdline: null, capeff: null, label: null, auditId: null, loginUid: null, cgroup, invocationId: null };
  }

  private entryOf(record: JournalRecord): JournalEntry {
    const text = (name: string): string | null => {
      const [value] = fieldValues(record, name);
      return value === undefined ? null : new TextDecoder().decode(value);
    };
    const number = (name: string, fallback: number): number => {
      const value = text(name);
      return value !== null && /^\d+$/.test(value) ? Number(value) : fallback;
    };
    const syslogPid = text('SYSLOG_PID');
    return {
      timestamp: new Date(Math.floor(record.realtimeUsec / 1000)),
      monotonicUsec: record.monotonicUsec,
      priority: number('PRIORITY', 6),
      facility: number('SYSLOG_FACILITY', 1),
      unit: text('_SYSTEMD_UNIT') ?? '',
      tag: text('SYSLOG_IDENTIFIER') ?? text('_COMM') ?? '',
      message: text('MESSAGE') ?? '',
      pid: syslogPid !== null ? number('SYSLOG_PID', 0) : 0,
      displayPid: syslogPid !== null,
      hostname: text('_HOSTNAME') ?? this.currentHostname(),
      transport: text('_TRANSPORT') ?? '',
      senderPid: number('_PID', 0),
      senderUid: number('_UID', 0),
      senderGid: number('_GID', 0),
    };
  }

  private journalEntries(): JournalEntry[] {
    return this.journald.records().map((record) => this.entryOf(record));
  }

  private onJournalRecord(record: JournalRecord): void {
    if (this.seeding) return;
    if (!this.syslogSocket.isAttached) return;
    const entry = this.entryOf(record);
    if (this.attachedBus && this.attachedDeviceId) {
      const sevName = this.SEVERITY_NAME[entry.priority] ?? 'informational';
      this.attachedBus.publish({
        topic: 'device.syslog.entry',
        payload: {
          deviceId: this.attachedDeviceId,
          severity: sevName, severityNum: entry.priority,
          tag: entry.tag, message: entry.message, ts: entry.timestamp.getTime(),
        },
      });
    }
  }

  private writeToConsole(message: ForwardedMessage): void {
    const terminals = this.terminals;
    if (terminals === null || this.seeding) return;
    const tty = this.journald.settings.ttyPath ?? '/dev/console';
    if (tty.startsWith('/dev/')) terminals.write(tty.slice('/dev/'.length), consoleLine(message, PRINTK_TIME));
  }

  private writeToWall(message: ForwardedMessage, realtimeUsec: number): void {
    const terminals = this.terminals;
    if (terminals === null || this.seeding) return;
    const stamp = formatTimestamp(realtimeUsec, 'pretty', systemdClock(this.zoneName() ?? 'UTC')) ?? '';
    const text = wallText(message, this.currentHostname(), stamp);
    for (const session of terminals.sessions()) terminals.write(session, text);
  }

  private formatSyslogLine(entry: JournalEntry): string {
    const ts = fmtSyslogTimestamp(entry.timestamp, this.zoneName());
    const pidPart = entry.pid > 0 && entry.displayPid !== false ? `[${entry.pid}]` : '';
    return `${ts} ${entry.hostname} ${entry.tag}${pidPart}: ${entry.message}`;
  }

  private readonly namedLogs = new Map<string, HeldLog>();

  private descriptorSink?: LogDescriptorSink;

  attachDescriptorSink(sink: LogDescriptorSink): void {
    this.descriptorSink = sink;
  }

  holdFile(path: string, creation: AppendCreation): HeldLog | AppendFailure {
    const opened = this.vfs.openAppend(path, creation);
    if ('error' in opened) return opened;
    const held = this.descriptorSink?.open(opened);
    return {
      handle: opened,
      descriptor: held?.descriptor,
      release: () => {
        opened.close();
        held?.close();
      },
    };
  }

  appendLine(path: string, line: string): void {
    this.openNamedLog(path)?.append(`${line}\n`);
  }

  openNamedLog(path: string): AppendDescriptor | null {
    const open = this.namedLogs.get(path);
    if (open !== undefined && !(open.handle.unlinked && this.vfs.exists(path))) return open.handle;
    open?.release();
    const held = this.holdFile(path, { mode: 0o640, uid: 0, gid: 4, directoryMode: 0o755, directoryUid: 0, directoryGid: 0, createDirectories: true });
    if ('error' in held) {
      this.namedLogs.delete(path);
      return null;
    }
    this.namedLogs.set(path, held);
    return held.handle;
  }

  private parsePriority(spec: string): { facility: number; priority: number } | null {
    // Whole numeric priority: PRI = facility*8 + severity.
    if (/^\d+$/.test(spec)) {
      const n = parseInt(spec, 10);
      if (n < 0 || n > 191) return null;
      return { facility: Math.floor(n / 8), priority: n % 8 };
    }
    const dot = spec.indexOf('.');
    if (dot >= 0) {
      const fac = FACILITY_NAMES[spec.slice(0, dot)];
      const pri = PRIORITY_NAMES[spec.slice(dot + 1)];
      if (fac === undefined || pri === undefined) return null;
      return { facility: fac, priority: pri };
    }
    // Priority only, default facility = user
    const pri = PRIORITY_NAMES[spec];
    if (pri === undefined) return null;
    return { facility: 1, priority: pri };
  }

  private currentHostname(): string {
    return kernelHostname(this.vfs);
  }

  // ── Boot message population ────────────────────────────────────
  private populateBootMessages(seedUnitStarts = true): void {
    const bt = this.bootTime;

    for (const km of kernelBootMessages(this.bootFacts)) {
      this.addEntry({ priority: km.level, facility: FACILITY_NAMES.kern, unit: '', tag: 'kernel', message: km.msg, pid: 0, hostname: this.currentHostname() }, bt.getTime() + km.offset * 1000);
    }

    this.journald.withStamp(bt.getTime() * 1000 + 2_000_000, () => this.journald.start());

    // Systemd boot messages
    const systemdMsgs: Array<{ tag: string; unit: string; pid: number; msg: string; pri: number; fac: number }> = [
      { tag: 'systemd', unit: 'systemd', pid: 1, msg: systemdBootBanner(), pri: 6, fac: 3 },
      { tag: 'systemd', unit: 'systemd-journald.service', pid: 1, msg: 'Started Journal Service.', pri: 6, fac: 3 },
      { tag: 'systemd', unit: 'systemd-logind.service', pid: 1, msg: 'Started User Login Management.', pri: 6, fac: 3 },
      { tag: 'systemd', unit: 'cron.service', pid: 1, msg: 'Started Regular background program processing daemon.', pri: 6, fac: 3 },
      { tag: 'systemd', unit: 'ssh.service', pid: 1, msg: 'Started OpenBSD Secure Shell server.', pri: 6, fac: 3 },
      { tag: 'systemd', unit: 'multi-user.target', pid: 1, msg: 'Reached target Multi-User System.', pri: 6, fac: 3 },
    ].filter((line) => seedUnitStarts || line.unit === 'systemd');

    let offset = 2.0;
    for (const sm of systemdMsgs) {
      offset += 0.1;
      this.addEntry({ priority: sm.pri, facility: sm.fac, unit: sm.unit, tag: sm.tag, message: sm.msg, pid: sm.pid, hostname: this.currentHostname(), ...(sm.unit === 'systemd' ? {} : { nativeFields: [`UNIT=${sm.unit}`] }) }, bt.getTime() + offset * 1000);
    }

    // No seeded sshd lines here, deliberately.
    //
    // `Server listening on 0.0.0.0 port 22.` is already produced by the
    // real event — `tcp.listener.changed` when the ssh unit binds its
    // socket — and `PortActivityLogProjection` writes it with the pid the
    // daemon actually has in the process table. Seeding a copy meant the
    // same machine showed that line twice, once under an invented
    // `sshd[1234]` that `ps aux | grep sshd` never matched.
    //
    // Son jumeau IPv6 (`Server listening on :: port 22.`) n'est pas
    // ensemencé non plus, et pour la même raison : il vient de
    // l'événement réel. Il l'a d'ailleurs longtemps été à tort — cette
    // ligne était absente parce que le simulateur ne liait aucune écoute
    // IPv6, et l'annoncer aurait décrit une socket inexistante. Depuis
    // que `attachSshTcpListeners` ouvre les deux familles
    // (docs/PRD-Sockets-Une-Seule-Verite.md §P2b), la socket existe, donc
    // la ligne existe — écrite par le même pid que sa jumelle v4.

    // Auth/logind messages
    const logindPid = 456;
    const authMsgs = [
      'New seat seat0.',
      'Watching system buttons on /dev/input/event0 (Power Button)',
    ];
    offset = 2.5;
    for (const msg of authMsgs) {
      offset += 0.1;
      this.addEntry({ priority: 6, facility: 4, unit: 'systemd-logind', tag: 'systemd-logind', message: msg, pid: logindPid, hostname: this.currentHostname() }, bt.getTime() + offset * 1000);
    }

    // Write initial log files
    this.writeInitialLogFiles();
  }

  private writeInitialLogFiles(): void {
    const bootLines = this.journalEntries()
      .filter(e => e.tag === 'systemd' || e.tag === 'kernel')
      .map(e => this.formatSyslogLine(e));
    this.vfs.createFileAt('/var/log/boot.log', bootLines.join('\n') + '\n', 0o640, 0, 4);
  }
}
