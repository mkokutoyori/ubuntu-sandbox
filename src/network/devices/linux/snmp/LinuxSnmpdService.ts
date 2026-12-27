import { SNMPD_CONFIG_PATH } from './SnmpdFiles';
import type { IEventBus } from '@/events/EventBus';
import type { IScheduler } from '@/events/Scheduler';
import { SnmpAgent, type SnmpHost } from '../../../snmp/SnmpAgent';
import { NET_SNMP_VERSION } from '../../../snmp/netsnmp/NetSnmpArguments';
import { netSnmpMibSearchPath } from '../../../snmp/netsnmp/NetSnmpOid';
import { openListeners, type Endpoint, type ListenDatagram, type ListenPlatform } from '../../../snmp/ListenAddress';
import { routeLog, type LogSinks } from '../../../snmp/LogRouter';
import { parseSnmpdConfig, type SnmpdConfig } from '../../../snmp/snmpd/SnmpdConfig';
import { unitSnmpdCommandLine, type SnmpdCommandLine } from '../../../snmp/snmpd/SnmpdArguments';
import { ucdRows, ucdWritables, type MaxLoad } from '../../../snmp/snmpd/UcdMib';
import { systemString } from '../../../snmp/snmpd/SnmpdWritables';
import { OID_SYS_CONTACT, OID_SYS_LOCATION, OID_SYS_NAME } from '../../../snmp/types';
import { UDP_PORT_SNMP } from '../../../snmp/types';
import { isSnmpDatagram } from '../../../snmp/SnmpDatagram';
import { netSnmpEngineId } from '../../../snmp/v3/EngineIds';
import { UsmEngine, type UsmAgentUser } from '../../../snmp/v3/UsmEngine';
import { PortNumber } from '../../../core/ports/PortNumber';

export const SNMPD_LOCAL_CONFIG_PATH = '/etc/snmp/snmpd.local.conf';
export const SNMPD_PROCESS_NAME = 'snmpd';
const DEFAULT_LISTEN_ADDRESS = 'udp:161';
const ENGINE_BOOTS = 1;
const TICKS_PER_SECOND = 100;
const NO_VIEW = '_none_';
const LOG_INFO = 6;
const LOG_ERR = 3;

export interface SnmpdPlatform extends ListenPlatform, LogSinks {
  readFile(path: string): string | null;
  filesIn(directory: string): readonly string[] | null;
  writeFile(path: string, text: string): void;
  host(): SnmpHost;
  bus(): IEventBus;
  scheduler(): IScheduler;
  home(): string;
  pid(): number;
  trapReload(handler: () => void): () => void;
}

export interface SnmpdStartResult {
  readonly ok: boolean;
  readonly error?: string;
}

export class LinuxSnmpdService {
  private agent: SnmpAgent | null = null;
  private endpoints: Endpoint[] = [];
  private logDestinations: SnmpdCommandLine['logDestinations'] = [];
  private pendingCommandLine: SnmpdCommandLine | null = null;
  private pendingUid = 0;
  private failure: string | null = null;
  private untrap: (() => void) | null = null;

  constructor(private readonly platform: SnmpdPlatform) {}

  isRunning(): boolean {
    return this.agent !== null;
  }

  setCommandLine(commandLine: SnmpdCommandLine | null, callerUid = 0): void {
    this.pendingCommandLine = commandLine;
    this.pendingUid = callerUid;
  }

  startFailure(): string | null {
    return this.failure;
  }

  startPending(): SnmpdStartResult {
    const result = this.start(this.pendingCommandLine ?? unitSnmpdCommandLine(), this.pendingUid);
    this.failure = result.ok ? null : result.error ?? null;
    return result;
  }

  start(commandLine: SnmpdCommandLine, callerUid = 0): SnmpdStartResult {
    this.logDestinations = commandLine.logDestinations;
    const agent = this.build(commandLine);
    const specs = (commandLine.listen.length > 0 ? commandLine.listen : agent.addresses.length > 0 ? agent.addresses : [DEFAULT_LISTEN_ADDRESS])
      .flatMap((entry) => entry.split(','));
    const opened = openListeners(specs, UDP_PORT_SNMP, callerUid, this.platform,
      (_port, datagram) => this.receive(agent.agent, datagram));
    if ('error' in opened) {
      this.log(LOG_ERR, `${opened.error}\n`);
      return { ok: false, error: opened.error };
    }
    this.endpoints = opened.endpoints;
    if (commandLine.pidFile !== null) this.platform.writeFile(commandLine.pidFile, `${this.platform.pid()}\n`);
    for (const destination of commandLine.logDestinations) {
      if (destination.kind === 'file' && !destination.keepExisting) this.platform.writeFile(destination.target, '');
    }
    agent.agent.start();
    this.agent = agent.agent;
    this.untrap = this.platform.trapReload(() => { this.reload(); });
    this.log(LOG_INFO, `NET-SNMP version ${NET_SNMP_VERSION}\n`);
    return { ok: true };
  }

  stop(): void {
    if (this.agent === null) return;
    this.log(LOG_INFO, 'Received TERM or STOP signal...  shutting down...\n');
    for (const endpoint of this.endpoints.splice(0)) this.platform.udpClose(endpoint.address, endpoint.port);
    this.agent.stop();
    this.agent = null;
    this.untrap?.();
    this.untrap = null;
  }

  reload(): SnmpdStartResult {
    const commandLine = this.pendingCommandLine ?? unitSnmpdCommandLine();
    if (this.agent === null) return { ok: true };
    this.log(LOG_INFO, 'Reconfiguring daemon\n');
    const rebuilt = this.build(commandLine);
    const previous = this.agent;
    previous.stop();
    for (const endpoint of this.endpoints) {
      this.platform.udpClose(endpoint.address, endpoint.port);
      this.platform.udpBind(endpoint.address, endpoint.port, (datagram) => this.receive(rebuilt.agent, datagram));
    }
    rebuilt.agent.start();
    this.agent = rebuilt.agent;
    this.log(LOG_INFO, `NET-SNMP version ${NET_SNMP_VERSION} restarted\n`);
    return { ok: true };
  }

  private build(commandLine: SnmpdCommandLine): { agent: SnmpAgent; addresses: string[] } {
    const paths = [
      ...(commandLine.readDefaultConfigs ? [SNMPD_CONFIG_PATH, SNMPD_LOCAL_CONFIG_PATH] : []),
      ...commandLine.configFiles,
    ];
    const files = paths.flatMap((path) => {
      const text = this.platform.readFile(path);
      return text === null ? [] : [{ path, text }];
    });
    const { config, diagnostics } = parseSnmpdConfig(files, {
      resolveHost: (name) => this.platform.resolveHost(name),
      configFilesIn: (directory) => this.platform.filesIn(directory),
      readConfigFile: (path) => this.platform.readFile(path),
      mibSearchPath: () => netSnmpMibSearchPath(this.platform.home()),
    });
    for (const diagnostic of diagnostics) {
      if (diagnostic.priority !== null) this.log(diagnostic.priority, diagnostic.text);
    }
    const agent = new SnmpAgent(this.platform.host(), () => this.platform.bus(), () => this.platform.scheduler());
    agent.replaceCommunities(config.communities);
    for (const [name, entries] of config.views) agent.setMibView(name, entries);
    this.secure(agent, config);
    if (config.location !== null) agent.setLocation(config.location);
    if (config.contact !== null) agent.setContact(config.contact);
    agent.setSystemName(config.name);
    if (config.services !== null) agent.setServices(config.services);
    const proc = { read: (path: string): string | null => this.platform.readFile(path) };
    const maxload: MaxLoad = [0, 0, 0];
    agent.registerSubtree(() => ucdRows(proc, maxload));
    for (const [oid, writable] of ucdWritables(maxload)) agent.registerWritable(oid, writable);
    if (config.contact === null) agent.registerWritable(OID_SYS_CONTACT, systemString((text) => agent.setContact(text)));
    if (config.name === null) agent.registerWritable(OID_SYS_NAME, systemString((text) => agent.setSystemName(text)));
    if (config.location === null) agent.registerWritable(OID_SYS_LOCATION, systemString((text) => agent.setLocation(text)));
    return { agent, addresses: config.agentAddresses };
  }

  private secure(agent: SnmpAgent, config: SnmpdConfig): void {
    const engine = new UsmEngine({
      engineId: () => netSnmpEngineId(config.engineIdText, this.platform.host().id),
      clock: () => ({ boots: ENGINE_BOOTS, time: Math.floor(agent.uptimeTicks() / TICKS_PER_SECOND) }),
    });
    const users: UsmAgentUser[] = config.users.map((user) => {
      const granted = config.userAccess.find((access) => access.name === user.name);
      return {
        name: user.name, credentials: user.credentials, queryPort: PortNumber.of(UDP_PORT_SNMP),
        minimumLevel: granted?.minimumLevel ?? 'no-auth-no-priv',
        access: { community: user.name, access: granted?.access ?? 'ro', viewName: granted === undefined ? NO_VIEW : granted.viewName },
      };
    });
    agent.setSecurity(engine, () => users, () => true);
  }

  private receive(agent: SnmpAgent, datagram: ListenDatagram): void {
    if (this.agent !== agent) return;
    if (!isSnmpDatagram(datagram.payload)) return;
    agent.handleUdp(datagram.inPort, datagram.sourceIP, datagram.udp, datagram.destinationIP);
  }

  private log(priority: number, text: string): void {
    routeLog(this.logDestinations, this.platform, priority, text);
  }
}

