/**
 * LinuxServer - Linux server (root profile + Oracle process API).
 *
 * Phase 3: all logic lives in `LinuxMachine`. `LinuxServer` is a thin
 * shell that provides the server profile to the parent constructor
 * and exposes the Oracle-specific pass-throughs (`registerProcess`,
 * `unregisterProcess`, `clearSystemProcesses`) used by
 * `OracleFilesystemSync` to keep the Linux process table in sync with
 * `STARTUP` / `SHUTDOWN` reactively.
 */

import { IPAddress, IPv6Address, type DeviceType, type EthernetFrame, type IPv4Packet } from '../core/types';
import { LinuxMachine } from './LinuxMachine';
import { LINUX_SERVER_PROFILE } from './linux/LinuxProfile';
import { loadedOraclePlatform, loadOraclePlatform, oraclePlatform } from '@/adapters/oracle/OraclePlatform';
import type { OracleServerPrograms } from '@/adapters/oracle/OracleServerPrograms';
import type { OracleNetSocket } from '@/network/oracle-net/OracleNetService';
import { installOracleClientHooks } from './linux/oracleClientHooks';
import type { HostCapableDevice } from '@/network';
import { RadiusServerAgent } from '../radius/RadiusServerAgent';
import { RadiusTcpServer } from '../radius/RadiusTcpTransport';
import { formatRadiusAttribute } from '../radius/attributeText';
import { RADIUS_PACKET_NAME } from '../radius/types';
import { RadiusdService, CLIENTS_CONF_PATH, USERS_FILE_PATH, RADIUSD_CONF_PATH } from './linux/freeradius/RadiusdService';
import { DEFAULT_RADIUSD_CONF, DEFAULT_PROXY_CONF, REALM_MODULE } from './linux/freeradius/DefaultRadiusdConf';
import { RADZAP_PATH, RADZAP_SCRIPT } from './linux/freeradius/DefaultRadzap';
import { DEFAULT_SITE, STATUS_SITE, CONTROL_SOCKET_SITE } from './linux/freeradius/DefaultSites';
import { DEFAULT_PREPROCESS_MODULE, DEFAULT_HINTS, DEFAULT_HUNTGROUPS } from './linux/freeradius/DefaultPreprocess';
import { DEFAULT_DETAIL_MODULE } from './linux/freeradius/DefaultDetailModule';
import type { LinuxCommandContext } from './linux/commands/LinuxCommandContext';
import type { OperationResult } from './linux/LinuxServiceManager';
import { reverseNameOf } from './linux/network/ReverseName';
import { SmtpServer, SMTP_PORT, SMTP_SUBMISSION_PORT, SMTP_SUBMISSION_TLS_PORT } from '../smtp/SmtpServer';
import { createDnsLookupAdapter } from '../smtp/DnsLookupAdapter';
import { POSTFIX_PROCESS_LIMIT, PostfixService } from './linux/mail/PostfixService';
import { maildropDirectory } from './linux/mail/MaildropDirectory';
import { UFW_PROFILES_BY_PACKAGE } from './linux/ufw/ApplicationProfileFiles';
import { provisionPostfix } from './linux/mail/PostfixFiles';
import { selfSignedSmtpCert, type TlsServerConfig } from '../smtp/starttls';

const SMTPD_FIRST_PID = 3100;

export class LinuxServer extends LinuxMachine {
  /** freeradius-equivalent: a Linux Server can host the RADIUS protocol server (PRD-RADIUS P8) — not just Cisco/Huawei routers. */
  private readonly radiusServer: RadiusServerAgent;
  /** RFC 6613 RADIUS/TCP counterpart, hosted the same way. */
  private readonly radiusTcpServer: RadiusTcpServer;
  /** clients.conf/users-driven config + systemctl start/stop/restart/reload control (PRD-RADIUS §2.2). */
  private readonly radiusd: RadiusdService;
  /** MTA-to-MTA relay reception + local delivery (RFC 5321), port 25. */
  private readonly smtpServer: SmtpServer;
  /** Message submission (RFC 6409) — AUTH mandatory, same engine as port 25. */
  private readonly smtpSubmissionServer: SmtpServer;
  /** smtps (RFC 8314) — implicit TLS from the first byte, no STARTTLS. */
  private readonly smtpImplicitTlsServer: SmtpServer;

  private readonly postfix: PostfixService;

  constructor(
    type: DeviceType = 'linux-server',
    name: string = 'Server',
    x: number = 0,
    y: number = 0,
  ) {
    super(type, name, x, y, LINUX_SERVER_PROFILE);

    const radiusHost = this.radiusHost;
    this.radiusServer = new RadiusServerAgent(radiusHost, () => this.getBus());
    this.radiusTcpServer = new RadiusTcpServer(radiusHost, () => this.getBus(), () => this.getTcpStack(), this.radiusServer);
    this.radiusd = new RadiusdService(this, this.radiusServer, this.radiusTcpServer, {
      read: (path) => this.executor.vfs.readFile(path),
      append: (path, text, umask = 0o022) => { this.executor.vfs.writeFile(path, text, 0, 0, umask, true); },
      list: (path) => this.executor.vfs.listDirectory(path)?.map((entry) => entry.name) ?? null,
    }, undefined, undefined, { zone: () => this.executor.identity.timezone, nowMs: () => this.executor.simulatedDate().getTime(), groupsOf: (name: string) => this.executor.userMgr.getUserGroups(name).map((group) => group.name) });
    this.radiusd.setSqlConnector((target) => oraclePlatform().oracleSqlConnector(this.id)(target));
    this.radiusd.setNameResolver((name) => this.executor.resolvedHost(name));
    this.seedDefaultRadiusdConfig();
    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'postfix') return;
      if (event === 'stop') this.disableSmtpService();
      else this.enableSmtpService();
    });
    this.executor.serviceMgr.registerConfigCheck('freeradius', () => this.radiusd.checkConfig());
    this.executor.serviceMgr.onLifecycle((event, name) => {
      if (name !== 'freeradius') return;
      if (event === 'start') this.applyRadiusd(this.radiusd.start());
      else if (event === 'reload') this.applyRadiusd(this.radiusd.reload());
      else if (event === 'stop') this.radiusd.stop();
    });
    // freeradius is enabledByDefault, so LinuxServiceManager's
    // own constructor (which runs inside `super()`, before the listener just
    // above existed) already marked the unit 'active' without anyone having
    // reacted to it. Perform the real bind/config-load now to match —
    // mirrors how attachSshTcpListeners() bridges the identical ordering
    // gap for sshd — so `getRadiusServer()` keeps working exactly as it did
    // before this PRD item (default clients.conf/users, always reachable),
    // while `systemctl stop/restart/reload freeradius` now do something real.
    this.applyRadiusd(this.radiusd.start());

    const smtpSubject = `CN=${this.getHostname()}`;
    let smtpTlsConfig: TlsServerConfig | null = null;
    const smtpTls = (): TlsServerConfig => {
      if (smtpTlsConfig === null) {
        const smtpCert = selfSignedSmtpCert(smtpSubject);
        smtpTlsConfig = { serverCert: smtpCert.cert, serverPrivateKey: smtpCert.keyPair.privateKey };
      }
      return smtpTlsConfig;
    };
    provisionPostfix({ vfs: this.executor.vfs }, this.getHostname());
    for (const file of ['apache2', 'nginx', 'postfix', 'samba'].flatMap((name) => UFW_PROFILES_BY_PACKAGE[name])) {
      this.executor.vfs.createFileAt(file.path, file.content, file.mode, 0, 0);
    }
    this.postfix = this.createPostfix();
    this.executor.mailSubmission = this.postfix;
    const smtpConfig = { hostname: this.getHostname(), eventBus: this.getBus(), policy: this.postfix };
    this.smtpServer = new SmtpServer(this.getTcpStack(), smtpConfig, SMTP_PORT, { tls: smtpTls });
    this.smtpSubmissionServer = new SmtpServer(this.getTcpStack(), smtpConfig, SMTP_SUBMISSION_PORT, { tls: smtpTls });
    this.smtpImplicitTlsServer = new SmtpServer(this.getTcpStack(), smtpConfig, SMTP_SUBMISSION_TLS_PORT, { tls: smtpTls, implicitTls: true });

    installOracleClientHooks(this as unknown as HostCapableDevice, this.executor);
    this.executor._oracleProvision = () => this.oraclePrograms().provision();
    this.executor._oracleBootstrap = (args, stdin) => this.oraclePrograms().sqlplus(args, stdin);
    this.executor._oracleListener = (args, stdin) => this.oraclePrograms().lsnrctl(args, stdin);
    this.executor._oracleUtil = (program, args, stdin) => this.oraclePrograms().utility(program, args, stdin);
    this.executor._oracleRman = (args, stdin) => this.oraclePrograms().rman(args, stdin);
    this.executor._oracleRmanAsync = async (args, stdin) => this.oraclePrograms().rmanPatiently(args, stdin);
  }

  private programsOfOracle: OracleServerPrograms | null = null;

  private oraclePrograms(): OracleServerPrograms {
    this.programsOfOracle ??= new (oraclePlatform().OracleServerPrograms)(this, this.executor);
    return this.programsOfOracle;
  }

  syncTcpsListener(): void {
    this.oraclePrograms().syncTcpsListener();
  }

  rmanBequeathLogonError(user?: string): string | undefined {
    return this.oraclePrograms().rmanBequeathLogonError(user);
  }

  protected override acceptTnsConnection(socket: OracleNetSocket): void {
    const serve = (): void => {
      if (!oraclePlatform().serveOracleNetConnection(this.id, socket)) socket.close();
    };
    if (loadedOraclePlatform() !== null) serve();
    else loadOraclePlatform().then(serve, () => socket.close());
  }

  /** Real freeradius ships a working-but-minimal default config (localhost-only client, no users) — so does this. */
  private seedDefaultRadiusdConfig(): void {
    const dir = CLIENTS_CONF_PATH.slice(0, CLIENTS_CONF_PATH.lastIndexOf('/'));
    if (!this.executor.vfs.exists(dir)) this.executor.vfs.mkdirp(dir, 0o755, 0, 0);
    if (!this.executor.vfs.exists(CLIENTS_CONF_PATH)) {
      this.executor.vfs.writeFile(
        CLIENTS_CONF_PATH,
        'client localhost {\n\tipaddr = 127.0.0.1\n\tsecret = testing123\n}\n',
        0, 0, 0o022,
      );
    }
    const modulesDir = `${dir}/mods-enabled`;
    if (!this.executor.vfs.exists(modulesDir)) this.executor.vfs.mkdirp(modulesDir, 0o755, 0, 0);
    if (!this.executor.vfs.exists(`${modulesDir}/detail`)) {
      this.executor.vfs.writeFile(`${modulesDir}/detail`, DEFAULT_DETAIL_MODULE, 0, 0, 0o022);
    }
    if (!this.executor.vfs.exists(`${modulesDir}/preprocess`)) {
      this.executor.vfs.writeFile(`${modulesDir}/preprocess`, DEFAULT_PREPROCESS_MODULE, 0, 0, 0o022);
    }
    if (!this.executor.vfs.exists(`${modulesDir}/realm`)) {
      this.executor.vfs.writeFile(`${modulesDir}/realm`, REALM_MODULE, 0, 0, 0o022);
    }
    const preprocessDir = `${dir}/mods-config/preprocess`;
    if (!this.executor.vfs.exists(preprocessDir)) this.executor.vfs.mkdirp(preprocessDir, 0o755, 0, 0);
    if (!this.executor.vfs.exists(`${preprocessDir}/hints`)) this.executor.vfs.writeFile(`${preprocessDir}/hints`, DEFAULT_HINTS, 0, 0, 0o022);
    if (!this.executor.vfs.exists(`${preprocessDir}/huntgroups`)) this.executor.vfs.writeFile(`${preprocessDir}/huntgroups`, DEFAULT_HUNTGROUPS, 0, 0, 0o022);
    const available = `${dir}/sites-available`;
    const enabled = `${dir}/sites-enabled`;
    for (const folder of [available, enabled]) if (!this.executor.vfs.exists(folder)) this.executor.vfs.mkdirp(folder, 0o755, 0, 0);
    if (!this.executor.vfs.exists(`${available}/default`)) this.executor.vfs.writeFile(`${available}/default`, DEFAULT_SITE, 0, 0, 0o022);
    if (!this.executor.vfs.exists(`${available}/status`)) this.executor.vfs.writeFile(`${available}/status`, STATUS_SITE, 0, 0, 0o022);
    if (!this.executor.vfs.exists(`${available}/control-socket`)) this.executor.vfs.writeFile(`${available}/control-socket`, CONTROL_SOCKET_SITE, 0, 0, 0o022);
    if (!this.executor.vfs.exists(`${enabled}/default`)) this.executor.vfs.createSymlink(`${enabled}/default`, '../sites-available/default', 0, 0);
    if (!this.executor.vfs.exists(RADIUSD_CONF_PATH)) {
      this.executor.vfs.writeFile(RADIUSD_CONF_PATH, DEFAULT_RADIUSD_CONF, 0, 0, 0o022);
    }
    if (!this.executor.vfs.exists(RADZAP_PATH)) {
      this.executor.vfs.writeFile(RADZAP_PATH, RADZAP_SCRIPT, 0, 0, 0o022);
      this.executor.vfs.chmod(RADZAP_PATH, 0o755);
    }
    if (!this.executor.vfs.exists(`${dir}/proxy.conf`)) this.executor.vfs.writeFile(`${dir}/proxy.conf`, DEFAULT_PROXY_CONF, 0, 0, 0o022);
    if (!this.executor.vfs.exists(USERS_FILE_PATH)) {
      this.executor.vfs.writeFile(USERS_FILE_PATH, '', 0, 0, 0o022);
    }
  }

  private applyRadiusd(result: OperationResult): void {
    if (!result.ok) {
      this.radiusd.stop();
      this.executor.serviceMgr.markFailed('freeradius', result.error ?? 'failed to start');
    }
  }

  protected override buildCommandContext(outputPiped = false, invokedAs?: string): LinuxCommandContext {
    return { ...super.buildCommandContext(outputPiped, invokedAs), radiusd: this.radiusd };
  }

  getRadiusServer(): RadiusServerAgent { return this.radiusServer; }
  getRadiusTcpServer(): RadiusTcpServer { return this.radiusTcpServer; }
  getRadiusd(): RadiusdService { return this.radiusd; }

  followRadiusDebug(sink: (line: string) => void): () => void {
    this.radiusServer.setPacketTrace((event) => {
      const prefix = `(${event.number})`;
      const name = RADIUS_PACKET_NAME[event.packet.code];
      sink(`${prefix} ${event.direction === 'received' ? 'Received' : 'Sent'} ${name} Id ${event.packet.identifier} from ${event.sourceIp}:${event.sourcePort} to ${event.destinationIp}:${event.destinationPort} length ${event.length}`);
      for (const attribute of event.packet.attributes) sink(`${prefix}   ${formatRadiusAttribute(attribute)}`);
      if (event.direction === 'sent') sink(`${prefix} Finished request`);
    });
    this.radiusServer.setDebugEmit((number, lines) => { for (const line of lines) sink(`(${number}) ${line}`); });
    return () => {
      this.radiusServer.setPacketTrace(null);
      this.radiusServer.setDebugEmit(null);
    };
  }

  private createPostfix(): PostfixService {
    const { executor } = this;
    let pid = SMTPD_FIRST_PID;
    return new PostfixService({
      files: executor.vfs,
      bus: this.getBus(),
      hostname: () => this.getHostname(),
      zone: () => executor.identity.timezone,
      nowMs: () => executor.simulatedDate().getTime(),
      account: (name) => executor.userMgr.getUser(name),
      reverseNameOf: (address) => reverseNameOf(executor.nss, address),
      log: (program, message, processId) => { executor.logMgr.logAt('mail.info', program, message, processId); },
      nextPid: () => pid++,
      tcp: () => this.getTcpStack(),
      scheduler: () => this.getScheduler(),
      ownsAddress: (address) => IPAddress.tryParse(address)?.isLoopback() === true || address === '::1'
        || this.getInterfaces().some((port) => port.getIPAddress()?.toString() === address),
      maildrop: maildropDirectory(executor.vfs),
      localAddress: () => this.getInterfaces().find(port => port.getIPAddress() !== null)?.getIPAddress()?.toString(),
      dns: () => {
        const server = /^\s*nameserver\s+(\S+)/m.exec(executor.readFile('/etc/resolv.conf') ?? '')?.[1];
        const address = server === undefined ? null : IPAddress.tryParse(server);
        return address === null ? undefined : createDnsLookupAdapter(this, address);
      },
    });
  }

  getSmtpServer(): SmtpServer { return this.smtpServer; }
  getSmtpSubmissionServer(): SmtpServer { return this.smtpSubmissionServer; }
  getSmtpImplicitTlsServer(): SmtpServer { return this.smtpImplicitTlsServer; }

  enableSmtpService(): void {
    const pid = this.executor.serviceMgr.status('postfix')?.mainPid;
    const identity = pid === undefined ? undefined : { pid, processName: 'master' };
    for (const server of [this.smtpServer, this.smtpSubmissionServer, this.smtpImplicitTlsServer]) server.start(identity, POSTFIX_PROCESS_LIMIT);
    this.postfix.start();
  }

  disableSmtpService(): void {
    this.smtpServer.stop();
    this.smtpSubmissionServer.stop();
    this.smtpImplicitTlsServer.stop();
    this.postfix.stop();
  }

  spawnSystemProcess(user: string, command: string): number {
    return this.executor.spawnSystemProcess(user, command);
  }

  nameSystemProcess(pid: number, comm: string): void {
    this.executor.nameSystemProcess(pid, comm);
  }

  reapSystemProcess(pid: number): void {
    this.executor.reapSystemProcess(pid);
  }
}
