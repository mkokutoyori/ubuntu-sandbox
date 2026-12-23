import type { TcpStack } from '@/network/tcp/TcpStack';
import type { WsusClientIdentity } from '../server/wsus/WsusRole';
import { definitionsFromWsus, downloadWsusUpdate, reportToWsus, syncWithWsus } from '../server/wsus/WsusRole';
import {
  commitPendingUpdates, currentBuild, markUpdatePending, pendingUpdates, installedUpdates, rebootPending, updateBuildRevision, type WritableServicingRegistry,
} from './InstalledUpdates';
import { parseUpdateCriteria } from './UpdateSearchCriteria';
import { categoryIdOf, updateByKb, updateIdOf, updateTitle, type CumulativeUpdate } from './WindowsReleases';
import {
  automaticInstallSchedule, detectionIntervalHours, downloadsAutomatically, intranetUpdateServer, keepsLoggedOnUsers, requestedTargetGroup, scheduleCovers,
} from './WindowsUpdatePolicy';

export const WUA_ERROR = {
  accessDenied: '0x80070005',
  serviceDisabled: '0x80070422',
  nameNotResolved: '0x8024402C',
  timeout: '0x80072EE2',
  invalidCriteria: '0x80240032',
  notDownloaded: '0x80246007',
  unavailable: '0x80240034',
} as const;

const PUBLIC_SERVICE_HOST = 'fe2.update.microsoft.com';
const UPDATE_SERVICE = 'wuauserv';
const TRANSFER_SERVICE = 'BITS';
const INSTALLER_SERVICE = 'TrustedInstaller';
const DOWNLOAD_FOLDER = 'C:\\Windows\\SoftwareDistribution\\Download';
const RESTART_WARNING_MS = 15 * 60_000;
const HOUR_MS = 3_600_000;
const HOURS_IN_A_WEEK = 168;

const EVENT = { installed: 19, installStarted: 43, downloadStarted: 44 } as const;

export class WindowsUpdateError extends Error {
  constructor(readonly hresult: string) { super(`Exception from HRESULT: ${hresult}`); }
}

export interface OfferedUpdate {
  readonly kbId: string;
  readonly title: string;
  readonly updateId: string;
  readonly categoryId: string;
  readonly classification: string;
  readonly releasedOn: string;
  readonly installed: boolean;
  readonly downloaded: boolean;
  readonly rebootRequired: boolean;
}

export interface UpdateOperationResult {
  readonly succeeded: boolean;
  readonly hresult: string | null;
}

export interface WindowsUpdateHost {
  readonly registry: WritableServicingRegistry;
  readonly tcp: () => TcpStack;
  readonly resolve: (name: string) => string | null;
  readonly identity: () => Pick<WsusClientIdentity, 'computer' | 'operatingSystem'>;
  readonly nowMs: () => number;
  readonly localTime: (atMs: number) => { weekday: number; hour: number };
  readonly isAdmin: () => boolean;
  readonly startService: (name: string) => boolean;
  readonly readFile: (path: string) => string | null;
  readonly writeFile: (path: string, content: string) => void;
  readonly record: (eventId: number, message: string, data: Record<string, string>) => void;
  readonly refreshDefinitions: () => void;
  readonly restart: () => void;
}

export class WindowsUpdateAgent {
  private lastDetectionMs: number | null = null;
  private lastScheduledHour: number | null = null;
  private restartAtMs: number | null = null;

  constructor(private readonly host: WindowsUpdateHost) {}

  get rebootRequired(): boolean { return rebootPending(this.host.registry); }

  search(criteria: string): OfferedUpdate[] {
    const accepts = parseUpdateCriteria(criteria);
    if (accepts === null) throw new WindowsUpdateError(WUA_ERROR.invalidCriteria);
    const { registry } = this.host;
    const offered = this.queryServer();
    const pending = new Set(pendingUpdates(registry).map((update) => update.kbId));
    const held = [...installedUpdates(registry).map((update) => update.hotFixId), ...pending];
    const known = [...new Set([...held, ...offered])].flatMap((kbId) => updateByKb(kbId) ?? []);
    return known
      .map((update) => this.describe(update, { installed: held.includes(update.kbId) && !pending.has(update.kbId), pending: pending.has(update.kbId) }))
      .filter(accepts);
  }

  download(kbId: string): UpdateOperationResult {
    this.requireAdmin();
    return this.transfer(kbId);
  }

  private transfer(kbId: string): UpdateOperationResult {
    const update = updateByKb(kbId);
    if (update === null) return { succeeded: false, hresult: WUA_ERROR.unavailable };
    if (this.isDownloaded(kbId)) return { succeeded: true, hresult: null };
    this.start(TRANSFER_SERVICE);
    this.host.record(EVENT.downloadStarted, 'Windows Update started downloading an update.', { updateTitle: updateTitle(update) });
    const server = this.server();
    const content = downloadWsusUpdate(this.host.tcp(), server.address, server.port, kbId);
    if (content === null) return { succeeded: false, hresult: WUA_ERROR.unavailable };
    this.host.writeFile(this.pathOf(kbId), content);
    return { succeeded: true, hresult: null };
  }

  install(kbId: string): UpdateOperationResult {
    this.requireAdmin();
    return this.stage(kbId);
  }

  private stage(kbId: string): UpdateOperationResult {
    const update = updateByKb(kbId);
    if (update === null || !this.isDownloaded(kbId)) return { succeeded: false, hresult: WUA_ERROR.notDownloaded };
    const title = updateTitle(update);
    this.start(INSTALLER_SERVICE);
    this.host.record(EVENT.installStarted, `Installation Started: Windows has started installing the following update: ${title}`, { updateTitle: title });
    markUpdatePending(this.host.registry, update);
    this.quietly(() => this.report());
    return { succeeded: true, hresult: null };
  }

  completeAtBoot(): void {
    this.restartAtMs = null;
    for (const update of commitPendingUpdates(this.host.registry, this.host.nowMs())) {
      const title = updateTitle(update);
      this.host.record(EVENT.installed, `Installation Successful: Windows successfully installed the following update: ${title}`, { updateTitle: title });
    }
  }

  tick(): void {
    const now = this.host.nowMs();
    if (this.restartAtMs !== null && now >= this.restartAtMs) {
      this.restartAtMs = null;
      this.host.restart();
      return;
    }
    const { registry } = this.host;
    if (!downloadsAutomatically(registry)) { this.lastDetectionMs = null; return; }
    if (this.lastDetectionMs === null || now - this.lastDetectionMs >= detectionIntervalHours(registry) * HOUR_MS) {
      this.lastDetectionMs = now;
      this.quietly(() => this.fetchApplicable());
      this.host.refreshDefinitions();
    }
    const schedule = automaticInstallSchedule(registry);
    const { weekday, hour } = this.host.localTime(now);
    const currentHour = Math.floor(now / HOUR_MS);
    if (schedule === null || !scheduleCovers(schedule, weekday, hour) || this.lastScheduledHour === currentHour) return;
    this.lastScheduledHour = currentHour;
    this.quietly(() => this.installOnSchedule());
  }

  nextDueMs(): number {
    const now = this.host.nowMs();
    const restart = this.restartAtMs ?? Infinity;
    const schedule = automaticInstallSchedule(this.host.registry);
    if (schedule === null) return restart;
    const nextHour = (Math.floor(now / HOUR_MS) + 1) * HOUR_MS;
    const hours = Array.from({ length: HOURS_IN_A_WEEK }, (_, index) => nextHour + index * HOUR_MS);
    const install = hours.find((atMs) => {
      const { weekday, hour } = this.host.localTime(atMs);
      return scheduleCovers(schedule, weekday, hour);
    });
    return Math.min(restart, install ?? Infinity);
  }

  private installOnSchedule(): void {
    for (const kbId of this.fetchApplicable()) this.stage(kbId);
    if (!this.rebootRequired) return;
    if (keepsLoggedOnUsers(this.host.registry)) return;
    this.restartAtMs = this.host.nowMs() + RESTART_WARNING_MS;
  }

  private fetchApplicable(): string[] {
    return this.search('IsInstalled=0 and RebootRequired=0')
      .filter((update) => this.transfer(update.kbId).succeeded)
      .map((update) => update.kbId);
  }

  private quietly(work: () => void): void {
    try { work(); } catch (error) { if (!(error instanceof WindowsUpdateError)) throw error; }
  }

  private queryServer(): string[] {
    this.start(UPDATE_SERVICE);
    const server = this.server();
    const answer = syncWithWsus(this.host.tcp(), server.address, server.port, this.clientIdentity());
    if (answer === null) throw new WindowsUpdateError(WUA_ERROR.timeout);
    return answer;
  }

  intranetDefinitions(current: string): { version: string } | { error: string } {
    return this.definitionsThrough(() => {
      this.start(UPDATE_SERVICE);
      const { address, port } = this.server();
      const answer = definitionsFromWsus(this.host.tcp(), address, port, { ...this.clientIdentity(), definitions: current });
      if (answer === null) throw new WindowsUpdateError(WUA_ERROR.timeout);
      if (answer.version === null) return current;
      reportToWsus(this.host.tcp(), address, port, { ...this.clientIdentity(), definitions: answer.version });
      return answer.version;
    });
  }

  publicDefinitions(): { version: string } | { error: string } {
    return this.definitionsThrough(() => {
      throw new WindowsUpdateError(this.host.resolve(PUBLIC_SERVICE_HOST) === null ? WUA_ERROR.nameNotResolved : WUA_ERROR.timeout);
    });
  }

  private definitionsThrough(fetch: () => string): { version: string } | { error: string } {
    try { return { version: fetch() }; } catch (error) {
      if (error instanceof WindowsUpdateError) return { error: error.hresult };
      throw error;
    }
  }

  private report(): void {
    const server = this.server();
    reportToWsus(this.host.tcp(), server.address, server.port, this.clientIdentity());
  }

  private clientIdentity(): WsusClientIdentity {
    const { registry } = this.host;
    return { ...this.host.identity(), build: currentBuild(registry), revision: updateBuildRevision(registry), targetGroup: requestedTargetGroup(registry) };
  }

  private server(): { address: string; port: number } {
    const intranet = intranetUpdateServer(this.host.registry);
    const address = this.host.resolve(intranet?.host ?? PUBLIC_SERVICE_HOST);
    if (address === null) throw new WindowsUpdateError(WUA_ERROR.nameNotResolved);
    if (intranet === null) throw new WindowsUpdateError(WUA_ERROR.timeout);
    return { address, port: intranet.port };
  }

  private start(service: string): void {
    if (!this.host.startService(service)) throw new WindowsUpdateError(WUA_ERROR.serviceDisabled);
  }

  private requireAdmin(): void {
    if (!this.host.isAdmin()) throw new WindowsUpdateError(WUA_ERROR.accessDenied);
  }

  private pathOf(kbId: string): string { return `${DOWNLOAD_FOLDER}\\${kbId}.cab`; }

  isDownloaded(kbId: string): boolean { return this.host.readFile(this.pathOf(kbId)) !== null; }

  private describe(update: CumulativeUpdate, state: { installed: boolean; pending: boolean }): OfferedUpdate {
    return {
      kbId: update.kbId, title: updateTitle(update), updateId: updateIdOf(update), categoryId: categoryIdOf(update),
      classification: 'Security Updates', releasedOn: update.releasedOn,
      installed: state.installed, downloaded: this.isDownloaded(update.kbId), rebootRequired: state.pending,
    };
  }
}
