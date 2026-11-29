import { IPAddress } from '../../../core/types';
import type { TimeZone } from '../../../core/time/TimeZone';
import { partsAt } from '../../../core/time/TimeZoneRegistry';
import { netSnmpMibSearchPath } from '../../../snmp/netsnmp/NetSnmpOid';
import { NET_SNMP_VERSION } from '../../../snmp/netsnmp/NetSnmpArguments';
import type { SnmpMessage } from '../../../snmp/types';
import { UDP_PORT_SNMP_TRAP } from '../../../snmp/types';
import { SnmptrapdEngine, LOG_PRIORITY, type TrapdHost } from '../../../snmp/trapd/Snmptrapd';
import { applyFormat, parseTrapdConfig, type ConfigDiagnostic, type TrapdConfig } from '../../../snmp/trapd/TrapdConfig';
import { unitCommandLine, type SnmptrapdCommandLine } from '../../../snmp/trapd/SnmptrapdArguments';

export const SNMPTRAPD_CONFIG_PATH = '/etc/snmp/snmptrapd.conf';
export const SNMPTRAPD_LOCAL_CONFIG_PATH = '/etc/snmp/snmptrapd.local.conf';
export const SNMPTRAPD_PROCESS_NAME = 'snmptrapd';

const DEFAULT_LISTEN_ADDRESS = 'udp:162';
const PRIVILEGED_PORT_LIMIT = 1024;
const EACCES = 'couldn\'t open %s -- errno 13 ("Permission denied")';
const EADDRINUSE = 'couldn\'t open %s -- errno 98 ("Address already in use")';
const EADDRNOTAVAIL = 'couldn\'t open %s -- errno 99 ("Cannot assign requested address")';
const EPROTONOSUPPORT = 'couldn\'t open %s -- errno 93 ("Protocol not supported")';

export interface SnmptrapdDatagram {
  readonly sourceIP: IPAddress;
  readonly sourcePort: number;
  readonly destinationIP: IPAddress;
  readonly payload: unknown;
}

export interface SnmptrapdPlatform {
  readFile(path: string): string | null;
  writeFile(path: string, text: string): void;
  appendFile(path: string, text: string): boolean;
  udpBind(address: string, port: number, listener: (datagram: SnmptrapdDatagram) => void): boolean;
  udpClose(address: string, port: number): void;
  isLocalAddress(address: IPAddress): boolean;
  send(destination: IPAddress, destinationPort: number, source: IPAddress, sourcePort: number, payload: SnmpMessage): boolean;
  forward(destination: IPAddress, destinationPort: number, payload: SnmpMessage): boolean;
  logSyslog(priority: number, facility: string, text: string): void;
  runCommand(command: string, input: string): void;
  reverseName(address: IPAddress): string | null;
  resolveHost(name: string): IPAddress | null;
  nowMs(): number;
  zone(): TimeZone;
  home(): string;
  pid(): number;
  terminal(stream: 'stdout' | 'stderr', text: string): void;
}

export interface SnmptrapdStartResult {
  readonly ok: boolean;
  readonly error?: string;
}

interface Endpoint {
  readonly address: string;
  readonly port: number;
}

interface ListenSpec {
  readonly text: string;
  readonly address: string;
  readonly port: number;
}

const UNSUPPORTED_TRANSPORT = /^(udp6|tcp|tcp6|unix|udpipv6|tcpipv6|ipx|aal5pvc|dtlsudp|tlstcp|ssh):|^\//i;

function parseListenSpec(text: string, platform: SnmptrapdPlatform): ListenSpec | { error: string } {
  if (UNSUPPORTED_TRANSPORT.test(text)) return { error: EPROTONOSUPPORT.replace('%s', text) };
  const endpoint = text.replace(/^(udp|udpipv4):/i, '');
  if (/^\d+$/.test(endpoint)) return { text, address: '0.0.0.0', port: Number(endpoint) };
  const colon = endpoint.lastIndexOf(':');
  const hostText = colon < 0 ? endpoint : endpoint.slice(0, colon);
  const port = colon < 0 ? UDP_PORT_SNMP_TRAP : Number(endpoint.slice(colon + 1));
  const address = IPAddress.tryParse(hostText) ?? platform.resolveHost(hostText);
  if (address === null || !Number.isInteger(port)) return { error: EPROTONOSUPPORT.replace('%s', text) };
  return { text, address: address.toString(), port };
}

export class LinuxSnmptrapdService {
  private engine: SnmptrapdEngine | null = null;
  private readonly endpoints: Endpoint[] = [];
  private pendingCommandLine: SnmptrapdCommandLine | null = null;
  private pendingUid = 0;
  private failure: string | null = null;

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
    const bound: Endpoint[] = [];
    const fail = (error: string): SnmptrapdStartResult => {
      engine.emit(LOG_PRIORITY.err, `${error}\n`);
      for (const endpoint of bound) this.platform.udpClose(endpoint.address, endpoint.port);
      return { ok: false, error };
    };
    for (const text of specs) {
      const spec = parseListenSpec(text, this.platform);
      if ('error' in spec) return fail(spec.error);
      if (callerUid !== 0 && spec.port < PRIVILEGED_PORT_LIMIT) return fail(EACCES.replace('%s', spec.text));
      if (spec.address !== '0.0.0.0' && !this.platform.isLocalAddress(new IPAddress(spec.address))) {
        return fail(EADDRNOTAVAIL.replace('%s', spec.text));
      }
      const opened = this.platform.udpBind(spec.address, spec.port, (datagram) => this.receive(engine, spec.port, datagram));
      if (!opened) return fail(EADDRINUSE.replace('%s', spec.text));
      bound.push({ address: spec.address, port: spec.port });
    }
    this.truncateLogFiles(config);
    if (config.pidFile !== null) this.platform.writeFile(config.pidFile, `${this.platform.pid()}\n`);
    this.endpoints.push(...bound);
    this.engine = engine;
    engine.emit(LOG_PRIORITY.info, `NET-SNMP version ${NET_SNMP_VERSION}\n`);
    return { ok: true };
  }

  stop(): void {
    if (this.engine === null) return;
    this.engine.emit(LOG_PRIORITY.info, 'Stopping snmptrapd\n');
    for (const endpoint of this.endpoints.splice(0)) this.platform.udpClose(endpoint.address, endpoint.port);
    this.engine = null;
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

  private receive(engine: SnmptrapdEngine, localPort: number, datagram: SnmptrapdDatagram): void {
    if (this.engine !== engine) return;
    const message = datagram.payload as SnmpMessage;
    if (message === null || typeof message !== 'object' || (message as { type?: string }).type !== 'snmp') return;
    const outcome = engine.receive(message, {
      source: datagram.sourceIP, sourcePort: datagram.sourcePort, local: datagram.destinationIP, localPort,
    });
    if (outcome.response !== null) {
      this.platform.send(datagram.sourceIP, datagram.sourcePort, datagram.destinationIP, localPort, outcome.response);
    }
  }
}
