import { WIN32_MESSAGES } from '../Win32Messages';
import type { FileActor, FileContentInspector, WinDirEntry } from '../WindowsFileSystem';
import { parseRegistryAddress } from '../PSRegistryProvider';
import { readRegistryValue } from '../registryValue';
import { uuidFromSeed } from '../../host/hardware/HardwareIdentity';
import { definitionVersionAt, KNOWN_THREATS, releaseAt, threatById, threatIn, type AntimalwareRelease, type MalwareThreat } from './DefenderCatalog';
import {
  actionTaken, changeBlocked, itemRestored, configurationChanged, definitionsUpdateFailed, definitionsUpdated, malwareDetected, realTimeProtection,
  scanFinished, scanStarted, type DefenderEvent, type ScanFacts,
} from './DefenderEvents';
import { DEFENDER_KEY, DefenderPreferences, defenderSetting, describeSetting, THREAT_ACTIONS, type DefenderRegistry, type DefenderValue, type SettingChange } from './DefenderSettings';

export const DEFENDER_SERVICE = 'WinDefend';
const DEFENDER_DATA = 'C:\\ProgramData\\Microsoft\\Windows Defender';
const HISTORY = `${DEFENDER_DATA}\\Scans\\History\\Service\\DetectionHistory`;
const QUARANTINE = `${DEFENDER_DATA}\\Quarantine\\ResourceData`;
const SCAN_RECORD = `${DEFENDER_DATA}\\Scans\\History\\Results\\LastScans`;
const SIGNATURES_KEY = `${DEFENDER_KEY}\\Signature Updates`;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const NEVER = 0xffffffff;
const QUICK_SCAN_FOLDERS = ['C:\\Windows\\Temp', 'C:\\Windows\\System32', 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\StartUp'];
const STARTUP_FOLDER = 'AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup';
const SYSTEM_ACCOUNT = 'NT AUTHORITY\\SYSTEM';

export const DETECTION_SOURCE = { user: { id: 1, name: 'User' }, system: { id: 2, name: 'System' }, realTime: { id: 3, name: 'Real-Time Protection' } } as const;
type DetectionSource = typeof DETECTION_SOURCE[keyof typeof DETECTION_SOURCE];

const STATUS = { detected: 1, quarantined: 3, removed: 4, allowed: 5 } as const;

export type ScanKind = 'QuickScan' | 'FullScan' | 'CustomScan';
const SCAN_PARAMETERS: Readonly<Record<ScanKind, string>> = { QuickScan: 'Quick Scan', FullScan: 'Full Scan', CustomScan: 'Custom Scan' };

export interface MalwareDetection {
  readonly detectionId: string;
  readonly rank: number;
  readonly threatId: number;
  readonly path: string;
  readonly user: string;
  readonly process: string;
  readonly sourceId: number;
  readonly detectedAtMs: number;
  readonly changedAtMs: number;
  readonly remediatedAtMs: number | null;
  readonly statusId: number;
  readonly actionId: number;
  readonly productVersion: string;
}

interface ScanMoment { readonly startMs: number; readonly endMs: number; readonly sourceId: number }
type ScanRecord = Partial<Record<'QuickScan' | 'FullScan', ScanMoment>>;

export interface DefenderFiles {
  readFile(path: string): { ok: boolean; content?: string };
  createFile(path: string, content: string): { ok: boolean };
  deleteFile(path: string): { ok: boolean };
  mkdirp(path: string): unknown;
  isDirectory(path: string): boolean;
  isFile(path: string): boolean;
  canonicalPath(path: string): string;
  listDirectory(path: string): WinDirEntry[];
  listDirectoryRecursive(path: string): { path: string; entries: WinDirEntry[] }[];
  listDrives(): string[];
  restrictToSystemAndAdministrators(path: string): boolean;
}

export type DefinitionFetch = { readonly version: string } | { readonly error: string };

export interface DefenderHost {
  readonly registry: DefenderRegistry;
  readonly files: () => DefenderFiles;
  readonly serviceRunning: () => boolean;
  readonly tamperProtected: () => boolean;
  readonly factoryDefinitionsMs: () => number;
  readonly nowMs: () => number;
  readonly minuteOfDay: (atMs: number) => { readonly weekday: number; readonly minute: number };
  readonly actor: () => FileActor;
  readonly record: (event: DefenderEvent) => void;
  readonly definitionSources: Readonly<Record<string, (current: string) => DefinitionFetch>>;
}

const UP_TO_DATE_DAYS = 7;

export interface SettingOutcome { readonly blocked: boolean }

export class DefenderEngine implements FileContentInspector {
  readonly preferences: DefenderPreferences;
  private sequence = 0;
  private lastDefinitionCheckMs: number | null = null;
  private lastScheduledMinute: number | null = null;

  constructor(private readonly host: DefenderHost) {
    this.preferences = new DefenderPreferences(host.registry);
  }

  get enabled(): boolean { return this.host.serviceRunning(); }
  get realTimeProtection(): boolean { return this.enabled && !this.preferences.flag('DisableRealtimeMonitoring'); }
  get tamperProtected(): boolean { return this.host.tamperProtected(); }

  get definitions(): string { return String(this.signature('AVSignatureVersion') ?? definitionVersionAt(this.host.factoryDefinitionsMs())); }
  get definitionsUpdatedAtMs(): number { return Number(this.signature('SignaturesLastUpdated') ?? this.host.factoryDefinitionsMs()); }
  get definitionsOutOfDate(): boolean { return this.ageInDays(this.definitionsUpdatedAtMs) > UP_TO_DATE_DAYS; }
  get platform(): AntimalwareRelease {
    return { platform: releaseAt(this.host.factoryDefinitionsMs()).platform, engine: releaseAt(this.definitionsUpdatedAtMs).engine };
  }

  written(path: string, content: string, actor?: FileActor): void {
    const threat = threatIn(content);
    if (threat !== null && this.watches(path, actor)) this.handle(threat, path, content, DETECTION_SOURCE.realTime, actor);
  }

  refusesToOpen(path: string, content: string, actor?: FileActor): string | null {
    const threat = threatIn(content);
    if (threat === null || !this.watches(path, actor) || this.actionFor(threat) === THREAT_ACTIONS.Allow) return null;
    this.handle(threat, path, content, DETECTION_SOURCE.realTime, actor);
    return WIN32_MESSAGES.get(225)!;
  }

  private watches(path: string, actor: FileActor = this.host.actor()): boolean {
    return this.realTimeProtection && !this.excluded(path) && !this.excludedProcess(actor.process);
  }

  excluded(path: string): boolean {
    const wanted = path.toLowerCase();
    if (wanted.startsWith(`${DEFENDER_DATA.toLowerCase()}\\`)) return true;
    const extension = /\.([^.\\]+)$/.exec(wanted)?.[1];
    if (this.preferences.list('ExclusionExtension').some((entry) => entry.toLowerCase().replace(/^\./, '') === extension)) return true;
    return this.preferences.list('ExclusionPath').some((entry) => coversPath(entry, wanted));
  }

  private excludedProcess(process: string): boolean {
    const image = process.toLowerCase();
    return this.preferences.list('ExclusionProcess').some((entry) => {
      const wanted = entry.toLowerCase();
      return wanted.includes('\\') ? coversPath(entry, image) : image.endsWith(`\\${wanted}`) || image === wanted;
    });
  }

  private actionFor(threat: MalwareThreat): number {
    return this.preferences.number(threat.severity.setting) || THREAT_ACTIONS.Quarantine;
  }

  private handle(threat: MalwareThreat, path: string, content: string, source: DetectionSource, actor: FileActor = this.host.actor()): void {
    const canonical = this.host.files().canonicalPath(path);
    const facts = {
      threat, resource: `file:_${canonical}`, source: source.name, user: actor.user, process: actor.process,
      definitions: this.definitions, release: this.platform,
    };
    const now = this.host.nowMs();
    const pending = this.detections().find((known) => known.statusId === STATUS.detected && known.path.toLowerCase() === canonical.toLowerCase());
    const actionId = this.actionFor(threat);
    if (pending !== undefined && actionId === THREAT_ACTIONS.NoAction) return;
    const detectionId = pending?.detectionId ?? `{${uuidFromSeed(`detection:${canonical}:${now}:${this.sequence++}`).toUpperCase()}}`;
    if (pending === undefined) this.host.record(malwareDetected(facts));
    const detection: MalwareDetection = {
      detectionId, rank: pending?.rank ?? Math.max(0, ...this.detections().map(({ rank }) => rank)) + 1, threatId: threat.id, path: canonical, user: actor.user, process: actor.process, sourceId: source.id,
      detectedAtMs: pending?.detectedAtMs ?? now, changedAtMs: now, remediatedAtMs: null, statusId: STATUS.detected,
      actionId: THREAT_ACTIONS.NoAction, productVersion: this.platform.platform,
    };
    this.remember(this.apply(detection, actionId, content));
    const action = Object.entries(THREAT_ACTIONS).find(([, id]) => id === actionId)?.[0] ?? 'Quarantine';
    this.host.record(actionTaken(facts, action === 'NoAction' ? 'No Action' : action));
  }

  private apply(detection: MalwareDetection, actionId: number, content: string): MalwareDetection {
    const files = this.host.files();
    const settled = { ...detection, actionId, remediatedAtMs: detection.changedAtMs };
    switch (actionId) {
      case THREAT_ACTIONS.Allow: return { ...settled, statusId: STATUS.allowed };
      case THREAT_ACTIONS.NoAction: case THREAT_ACTIONS.None: return detection;
      case THREAT_ACTIONS.Remove: case THREAT_ACTIONS.Clean:
        files.deleteFile(detection.path);
        return { ...settled, statusId: STATUS.removed };
      default:
        this.store(`${QUARANTINE}\\${detection.detectionId}`, btoa(content));
        files.deleteFile(detection.path);
        return { ...settled, actionId: THREAT_ACTIONS.Quarantine, statusId: STATUS.quarantined };
    }
  }

  scan(kind: ScanKind, path: string | null, source: DetectionSource = DETECTION_SOURCE.user, actor: FileActor = this.host.actor()): void {
    const startMs = this.host.nowMs();
    const facts: ScanFacts = {
      id: `{${uuidFromSeed(`scan:${startMs}:${this.sequence++}`).toUpperCase()}}`, parameters: SCAN_PARAMETERS[kind],
      resources: path === null ? '' : `folder:_${path}`, user: actor.user,
    };
    if (this.preferences.flag('CheckForSignaturesBeforeRunningScan')) this.updateDefinitions();
    this.host.record(scanStarted(facts));
    for (const target of this.targetsOf(kind, path)) this.scanTree(target, source, actor);
    this.host.record(scanFinished(facts));
    if (kind !== 'CustomScan') this.store(SCAN_RECORD, JSON.stringify({ ...this.scans(), [kind]: { startMs, endMs: this.host.nowMs(), sourceId: source.id } }));
  }

  private targetsOf(kind: ScanKind, path: string | null): string[] {
    if (path !== null) return [path];
    if (kind === 'FullScan') return this.host.files().listDrives().map((drive) => `${drive.replace(/[:\\]+$/, '')}:\\`);
    const profiles = this.host.files().listDirectory('C:\\Users').filter(({ entry }) => entry.type === 'directory');
    return [...QUICK_SCAN_FOLDERS, ...profiles.map(({ name }) => `C:\\Users\\${name}\\${STARTUP_FOLDER}`)];
  }

  private scanTree(target: string, source: DetectionSource, actor: FileActor): void {
    const files = this.host.files();
    const suspects = files.isFile(target)
      ? this.suspect(target, files.listDirectory(parentOf(target)).find(({ name }) => name.toLowerCase() === leafOf(target).toLowerCase())!)
      : files.isDirectory(target)
        ? files.listDirectoryRecursive(target).flatMap(({ path, entries }) => entries.flatMap((entry) => this.suspect(`${path.replace(/\\$/, '')}\\${entry.name}`, entry)))
        : [];
    for (const { path, content, threat } of suspects) this.handle(threat, path, content, source, { ...actor, process: 'Unknown' });
  }

  private suspect(path: string, { entry }: WinDirEntry): { path: string; content: string; threat: MalwareThreat }[] {
    if (entry.type !== 'file' || entry.size > LARGEST_KNOWN_THREAT || this.excluded(path)) return [];
    const threat = threatIn(entry.content);
    return threat === null ? [] : [{ path, content: entry.content, threat }];
  }

  detections(): MalwareDetection[] {
    return this.host.files().listDirectory(HISTORY).flatMap(({ entry }) => parsed<MalwareDetection>(entry.content))
      .sort((left, right) => left.rank - right.rank);
  }

  detectedThreats(): { threat: MalwareThreat; detections: MalwareDetection[] }[] {
    const seen = this.detections();
    return KNOWN_THREATS.map((threat) => ({ threat, detections: seen.filter(({ threatId }) => threatId === threat.id) }))
      .filter(({ detections }) => detections.length > 0);
  }

  isActive(detection: MalwareDetection): boolean {
    return detection.statusId === STATUS.detected && this.host.files().isFile(detection.path);
  }

  removeActiveThreats(): void {
    for (const detection of this.detections().filter((entry) => this.isActive(entry))) {
      const now = this.host.nowMs();
      this.remember(this.apply({ ...detection, changedAtMs: now }, THREAT_ACTIONS.Remove, ''));
    }
  }

  quarantined(): MalwareDetection[] {
    return this.detections().filter(({ statusId, detectionId }) => statusId === STATUS.quarantined && this.host.files().isFile(`${QUARANTINE}\\${detectionId}`));
  }

  restore(detection: MalwareDetection, folder: string | null): boolean {
    const files = this.host.files();
    const kept = files.readFile(`${QUARANTINE}\\${detection.detectionId}`);
    if (!kept.ok) return false;
    const destination = folder === null ? detection.path : `${folder.replace(/\\$/, '')}\\${leafOf(detection.path)}`;
    const actor = this.host.actor();
    if (!files.isDirectory(parentOf(destination))) return false;
    if (folder === null) files.deleteFile(`${QUARANTINE}\\${detection.detectionId}`);
    this.host.record(itemRestored({
      threat: this.threatOf(detection), resource: `file:_${destination}`, source: '', user: actor.user, process: actor.process,
      definitions: this.definitions, release: this.platform,
    }));
    return files.createFile(destination, atob(kept.content ?? '')).ok;
  }

  threatOf(detection: MalwareDetection): MalwareThreat { return threatById(detection.threatId)!; }

  lastScan(kind: 'QuickScan' | 'FullScan'): ScanMoment | null { return this.scans()[kind] ?? null; }

  ageInDays(atMs: number | null): number {
    return atMs === null ? NEVER : Math.max(0, Math.floor((this.host.nowMs() - atMs) / DAY_MS));
  }

  change(name: string, apply: (preferences: DefenderPreferences) => SettingChange[], requested: DefenderValue): SettingOutcome {
    const setting = defenderSetting(name);
    if (this.host.tamperProtected() && setting.tamperProtected) {
      this.host.record(changeBlocked(describeSetting(setting, requested)));
      return { blocked: true };
    }
    const wasWatching = this.realTimeProtection;
    for (const { before, after } of apply(this.preferences)) this.host.record(configurationChanged(before, after));
    if (this.realTimeProtection !== wasWatching) this.host.record(realTimeProtection(this.realTimeProtection));
    return { blocked: false };
  }

  private sourcesInOrder(only: string | null): string[] {
    const order = only ?? String(this.preferences.read('SignatureFallbackOrder') ?? '');
    return order.split('|').map((source) => source.trim()).filter((source) => source !== '');
  }

  private fetchDefinitions(current: string, only: string | null): { source: string; fetched: DefinitionFetch } {
    let last = { source: '', fetched: { error: DEFINITION_SOURCE_UNAVAILABLE } as DefinitionFetch };
    for (const source of this.sourcesInOrder(only)) {
      const fetch = Object.entries(this.host.definitionSources).find(([name]) => name.toLowerCase() === source.toLowerCase())?.[1];
      last = { source, fetched: fetch?.(current) ?? { error: DEFINITION_SOURCE_UNAVAILABLE } };
      if ('version' in last.fetched) break;
    }
    return last;
  }

  updateDefinitions(only: string | null = null): string | null {
    const { user } = this.host.actor();
    const previous = this.definitions;
    const engine = this.platform.engine;
    this.lastDefinitionCheckMs = this.host.nowMs();
    const { source, fetched } = this.fetchDefinitions(previous, only);
    if ('error' in fetched) {
      this.host.record(definitionsUpdateFailed({ previous, user, engine, server: DEFINITION_SOURCE_LABELS[source.toLowerCase()] ?? source, code: fetched.error }));
      return fetched.error;
    }
    if (fetched.version === previous) return null;
    const address = parseRegistryAddress(SIGNATURES_KEY)!;
    this.host.registry.setValue(address, 'AVSignatureVersion', 'String', fetched.version);
    this.host.registry.setValue(address, 'SignaturesLastUpdated', 'QWord', this.host.nowMs());
    this.host.record(definitionsUpdated(fetched.version, previous, user, { current: this.platform.engine, previous: engine }));
    return null;
  }

  tick(): void {
    if (!this.enabled) return;
    this.purge();
    const now = this.host.nowMs();
    const interval = this.preferences.number('SignatureUpdateInterval') * HOUR_MS;
    if (interval > 0 && now - (this.lastDefinitionCheckMs ?? -Infinity) >= interval) this.updateDefinitions();
    const minute = Math.floor(now / MINUTE_MS);
    if (this.lastScheduledMinute === minute || !this.scanDueAt(now)) return;
    this.lastScheduledMinute = minute;
    this.scan(this.preferences.number('ScanParameters') === 2 ? 'FullScan' : 'QuickScan', null, DETECTION_SOURCE.system, { user: SYSTEM_ACCOUNT, process: 'Unknown' });
  }

  nextDueMs(): number {
    if (!this.enabled) return Infinity;
    const now = this.host.nowMs();
    const interval = this.preferences.number('SignatureUpdateInterval') * HOUR_MS;
    const update = interval === 0 || this.lastDefinitionCheckMs === null ? Infinity : this.lastDefinitionCheckMs + interval;
    return Math.min(update, this.nextScanMs(now));
  }

  private nextScanMs(now: number): number {
    const { minute } = this.host.minuteOfDay(now);
    const midnight = Math.floor(now / MINUTE_MS) * MINUTE_MS - minute * MINUTE_MS;
    const first = midnight + this.preferences.number('ScanScheduleTime') * MINUTE_MS;
    const days = Array.from({ length: 9 }, (_, index) => first + index * DAY_MS);
    return days.find((atMs) => atMs > now && this.scanDueAt(atMs)) ?? Infinity;
  }

  private scanDueAt(atMs: number): boolean {
    const day = this.preferences.number('ScanScheduleDay');
    const { weekday, minute } = this.host.minuteOfDay(atMs);
    return minute === this.preferences.number('ScanScheduleTime') && (day === 0 || day === weekday + 1);
  }

  private purge(): void {
    const files = this.host.files();
    const now = this.host.nowMs();
    const expired = (days: number, atMs: number): boolean => days > 0 && now - atMs >= days * DAY_MS;
    for (const detection of this.detections()) {
      if (expired(this.preferences.number('QuarantinePurgeItemsAfterDelay'), detection.changedAtMs)) files.deleteFile(`${QUARANTINE}\\${detection.detectionId}`);
      const held = files.isFile(`${QUARANTINE}\\${detection.detectionId}`);
      if (!held && !this.isActive(detection) && expired(this.preferences.number('ScanPurgeItemsAfterDelay'), detection.changedAtMs)) {
        files.deleteFile(`${HISTORY}\\${detection.detectionId}`);
      }
    }
  }

  private signature(name: string): unknown { return readRegistryValue(this.host.registry, SIGNATURES_KEY, name); }

  private scans(): ScanRecord {
    const stored = this.host.files().readFile(SCAN_RECORD);
    return stored.ok ? parsed<ScanRecord>(stored.content ?? '')[0] ?? {} : {};
  }

  private remember(detection: MalwareDetection): void { this.store(`${HISTORY}\\${detection.detectionId}`, JSON.stringify(detection)); }

  private store(path: string, content: string): void {
    const files = this.host.files();
    const folder = parentOf(path);
    if (!files.isDirectory(folder)) {
      files.mkdirp(folder);
      files.restrictToSystemAndAdministrators(folder);
    }
    files.createFile(path, content);
  }
}

const DEFINITION_SOURCE_UNAVAILABLE = '0x80070002';
const DEFINITION_SOURCE_LABELS: Readonly<Record<string, string>> = {
  internaldefinitionupdateserver: 'Internal security intelligence update server', microsoftupdateserver: 'Microsoft Update Server',
  mmpc: 'Microsoft Malware Protection Center', fileshares: 'File share',
};
const LARGEST_KNOWN_THREAT = 128;
const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('\\')) || path;
const leafOf = (path: string): string => path.slice(path.lastIndexOf('\\') + 1);

function parsed<T>(text: string): T[] {
  try { return [JSON.parse(text) as T]; } catch { return []; }
}

function coversPath(excluded: string, path: string): boolean {
  const pattern = excluded.toLowerCase().replace(/\\+$/, '').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^\\\\]*').replace(/\?/g, '[^\\\\]');
  return new RegExp(`^${pattern}(?:\\\\.*)?$`).test(path);
}
