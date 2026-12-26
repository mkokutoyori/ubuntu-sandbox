/**
 * PSEventLogProvider — In-memory Windows Event Log simulation.
 *
 * Read by Get-WinEvent and wevtutil, written by eventcreate and the audit
 * projections, cleared by wevtutil cl. The *-EventLog cmdlets of Windows
 * PowerShell 5.1 do not exist in PowerShell 7.
 */

// ─── Types ───────────────────────────────────────────────────────────────────

import { DEFENDER_LOG } from './defender/DefenderEvents';
import { simulationDate, simulationNowMs } from '@/network/core/SystemClock';
import { FIREWALL_OPERATIONAL_LOG } from './firewallOperationalLog';
import { BITLOCKER_LOG } from './bitlocker/BitLockerLog';
import { LAPS_OPERATIONAL_LOG } from './laps/LapsEvents';
import { WINRM_OPERATIONAL_LOG } from './server/winrm/WinRmEvents';
import { bootSecurityEvents } from './eventlog/BootEvents';
import { nanosecondStamp } from './eventlog/NanosecondStamp';
import { channelGrants, type ChannelRight } from './eventlog/ChannelAccess';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export type EntryType = 'Information' | 'Warning' | 'Error' | 'SuccessAudit' | 'FailureAudit';

export interface EventLogEntry {
  index: number;
  timeGenerated: Date;
  entryType: EntryType;
  source: string;
  eventId: number;
  category: string;
  message: string;
  /** Structured EventData fields (TargetUserName, SubjectUserName, IpAddress, Status, …) as real Windows Security events carry — surfaced via Get-WinEvent's ToXml(). */
  data?: Record<string, string>;
  userSid?: string;
}

export interface EventLogMetadata {
  logName: string;
  maxSizeKB: number;
  overflow: 'OverwriteOlder' | 'DoNotOverwrite' | 'OverwriteAsNeeded';
  entries: EventLogEntry[];
  /** `wevtutil sl /e:false` — absent vaut activé. */
  enabled?: boolean;
  /** `wevtutil sl /ab:true` — sauvegarde le journal plein sous `Archive-<journal>-<horodatage>.evtx`, puis le vide. */
  autoBackup?: boolean;
  /** `wevtutil sl /i:` — `system`, `application` ou `custom`. */
  isolation?: string;
  /** `wevtutil sl /ca:` — descripteur de sécurité SDDL du canal. */
  channelAccess?: string;
  /** `wevtutil sl /lfn:` — chemin du fichier `.evtx`. */
  fileName?: string;
  /** `wevtutil sl /l:` et `/k:` — filtres de niveau et de mots-clés d'un canal à session dédiée. */
  levelFilter?: string;
  keywordsFilter?: string;
  created: Date;
  sources?: string[];
  nextRecordId?: number;
}

// ─── Seed helpers ─────────────────────────────────────────────────────────────

const RECORD_ID_BASE = 1000;

export const MIN_LOG_BYTES = 1_048_576;
export const LOG_SIZE_STEP_BYTES = 65_536;

const DEFAULT_CHANNEL_ACCESS: Record<string, string> = {
  security: 'O:BAG:SYD:(A;;0xf0005;;;SY)(A;;0x5;;;BA)(A;;0x1;;;S-1-5-32-573)',
  application: 'O:BAG:SYD:(A;;0xf0007;;;SY)(A;;0x7;;;BA)(A;;0x3;;;BO)(A;;0x5;;;SO)(A;;0x1;;;IU)(A;;0x3;;;SU)(A;;0x1;;;S-1-5-3)(A;;0x2;;;S-1-5-33)(A;;0x1;;;S-1-5-32-573)',
  system: 'O:BAG:SYD:(A;;0xf0007;;;SY)(A;;0x7;;;BA)(A;;0x3;;;BO)(A;;0x5;;;SO)(A;;0x1;;;IU)(A;;0x3;;;SU)(A;;0x1;;;S-1-5-3)(A;;0x2;;;S-1-5-33)(A;;0x1;;;S-1-5-32-573)',
};

export function evtxFileName(logName: string): string {
  return `${logName.replace(/\//g, '%4')}.evtx`;
}

export function archiveStamp(date: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())}`
    + `-${two(date.getUTCHours())}-${two(date.getUTCMinutes())}-${two(date.getUTCSeconds())}`
    + `-${String(date.getUTCMilliseconds()).padStart(3, '0')}`;
}

function numbering(): () => number {
  let next = RECORD_ID_BASE;
  return () => next++;
}

function takeRecordId(meta: EventLogMetadata): number {
  const taken = meta.nextRecordId ?? entriesEnd(meta.entries);
  meta.nextRecordId = taken + 1;
  return taken;
}

function entriesEnd(entries: readonly EventLogEntry[]): number {
  return entries.reduce((end, { index }) => Math.max(end, index + 1), RECORD_ID_BASE);
}

function entry(
  next: () => number,
  type: EntryType, source: string, eventId: number, message: string,
  data?: Record<string, string>,
): EventLogEntry {
  return {
    index: next(),
    timeGenerated: simulationDate(),
    entryType: type,
    source,
    eventId,
    category: '(0)',
    message,
    data,
  };
}

const KERNEL_GENERAL = 'Microsoft-Windows-Kernel-General';
const OPERATING_SYSTEM_STARTED = 12;

function buildSystemLog(next: () => number): EventLogEntry[] {
  return [
    entry(next, 'Information', KERNEL_GENERAL, OPERATING_SYSTEM_STARTED, ''),
    entry(next, 'Information', 'Microsoft-Windows-Kernel-Boot', 20, 'The last shutdown\'s success status was true. The last boot\'s success status was true.'),
    entry(next, 'Information', 'EventLog', 6005, 'The Event log service was started.'),
    entry(next, 'Information', 'Service Control Manager', 7036, 'The DHCP Client service entered the running state.'),
    entry(next, 'Information', 'Service Control Manager', 7036, 'The Windows Update service entered the running state.'),
    entry(next, 'Information', 'Microsoft-Windows-Winlogon', 7001, 'User Logon Notification for Customer Experience Improvement Program'),
  ];
}

function buildApplicationLog(next: () => number): EventLogEntry[] {
  return [
    entry(next, 'Information', 'SecurityCenter', 1, 'The Windows Security Center Service has started.'),
    entry(next, 'Information', 'MsiInstaller', 11707, 'Product: Microsoft Visual C++ Redistributable — Installation completed successfully.'),
  ];
}

function buildSecurityLog(next: () => number): EventLogEntry[] {
  return [
    entry(next, 'SuccessAudit', 'Microsoft-Windows-Security-Auditing', 4624, 'An account was successfully logged on.'),
    entry(next, 'SuccessAudit', 'Microsoft-Windows-Security-Auditing', 4624, 'An account was successfully logged on.'),
    entry(next, 'SuccessAudit', 'Microsoft-Windows-Security-Auditing', 4672,
      'Special privileges assigned to new logon.',
      { SubjectUserName: 'SYSTEM', SubjectDomainName: 'NT AUTHORITY',
        PrivilegeList: BOOT_PRIVILEGE_LIST }),
  ];
}

/**
 * Les privilèges qu'un jeton d'administrateur reçoit à l'ouverture de
 * session, et que 4672 énumère. La liste est celle que Windows nomme —
 * `SeDebugPrivilege` et `SeImpersonatePrivilege` en sont les deux plus
 * surveillées, parce qu'elles suffisent à prendre la main sur un autre
 * processus.
 */
export const BOOT_PRIVILEGE_LIST = [
  'SeSecurityPrivilege', 'SeBackupPrivilege', 'SeRestorePrivilege',
  'SeTakeOwnershipPrivilege', 'SeDebugPrivilege', 'SeSystemEnvironmentPrivilege',
  'SeLoadDriverPrivilege', 'SeImpersonatePrivilege',
].join('\n\t\t\t');

/** Assumed average serialized size of one entry, used to derive a fillable entry-count cap from `maxSizeKB` (CrashOnAuditFail, PRD-Auditpol.md §2.1 P10). */
const AVG_ENTRY_BYTES = 500;

// ─── Provider ────────────────────────────────────────────────────────────────

/** Directory holding the materialised `.evtx` log files. */
const EVTX_DIR = 'C:\\Windows\\System32\\winevt\\Logs';

/** The slice of the Windows filesystem the provider materialises logs onto. */
export interface EvtxFilesystem {
  mkdirp(absPath: string): void;
  createFile(absPath: string, content: string): { ok: boolean; error?: string };
  createDeferredFile(absPath: string, produce: () => string, declaredSize: number): { ok: boolean; error?: string };
  /** Optionnel : `wevtutil epl` refuse d'écraser sans `/ow:true`. */
  exists?(absPath: string): boolean;
  /** Optionnel : `wevtutil qe /lf:` relit un fichier exporté. */
  readFile?(absPath: string): { ok: boolean; content?: string; error?: string };
}

const BOOT_LOGS = ['system', 'security'];

export interface SavedEventLogs {
  readonly logs: ReadonlyArray<Omit<EventLogMetadata, 'created' | 'entries'> & {
    readonly created: Date | string;
    readonly entries: ReadonlyArray<Omit<EventLogEntry, 'timeGenerated'> & { readonly timeGenerated: Date | string }>;
  }>;
  readonly nextRecordId?: number;
}

export class PSEventLogProvider {
  private bus: import('@/events/EventBus').IEventBus | null = null;
  private deviceId: string | null = null;
  attachBus(bus: import('@/events/EventBus').IEventBus, deviceId: string): void {
    this.bus = bus;
    this.deviceId = deviceId;
  }
  /** Windows Event Forwarding hook (PRD-Wecutil.md §2.1 P4) — called with
   *  every freshly-written entry so the owning device can dial any
   *  collector with a matching active subscription. `ForwardedEvents`
   *  itself is excluded so a received event is never re-forwarded. */
  private forwarder: ((logName: string, entry: EventLogEntry) => void) | null = null;
  attachForwarder(fn: (logName: string, entry: EventLogEntry) => void): void {
    this.forwarder = fn;
  }
  private logs: Map<string, EventLogMetadata>;
  private readonly bootEntries: ReadonlySet<EventLogEntry>;
  /** Windows filesystem the `.evtx` files are written onto, when wired. */
  private fs: EvtxFilesystem | null = null;

  constructor() {
    this.logs = new Map();
    this.logs.set('system', {
      logName: 'System', created: simulationDate(), maxSizeKB: 20480, overflow: 'OverwriteOlder',
      entries: buildSystemLog(numbering()),
    });
    this.logs.set('application', {
      logName: 'Application', created: simulationDate(), maxSizeKB: 20480, overflow: 'OverwriteOlder',
      entries: buildApplicationLog(numbering()),
    });
    this.logs.set('security', {
      logName: 'Security', created: simulationDate(), maxSizeKB: 131072, overflow: 'OverwriteOlder',
      entries: buildSecurityLog(numbering()),
    });
    this.logs.set('setup', {
      logName: 'Setup', created: simulationDate(), maxSizeKB: 1028, overflow: 'OverwriteAsNeeded',
      entries: [],
    });
    // Le canal où PowerShell dépose ses 4103/4104. Il existe sur tout
    // Windows moderne, vide tant que la stratégie de journalisation
    // n'est pas posée — un journal absent et un journal vide ne se
    // disent pas de la même façon à qui l'interroge.
    this.logs.set('powershellcore/operational', {
      logName: 'PowerShellCore/Operational', created: simulationDate(),
      maxSizeKB: 15360, overflow: 'OverwriteAsNeeded',
      entries: [],
    });
    // Le canal où le planificateur consigne l'histoire de chaque tâche —
    // enregistrée, démarrée, action lancée puis terminée. C'est là qu'on
    // va voir pourquoi une tâche n'a pas fait ce qu'on croyait ; sans
    // lui, `Get-WinEvent` répondait que le journal n'existe pas.
    this.logs.set(DEFENDER_LOG.toLowerCase(), {
      logName: DEFENDER_LOG, created: simulationDate(), maxSizeKB: 16384, overflow: 'OverwriteAsNeeded', entries: [],
    });
    this.logs.set(FIREWALL_OPERATIONAL_LOG.toLowerCase(), {
      logName: FIREWALL_OPERATIONAL_LOG, created: simulationDate(), maxSizeKB: 1028, overflow: 'OverwriteAsNeeded', entries: [],
    });
    this.logs.set(BITLOCKER_LOG.toLowerCase(), {
      logName: BITLOCKER_LOG, created: simulationDate(), maxSizeKB: 1028, overflow: 'OverwriteAsNeeded', entries: [],
    });
    this.logs.set(LAPS_OPERATIONAL_LOG.toLowerCase(), {
      logName: LAPS_OPERATIONAL_LOG, created: simulationDate(), maxSizeKB: 1028, overflow: 'OverwriteAsNeeded', entries: [],
    });
    this.logs.set(WINRM_OPERATIONAL_LOG.toLowerCase(), {
      logName: WINRM_OPERATIONAL_LOG, created: simulationDate(), maxSizeKB: 1028, overflow: 'OverwriteAsNeeded', entries: [],
    });
    this.logs.set('microsoft-windows-taskscheduler/operational', {
      logName: 'Microsoft-Windows-TaskScheduler/Operational', created: simulationDate(),
      maxSizeKB: 10240, overflow: 'OverwriteAsNeeded',
      entries: [],
    });
    this.logs.set('forwardedevents', {
      logName: 'ForwardedEvents', created: simulationDate(), maxSizeKB: 20480, overflow: 'OverwriteOlder',
      entries: [],
    });
    this.bootEntries = new Set(BOOT_LOGS.flatMap((name) => this.logs.get(name)?.entries ?? []));
  }

  recordNumbering(): Record<string, number> {
    return Object.fromEntries([...this.logs.values()].map((meta) => [meta.logName, meta.nextRecordId ?? entriesEnd(meta.entries)]));
  }

  resumeNumbering(numbering: Readonly<Record<string, number>>): void {
    for (const [logName, next] of Object.entries(numbering)) {
      const meta = this.logs.get(logName.toLowerCase());
      if (meta !== undefined) meta.nextRecordId = Math.max(next, meta.nextRecordId ?? entriesEnd(meta.entries));
    }
  }

  savedLogs(): SavedEventLogs {
    return { logs: [...this.logs.values()].map((meta) => ({ ...meta, nextRecordId: meta.nextRecordId ?? entriesEnd(meta.entries), entries: [...meta.entries] })) };
  }

  restoreLogs(saved: SavedEventLogs, startedAgain: boolean): void {
    const boot = startedAgain ? BOOT_LOGS.map((name) => ({ name, entries: (this.logs.get(name)?.entries ?? []).filter((entry) => this.bootEntries.has(entry)) })) : [];
    this.logs = new Map(saved.logs.map((meta) => [meta.logName.toLowerCase(), {
      ...meta,
      nextRecordId: meta.nextRecordId ?? saved.nextRecordId,
      created: new Date(meta.created),
      entries: meta.entries.map((entry) => ({ ...entry, timeGenerated: new Date(entry.timeGenerated) })),
    }]));
    for (const { name, entries } of boot) {
      const meta = this.logs.get(name);
      meta?.entries.push(...entries.map((entry) => ({ ...entry, index: takeRecordId(meta) })));
    }
    this.materialize();
  }

  /**
   * Structured accessor used by the new ICmdlet path. Same filtering as
   * getEventLog() but returns the raw entries instead of a formatted string.
   */
  getEntriesStructured(logName: string, opts: { newest?: number; entryType?: string; source?: string } = {}): EventLogEntry[] | null {
    const meta = this.logs.get(logName.toLowerCase());
    if (!meta) return null;
    let entries = [...meta.entries].reverse();
    if (opts.entryType) {
      const et = opts.entryType.toLowerCase();
      entries = entries.filter(e => e.entryType.toLowerCase() === et);
    }
    if (opts.source) {
      const src = opts.source.toLowerCase();
      entries = entries.filter(e => e.source.toLowerCase().includes(src));
    }
    if (opts.newest !== undefined) entries = entries.slice(0, opts.newest);
    return entries;
  }

  getProvidersStructured(): Array<{ name: string; logNames: string[] }> {
    const providers = new Map<string, { name: string; logNames: string[] }>();
    for (const meta of this.logs.values()) {
      const names = new Set([...meta.entries.map((entry) => entry.source), ...(meta.sources ?? [])]);
      for (const name of names) {
        const known = providers.get(name.toLowerCase()) ?? { name, logNames: [] };
        if (!known.logNames.includes(meta.logName)) known.logNames.push(meta.logName);
        providers.set(name.toLowerCase(), known);
      }
    }
    return [...providers.values()];
  }

  /** All known logs as structured metadata. */
  getAllLogsStructured(): Array<{ logName: string; entries: number; maxSizeKB: number }> {
    return Array.from(this.logs.values()).map(m => ({
      logName: m.logName,
      entries: m.entries.length,
      maxSizeKB: m.maxSizeKB,
    }));
  }

  /**
   * L'état d'un journal, tel que `wevtutil gl`/`gli` le rapportent.
   *
   * `oldestRecordNumber` et `numberOfLogRecords` sont réels — le plus
   * petit index présent et le nombre d'entrées. `fileSize` est la taille
   * du `.evtx` matérialisé : un fichier qui existe déjà, donc une taille
   * mesurée et non inventée.
   */
  getLogStatus(logName: string): {
    logName: string; enabled: boolean; maxSizeKB: number;
    overflow: EventLogMetadata['overflow'];
    autoBackup: boolean; isolation: string; channelAccess: string; fileName: string;
    levelFilter: string | null; keywordsFilter: string | null;
    numberOfLogRecords: number; oldestRecordNumber: number;
    fileSize: number; created: Date; lastWriteTime: Date | null;
  } | null {
    const meta = this.logs.get(logName.toLowerCase());
    if (!meta) return null;
    const indexes = meta.entries.map((e) => e.index);
    return {
      logName: meta.logName,
      enabled: meta.enabled !== false,
      maxSizeKB: meta.maxSizeKB,
      overflow: meta.overflow,
      autoBackup: meta.autoBackup === true,
      isolation: meta.isolation ?? 'Application',
      channelAccess: meta.channelAccess ?? DEFAULT_CHANNEL_ACCESS[meta.logName.toLowerCase()] ?? '',
      fileName: meta.fileName ?? `%SystemRoot%\\System32\\Winevt\\Logs\\${evtxFileName(meta.logName)}`,
      levelFilter: meta.levelFilter ?? null,
      keywordsFilter: meta.keywordsFilter ?? null,
      numberOfLogRecords: meta.entries.length,
      oldestRecordNumber: indexes.length ? Math.min(...indexes) : 0,
      fileSize: this.evtxSizeOf(meta),
      created: meta.created,
      lastWriteTime: meta.entries.length
        ? meta.entries[meta.entries.length - 1].timeGenerated
        : null,
    };
  }

  /**
   * `wevtutil sl` — modifie la configuration d'un journal.
   *
   * Un journal désactivé cesse réellement d'accepter des entrées : sans
   * cela, `/e:false` serait un réglage décoratif, ce que ce dépôt
   * n'accepte pas.
   */
  setLogConfig(logName: string, cfg: {
    enabled?: boolean; maxSizeKB?: number; retention?: boolean; autoBackup?: boolean;
    isolation?: string; channelAccess?: string; fileName?: string;
    levelFilter?: string; keywordsFilter?: string;
  }): string | null {
    const meta = this.logs.get(logName.toLowerCase());
    if (!meta) return `Failed to read configuration for log ${logName}. The specified channel could not be found.`;
    const retention = cfg.retention ?? (meta.overflow === 'DoNotOverwrite');
    const autoBackup = cfg.autoBackup ?? (meta.autoBackup === true);
    if (autoBackup && !retention) {
      return `Failed to modify configuration for log ${meta.logName}. The parameter is incorrect.`;
    }
    if (cfg.enabled !== undefined) meta.enabled = cfg.enabled;
    if (cfg.maxSizeKB !== undefined) meta.maxSizeKB = cfg.maxSizeKB;
    if (cfg.retention === true) meta.overflow = 'DoNotOverwrite';
    else if (cfg.retention === false) {
      meta.overflow = 'OverwriteAsNeeded';
      meta.autoBackup = false;
    }
    if (cfg.autoBackup !== undefined) meta.autoBackup = cfg.autoBackup;
    if (cfg.isolation !== undefined) meta.isolation = cfg.isolation;
    if (cfg.channelAccess !== undefined) meta.channelAccess = cfg.channelAccess;
    if (cfg.fileName !== undefined) meta.fileName = cfg.fileName;
    if (cfg.levelFilter !== undefined) meta.levelFilter = cfg.levelFilter === '0' ? undefined : cfg.levelFilter;
    if (cfg.keywordsFilter !== undefined) meta.keywordsFilter = cfg.keywordsFilter;
    return null;
  }

  /**
   * Wire the Windows filesystem so each event log is materialised as a
   * `.evtx` file under `winevt\Logs`. Idempotent; an initial render runs
   * immediately so the files exist from first boot.
   */
  attachFilesystem(fs: EvtxFilesystem): void {
    this.fs = fs;
    this.fs.mkdirp(EVTX_DIR);
    this.materialize();
  }

  /**
   * `wevtutil epl <journal> <fichier>` — écrit une copie du journal à
   * l'emplacement demandé, dans le même format que les `.evtx` que le
   * système matérialise déjà sous `winevt\Logs`. C'est bien un export :
   * le fichier existe ensuite et se relit, il n'est pas seulement
   * annoncé.
   *
   * Rend `null` en cas de succès — `wevtutil` réussi n'écrit rien sur la
   * sortie — et le refus réel sinon.
   */
  exportLog(logName: string, destination: string, overwrite: boolean): string | null {
    const meta = this.logs.get(logName.toLowerCase());
    if (!meta) {
      return `Failed to export log ${logName}. The specified channel could not be found.`;
    }
    if (!this.fs) {
      return `Failed to export log ${logName}. The system cannot find the path specified.`;
    }
    if (!overwrite && this.fs.exists?.(destination)) {
      return `Failed to export log ${logName}. The file exists.`;
    }
    const parent = destination.replace(/\\[^\\]*$/, '');
    if (parent && parent !== destination) this.fs.mkdirp(parent);
    this.fs.createFile(destination, renderEvtx(meta));
    return null;
  }

  writeTextFile(path: string, content: string): string | null {
    if (!this.fs) return `Failed to save bookmark ${path}. The system cannot find the path specified.`;
    const parent = path.replace(/\\[^\\]*$/, '');
    if (parent && parent !== path) this.fs.mkdirp(parent);
    this.fs.createFile(path, content);
    return null;
  }

  /**
   * Relit un fichier produit par `exportLog` — la moitié manquante de
   * l'aller-retour : exporter puis relire doit dire la même chose.
   */
  readExportedLog(path: string): string | null {
    const r = this.fs?.readFile?.(path);
    if (!r || !r.ok || r.content === undefined) return null;
    return r.content;
  }

  readExportedEntries(path: string): { channel: string; entries: EventLogEntry[] } | null {
    const content = this.readExportedLog(path);
    if (content === null) return null;
    const lines = content.split('\n');
    const channel = /^# Windows Event Log: (.+)$/.exec(lines[0] ?? '')?.[1] ?? path;
    const entries: EventLogEntry[] = [];
    for (let i = 0; i < lines.length; i++) {
      const head = /^Record #(\d+)\s+(\S+)\s+\[(\w+)\]$/.exec(lines[i]);
      if (!head) continue;
      const meta = /^\s+Source: (.+?)\s+Event ID: (\d+)\s+Category: (.*)$/.exec(lines[i + 1] ?? '');
      if (!meta) continue;
      entries.push({
        index: Number(head[1]), timeGenerated: new Date(head[2]), entryType: head[3] as EntryType,
        source: meta[1], eventId: Number(meta[2]), category: meta[3], message: (lines[i + 2] ?? '').trim(),
      });
    }
    return { channel, entries };
  }

  /**
   * `wevtutil al` — archive un journal exporté.
   *
   * Sur un vrai Windows, l'archivage ajoute les ressources de
   * localisation pour que le fichier reste lisible sur une machine
   * dépourvue des éditeurs d'origine. Ici les messages sont déjà rendus
   * dans le fichier : il n'y a rien à ajouter, et l'opération se réduit
   * à vérifier que le fichier existe. Le déclarer vaut mieux que
   * simuler un enrichissement qui n'a pas lieu.
   */
  archiveExportedLog(path: string): string | null {
    if (this.readExportedLog(path) === null) {
      return `Failed to archive log file ${path}. The system cannot find the file specified.`;
    }
    return null;
  }

  private evtxPathOf(meta: EventLogMetadata): string {
    if (meta.fileName === undefined) return `${EVTX_DIR}\\${evtxFileName(meta.logName)}`;
    return meta.fileName.replace(/%SystemRoot%/gi, 'C:\\Windows');
  }

  /** Re-render every event log to its `.evtx` file (no-op when unwired). */
  private materialize(): void {
    if (!this.fs) return;
    for (const meta of this.logs.values()) {
      this.recordBytes.set(meta, recordBytesOf(meta.entries));
      this.materializeLog(meta);
    }
  }

  private readonly recordBytes = new WeakMap<EventLogMetadata, number>();

  private resizeRecords(meta: EventLogMetadata, delta: number): void {
    const known = this.recordBytes.get(meta);
    if (known !== undefined) this.recordBytes.set(meta, known + delta);
  }

  private evtxSizeOf(meta: EventLogMetadata): number {
    return evtxHeader(meta).length + (this.recordBytes.get(meta) ?? recordBytesOf(meta.entries));
  }

  private materializeLog(meta: EventLogMetadata): void {
    this.fs?.createDeferredFile(this.evtxPathOf(meta), () => renderEvtx(meta), this.evtxSizeOf(meta));
  }

  /**
   * L'horloge de l'hôte. Par défaut celle du poste qui exécute — mais un
   * `WindowsPC` a la sienne, simulée, et c'est elle que `Get-Date`
   * consulte. Tant que le journal horodatait avec `new Date()`, les deux
   * ne parlaient pas du même instant : un `Get-WinEvent -FilterHashtable
   * @{ StartTime = (Get-Date).AddHours(-24) }` ne retrouvait aucun
   * événement que la machine venait pourtant d'écrire. Deux commandes du
   * même système ne peuvent pas être en désaccord sur « maintenant ».
   */
  now: () => number = () => simulationNowMs();

  /**
   * Bascule le journal sur l'horloge de l'hôte, et **décale les entrées
   * déjà présentes** du même écart.
   *
   * Les entrées de démarrage sont construites relativement à l'instant
   * de construction (« il y a sept jours »…). Poser l'horloge sans les
   * décaler les laisserait dans un autre référentiel que tout ce qui
   * s'écrit ensuite ; le même décalage appliqué à toutes conserve
   * exactement leur espacement.
   */
  attachClock(now: () => number): void {
    const shift = now() - simulationNowMs();
    this.now = now;
    if (shift === 0) return;
    for (const meta of this.logs.values()) {
      meta.created = new Date(meta.created.getTime() + shift);
      for (const e of meta.entries) {
        e.timeGenerated = new Date(e.timeGenerated.getTime() + shift);
      }
    }
  }

  writeEventLog(logName: string, source: string, eventId: number, entryType: EntryType, message: string, data?: Record<string, string>, userSid?: string): string {
    const key = logName.toLowerCase();
    if (!this.logs.has(key)) return `Write-EventLog : Cannot open log "${logName}". The log does not exist.`;
    const meta = this.logs.get(key)!;
    // Un journal désactivé refuse silencieusement, comme sur un vrai
    // Windows : l'écriture n'échoue pas bruyamment, elle n'a simplement
    // pas lieu. C'est ce qui rend `sl /e:false` observable.
    if (meta.enabled === false) return '';
    const ts = new Date(this.now());
    if (!this.makeRoom(meta, ts)) return '';
    const entry: EventLogEntry = {
      index: takeRecordId(meta),
      timeGenerated: ts,
      entryType,
      source,
      eventId,
      category: '(0)',
      message,
      data,
      ...(userSid === undefined ? {} : { userSid }),
    };
    meta.entries.push(entry);
    this.resizeRecords(meta, renderRecord(entry).length);
    this.announceSource(meta.logName, source);
    this.materializeLog(meta);
    if (this.forwarder && key !== 'forwardedevents') this.forwarder(meta.logName, entry);
    if (this.bus && this.deviceId) {
      const sevMap: Record<EntryType, { name: 'informational' | 'warnings' | 'errors' | 'critical' | 'notifications'; num: number }> = {
        Information: { name: 'informational', num: 6 },
        Warning: { name: 'warnings', num: 4 },
        Error: { name: 'errors', num: 3 },
        SuccessAudit: { name: 'notifications', num: 5 },
        FailureAudit: { name: 'warnings', num: 4 },
      };
      const sev = sevMap[entryType];
      this.bus.publish({
        topic: 'device.syslog.entry',
        payload: {
          deviceId: this.deviceId,
          severity: sev.name, severityNum: sev.num,
          tag: source, message,
          ts: ts.getTime(),
        },
      });
    }
    return '';
  }

  describeBootEvents(machine: string): void {
    for (const started of this.logs.get('system')?.entries ?? []) {
      if (started.source !== KERNEL_GENERAL || started.eventId !== OPERATING_SYSTEM_STARTED) continue;
      started.message = `The operating system started at system time ${nanosecondStamp(started.timeGenerated.getTime())}.`;
    }
    const meta = this.logs.get('security');
    if (meta === undefined) return;
    const pending = bootSecurityEvents(machine);
    for (const entry of meta.entries) {
      const index = pending.findIndex((boot) => boot.eventId === entry.eventId);
      if (index < 0) continue;
      const [boot] = pending.splice(index, 1);
      entry.message = boot.message;
      entry.data = boot.data;
    }
    this.materialize();
  }

  private capacityOf(meta: EventLogMetadata): number {
    return Math.max(1, Math.floor((meta.maxSizeKB * 1024) / AVG_ENTRY_BYTES));
  }

  /**
   * Fait la place d'une entrée de plus, comme le service EventLog.
   *
   * Journal plein et rétention vraie : les événements entrants sont
   * perdus, sauf si `autoBackup` archive d'abord le journal sous
   * `Archive-<journal>-<horodatage>.evtx` et le vide. Rétention fausse :
   * l'entrée la plus ancienne cède la place. Rend faux quand l'entrée
   * doit être abandonnée.
   */
  private makeRoom(meta: EventLogMetadata, now: Date): boolean {
    const capacity = this.capacityOf(meta);
    if (meta.entries.length < capacity) return true;
    if (meta.overflow !== 'DoNotOverwrite') {
      this.resizeRecords(meta, -recordBytesOf(meta.entries.splice(0, meta.entries.length - capacity + 1)));
      return true;
    }
    if (meta.autoBackup !== true) return false;
    this.archiveFullLog(meta, now);
    return true;
  }

  private archiveFullLog(meta: EventLogMetadata, now: Date): void {
    if (this.fs !== null) {
      const directory = this.evtxPathOf(meta).replace(/\\[^\\]*$/, '');
      const name = `Archive-${evtxFileName(meta.logName).replace(/\.evtx$/, '')}-${archiveStamp(now)}.evtx`;
      this.fs.createFile(`${directory}\\${name}`, renderEvtx(meta));
    }
    meta.entries = [];
    this.recordBytes.set(meta, 0);
  }

  private clearedHook: ((logName: string, backupPath: string | null) => void) | null = null;
  private sourceRegisteredHook: ((logName: string, source: string) => void) | null = null;
  private readonly announcedSources = new Set<string>();

  /**
   * Le service EventLog consigne lui-même l'effacement d'un journal
   * (1102 dans Security, 104 dans System) : quel que soit l'outil qui
   * efface — `wevtutil cl`, `Clear-EventLog`, l'observateur — la trace
   * naît ici, une seule fois.
   */
  attachClearedHook(hook: (logName: string, backupPath: string | null) => void): void {
    this.clearedHook = hook;
  }

  attachSourceRegisteredHook(hook: (logName: string, source: string) => void): void {
    this.sourceRegisteredHook = hook;
  }

  private callerToken: (() => ReadonlySet<string>) | null = null;

  attachCallerToken(token: () => ReadonlySet<string>): void {
    this.callerToken = token;
  }

  callerMay(logName: string, right: ChannelRight): boolean {
    const status = this.callerToken === null ? null : this.getLogStatus(logName);
    return status === null || this.callerToken === null || channelGrants(status.channelAccess, this.callerToken(), right);
  }

  private announceSource(logName: string, source: string): void {
    if (this.sourceRegisteredHook === null) return;
    const key = `${logName}\\${source}`.toLowerCase();
    if (this.announcedSources.has(key)) return;
    this.announcedSources.add(key);
    this.sourceRegisteredHook?.(logName, source);
  }

  announceExistingSources(): void {
    for (const meta of this.logs.values()) {
      for (const entry of meta.entries) this.announceSource(meta.logName, entry.source);
      for (const source of meta.sources ?? []) this.announceSource(meta.logName, source);
    }
  }

  clearEventLog(logName: string, backupPath: string | null = null): string {
    const key = logName.toLowerCase();
    const meta = this.logs.get(key);
    if (!meta) return `Clear-EventLog : No log with name "${logName}" was found.`;
    meta.entries = [];
    this.materialize();
    this.clearedHook?.(meta.logName, backupPath);
    return '';
  }

  newEventLog(logName: string, source: string, enabled = true): string {
    // Register source — in reality this creates a registry entry.
    // We just silently accept it (or create the log if missing).
    const key = logName.toLowerCase();
    if (!this.logs.has(key)) {
      this.logs.set(key, {
        logName,
        created: new Date(this.now()),
        maxSizeKB: 1028,
        overflow: 'OverwriteAsNeeded',
        entries: [],
        enabled,
      });
    }
    const meta = this.logs.get(key)!;
    if (!(meta.sources ?? []).some((known) => known.toLowerCase() === source.toLowerCase())) meta.sources = [...(meta.sources ?? []), source];
    this.announceSource(meta.logName, source);
    return '';
  }

  limitEventLog(logName: string, opts: { maximumSizeKB?: number; overflowAction?: EventLogMetadata['overflow'] } = {}): string {
    const key = logName.toLowerCase();
    const meta = this.logs.get(key);
    if (!meta) return `Limit-EventLog : No log with name "${logName}" was found.`;
    if (opts.maximumSizeKB !== undefined) meta.maxSizeKB = opts.maximumSizeKB;
    if (opts.overflowAction !== undefined) meta.overflow = opts.overflowAction;
    return '';
  }

  /**
   * True when `logName` has reached its (derived) entry-count cap AND its
   * retention policy forbids overwriting — the two preconditions real
   * Windows checks before halting on `CrashOnAuditFail`
   * (PRD-Auditpol.md §2.1 P10).
   */
  isFullAndProtected(logName: string): boolean {
    const meta = this.logs.get(logName.toLowerCase());
    if (!meta) return false;
    if (meta.overflow !== 'DoNotOverwrite') return false;
    return meta.entries.length >= this.capacityOf(meta);
  }

  // ─── Get-WinEvent ─────────────────────────────────────────────────

  getWinEventList(): string {
    const lines: string[] = ['', 'LogName                                  RecordCount', '-------                                  -----------'];
    for (const [, meta] of this.logs) {
      lines.push(`${padToWidth(meta.logName, 41)}${padToWidth(String(meta.entries.length), 11, 'right')}`);
    }
    return lines.join('\n') + '\n';
  }

  getWinEvent(logName: string, maxEvents?: number): string {
    const key = logName.toLowerCase();
    const meta = this.logs.get(key);
    if (!meta) return `Get-WinEvent : No events were found that match the specified selection criteria.`;

    let entries = [...meta.entries].reverse();
    if (maxEvents !== undefined) entries = entries.slice(0, maxEvents);
    if (entries.length === 0) return 'Get-WinEvent : No events were found that match the specified selection criteria.';

    const lines: string[] = [
      '',
      'TimeCreated                     Id LevelDisplayName Message',
      '-----------                     -- ---------------- -------',
    ];
    for (const e of entries) {
      const time = e.timeGenerated.toISOString().replace('T', ' ').substring(0, 19);
      const level = e.entryType === 'Error' ? 'Error' :
        e.entryType === 'Warning' ? 'Warning' : 'Information';
      const msg = e.message.substring(0, 30) + '...';
      lines.push(`${padToWidth(time, 32)}${padToWidth(String(e.eventId), 4, 'right')} ${padToWidth(level, 17)}${msg}`);
    }
    return lines.join('\n') + '\n';
  }

  // ─── Helpers ──────────────────────────────────────────────────────

  private formatTime(d: Date): string {
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hr = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${mo}/${day} ${hr}:${min}`;
  }
}

/**
 * Render an event log to the text representation written to its `.evtx`
 * file. Real `.evtx` is a binary format; the simulator keeps a faithful,
 * `type`-able plain-text projection of the record stream instead.
 */
function renderEvtx(meta: EventLogMetadata): string {
  return evtxHeader(meta) + meta.entries.map(renderRecord).join('');
}

function evtxHeader(meta: EventLogMetadata): string {
  return `# Windows Event Log: ${meta.logName}\n# Records: ${meta.entries.length}  MaxSize: ${meta.maxSizeKB} KB  Retention: ${meta.overflow}\n`;
}

function renderRecord(e: EventLogEntry): string {
  return `\nRecord #${e.index}  ${e.timeGenerated.toISOString()}  [${e.entryType}]\n`
    + `  Source: ${e.source}  Event ID: ${e.eventId}  Category: ${e.category}\n`
    + `  ${e.message.split('\n')[0]}\n`;
}

const recordBytesOf = (entries: readonly EventLogEntry[]): number => entries.reduce((bytes, entry) => bytes + renderRecord(entry).length, 0);
