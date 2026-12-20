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
import { DEFAULT_HOST_CLOCK, hostWallDate, type OracleHostClock } from '../time/OracleHostClock';

import { ORACLE_CONFIG, ORACLE_ERRORS, TNS_ERRORS } from '../OracleConfig';
import type { InstanceState } from '../OracleInstance';
import { renderDateFormat } from '../functions/dateFormatModel';

export type ListenerConnectOutcome = { ok: true } | { ok: false; error: string };

export type ListenerScanEvent = 'syn-probe' | 'tns-connect' | 'tns-status' | 'tns-invalid';

export interface ListenerScanLogEntry {
  readonly timestamp: string;
  readonly sourceIp: string;
  readonly destinationPort: number;
  readonly event: ListenerScanEvent;
}

export interface ListenerConnectionLogEntry {
  readonly timestamp: string;
  readonly sourceIp: string;
  readonly service: string;
  readonly result: 'established' | 'refused';
  readonly returnCode: number;
}

export const BOOT_LISTENER_PID = 2001;

function formatListenerTimestampMs(d: Date): string {
  return `${formatListenerTimestamp(d)}:${String(d.getUTCMilliseconds()).padStart(3, '0')}`;
}

export interface ListenerCommandLogEntry {
  readonly timestamp: string;
  readonly command: string;
  readonly returnCode: number;
  readonly clientHost: string | null;
  readonly connectionId: string;
  readonly error: string | null;
}

export type ListenerCommandName = 'status' | 'services' | 'reload' | 'stop' | 'log_status' | 'trc_level' | 'log_file' | 'log_directory';

const CONNECT_DATA_COMMANDS: ReadonlySet<string> = new Set(['status', 'services', 'reload', 'stop']);

function formatListenerTimestamp(d: Date): string {
  return renderDateFormat(d, 'DD-MON-YYYY HH24:MI:SS');
}

interface HandlerCounters {
  established: number;
  refused: number;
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
  private _logSink: ((line: string) => void) | null = null;
  private _pid = BOOT_LISTENER_PID;
  private _commandLog: ListenerCommandLogEntry[] = [];
  private _logStatus = true;
  private _traceLevel = 'off';
  private _commandCounter = 0;

  constructor(private readonly env: {
    sid: () => string;
    instanceState: () => InstanceState;
    registeredServices?: () => string[];
    allocatePid?: () => number;
    staticServices?: () => string[];
    hostClock?: () => OracleHostClock;
  }) {}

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
    if (this.serviceStatus() === null) return [];
    return this.env.registeredServices?.() ?? [this.env.sid()];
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
    return this.env.staticServices?.() ?? [];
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

  setLogSink(sink: (line: string) => void): void { this._logSink = sink; }

  getConnectionLog(): readonly ListenerConnectionLogEntry[] { return [...this._connectionLog]; }

  private recordConnection(sourceIp: string, service: string, result: 'established' | 'refused', returnCode: number): void {
    const entry: ListenerConnectionLogEntry = {
      timestamp: this.now().toISOString(), sourceIp, service: service.toUpperCase(), result, returnCode,
    };
    this._connectionLog.push(entry);
    const line = `${this.wallText(this.now())} * `
      + `(CONNECT_DATA=(SERVICE_NAME=${entry.service})) * `
      + `(ADDRESS=(PROTOCOL=tcp)(HOST=${sourceIp})) * `
      + `${result} * ${returnCode}`;
    this._logSink?.(line);
  }

  get logStatus(): boolean { return this._logStatus; }
  get traceLevel(): string { return this._traceLevel; }

  setTraceLevel(level: string, clientHost: string): void {
    this.recordCommand('trc_level', 0, clientHost);
    this._traceLevel = level;
  }

  setLogStatus(on: boolean, clientHost: string): void {
    this.recordCommand('log_status', 0, clientHost);
    this._logStatus = on;
  }

  recordCommand(command: ListenerCommandName, returnCode: number, clientHost: string, error: string | null = null): void {
    if (!this._logStatus) return;
    this._commandCounter += 1;
    const entry: ListenerCommandLogEntry = {
      timestamp: this.now().toISOString(), command, returnCode,
      clientHost: CONNECT_DATA_COMMANDS.has(command) ? clientHost : null,
      connectionId: this.connectionId(this._commandCounter), error,
    };
    this._commandLog.push(entry);
    this._logSink?.(this.renderCommand(entry));
  }

  private connectionId(counter: number): string {
    const bytes = Array.from({ length: 16 }, (_, i) => (counter * 131 + i * 17 + this.now().getTime()) & 0xff);
    return btoa(String.fromCharCode(...bytes));
  }

  private versionCode(): number {
    return parseInt(ORACLE_CONFIG.VERSION, 10) * 0x1000000;
  }

  private renderCommand(entry: ListenerCommandLogEntry): string {
    const when = formatListenerTimestampMs(hostWallDate(this.clock(), Date.parse(entry.timestamp)));
    const data = entry.clientHost === null ? '' : `(CONNECT_DATA=(CID=(PROGRAM=)(HOST=${entry.clientHost})(USER=oracle))`
      + `(COMMAND=${entry.command})(ARGUMENTS=64)(SERVICE=LISTENER)(VERSION=${this.versionCode()})(CONNECTION_ID=${entry.connectionId})) * `;
    const tail = entry.error === null ? '' : `\n${entry.error}`;
    return `${when} * ${data}${entry.command} * ${entry.returnCode}${tail}`;
  }

  getCommandLog(): readonly ListenerCommandLogEntry[] { return [...this._commandLog]; }

  renderLogLines(): string[] {
    const connections = this._connectionLog.map((entry) => ({
      at: Date.parse(entry.timestamp),
      line: `${formatListenerTimestampMs(hostWallDate(this.clock(), Date.parse(entry.timestamp)))} * (CONNECT_DATA=(SERVICE_NAME=${entry.service})) * `
        + `(ADDRESS=(PROTOCOL=tcp)(HOST=${entry.sourceIp})) * ${entry.result} * ${entry.returnCode}`,
    }));
    const commands = this._commandLog.map((entry) => ({ at: Date.parse(entry.timestamp), line: this.renderCommand(entry) }));
    return [...connections, ...commands].sort((a, b) => a.at - b.at).map((e) => e.line);
  }

  setNoBannerMode(enabled: boolean): void { this._noBanner = enabled; }

  isNoBannerMode(): boolean { return this._noBanner; }

  /** @returns false when the listener was already running (TNS-01106). */
  start(): boolean {
    if (this._running) return false;
    this._running = true;
    this._startedAt = this.now();
    this._pid = this.env.allocatePid?.() ?? this._pid;
    return true;
  }

  /** @returns false when the listener was already stopped (TNS-12541). */
  stop(): boolean {
    if (!this._running) return false;
    this._running = false;
    this._startedAt = null;
    return true;
  }

  get pid(): number { return this._pid; }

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
  attemptConnect(service: string, sourceIp = 'unknown'): ListenerConnectOutcome {
    if (!this._running) {
      return { ok: false, error: ORACLE_ERRORS.ORA_12541 };
    }
    const dynamic = this.dynamicallyRegistered(service);
    const staticallyKnown = this.staticallyRegistered(service);
    if (!dynamic && !staticallyKnown) {
      this.recordConnection(sourceIp, service, 'refused', 12514);
      return { ok: false, error: ORACLE_ERRORS.ORA_12514 };
    }
    if (dynamic && this.serviceStatus() === 'READY') {
      return this.establish(this.instanceHandler, sourceIp, service);
    }
    if (staticallyKnown) {
      return this.establish(this.staticHandler(service), sourceIp, service);
    }
    this.instanceHandler.refused++;
    this.recordConnection(sourceIp, service, 'refused', 12528);
    return { ok: false, error: ORACLE_ERRORS.ORA_12528 };
  }

  private establish(handler: HandlerCounters, sourceIp: string, service: string): ListenerConnectOutcome {
    handler.established++;
    this.recordConnection(sourceIp, service, 'established', 0);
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

  /** "STATUS of the LISTENER" block (no banner / Connecting-to line). */
  statusBody(): string[] {
    const ver = `${ORACLE_CONFIG.VERSION}.0.0.0`;
    const port = this._port;
    const sid = this.env.sid();
    return [
      'STATUS of the LISTENER',
      '------------------------',
      'Alias                     LISTENER',
      `Version                   TNSLSNR for Linux: Version ${ver} - Production`,
      `Start Date                ${this.wallText(this._startedAt!)}`,
      `Uptime                    ${this.uptime()}`,
      'Trace Level               off',
      'Security                  ON: Local OS Authentication',
      'SNMP                      OFF',
      `Listener Parameter File   ${ORACLE_CONFIG.HOME}/network/admin/listener.ora`,
      `Listener Log File         ${ORACLE_CONFIG.BASE}/diag/tnslsnr/${sid.toLowerCase()}/listener/alert/log.xml`,
      'Listening Endpoints Summary...',
      `  (DESCRIPTION=(ADDRESS=(PROTOCOL=tcp)(HOST=0.0.0.0)(PORT=${port})))`,
      ...this.servicesSummary(),
      'The command completed successfully',
    ];
  }

  /** "Services Summary..." block with the real handler counters. */
  servicesBody(): string[] {
    return [...this.servicesSummary(true), 'The command completed successfully'];
  }

  /** TNS error block shown by status/services when the listener is down. */
  notRunningBody(): string[] {
    return [
      TNS_ERRORS.TNS_12541,
      ` ${TNS_ERRORS.TNS_12560}`,
      `  ${TNS_ERRORS.TNS_00511}`,
    ];
  }

  private servicesSummary(withHandlers = false): string[] {
    const services = this.registeredServices();
    if (services.length === 0) return ['The listener supports no services'];
    const sid = this.env.sid();
    const out = ['Services Summary...'];
    for (const service of services) {
      const instances: Array<{ status: string; handler: string }> = [];
      if (this.staticallyRegistered(service)) {
        const counters = this.staticHandler(service);
        instances.push({ status: 'UNKNOWN', handler: `"DEDICATED" established:${counters.established} refused:${counters.refused}` });
      }
      if (this.dynamicallyRegistered(service)) {
        const counters = this.instanceHandler;
        instances.push({ status: this.serviceStatus() ?? 'UNKNOWN', handler: `"DEDICATED" established:${counters.established} refused:${counters.refused} state:ready` });
      }
      out.push(`Service "${service}" has ${instances.length} instance(s).`);
      for (const instance of instances) {
        out.push(`  Instance "${sid}", status ${instance.status}, has 1 handler(s) for this service...`);
        if (withHandlers) out.push('    Handler(s):', `      ${instance.handler}`, '         LOCAL SERVER');
      }
    }
    return out;
  }
}
