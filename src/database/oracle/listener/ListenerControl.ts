/**
 * ListenerControl — stateful TNS listener for one Oracle instance.
 *
 * Single source of truth for:
 *  - the listener lifecycle (start/stop, real start date and uptime);
 *  - dynamic service registration (LREG): the advertised status is
 *    derived from the LIVE instance state, and no service at all when
 *    the instance is down;
 *  - per-handler connection counters (established / refused), advanced
 *    by @connect_identifier connections — local bequeath connections
 *    (`sqlplus / as sysdba`) never touch the listener, as in real Oracle;
 *  - the lsnrctl transcript bodies (status / services), which used to be
 *    hand-copied in three places with hardcoded counters and uptime.
 */
import { DEFAULT_HOST_CLOCK, hostOffsetLabel, hostWallDate, type OracleHostClock } from '../time/OracleHostClock';

import { listenerDiagnosticHome, LISTENER_BANNERS, ORACLE_CONFIG, ORACLE_ERRORS, TNS_ERRORS } from '../OracleConfig';
import type { InstanceState } from '../OracleInstance';
import { readNativeServicesOffer, type OfferReading } from '@/network/oracle-net/native/NativeServiceOffer';
import { readKeyword } from '@/network/oracle-net/wire/ConnectDescriptor';
import { renderDateFormat } from '../functions/dateFormatModel';
import {
  DEFAULT_LISTENER, LISTENER_PARAMETER_FILE, listenerAddresses, listenerEndpoint, listenerFileParameter, staticServicesOf, withSavedParameters,
  type ListenerEndpoint, type ListenerParameterFile,
} from './ListenerConfiguration';
import { ValidNodeChecking, type NodeCheckingReading, type NodeResolver } from './ValidNodeChecking';
import { ListenerSettings, traceLevelNumber, type ListenerSetting } from './ListenerSettings';

export type ListenerConnectOutcome = { ok: true } | { ok: false; error: string };

export type ListenerScanEvent = 'syn-probe' | 'tns-connect' | 'tns-status' | 'tns-invalid';

export interface ListenerScanLogEntry {
  readonly timestamp: string;
  readonly sourceIp: string;
  readonly destinationPort: number;
  readonly event: ListenerScanEvent;
}

export interface ListenerClient {
  readonly address: string;
  readonly port?: number;
  readonly connectData?: string;
}

export interface ListenerConnectionLogEntry {
  readonly timestamp: string;
  readonly sourceIp: string;
  readonly sourcePort: number | null;
  readonly connectData: string;
  readonly service: string;
  readonly requestedService: string;
  readonly result: 'established' | 'refused';
  readonly returnCode: number;
}

export interface ListenerLogEntry {
  readonly at: number;
  readonly messages: readonly string[];
}

const REFUSALS: Readonly<Record<number, string>> = {
  12514: TNS_ERRORS.TNS_12514,
  12528: TNS_ERRORS.TNS_12528,
};

export interface ListenerCommandLogEntry {
  readonly timestamp: string;
  readonly command: string;
  readonly returnCode: number;
  readonly clientHost: string | null;
  readonly listenerName: string;
  readonly error: string | null;
  readonly preceding: readonly string[];
}

export type ListenerDisplayMode = 'NORMAL' | 'COMPAT' | 'VERBOSE' | 'RAW';

const DEFAULT_PROCESS_ID = 2001;
const THREAD_BASE = 140_000_000_000_000;
const THREAD_STEP = 4_096;
const CONNECTION_REFUSED = 'Linux Error: 111: Connection refused';
const UNAUTHENTICATED = 1189;

function unresolvedHostNotice(host: string | null): string[] {
  return host === null ? [] : [`Error while resolving host ${host}`];
}
const CONNECTION_RESET = 'Linux Error: 104: Connection reset by peer';

const CONNECT_DATA_COMMANDS: ReadonlySet<string> = new Set(['status', 'services', 'servacls', 'reload', 'stop']);

function requestedServiceIn(connectData: string | undefined): string | undefined {
  return connectData === undefined ? undefined : readKeyword(connectData, 'SERVICE_NAME') ?? readKeyword(connectData, 'SID');
}

function formatListenerTimestamp(d: Date): string {
  return renderDateFormat(d, 'DD-MON-YYYY HH24:MI:SS');
}

interface HandlerCounters {
  established: number;
  refused: number;
}

export function listenerLaunchLines(parameterFile: string, diagnosticHome: string): string[] {
  return [
    `Starting ${ORACLE_CONFIG.HOME}/bin/tnslsnr: please wait...`, '',
    LISTENER_BANNERS.LISTENER,
    `System parameter file is ${parameterFile}`,
    `Log messages written to ${diagnosticHome}/alert/log.xml`,
  ];
}

export class ListenerControl {
  private _running = false;
  private _startedAt: Date | null = null;
  private readonly instanceHandler: HandlerCounters = { established: 0, refused: 0 };
  private readonly staticHandlers = new Map<string, HandlerCounters>();
  private _port: number = ORACLE_CONFIG.PORT;
  private _scanLog: ListenerScanLogEntry[] = [];
  private _connectionLog: ListenerConnectionLogEntry[] = [];
  private _noBanner = false;
  private _logSink: (() => void) | null = null;
  private _commandLog: ListenerCommandLogEntry[] = [];
  private readonly settings = new ListenerSettings();
  private _alias: string;
  private _parameterFile: ListenerParameterFile = { path: LISTENER_PARAMETER_FILE, content: null };
  private _endpoint: ListenerEndpoint = { host: '0.0.0.0', port: ORACLE_CONFIG.PORT };
  private _processId: number | null = null;
  private _traceOpen = false;
  private _registeredBeforeFreeze: string[] | null = null;
  private _nodeChecking = ValidNodeChecking.DISABLED;
  private _losesStaticServices = false;
  private readonly _journal: { at: number; messages: () => readonly string[] }[] = [];

  constructor(private readonly env: {
    name?: string;
    sid: () => string;
    instanceState: () => InstanceState;
    registeredServices?: () => string[];
    writeFile?: (path: string, content: string) => boolean;
    hostClock?: () => OracleHostClock;
    hostName?: () => string;
    readFile?: (path: string) => string | null;
    resolveHost?: NodeResolver;
  }) {
    this._alias = env.name ?? DEFAULT_LISTENER;
  }

  get name(): string { return this.env.name ?? DEFAULT_LISTENER; }
  get alias(): string { return this._alias; }
  get endpointHost(): string { return this._endpoint.host; }
  get parameterFile(): ListenerParameterFile { return this._parameterFile; }
  get processId(): number { return this._processId ?? DEFAULT_PROCESS_ID; }
  set processId(pid: number) { this._processId = pid; }

  private configure(file: ListenerParameterFile): void {
    this._parameterFile = file;
    const endpoint = listenerEndpoint(file, this._alias);
    if (endpoint === null) return;
    this._endpoint = endpoint;
    this.setPort(endpoint.port);
  }

  private clock(): OracleHostClock {
    return this.env.hostClock?.() ?? DEFAULT_HOST_CLOCK;
  }

  private now(): Date {
    return new Date(this.clock().nowMs());
  }

  private wallText(at: Date): string {
    return formatListenerTimestamp(hostWallDate(this.clock(), at.getTime()));
  }

  private dynamicServices(): string[] {
    if (this.serviceStatus() === null || !this.admitsRegistration()) return [];
    const offered = this.env.registeredServices?.() ?? [this.env.sid()];
    const frozen = this._registeredBeforeFreeze;
    return frozen === null ? offered : offered.filter(service => frozen.includes(service));
  }

  instanceWentDown(): void {
    if (this._registeredBeforeFreeze !== null) this._registeredBeforeFreeze = [];
  }

  private dynamicallyRegistered(service: string): boolean {
    return this.dynamicServices().some(s => s.toUpperCase() === service.toUpperCase());
  }

  private registeredServices(): string[] {
    const known = [...this.dynamicServices(), ...this.staticServices()];
    return known
      .filter((s, i) => known.findIndex(a => a.toUpperCase() === s.toUpperCase()) === i)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  private staticHandler(service: string): HandlerCounters {
    const key = service.toUpperCase();
    let counters = this.staticHandlers.get(key);
    if (!counters) {
      counters = { established: 0, refused: 0 };
      this.staticHandlers.set(key, counters);
    }
    return counters;
  }

  private allHandlers(): HandlerCounters[] {
    return [this.instanceHandler, ...this.staticHandlers.values()];
  }

  private staticServices(): string[] {
    return this._losesStaticServices ? [] : staticServicesOf(this._parameterFile, this._alias);
  }

  private staticallyRegistered(service: string): boolean {
    return this.staticServices().some(s => s.toUpperCase() === service.toUpperCase());
  }

  get running(): boolean { return this._running; }
  get port(): number { return this._port; }
  tcpsPort: number | null = null;
  setPort(p: number): void {
    if (Number.isFinite(p) && p > 0 && p < 65536) this._port = p;
  }
  get startedAt(): Date | null { return this._startedAt; }
  get established(): number { return this.allHandlers().reduce((sum, h) => sum + h.established, 0); }
  get refused(): number { return this.allHandlers().reduce((sum, h) => sum + h.refused, 0); }

  recordScanAttempt(sourceIp: string, event: ListenerScanEvent = 'syn-probe'): void {
    this._scanLog.push({
      timestamp: this.now().toISOString(),
      sourceIp, destinationPort: this._port, event,
    });
  }

  getScanLog(): readonly ListenerScanLogEntry[] { return [...this._scanLog]; }

  clearScanLog(): void { this._scanLog = []; }

  setLogSink(sink: () => void): void { this._logSink = sink; }

  getConnectionLog(): readonly ListenerConnectionLogEntry[] { return [...this._connectionLog]; }

  private recordConnection(client: ListenerClient, service: string, result: 'established' | 'refused', returnCode: number): void {
    const entry: ListenerConnectionLogEntry = {
      timestamp: this.now().toISOString(), sourceIp: client.address, sourcePort: client.port ?? null,
      connectData: client.connectData ?? `(SERVICE_NAME=${service})`,
      service: service.toUpperCase(), requestedService: requestedServiceIn(client.connectData) ?? service, result, returnCode,
    };
    this._connectionLog.push(entry);
    this._journal.push({ at: Date.parse(entry.timestamp), messages: () => this.connectionMessages(entry) });
    this._logSink?.();
  }

  recordPing(): void {
    if (!this.logStatus) return;
    const at = this.now().getTime();
    this._journal.push({ at, messages: () => [`${this.stamp(at)} * ping * 0`] });
    this._logSink?.();
  }

  get logStatus(): boolean { return this.settings.read('log_status') === 'ON'; }

  setting(name: ListenerSetting): string { return this.settings.read(name); }

  changeSetting(name: ListenerSetting, value: string, clientHost: string): void {
    this.recordCommand(name, 0, clientHost);
    this.settings.change(name, value);
    if (name === 'dynamic_registration') this.freezeRegistration(value === 'OFF');
    if (name === 'trc_level') this.openTrace();
  }

  trace(level: string, clientHost: string): string | null {
    const opened = traceLevelNumber(level) > 0;
    this.recordCommand('trace', 0, clientHost, null, opened ? [`Trace information written to ${this.traceFile()}`] : []);
    this.settings.change('trc_level', level);
    this.openTrace();
    return opened ? this.traceFile() : null;
  }

  private freezeRegistration(frozen: boolean): void {
    this._registeredBeforeFreeze = null;
    if (frozen) this._registeredBeforeFreeze = this.dynamicServices();
  }

  private openTrace(): void {
    if (this._traceOpen || traceLevelNumber(this.settings.read('trc_level')) === 0) return;
    this._traceOpen = this.env.writeFile?.(this.traceFile(), `Trace file ${this.traceFile()}\n`) ?? false;
  }

  diagnosticHome(): string {
    return listenerDiagnosticHome(this.env.hostName?.() ?? 'localhost', this._alias);
  }

  traceFile(): string {
    return `${this.diagnosticHome()}/trace/ora_${this.processId}_${THREAD_BASE + this.processId * THREAD_STEP}.trc`;
  }

  saveConfiguration(): { readonly backup: string } | null {
    const pending = this.settings.unsaved();
    if (pending.length === 0) return null;
    const { path, content } = this._parameterFile;
    const backup = path.replace(/\.ora$/, '.bak');
    const saved = withSavedParameters(content ?? '', this._alias, pending, this.wallText(this.now()));
    if (content !== null) this.env.writeFile?.(backup, content);
    this.env.writeFile?.(path, saved);
    this._parameterFile = { path, content: saved };
    this.settings.markSaved();
    return { backup };
  }

  reload(file: ListenerParameterFile): NodeCheckingReading {
    this._parameterFile = file;
    this.settings.reload(file, this._alias);
    const reading = this.readNodeChecking(file);
    this.adoptNodeChecking(reading);
    return reading;
  }

  nativeServices(): OfferReading {
    return readNativeServicesOffer(this.sqlnetBeside(this._parameterFile), 'SERVER');
  }

  private sqlnetBeside(file: ListenerParameterFile): string | null {
    const directory = file.path.slice(0, file.path.lastIndexOf('/'));
    return this.env.readFile?.(`${directory}/sqlnet.ora`) ?? null;
  }

  private readNodeChecking(file: ListenerParameterFile): NodeCheckingReading {
    return ValidNodeChecking.read(this.sqlnetBeside(file), (name) => this.env.resolveHost?.(name) ?? null);
  }

  private adoptNodeChecking(reading: NodeCheckingReading): void {
    this._losesStaticServices = !('checking' in reading);
    if ('checking' in reading) this._nodeChecking = reading.checking;
  }

  private instanceAddress(): string | null {
    return this.env.resolveHost?.(this.env.hostName?.() ?? 'localhost')?.toString() ?? null;
  }

  private admitsRegistration(): boolean {
    const address = this.instanceAddress();
    return address === null || this.admits(address);
  }

  requestRegistration(): void {
    const address = this.instanceAddress();
    if (this._running && address !== null && !this.admits(address)) this.recordRejectedNode(address);
  }

  admits(address: string): boolean {
    return this._nodeChecking.admits(address);
  }

  recordRejectedNode(address: string): void {
    if (!this.logStatus) return;
    const at = this.now().getTime();
    this._journal.push({
      at, messages: () => [
        `Incoming connection from ${address} rejected `, `${this.stamp(at)} * 12546`,
        TNS_ERRORS.TNS_12546, ` ${TNS_ERRORS.TNS_12560}`, `  ${TNS_ERRORS.TNS_00516}`, '',
      ],
    });
    this._logSink?.();
  }

  get restrictsAdministration(): boolean {
    return /^on$/i.test(listenerFileParameter(this._parameterFile, 'ADMIN_RESTRICTIONS', this._alias) ?? '');
  }

  recordCommand(
    command: string, returnCode: number, clientHost: string, error: string | null = null, preceding: readonly string[] = [], listenerName = this._alias,
  ): void {
    if (!this.logStatus) return;
    const entry: ListenerCommandLogEntry = {
      timestamp: this.now().toISOString(), command, returnCode,
      clientHost: CONNECT_DATA_COMMANDS.has(command) || returnCode === UNAUTHENTICATED ? clientHost : null,
      listenerName, error, preceding,
    };
    this._commandLog.push(entry);
    this._journal.push({ at: Date.parse(entry.timestamp), messages: () => this.commandMessages(entry) });
    this._logSink?.();
  }

  private versionCode(): number {
    return parseInt(ORACLE_CONFIG.VERSION, 10) * 0x1000000;
  }

  private stamp(at: number): string {
    return formatListenerTimestamp(hostWallDate(this.clock(), at));
  }

  private commandMessages(entry: ListenerCommandLogEntry): string[] {
    const cluster = entry.command === 'stop' ? '(CRS=ON)' : '';
    const data = entry.clientHost === null ? '' : `(CONNECT_DATA=(CID=(PROGRAM=)(HOST=${entry.clientHost})(USER=oracle))`
      + `(COMMAND=${entry.command})(ARGUMENTS=64)(SERVICE=${entry.listenerName})(VERSION=${this.versionCode()})${cluster}) * `;
    return [...entry.preceding, `${this.stamp(Date.parse(entry.timestamp))} * ${data}${entry.command} * ${entry.returnCode}`, ...(entry.error === null ? [] : [entry.error])];
  }

  private connectionMessages(entry: ListenerConnectionLogEntry): string[] {
    const refusal = REFUSALS[entry.returnCode];
    const port = entry.sourcePort === null ? '' : `(PORT=${entry.sourcePort})`;
    return [
      `${this.stamp(Date.parse(entry.timestamp))} * (CONNECT_DATA=${entry.connectData}) * (ADDRESS=(PROTOCOL=tcp)(HOST=${entry.sourceIp})${port})`
        + ` * establish * ${entry.requestedService} * ${entry.returnCode}`,
      ...(refusal === undefined ? [] : [refusal]),
    ];
  }

  getCommandLog(): readonly ListenerCommandLogEntry[] { return [...this._commandLog]; }

  logEntries(): ListenerLogEntry[] {
    return this._journal.map(({ at, messages }) => ({ at, messages: messages() })).sort((a, b) => a.at - b.at);
  }

  logText(entries: readonly ListenerLogEntry[], preceding?: ListenerLogEntry): string {
    const secondOf = (entry: ListenerLogEntry): number => Math.floor(entry.at / 1000);
    return entries.map((entry, index) => {
      const before = index === 0 ? preceding : entries[index - 1];
      const heading = before !== undefined && secondOf(before) === secondOf(entry) ? [] : [this.isoStamp(entry.at)];
      return `${[...heading, ...entry.messages].join('\n')}\n`;
    }).join('');
  }

  private isoStamp(at: number): string {
    return `${hostWallDate(this.clock(), at).toISOString().slice(0, -1)}000${hostOffsetLabel(this.clock())}`;
  }

  setNoBannerMode(enabled: boolean): void { this._noBanner = enabled; }

  isNoBannerMode(): boolean { return this._noBanner; }

  start(alias: string = this._alias, file: ListenerParameterFile = this._parameterFile): boolean {
    if (this._running) return false;
    this._alias = alias;
    this.configure(file);
    const nodes = this.readNodeChecking(file);
    this.adoptNodeChecking(nodes);
    if ('unresolved' in nodes) {
      this._journal.push({ at: this.now().getTime(), messages: () => this.failedStartNotice(nodes.unresolved) });
      this._logSink?.();
      return false;
    }
    this._running = true;
    this._startedAt = this.now();
    this._processId = null;
    this._traceOpen = false;
    this._registeredBeforeFreeze = null;
    this.settings.load(this._parameterFile, alias);
    this._journal.push({ at: this._startedAt.getTime(), messages: () => this.startupNotice() });
    return true;
  }

  startTranscript(): string[] {
    return [
      ...listenerLaunchLines(this._parameterFile.path, this.diagnosticHome()),
      ...this.endpoints().map(endpoint => `Listening on: ${endpoint}`), '',
      `Connecting to ${(listenerAddresses(this._parameterFile, this._alias) ?? this.endpoints())[0]}`,
      ...this.statusBody(),
    ];
  }

  failedStartTranscript(): string[] {
    return [
      ...listenerLaunchLines(this._parameterFile.path, this.diagnosticHome()), ...this.endpointFailure(), '', '',
      'Listener failed to start. See the error message(s) above...', '',
    ];
  }

  private endpointFailure(): string[] {
    const address = (listenerAddresses(this._parameterFile, this._alias) ?? this.endpoints())[0];
    return [`Error listening on: ${address}`, TNS_ERRORS.TNS_12560, ` ${TNS_ERRORS.TNS_00584}`];
  }

  private failedStartNotice(unresolved: string | null): string[] {
    return [...this.launchNotice(), ...unresolvedHostNotice(unresolved), ...this.endpointFailure(), ''];
  }

  announceStart(): void {
    this.openTrace();
    this._logSink?.();
  }

  stop(): boolean {
    if (!this._running) return false;
    this._running = false;
    this._startedAt = null;
    return true;
  }

  stopNotice(): string[] {
    return [...this.endpoints().map(endpoint => `No longer listening on: ${endpoint}`), 'Listener completed notification to CRS on stop'];
  }

  reloadNotice(unresolved: string | null = null): string[] {
    return [
      `System parameter file is ${this._parameterFile.path}`, ...this.traceNotice(),
      `Log messages written to ${this.diagnosticHome()}/alert/log.xml`, ...unresolvedHostNotice(unresolved),
    ];
  }

  private traceNotice(): string[] {
    return [`Trace information written to ${this.traceFile()}`, `Trace level is currently ${traceLevelNumber(this.settings.read('trc_level'))}`];
  }

  private launchNotice(): string[] {
    return [
      '', `${LISTENER_BANNERS.PROCESS} `, LISTENER_BANNERS.RELEASE_UPDATE, '',
      `System parameter file is ${this._parameterFile.path}`,
      `Log messages written to ${this.diagnosticHome()}/alert/log.xml`,
      ...this.traceNotice(), '',
      `Started with pid=${this.processId}`,
    ];
  }

  private startupNotice(): string[] {
    return [
      ...this.launchNotice(),
      ...this.endpoints().map(endpoint => `Listening on: ${endpoint}`),
      'Listener completed notification to CRS on start', '',
      'TIMESTAMP * CONNECT DATA [* PROTOCOL INFO] * EVENT [* SID] * RETURN CODE',
    ];
  }

  endpoints(): string[] {
    const described = (protocol: string, port: number): string => `(DESCRIPTION=(ADDRESS=(PROTOCOL=${protocol})(HOST=${this._endpoint.host})(PORT=${port})))`;
    return [described('tcp', this._port), ...(this.tcpsPort === null ? [] : [described('tcps', this.tcpsPort)])];
  }

  recordTimedOutConnection(client: { readonly address: string; readonly port: number }): void {
    if (!this.logStatus) return;
    const at = this.now().getTime();
    this._journal.push({
      at, messages: () => [
        `${this.stamp(at)} * <unknown connect data> * (ADDRESS=(PROTOCOL=tcp)(HOST=${client.address})(PORT=${client.port})) * establish * <unknown sid> * 12525`,
        TNS_ERRORS.TNS_12525, ` ${TNS_ERRORS.TNS_12535}`, `  ${TNS_ERRORS.TNS_12606}`,
      ],
    });
    this._logSink?.();
  }

  /** LREG dynamic-registration view, derived from the live instance.
   *  null means the instance is down: nothing is registered. */
  serviceStatus(): 'READY' | 'BLOCKED' | null {
    const state = this.env.instanceState();
    if (state === 'OPEN' || state === 'MOUNT') return 'READY';
    if (state === 'NOMOUNT') return 'BLOCKED';
    return null;
  }

  /**
   * One client connection attempt through this listener (@tns connects).
   * Outcomes mirror the real error ladder: no listener (ORA-12541),
   * unknown service (ORA-12514), instance blocking (ORA-12528).
   */
  attemptConnect(service: string, client: ListenerClient = { address: 'unknown' }): ListenerConnectOutcome {
    if (!this._running) {
      return { ok: false, error: ORACLE_ERRORS.ORA_12541 };
    }
    const dynamic = this.dynamicallyRegistered(service);
    const staticallyKnown = this.staticallyRegistered(service);
    if (!dynamic && !staticallyKnown) {
      this.recordConnection(client, service, 'refused', 12514);
      return { ok: false, error: ORACLE_ERRORS.ORA_12514 };
    }
    if (dynamic && this.serviceStatus() === 'READY') {
      return this.establish(this.instanceHandler, client, service);
    }
    if (staticallyKnown) {
      return this.establish(this.staticHandler(service), client, service);
    }
    this.instanceHandler.refused++;
    this.recordConnection(client, service, 'refused', 12528);
    return { ok: false, error: ORACLE_ERRORS.ORA_12528 };
  }

  private establish(handler: HandlerCounters, client: ListenerClient, service: string): ListenerConnectOutcome {
    handler.established++;
    this.recordConnection(client, service, 'established', 0);
    return { ok: true };
  }

  /** Real "N days M hr. K min. S sec" uptime from the actual start date. */
  uptime(): string {
    const ms = this._startedAt ? this.now().getTime() - this._startedAt.getTime() : 0;
    const sec = Math.floor(ms / 1000);
    const days = Math.floor(sec / 86400);
    const hr = Math.floor((sec % 86400) / 3600);
    const min = Math.floor((sec % 3600) / 60);
    return `${days} days ${hr} hr. ${min} min. ${sec % 60} sec`;
  }

  statusBody(): string[] {
    return [
      'STATUS of the LISTENER',
      '------------------------',
      `Alias                     ${this._alias}`,
      `Version                   ${LISTENER_BANNERS.LISTENER}`,
      `Start Date                ${this.wallText(this._startedAt!)}`,
      `Uptime                    ${this.uptime()}`,
      `Trace Level               ${this.settings.read('trc_level')}`,
      'Security                  ON: Local OS Authentication',
      `SNMP                      ${this.settings.read('snmp_visible')}`,
      `Listener Parameter File   ${this._parameterFile.path}`,
      ...(this.logStatus ? [`Listener Log File         ${this.diagnosticHome()}/alert/log.xml`] : []),
      'Listening Endpoints Summary...',
      ...this.endpoints().map(endpoint => `  ${endpoint}`),
      ...this.servicesSummary(),
      'The command completed successfully',
    ];
  }

  servicesBody(mode: ListenerDisplayMode = 'NORMAL'): string[] {
    return [...(mode === 'COMPAT' ? this.compatibleSummary() : this.servicesSummary(true, mode === 'VERBOSE')), 'The command completed successfully'];
  }

  accessControlBody(): string[] {
    const services = this.registeredServices();
    if (services.length === 0) return ['The listener supports no services', 'The command completed successfully'];
    return ['Service ACLs Summary...', ...services.flatMap(service => {
      const instances = this.instancesOf(service);
      return [`Service "${service}" has ${instances.length} instance(s).`,
        ...instances.map(({ status }) => `  Instance "${this.env.sid()}": 0 failure(s), status ${status}...`)];
    }), 'The command completed successfully'];
  }

  notRunningBody(): string[] {
    return [
      TNS_ERRORS.TNS_12541,
      ` ${TNS_ERRORS.TNS_12560}`,
      `  ${TNS_ERRORS.TNS_00511}`,
      `   ${CONNECTION_REFUSED}`,
    ];
  }

  lostContactBody(): string[] {
    return [TNS_ERRORS.TNS_12547, ` ${TNS_ERRORS.TNS_12560}`, `  ${TNS_ERRORS.TNS_00517}`, `   ${CONNECTION_RESET}`];
  }

  private instancesOf(service: string): { status: string; counters: HandlerCounters; registered: boolean }[] {
    return [
      ...(this.staticallyRegistered(service) ? [{ status: 'UNKNOWN', counters: this.staticHandler(service), registered: false }] : []),
      ...(this.dynamicallyRegistered(service) ? [{ status: this.serviceStatus() ?? 'UNKNOWN', counters: this.instanceHandler, registered: true }] : []),
    ];
  }

  private servicesSummary(withHandlers = false, verbose = false): string[] {
    const services = this.registeredServices();
    if (services.length === 0) return ['The listener supports no services'];
    const sid = this.env.sid();
    const out = ['Services Summary...'];
    for (const service of services) {
      const instances = this.instancesOf(service);
      out.push(`Service "${service}" has ${instances.length} instance(s).`);
      for (const { status, counters, registered } of instances) {
        out.push(`  Instance "${sid}", status ${status}, has 1 handler(s) for this service...`);
        if (!withHandlers) continue;
        out.push('    Handler(s):', `      "DEDICATED" established:${counters.established} refused:${counters.refused}${registered ? ' state:ready' : ''}`, '         LOCAL SERVER');
        if (verbose) out.push(`         ${this.bequeathAddress()}`);
      }
    }
    return out;
  }

  private bequeathAddress(): string {
    const sid = this.env.sid();
    return `(ADDRESS=(PROTOCOL=BEQ)(PROGRAM=${ORACLE_CONFIG.HOME}/bin/oracle)(ARGV0='oracle${sid}')(ARGS='(LOCAL=NO)')(ENVS='ORACLE_HOME=${ORACLE_CONFIG.HOME},ORACLE_SID=${sid}'))`;
  }

  private compatibleSummary(): string[] {
    const services = this.registeredServices();
    if (services.length === 0) return ['The listener supports no services'];
    return ['Services Summary...', ...services.flatMap(service => this.instancesOf(service).flatMap(({ counters }) => [
      `  ${this.env.sid()}\t\thas 1 service handler(s)`,
      `    DEDICATED SERVER established:${counters.established} refused:${counters.refused}`,
      '      LOCAL SERVER',
    ]))];
  }
}
