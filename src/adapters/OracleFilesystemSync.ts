/**
 * OracleFilesystemSync — Phase 7 adapter that materialises Oracle domain
 * events onto the device's VFS.
 *
 * Replaces the per-call `updateSpfileOnDevice`, `syncAlertLogToDevice`,
 * `syncDatafilesToDevice`, `syncOracleProcessesToDevice` invocations
 * scattered across `SqlPlusSubShell` / `OracleCommands` with a single
 * actor-style adapter subscribed to the bus.
 *
 * Lifecycle:
 *   const sync = new OracleFilesystemSync(bus, deviceResolver);
 *   sync.start();
 *   // … bus events arrive, FS gets updated automatically …
 *   sync.stop();
 *
 * The adapter is **stateless** w.r.t. the engine: it never reads from
 * OracleInstance directly. Everything it materialises is carried by the
 * event payload — except for the parameter set (which it accumulates
 * locally) and the datafile list (which still requires the OracleDatabase
 * to walk its tablespaces, since the Storage view is too granular to be
 * stored in events). For those cases the adapter is given a
 * `deviceResolver` callback so it can locate the device and the Oracle
 * database when needed.
 */

import type { ListenerLogEntry } from '@/database/oracle/listener/ListenerControl';
import { ORACLE_CREATED_FILE_MODE } from '@/database/oracle/storage/OracleFileModes';
import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import type { Errno } from '@/network/core/Errno';
import type { Equipment } from '@/network/equipment/Equipment';
import type { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { getDefaultScheduler, type TimerHandle } from '@/events/Scheduler';
import type { OracleInstance } from '@/database/oracle/OracleInstance';
import { alertXmlMessage, databaseAlertXmlPath, type AlertLogEntry } from '@/database/oracle/alert/AlertLog';
import { ddlLogLines, ddlLogPath, ddlXmlMessage, ddlXmlPath } from '@/database/oracle/alert/DdlLog';
import { ORACLE_CONFIG, ORACLE_ERRORS, ORACLE_OS_GID, ORACLE_OS_UID, oracleError } from '@/database/oracle/OracleConfig';
import { hostNowMs, hostOffsetLabel, hostWallDate } from '@/database/oracle/time/OracleHostClock';
import { osAuditFileName } from '@/database/oracle/security/audit/OsAuditFile';
import { archivedLogBytesOnDisk, datafileBytesOnDisk, declaredBytesOfImage } from '@/database/oracle/storage/OracleFileSize';
import type { ByteRange } from '@/network/devices/linux/VirtualFileSystem';
import { datafileImageOnDemand, parseDatafileImage, type DatafileText } from '@/database/oracle/storage/DatafileImage';
import { archivedLogOnDemand } from '@/terminal/subshells/rman/core/BackupPieceImage';
import { FLASHBACK_LOG_BYTES } from '@/database/oracle/storage/FlashbackLogs';
import { FlashbackImageStore } from '@/database/oracle/storage/FlashbackImageStore';
import type { RedoRecord } from '@/database/oracle/storage/RedoStream';
import type { TextOnDemand } from '@/network/core/DeferredContent';
import {
  hasControlFileBanner, controlFileBody, latestControlFileVersion, mergeControlFileImage, parseControlFileImage, controlFileStructureOf,
  type ControlFileImage, type ControlFileRecords, type ControlFileStructure,
} from '@/database/oracle/storage/ControlFileImage';

export interface OracleFilesystemSyncCtx {
  /** Resolve a deviceId to the Equipment instance to write files on. */
  resolveDevice(deviceId: string): Equipment | null;
  /** Resolve a deviceId to its OracleDatabase (for datafile / process sync). */
  resolveDatabase(deviceId: string): OracleDatabase | null;
}

interface PlacedFileOptions {
  readonly declaredSizeBytes?: number;
  readonly keepsOverwrittenRanges?: boolean;
  readonly placedByRoot?: boolean;
}

/**
 * Equipment shape we touch — keeps the adapter independent of any
 * concrete subclass (LinuxServer, etc.).
 */
interface FsEquipment {
  writeFileFromEditor(path: string, content: string): void;
  installSystemFile?: (
    path: string, content: string | TextOnDemand, uid?: number, gid?: number, mode?: number, options?: PlacedFileOptions,
  ) => boolean;
  overwrittenFileRanges?: (path: string) => readonly ByteRange[];
  setOverwrittenFileRanges?: (path: string, ranges: readonly ByteRange[]) => void;
  appendSystemFile?: (path: string, content: string, uid?: number, gid?: number) => boolean;
  deleteFileFromEditor?: (path: string) => boolean;
  isBlockDevice?: (path: string) => boolean;
  createFileAsOracle?: (path: string, content: string, options: { declaredSizeBytes?: number; mode?: number; exclusive?: boolean }) => 'written' | 'refused' | Errno;
  makeDirectoryAsOracle?: (path: string) => boolean;
  firstLineAsOracle?: (path: string) => string | null;
  directoryIsSearchableAsOracle?: (path: string) => boolean;
}

export function databaseFilesOf(db: OracleDatabase): string[] {
  return [
    ...db.storage.listDatafiles().map((file) => file.path),
    ...db.storage.listTempfiles().map((file) => file.path),
    ...db.instance.getRedoLogGroups().flatMap((group) => group.members),
    ...db.instance.getControlFilePaths(),
  ];
}

export interface SavedDatabaseDamage {
  readonly lost: readonly string[];
  readonly overwritten: ReadonlyArray<{ readonly path: string; readonly ranges: readonly ByteRange[] }>;
}

const TERMINATING_SIGNALS: ReadonlySet<string> = new Set([
  'SIGTERM', 'SIGKILL', 'SIGINT', 'SIGQUIT', 'SIGHUP',
]);

function datafileContent(
  ts: { name: string; type: string },
  df: { path: string; size: string },
): string {
  const typeLabel = ts.type === 'TEMPORARY' ? 'TEMPFILE' : 'DATAFILE';
  return `[ORACLE ${typeLabel} - ${ts.name} tablespace - ${df.size}]`;
}

function appendAsOracle(dev: FsEquipment, path: string, content: string): boolean {
  if (!dev.appendSystemFile) return false;
  if (path.startsWith('/u01')) return dev.appendSystemFile(path, content, ORACLE_OS_UID, ORACLE_OS_GID);
  return dev.appendSystemFile(path, content);
}

const HEALTH_CHECK_INTERVAL_MS = 60000;
const AUDIT_FILE_MODE = 0o640;
const ASM_DEVICE_MODE = 0o660;

function changeTrackingFileContent(sizeBytes: number): string {
  return `[ORACLE CHANGE TRACKING FILE - ${sizeBytes} bytes]`;
}


function writeAsOracle(
  dev: FsEquipment, path: string, content: string | TextOnDemand, mode?: number, options: PlacedFileOptions = {},
): boolean {
  const placed = { declaredSizeBytes: declaredBytesOfImage(typeof content === 'string' ? content : content.firstLine), ...options };
  if (!dev.installSystemFile) {
    dev.writeFileFromEditor(path, typeof content === 'string' ? content : content.read());
    return true;
  }
  return dev.installSystemFile(path, content, ORACLE_OS_UID, ORACLE_OS_GID, mode, placed);
}

function releaseAsmDisk(dev: FsEquipment, path: string): void {
  if (dev.isBlockDevice?.(path) !== true) dev.deleteFileFromEditor?.(path);
}

const BROKER_CONFIGURATION_FILE_BYTES = 8192;
const BROKER_CONFIGURATION_FILE_CONTENT = '[ORACLE DATA GUARD BROKER CONFIGURATION FILE]';
const FLASHBACK_LOG_HEADER_BYTES = 8192;

export class OracleFilesystemSync {
  private readonly flashbackImageStores = new Map<string, FlashbackImageStore>();

  private flashbackImages(deviceId: string): FlashbackImageStore {
    let store = this.flashbackImageStores.get(deviceId);
    if (!store) { store = new FlashbackImageStore(); this.flashbackImageStores.set(deviceId, store); }
    return store;
  }

  private subs: Unsubscribe[] = [];
  private healthChecks = new Map<string, TimerHandle>();
  /** Per-device monotonically increasing counter used in adump/*.aud filenames. */
  private linesWritten: Map<string, number> = new Map();
  /** Datafile paths already materialised per device — see syncDatafiles. */
  private materializedDatafiles: Map<string, Set<string>> = new Map();
  /** SGA KiB currently reserved in each device's host memory (0 = none). */
  private reservedSgaKib: Map<string, number> = new Map();

  constructor(
    private readonly bus: IEventBus,
    private readonly ctx: OracleFilesystemSyncCtx,
  ) {}

  start(): void {
    if (this.subs.length > 0) return;

    this.subs.push(
      this.bus.subscribe('oracle.instance.spfile-written', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (dev) writeAsOracle(dev, e.payload.path, e.payload.text);
      }),

      this.bus.subscribe('oracle.instance.alert-log-entry-added', (e) => {
        const { deviceId, sid, line } = e.payload;
        const dev = this.dev(deviceId);
        if (!dev) return;
        const instance = this.ctx.resolveDatabase(deviceId)?.instance;
        if (!instance) {
          writeAsOracle(dev, `${ORACLE_CONFIG.DIAG_TRACE}/alert_${sid}.log`, line + '\n');
          return;
        }
        this.mirrorAlertLog(dev, deviceId, sid, instance, line);
      }),

      this.bus.subscribe('oracle.instance.ddl-logged', (e) => {
        const { deviceId, sid, entry } = e.payload;
        const dev = this.dev(deviceId);
        const instance = this.ctx.resolveDatabase(deviceId)?.instance;
        if (!dev || !instance) return;
        const host = { name: instance.hostName(), address: instance.hostAddress() };
        for (const [path, added] of [[ddlLogPath(sid), ddlLogLines(entry)], [ddlXmlPath(), ddlXmlMessage(entry, host, !this.fileExists(dev, ddlXmlPath()))]]) {
          if (!appendAsOracle(dev, path, added)) writeAsOracle(dev, path, added);
        }
      }),

      this.bus.subscribe('oracle.listener.connection-logged', (e) => {
        const { deviceId, listener: name } = e.payload;
        const dev = this.dev(deviceId);
        const instance = this.ctx.resolveDatabase(deviceId)?.instance;
        const listener = instance?.listenerNamed(name) ?? null;
        if (!dev || !instance || listener === null) return;
        const home = listener.diagnosticHome();
        const entries = listener.logEntries();
        const clock = instance.hostClock();
        const host = { name: instance.hostName(), address: instance.hostAddress() };
        const xml = ({ at, messages }: ListenerLogEntry): string => messages.map(text => alertXmlMessage(
          { wallIso: hostWallDate(clock, at).toISOString().slice(0, -1), offset: hostOffsetLabel(clock), text }, 'tnslsnr', host)).join('');
        const last = entries[entries.length - 1];
        this.mirrorLog(dev, deviceId, `${home}/trace/${listener.alias.toLowerCase()}.log`, entries.length, listener.logText([last], entries[entries.length - 2]), () => listener.logText(entries));
        this.mirrorLog(dev, deviceId, `${home}/alert/log.xml`, entries.length, xml(last), () => entries.map(xml).join(''));
      }),

      this.bus.subscribe('oracle.instance.state-changed', (e) => {
        const { deviceId, newState } = e.payload;
        // Datafile materialisation only makes sense once the DB is at least mounted.
        if (newState === 'MOUNT' || newState === 'OPEN') {
          this.syncDatafiles(deviceId);
        }
        if (newState === 'OPEN') {
          this.recreateTempfiles(deviceId);
          this.recoverAfterCrash(deviceId);
          this.loadSegmentImages(deviceId);
        }
        this.syncSgaMemory(deviceId, newState === 'OPEN');
        this.watchHealth(deviceId, newState === 'OPEN');
      }),

      this.bus.subscribe('oracle.storage.checkpoint-completed', (e) => {
        this.inspectCorruption(e.payload.deviceId);
        this.writeSegmentImages(e.payload.deviceId);
        this.refreshControlFiles(e.payload.deviceId);
      }),

      this.bus.subscribe('oracle.storage.tablespace-encrypted', (e) => {
        this.writeSegmentImages(e.payload.deviceId);
        this.refreshControlFiles(e.payload.deviceId);
      }),

      this.bus.subscribe('linux.process.signalled', (e) => {
        const { deviceId, pid, signal, delivered } = e.payload;
        if (!delivered || !TERMINATING_SIGNALS.has(signal)) return;
        const db = this.ctx.resolveDatabase(deviceId);
        if (!db) return;
        const sp = db.instance.getServerProcessByPid(pid);
        if (sp) {
          db.endSessionByOsKill(sp.sessionSid);
          return;
        }
        db.instance.handleBackgroundProcessDeath(pid);
      }),

      this.bus.subscribe('oracle.storage.tablespace-created', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (!dev) return;
        const ts = this.ctx.resolveDatabase(e.payload.deviceId)?.storage.getTablespace(e.payload.name);
        for (const df of e.payload.datafiles) {
          this.markDatafileMaterialized(e.payload.deviceId, df.path);
          writeAsOracle(dev, df.path, ts ? datafileContent(ts, df) : `[ORACLE ${e.payload.type === 'TEMPORARY' ? 'TEMPFILE' : 'DATAFILE'} - ${e.payload.name} tablespace - ${df.size}]`, ORACLE_CREATED_FILE_MODE);
        }
        this.refreshControlFiles(e.payload.deviceId);
      }),

      this.bus.subscribe('oracle.storage.datafile-added', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (!dev) return;
        const ts = this.ctx.resolveDatabase(e.payload.deviceId)?.storage.getTablespace(e.payload.tablespace);
        this.markDatafileMaterialized(e.payload.deviceId, e.payload.path);
        const df = { path: e.payload.path, size: e.payload.size };
        writeAsOracle(dev, e.payload.path, ts ? datafileContent(ts, df) : `[ORACLE ${e.payload.type === 'TEMPORARY' ? 'TEMPFILE' : 'DATAFILE'} - ${e.payload.tablespace} tablespace - ${e.payload.size}]`, ORACLE_CREATED_FILE_MODE);
        this.refreshControlFiles(e.payload.deviceId);
      }),

      this.bus.subscribe('oracle.storage.datafile-dropped', (e) => {
        this.dev(e.payload.deviceId)?.deleteFileFromEditor?.(e.payload.path);
        this.refreshControlFiles(e.payload.deviceId);
      }),

      this.bus.subscribe('oracle.redo.standby-log-changed', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (!dev) return;
        for (const member of e.payload.members) {
          if (e.payload.dropped) dev.deleteFileFromEditor?.(member);
          else writeAsOracle(dev, member, `[ORACLE STANDBY REDO LOG - Group ${e.payload.group} - ${Math.round(e.payload.sizeBytes / 1048576)}M]`, ORACLE_CREATED_FILE_MODE);
        }
      }),

      this.bus.subscribe('oracle.redo.online-log-changed', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (!dev || e.payload.dropped) return;
        const seen = this.materializedDatafiles.get(e.payload.deviceId) ?? new Set<string>();
        this.materializedDatafiles.set(e.payload.deviceId, seen);
        for (const member of e.payload.members) {
          seen.add(member);
          writeAsOracle(dev, member, `[ORACLE REDO LOG - Group ${e.payload.group} - ${Math.round(e.payload.sizeBytes / 1048576)}M]`, ORACLE_CREATED_FILE_MODE);
        }
        this.refreshControlFiles(e.payload.deviceId);
      }),

      this.bus.subscribe('oracle.transaction.committed', (e) => {
        this.writeCurrentRedoGroup(e.payload.deviceId);
        this.recordFlashbackLog(e.payload.deviceId);
      }),
      this.bus.subscribe('oracle.ddl.executed', (e) => this.recordFlashbackLog(e.payload.deviceId)),

      this.bus.subscribe('oracle.flashback.image-requested', (e) => this.recordFlashbackImage(e.payload.deviceId)),
      this.bus.subscribe('oracle.flashback.logs-discarded', (e) => {
        for (const image of e.payload.images) this.flashbackImages(e.payload.deviceId).dropOldest(image);
        for (const file of e.payload.files) this.dev(e.payload.deviceId)?.deleteFileFromEditor?.(file);
      }),

      this.bus.subscribe('oracle.block-change-tracking.file-requested', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (!dev?.createFileAsOracle) return;
        if (e.payload.managed) dev.makeDirectoryAsOracle?.(e.payload.path.slice(0, e.payload.path.lastIndexOf('/')));
        const outcome = dev.createFileAsOracle(e.payload.path, changeTrackingFileContent(e.payload.sizeBytes), {
          declaredSizeBytes: e.payload.sizeBytes, mode: ORACLE_CREATED_FILE_MODE, exclusive: !e.payload.reuse,
        });
        if (outcome === 'refused') e.payload.refuse('EACCES');
        else if (outcome !== 'written') e.payload.refuse(outcome);
      }),

      this.bus.subscribe('oracle.dataguard.broker-files-requested', (e) => {
        const dev = this.dev(e.payload.deviceId);
        for (const path of e.payload.paths) {
          if (dev !== null && !this.fileExists(dev, path)) dev.createFileAsOracle?.(path, BROKER_CONFIGURATION_FILE_CONTENT, { declaredSizeBytes: BROKER_CONFIGURATION_FILE_BYTES, mode: ORACLE_CREATED_FILE_MODE, exclusive: false });
        }
      }),

      this.bus.subscribe('oracle.block-change-tracking.file-removed', (e) => {
        this.dev(e.payload.deviceId)?.deleteFileFromEditor?.(e.payload.path);
      }),

      this.bus.subscribe('oracle.flashback.restore-requested', (e) => {
        const dev = this.dev(e.payload.deviceId);
        const body = dev === undefined ? null : this.readAsOracle(dev, e.payload.file);
        if (dev === undefined || body === null) {
          e.payload.accept(false);
          return;
        }
        const images = this.flashbackImages(e.payload.deviceId).restore(e.payload.image);
        if (images === null) {
          e.payload.accept(false);
          return;
        }
        for (const [path, image] of Object.entries(images)) writeAsOracle(dev, path, image);
        e.payload.accept(true);
      }),

      this.bus.subscribe('oracle.asm.disk-added', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (!dev) return;
        writeAsOracle(dev,
          e.payload.path,
          `[ASM DISK ${e.payload.diskName} - diskgroup ${e.payload.diskgroup} - ${e.payload.sizeMb}M]`,
          ASM_DEVICE_MODE,
          { placedByRoot: true },
        );
      }),

      this.bus.subscribe('oracle.asm.disk-dropped', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (dev !== undefined) releaseAsmDisk(dev, e.payload.path);
      }),

      this.bus.subscribe('oracle.asm.diskgroup-dropped', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (dev === undefined) return;
        for (const p of e.payload.diskPaths) releaseAsmDisk(dev, p);
      }),

      this.bus.subscribe('oracle.audit.recorded', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (!dev || !(e.payload.audited || e.payload.sysOperation)) return;
        const db = this.ctx.resolveDatabase(e.payload.deviceId);
        if (!db?.catalog.auditTrailMode().xml) return;
        const directory = String(db.instance.getParameter('audit_file_dest') ?? ORACLE_CONFIG.AUDIT_DIR);
        const path = `${directory}/${osAuditFileName(e.payload.sid, e.payload.spid ?? 0, e.payload.timestamp, Math.random, 'xml')}`;
        writeAsOracle(dev, path, renderAuditXml(e.payload));
        this.trackAuditFile(e.payload.deviceId, path, e.payload.timestamp);
      }),

      this.bus.subscribe('oracle.audit.os-file-appended', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (!dev) return;
        if (e.payload.created) {
          writeAsOracle(dev, e.payload.path, e.payload.text, AUDIT_FILE_MODE);
          this.trackAuditFile(e.payload.deviceId, e.payload.path, e.payload.timestamp);
          return;
        }
        const existing = this.readAsOracle(dev, e.payload.path);
        if (existing === null) return;
        if (!appendAsOracle(dev, e.payload.path, e.payload.text)) writeAsOracle(dev, e.payload.path, existing + e.payload.text, AUDIT_FILE_MODE);
      }),

      this.bus.subscribe('oracle.standby.redo-received', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (!dev) return;
        writeAsOracle(dev, e.payload.name, e.payload.body);
      }),

      this.bus.subscribe('oracle.archive-log.created', (e) => {
        if ((e.payload.origin ?? 'SWITCH') !== 'SWITCH') return;
        const dev = this.dev(e.payload.deviceId);
        if (!dev) return;
        const archived = archivedLogOnDemand(
          `[ORACLE ARCHIVED REDO LOG - sequence ${e.payload.sequence}]`,
          this.segmentImages(e.payload.deviceId), e.payload.scn, e.payload.redo as readonly RedoRecord[],
        );
        const written = writeAsOracle(dev, e.payload.path, archived.text, ORACLE_CREATED_FILE_MODE, { declaredSizeBytes: archivedLogBytesOnDisk(archived.bytes) });
        const instance = this.ctx.resolveDatabase(e.payload.deviceId)?.instance;
        if (instance === undefined) return;
        if (written) instance.setArchiverStuck(false);
        else {
          instance.setArchiverStuck(true);
          instance.logAlertEvent(oracleError(ORACLE_ERRORS.ORA_19504, e.payload.path));
          instance.logAlertEvent(ORACLE_ERRORS.ORA_00257);
        }
      }),

      this.bus.subscribe('oracle.storage.tablespace-dropped', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (!dev?.deleteFileFromEditor) return;
        for (const path of e.payload.removeDatafiles ? e.payload.datafiles : e.payload.managedFiles ?? []) {
          dev.deleteFileFromEditor(path);
        }
      }),

      this.bus.subscribe('oracle.storage.datafile-resized', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (!dev) return;
        const db = this.ctx.resolveDatabase(e.payload.deviceId);
        const storage = db?.storage as import('@/database/oracle/OracleStorage').OracleStorage | undefined;
        const ts = storage?.getTablespace(e.payload.tablespace);
        if (ts === undefined) return;
        const label = datafileContent(ts, { path: e.payload.path, size: e.payload.size });
        const current = this.readAsOracle(dev, e.payload.path);
        const body = current === null ? label : current.replace(/^\[ORACLE [^\n]*\]/, () => label);
        writeAsOracle(dev, e.payload.path, body, undefined, { declaredSizeBytes: datafileBytesOnDisk(e.payload.size), keepsOverwrittenRanges: true });
        this.refreshControlFiles(e.payload.deviceId);
      }),

      this.bus.subscribe('oracle.storage.datafile-copy-requested', (e) => {
        const { deviceId, fromPath, toPath, sizeBytes, reuse, managed, refuse } = e.payload;
        const dev = this.dev(deviceId);
        if (!dev?.createFileAsOracle) return;
        const body = this.readAsOracle(dev, fromPath);
        if (body === null) { refuse('EACCES', true); return; }
        if (managed) dev.makeDirectoryAsOracle?.(toPath.slice(0, toPath.lastIndexOf('/')));
        const outcome = dev.createFileAsOracle(toPath, body, { declaredSizeBytes: datafileBytesOnDisk(String(sizeBytes)), mode: ORACLE_CREATED_FILE_MODE, exclusive: !reuse });
        if (outcome === 'written') dev.setOverwrittenFileRanges?.(toPath, dev.overwrittenFileRanges?.(fromPath) ?? []);
        else refuse(outcome === 'refused' ? 'EACCES' : outcome, dev.directoryIsSearchableAsOracle?.(toPath) ?? true);
      }),

      this.bus.subscribe('oracle.storage.datafile-renamed', (e) => {
        const dev = this.dev(e.payload.deviceId);
        if (!dev) return;
        const { deviceId, oldPath, newPath, onDisk } = e.payload;
        this.markDatafileMaterialized(deviceId, newPath);
        if (onDisk === 'MOVE') dev.deleteFileFromEditor?.(oldPath);
        this.refreshControlFiles(deviceId);
      }),
    );
  }

  stop(): void {
    for (const u of this.subs) u();
    this.subs.length = 0;
    for (const handle of this.healthChecks.values()) getDefaultScheduler().clear(handle);
    this.healthChecks.clear();
    this.reservedSgaKib.clear();
  }

  /** Reserve the SGA for an already-open instance — the boot startup
   *  fired its state-changed before the database was registered. */
  primeSgaMemory(deviceId: string): void {
    if (this.ctx.resolveDatabase(deviceId)?.instance.state === 'OPEN') {
      this.syncSgaMemory(deviceId, true);
    }
  }

  // ── Helpers ─────────────────────────────────────────────────────────

  private syncSgaMemory(deviceId: string, open: boolean): void {
    const memory = (this.ctx.resolveDevice(deviceId) as unknown as
      { getHardware?: () => { memory?: { reserveShared(k: number): void; releaseShared(k: number): void } } } | null)
      ?.getHardware?.().memory;
    if (!memory) return;
    const db = this.ctx.resolveDatabase(deviceId);
    const current = this.reservedSgaKib.get(deviceId) ?? 0;
    if (open && db && current === 0) {
      const kib = Math.round(db.instance.sga.totalSize() / 1024);
      if (kib > 0) {
        memory.reserveShared(kib);
        this.reservedSgaKib.set(deviceId, kib);
      }
    } else if (!open && current > 0) {
      memory.releaseShared(current);
      this.reservedSgaKib.set(deviceId, 0);
    }
  }

  private dev(deviceId: string): FsEquipment | null {
    const eq = this.ctx.resolveDevice(deviceId) as unknown as FsEquipment | null;
    if (!eq || typeof eq.writeFileFromEditor !== 'function') return null;
    return eq;
  }

  /**
   * Whether the live `audit_trail` parameter directs (non-mandatory)
   * audit records to OS files. DB / DB,EXTENDED / NONE keep them in the
   * database trail; OS and XML write `.aud` / `.xml` under adump/.
   */
  private readonly auditFiles = new Map<string, { path: string; writtenAt: Date }[]>();

  private trackAuditFile(deviceId: string, path: string, writtenAt: Date): void {
    const files = this.auditFiles.get(deviceId) ?? [];
    files.push({ path, writtenAt });
    this.auditFiles.set(deviceId, files);
    this.ctx.resolveDatabase(deviceId)?.setAuditFilePurger((extension, before) => this.purgeAuditFiles(deviceId, extension, before));
  }

  private purgeAuditFiles(deviceId: string, extension: 'aud' | 'xml', before: Date | null): number {
    const dev = this.dev(deviceId);
    const files = this.auditFiles.get(deviceId) ?? [];
    const kept: { path: string; writtenAt: Date }[] = [];
    let removed = 0;
    for (const file of files) {
      const due = file.path.endsWith(`.${extension}`) && before !== null && file.writtenAt.getTime() < before.getTime();
      if (due && dev?.deleteFileFromEditor?.(file.path)) removed += 1;
      else kept.push(file);
    }
    this.auditFiles.set(deviceId, kept);
    return removed;
  }

  savedDamage(deviceId: string): SavedDatabaseDamage | null {
    const dev = this.dev(deviceId);
    const db = this.ctx.resolveDatabase(deviceId);
    if (!dev || !db) return null;
    const files = databaseFilesOf(db);
    const lost = files.filter((path) => db.instance.hostFileIsMissing(path));
    const overwritten = files.flatMap((path) => {
      const ranges = dev.overwrittenFileRanges?.(path) ?? [];
      return ranges.length === 0 ? [] : [{ path, ranges }];
    });
    return lost.length + overwritten.length === 0 ? null : { lost, overwritten };
  }

  inflictSavedDamage(deviceId: string, damage: SavedDatabaseDamage): void {
    const dev = this.dev(deviceId);
    for (const path of damage.lost) dev?.deleteFileFromEditor?.(path);
    for (const { path, ranges } of damage.overwritten) dev?.setOverwrittenFileRanges?.(path, ranges);
  }

  removeFilesTheDatabaseLeft(deviceId: string, seeded: readonly string[]): void {
    const db = this.ctx.resolveDatabase(deviceId);
    if (!db) return;
    const kept = new Set(databaseFilesOf(db));
    for (const path of seeded) if (!kept.has(path)) this.dev(deviceId)?.deleteFileFromEditor?.(path);
  }

  materializeRestoredStorage(deviceId: string): void {
    this.syncDatafiles(deviceId);
    this.writeSegmentImages(deviceId);
    this.writeChangeTrackingFile(deviceId);
  }

  private writeChangeTrackingFile(deviceId: string): void {
    const tracking = this.ctx.resolveDatabase(deviceId)?.instance.changeTracking;
    const dev = this.dev(deviceId);
    if (!tracking || !dev?.createFileAsOracle || this.fileExists(dev, tracking.path)) return;
    dev.makeDirectoryAsOracle?.(tracking.path.slice(0, tracking.path.lastIndexOf('/')));
    dev.createFileAsOracle(tracking.path, changeTrackingFileContent(tracking.sizeBytes), { declaredSizeBytes: tracking.sizeBytes, mode: ORACLE_CREATED_FILE_MODE });
  }

  /** Remember that a datafile path has been written once on a device. */
  private markDatafileMaterialized(deviceId: string, path: string): void {
    const seen = this.materializedDatafiles.get(deviceId) ?? new Set<string>();
    seen.add(path);
    this.materializedDatafiles.set(deviceId, seen);
  }

  /**
   * Mark every database file the instance currently knows (datafiles,
   * redo log members, control files) as already materialised. Called
   * once by the boot wiring, whose provisioning (initOracleFilesystem)
   * wrote the seed files before the database was registered — without
   * this, the first post-boot MOUNT would treat them as never-written
   * and resurrect any file the user deleted in between.
   */
  primeDatafiles(deviceId: string): void {
    const db = this.ctx.resolveDatabase(deviceId);
    if (!db) return;
    const storage = db.storage as import('@/database/oracle/OracleStorage').OracleStorage;
    for (const ts of storage.getAllTablespaces()) {
      for (const df of ts.datafiles) this.markDatafileMaterialized(deviceId, df.path);
    }
    for (const group of db.instance.getRedoLogGroups()) {
      for (const member of group.members) this.markDatafileMaterialized(deviceId, member);
    }
    for (const ctl of db.instance.getControlFilePaths()) {
      this.markDatafileMaterialized(deviceId, ctl);
    }
    this.refreshControlFiles(deviceId);
  }

  private syncDatafiles(deviceId: string): void {
    const dev = this.dev(deviceId);
    const db = this.ctx.resolveDatabase(deviceId);
    if (!dev || !db) return;

    const storage = db.storage as import('@/database/oracle/OracleStorage').OracleStorage;
    const seen = this.materializedDatafiles.get(deviceId) ?? new Set<string>();
    this.materializedDatafiles.set(deviceId, seen);
    for (const ts of storage.getAllTablespaces()) {
      for (const df of ts.datafiles) {
        // Materialise each datafile ONCE. After that the VFS is the
        // authority on existence: an `rm` from bash must not be undone
        // by the next state-change sync — the hole it leaves is what
        // the instance's ORA-01157 open check (and RMAN RESTORE, which
        // rewrites the file) are about.
        if (seen.has(df.path)) continue;
        seen.add(df.path);
        writeAsOracle(dev, df.path, datafileContent(ts, df), ORACLE_CREATED_FILE_MODE, { declaredSizeBytes: datafileBytesOnDisk(df.size) });
      }
    }

    // Redo log members and control files follow the same once-only
    // doctrine as datafiles: after the first materialisation the VFS is
    // the authority on existence. Re-writing them on every state change
    // used to resurrect an `rm control01.ctl` — making the MOUNT-time
    // ORA-00205 check impossible to ever trip.
    for (const group of db.instance.getRedoLogGroups()) {
      for (const member of group.members) {
        if (seen.has(member)) continue;
        seen.add(member);
        const sizeMB = Math.round(group.sizeBytes / 1048576);
        writeAsOracle(dev, member, `[ORACLE REDO LOG - Group ${group.group} - ${sizeMB}M]`, ORACLE_CREATED_FILE_MODE);
      }
    }

    if (db.instance.state !== 'MOUNT' && db.instance.state !== 'OPEN') return;
    db.instance.getControlFilePaths().forEach((f, i) => {
      if (seen.has(f)) return;
      seen.add(f);
      writeAsOracle(dev, f, controlFileBody(i, mergeControlFileImage(null, this.controlFileStructure(deviceId))), ORACLE_CREATED_FILE_MODE);
    });
    this.refreshControlFiles(deviceId);
  }

  private controlFileStructure(deviceId: string): ControlFileStructure {
    const db = this.ctx.resolveDatabase(deviceId);
    if (!db) return { dbName: '', dbId: 0, datafiles: [] };
    const storage = db.storage as import('@/database/oracle/OracleStorage').OracleStorage;
    return controlFileStructureOf(
      db.instance.databaseName, db.instance.getDbId(), storage.listDatafiles());
  }

  private mirrorAlertLog(dev: FsEquipment, deviceId: string, sid: string, instance: OracleInstance, added: string): void {
    const entries = instance.alertLog().entries();
    const host = { name: instance.hostName(), address: instance.hostAddress() };
    const xml = (entry: AlertLogEntry): string => alertXmlMessage(entry, 'rdbms', host);
    this.mirrorLog(dev, deviceId, `${ORACLE_CONFIG.DIAG_TRACE}/alert_${sid}.log`, entries.length, added + '\n', () => instance.getAlertLog().join('\n') + '\n');
    this.mirrorLog(dev, deviceId, databaseAlertXmlPath(), entries.length, xml(entries[entries.length - 1]), () => entries.map(xml).join(''));
  }

  rewriteAlertLog(deviceId: string): void {
    const dev = this.dev(deviceId);
    const instance = this.ctx.resolveDatabase(deviceId)?.instance;
    if (!dev || !instance || instance.alertLog().entries().length === 0) return;
    for (const key of [...this.linesWritten.keys()]) if (key.startsWith(`${deviceId}:${ORACLE_CONFIG.DIAG_TRACE}/alert_`) || key === `${deviceId}:${databaseAlertXmlPath()}`) this.linesWritten.delete(key);
    this.mirrorAlertLog(dev, deviceId, instance.config.sid, instance, '');
  }

  private mirrorLog(dev: FsEquipment, deviceId: string, path: string, count: number, added: string, whole: () => string): void {
    const key = `${deviceId}:${path}`;
    if (this.linesWritten.get(key) !== count - 1 || !appendAsOracle(dev, path, added)) writeAsOracle(dev, path, whole());
    this.linesWritten.set(key, count);
  }

  recordInControlFiles(deviceId: string, records: ControlFileRecords & Pick<ControlFileImage, 'backupSets'>): void {
    this.refreshControlFiles(deviceId, records);
  }

  private refreshControlFiles(deviceId: string, records?: ControlFileRecords & Pick<ControlFileImage, 'backupSets'>): void {
    const dev = this.dev(deviceId);
    const db = this.ctx.resolveDatabase(deviceId);
    if (!dev || !db) return;
    const structure = this.controlFileStructure(deviceId);
    const copies = db.instance.getControlFilePaths().map((path) => ({ path, text: this.readAsOracle(dev, path) }));
    const mounted = db.instance.state === 'MOUNT' || db.instance.state === 'OPEN';
    const written = mounted ? { version: latestControlFileVersion(copies) + 1 } : {};
    copies.forEach(({ path, text: current }, index) => {
      if (current === null || !hasControlFileBanner(current)) return;
      const merged = { ...mergeControlFileImage(parseControlFileImage(current), structure), ...records, ...written };
      writeAsOracle(dev, path, controlFileBody(index, merged));
    });
  }

  private inspectCorruption(deviceId: string): void {
    const dev = this.dev(deviceId);
    const db = this.ctx.resolveDatabase(deviceId);
    if (!dev || !db) return;
    const instance = db.instance;
    const corruptControlFiles = instance.getControlFilePaths().filter((path) => {
      const current = this.firstLineAsOracle(dev, path);
      return current !== null && !hasControlFileBanner(current);
    });
    const system = (db.storage as import('@/database/oracle/OracleStorage').OracleStorage).listDatafiles().find((file) => file.tablespace === 'SYSTEM');
    const systemImage = system === undefined ? null : this.firstLineAsOracle(dev, system.path);
    const dictionaryCorrupt = system !== undefined && systemImage !== null && !systemImage.startsWith('[ORACLE ');
    if (corruptControlFiles.length > 0 && !instance.controlfileCorrupt) {
      instance.logAlertEvent(oracleError(ORACLE_ERRORS.ORA_00227, '1', '1'));
      for (const path of corruptControlFiles) instance.logAlertEvent(oracleError(ORACLE_ERRORS.ORA_00202, path));
    }
    if (dictionaryCorrupt && !instance.dictionaryCorrupt && system !== undefined) instance.logAlertEvent(oracleError(ORACLE_ERRORS.ORA_01578, String(system.fileNo), '1'));
    instance.setCorruption(corruptControlFiles.length > 0, dictionaryCorrupt);
  }

  private watchHealth(deviceId: string, open: boolean): void {
    const running = this.healthChecks.get(deviceId);
    if (running !== undefined) getDefaultScheduler().clear(running);
    this.healthChecks.delete(deviceId);
    if (open) this.healthChecks.set(deviceId, getDefaultScheduler().setInterval(() => this.inspectCorruption(deviceId), HEALTH_CHECK_INTERVAL_MS));
  }

  private recordFlashbackLog(deviceId: string): void {
    if (this.ctx.resolveDatabase(deviceId)?.instance.flashbackOn === true) this.recordFlashbackImage(deviceId);
  }

  private recordFlashbackImage(deviceId: string): void {
    const db = this.ctx.resolveDatabase(deviceId);
    const dev = this.dev(deviceId);
    if (!db || !dev) return;
    const images = this.segmentTexts(deviceId);
    const { entry, created } = db.instance.noteFlashbackImage(Object.values(images).reduce((total, image) => total + image.length, 0));
    this.flashbackImages(deviceId).push(entry.seq, images);
    if (created === null) return;
    dev.makeDirectoryAsOracle?.(created.path.slice(0, created.path.lastIndexOf('/')));
    dev.createFileAsOracle?.(created.path, `[ORACLE FLASHBACK LOG - Log ${created.log} - ${FLASHBACK_LOG_BYTES / 1_048_576}M]`, {
      declaredSizeBytes: FLASHBACK_LOG_BYTES + FLASHBACK_LOG_HEADER_BYTES, mode: ORACLE_CREATED_FILE_MODE,
    });
  }

  private writeCurrentRedoGroup(deviceId: string): void {
    const dev = this.dev(deviceId);
    const instance = this.ctx.resolveDatabase(deviceId)?.instance;
    const group = instance?.getRedoLogGroups().find((candidate) => candidate.status === 'CURRENT');
    if (!dev || !instance || !group) return;
    const label = `[ORACLE REDO LOG - Group ${group.group} - ${Math.round(group.sizeBytes / 1048576)}M]`;
    const writable = group.members.filter((member) => this.fileExists(dev, member) && writeAsOracle(dev, member, label));
    instance.setLogfileInaccessible(writable.length === 0);
    if (writable.length > 0) return;
    instance.logAlertEvent(oracleError(ORACLE_ERRORS.ORA_00345, '1', '1'));
    for (const member of group.members) instance.logAlertEvent(oracleError(ORACLE_ERRORS.ORA_00312, String(group.group), '1', member));
  }

  private segmentTexts(deviceId: string): Record<string, string> {
    return Object.fromEntries(Object.entries(this.segmentImages(deviceId)).map(([path, image]) => [path, image.read()]));
  }

  private segmentImages(deviceId: string): Record<string, DatafileText> {
    const db = this.ctx.resolveDatabase(deviceId);
    if (!db) return {};
    const storage = db.storage as import('@/database/oracle/OracleStorage').OracleStorage;
    const out: Record<string, DatafileText> = {};
    for (const ts of storage.getAllTablespaces()) {
      if (ts.type === 'TEMPORARY') continue;
      const df = ts.datafiles[0];
      if (!df) continue;
      const payload = storage.serializeTablespace(ts.name, db.instance.getCurrentScn());
      if (payload !== null) out[df.path] = datafileImageOnDemand(datafileContent(ts, df), payload);
    }
    return out;
  }

  private writeSegmentImages(deviceId: string): void {
    const dev = this.dev(deviceId);
    if (!dev) return;
    const instance = this.ctx.resolveDatabase(deviceId)?.instance;
    const files = new Map(((this.ctx.resolveDatabase(deviceId)?.storage as import('@/database/oracle/OracleStorage').OracleStorage | undefined)?.listDatafiles() ?? []).map((file) => [file.path, file]));
    let failed = false;
    for (const [path, body] of Object.entries(this.segmentImages(deviceId))) {
      if (!this.fileExists(dev, path) || files.get(path)?.needsRecovery === true) continue;
      if (files.get(path)?.tablespace === 'SYSTEM' && !(this.firstLineAsOracle(dev, path) ?? '').startsWith('[ORACLE ')) continue;
      if (writeAsOracle(dev, path, body, undefined, { keepsOverwrittenRanges: true })) continue;
      failed = true;
      instance?.logAlertEvent(oracleError(ORACLE_ERRORS.ORA_01114, String(files.get(path)?.fileNo ?? 0), '1'));
    }
    instance?.setDatafileWriteError(failed);
  }

  private recreateTempfiles(deviceId: string): void {
    const dev = this.dev(deviceId);
    const db = this.ctx.resolveDatabase(deviceId);
    if (!dev || !db) return;
    const storage = db.storage as import('@/database/oracle/OracleStorage').OracleStorage;
    for (const file of storage.listTempfiles().filter((candidate) => db.instance.hostFileIsMissing(candidate.path))) {
      const owner = storage.getTablespace(file.tablespace);
      const entry = owner?.datafiles.find((candidate) => candidate.path === file.path);
      if (!owner || !entry || !writeAsOracle(dev, file.path, datafileContent(owner, entry), ORACLE_CREATED_FILE_MODE)) continue;
      db.instance.reportRecreatedTempfile(file.fileNo, file.path);
    }
  }

  private recoverAfterCrash(deviceId: string): void {
    const dev = this.dev(deviceId);
    if (!dev || this.ctx.resolveDatabase(deviceId)?.instance.needsCrashRecovery !== true) return;
    const lastCheckpoint = this.ctx.resolveDatabase(deviceId)?.instance.getCheckpointScn() ?? 0;
    for (const [path, body] of Object.entries(this.segmentImages(deviceId))) {
      if ((parseDatafileImage(this.readAsOracle(dev, path))?.checkpointScn ?? -1) >= lastCheckpoint) writeAsOracle(dev, path, body, undefined, { keepsOverwrittenRanges: true });
    }
  }

  private loadSegmentImages(deviceId: string): void {
    const dev = this.dev(deviceId);
    const db = this.ctx.resolveDatabase(deviceId);
    if (!dev || !db) return;
    const storage = db.storage as import('@/database/oracle/OracleStorage').OracleStorage;
    for (const ts of storage.getAllTablespaces()) {
      if (ts.type === 'TEMPORARY') continue;
      const df = ts.datafiles[0];
      if (!df || (df.needsRecovery === true && !db.instance.flashedBack)) continue;
      const payload = parseDatafileImage(this.readAsOracle(dev, df.path));
      if (payload) storage.loadTablespace(payload);
    }
  }

  private fileExists(dev: FsEquipment, path: string): boolean {
    return this.firstLineAsOracle(dev, path) !== null;
  }

  private firstLineAsOracle(dev: FsEquipment, path: string): string | null {
    return dev.firstLineAsOracle === undefined ? this.readAsOracle(dev, path)?.split('\n', 1)[0] ?? null : dev.firstLineAsOracle(path);
  }

  private readAsOracle(dev: FsEquipment, path: string): string | null {
    const reader = dev as unknown as {
      readFileAsOracle?: (p: string) => string | null;
      readFileForEditor?: (p: string) => string | null;
    };
    if (typeof reader.readFileAsOracle === 'function') return reader.readFileAsOracle(path);
    return reader.readFileForEditor?.(path) ?? null;
  }
}

function renderAuditXml(p: import('@/database/oracle/events').OracleAuditRecordedPayload): string {
  const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const fields: [string, string | number | null][] = [
    ['Session_Id', p.sessionId], ['Db_User', p.username], ['Os_User', p.osUsername], ['Userhost', p.userhost],
    ['Terminal', p.terminal], ['Action_Name', p.actionName], ['Return_Code', p.returncode],
    ['Obj_Owner', p.objOwner], ['Obj_Name', p.objName], ['Sql_Text', p.sqlText],
  ];
  const body = fields.filter(([, v]) => v !== null && v !== '').map(([k, v]) => `    <${k}>${escape(String(v))}</${k}>`);
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<Audit xmlns="http://xmlns.oracle.com/oracleas/schema/dbserver_audittrail-11_2.xsd">', '  <AuditRecord>', ...body, '  </AuditRecord>', '</Audit>', ''].join('\n');
}

