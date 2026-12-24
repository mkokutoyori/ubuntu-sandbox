import { isSnmpDatagram } from '../../../snmp/SnmpDatagram';
import { IPAddress } from '../../../core/types';
import type { TimeZone } from '../../../core/time/TimeZone';
import { partsAt } from '../../../core/time/TimeZoneRegistry';
import { netSnmpMibSearchPath } from '../../../snmp/netsnmp/NetSnmpOid';
import { NET_SNMP_VERSION } from '../../../snmp/netsnmp/NetSnmpArguments';
import type { SnmpMessage } from '../../../snmp/types';
import { UDP_PORT_SNMP_TRAP } from '../../../snmp/types';
import { SnmptrapdEngine, LOG_PRIORITY, type TrapdHost } from '../../../snmp/trapd/Snmptrapd';
import { applyFormat, parseTrapdConfig, type ConfigDiagnostic, type TrapdConfig } from '../../../snmp/trapd/TrapdConfig';
import { openListeners, type Endpoint, type ListenDatagram, type ListenPlatform } from '../../../snmp/ListenAddress';
import { unitCommandLine, type SnmptrapdCommandLine } from '../../../snmp/trapd/SnmptrapdArguments';

export const SNMPTRAPD_CONFIG_PATH = '/etc/snmp/snmptrapd.conf';
export const SNMPTRAPD_LOCAL_CONFIG_PATH = '/etc/snmp/snmptrapd.local.conf';
export const SNMPTRAPD_PROCESS_NAME = 'snmptrapd';

const DEFAULT_LISTEN_ADDRESS = 'udp:162';

export interface SnmptrapdPlatform extends ListenPlatform {
  readFile(path: string): string | null;
  writeFile(path: string, text: string): void;
  appendFile(path: string, text: string): boolean;
  send(destination: IPAddress, destinationPort: number, source: IPAddress, sourcePort: number, payload: SnmpMessage): boolean;
  forward(destination: IPAddress, destinationPort: number, payload: SnmpMessage): boolean;
  logSyslog(priority: number, facility: string, text: string): void;
  runCommand(command: string, input: string): void;
  reverseName(address: IPAddress): string | null;
  nowMs(): number;
  zone(): TimeZone;
  home(): string;
  pid(): number;
  trapReload(handler: () => void): () => void;
  terminal(stream: 'stdout' | 'stderr', text: string): void;
}

export interface SnmptrapdStartResult {
  readonly ok: boolean;
  readonly error?: string;
}

export class LinuxSnmptrapdService {
  private engine: SnmptrapdEngine | null = null;
  private readonly endpoints: Endpoint[] = [];
  private pendingCommandLine: SnmptrapdCommandLine | null = null;
  private pendingUid = 0;
  private failure: string | null = null;
  private untrap: (() => void) | null = null;

  constructor(private readonly platform: SnmptrapdPlatform) {}

  isRunning(): boolean {
    return this.engine !== null;
  }

  setCommandLine(commandLine: SnmptrapdCommandLine | null, callerUid = 0): void {
    this.pendingCommandLine = commandLine;
    this.pendingUid = callerUid;
  }

  startFailure(): string | null {
    return this.failure;
  }

  startPending(): SnmptrapdStartResult {
    const result = this.start(this.pendingCommandLine ?? unitCommandLine(), this.pendingUid);
    this.failure = result.ok ? null : result.error ?? null;
    return result;
  }

  start(commandLine: SnmptrapdCommandLine, callerUid = 0): SnmptrapdStartResult {
    const { config, diagnostics } = this.loadConfig(commandLine);
    const behaviour = { numericAddresses: commandLine.numericAddresses, syslogHandler: !commandLine.cliLogging };
    const engine = new SnmptrapdEngine(config, this.hostFor(), behaviour);
    this.report(engine, diagnostics);
    const specs = (commandLine.listen.length > 0 ? commandLine.listen : config.listenAddresses.length > 0 ? config.listenAddresses : [DEFAULT_LISTEN_ADDRESS])
      .flatMap((entry) => entry.split(','));
    const opened = openListeners(specs, UDP_PORT_SNMP_TRAP, callerUid, this.platform, (port, datagram) => this.receive(engine, port, datagram));
    if ('error' in opened) {
      engine.emit(LOG_PRIORITY.err, `${opened.error}\n`);
      return { ok: false, error: opened.error };
    }
    const bound = opened.endpoints;
    this.truncateLogFiles(config);
    if (config.pidFile !== null) this.platform.writeFile(config.pidFile, `${this.platform.pid()}\n`);
    this.endpoints.push(...bound);
    this.engine = engine;
    this.untrap = this.platform.trapReload(() => { this.reload(); });
    engine.emit(LOG_PRIORITY.info, `NET-SNMP version ${NET_SNMP_VERSION}\n`);
    return { ok: true };
  }

  stop(): void {
    if (this.engine === null) return;
    this.engine.emit(LOG_PRIORITY.info, 'Stopping snmptrapd\n');
    for (const endpoint of this.endpoints.splice(0)) this.platform.udpClose(endpoint.address, endpoint.port);
    this.engine = null;
    this.untrap?.();
    this.untrap = null;
  }

  reload(): SnmptrapdStartResult {
    const commandLine = this.pendingCommandLine;
    if (this.engine === null || commandLine === null) return { ok: true };
    const previous = this.engine;
    const { config, diagnostics } = this.loadConfig(commandLine);
    const behaviour = { numericAddresses: commandLine.numericAddresses, syslogHandler: !commandLine.cliLogging };
    const engine = new SnmptrapdEngine(config, this.hostFor(), behaviour);
    this.report(engine, diagnostics);
    for (const endpoint of this.endpoints) {
      this.platform.udpClose(endpoint.address, endpoint.port);
      this.platform.udpBind(endpoint.address, endpoint.port, (datagram) => this.receive(engine, endpoint.port, datagram));
    }
    this.engine = engine;
    previous.emit(LOG_PRIORITY.info, `NET-SNMP version ${NET_SNMP_VERSION} restarted\n`);
    return { ok: true };
  }

  private report(engine: SnmptrapdEngine, diagnostics: readonly ConfigDiagnostic[]): void {
    for (const diagnostic of diagnostics) {
      if (diagnostic.priority === null) this.platform.terminal('stderr', diagnostic.text);
      else engine.emit(diagnostic.priority, diagnostic.text);
    }
  }

  private loadConfig(commandLine: SnmptrapdCommandLine): { config: TrapdConfig; diagnostics: readonly ConfigDiagnostic[] } {
    const paths = [
      ...(commandLine.readDefaultConfigs ? [SNMPTRAPD_CONFIG_PATH, SNMPTRAPD_LOCAL_CONFIG_PATH] : []),
      ...commandLine.configFiles,
    ];
    const files = paths.flatMap((path) => {
      const text = this.platform.readFile(path);
      return text === null ? [] : [{ path, text }];
    });
    const base = structuredClone(commandLine.base);
    const parsed = parseTrapdConfig(files, {
      resolveHost: (name) => this.platform.resolveHost(name),
      mibSearchPath: () => netSnmpMibSearchPath(this.platform.home()),
    }, base);
    const config = parsed.config;
    if (commandLine.dropAuthFailure) config.ignoreAuthFailure = true;
    if (commandLine.syslogDisabled) config.syslogDisabled = true;
    if (commandLine.formatOverride !== null) applyFormat(config, commandLine.formatOverride);
    return { config, diagnostics: parsed.diagnostics };
  }

  private truncateLogFiles(config: TrapdConfig): void {
    for (const destination of config.logDestinations) {
      if (destination.kind === 'file' && !destination.keepExisting) this.platform.writeFile(destination.target, '');
    }
  }

  private hostFor(): TrapdHost {
    const platform = this.platform;
    return {
      nowMs: () => platform.nowMs(),
      localFields: (epochMs) => partsAt(platform.zone(), epochMs),
      reverseName: (address) => platform.reverseName(address),
      logSyslog: (priority, facility, text) => platform.logSyslog(priority, facility, text),
      terminal: (stream, text) => platform.terminal(stream, text),
      appendFile: (path, text) => platform.appendFile(path, text),
      runCommand: (command, input) => platform.runCommand(command, input),
      resolveHost: (name) => platform.resolveHost(name),
      forward: (destination, port, message) => platform.forward(destination, port, message),
    };
  }

  private receive(engine: SnmptrapdEngine, localPort: number, datagram: ListenDatagram): void {
    if (this.engine !== engine) return;
    const message = datagram.payload;
    if (!isSnmpDatagram(message)) return;
    const endpoints = { source: datagram.sourceIP, sourcePort: datagram.sourcePort, local: datagram.destinationIP, localPort };
    const outcome = message.type === 'snmp-v3' ? engine.receiveSecured(message, endpoints) : engine.receive(message, endpoints);
    if (outcome.response !== null) {
      this.platform.send(datagram.sourceIP, datagram.sourcePort, datagram.destinationIP, localPort, outcome.response);
    }
  }
}
