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

import { parseTcpsEndpoint } from '@/database/oracle/listener/TcpsEndpoint';
import { AUTO_LOGIN_FILE, parseWallet } from '@/network/oracle-net/OracleWallet';
import { secureOracleNetSocket } from '@/network/oracle-net/OracleNetTls';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { IPAddress, IPv6Address, type DeviceType, type EthernetFrame, type IPv4Packet } from '../core/types';
import { LinuxMachine } from './LinuxMachine';
import { LINUX_SERVER_PROFILE } from './linux/LinuxProfile';
import { oracleSqlConnector } from '@/adapters/RadiusOracleSql';
import { ORACLE_OS_GID, ORACLE_OS_UID } from '@/database/oracle/OracleConfig';
import { runDatapatchOn } from '@/database/oracle/patching/datapatch';
import { runOpatch } from '@/database/oracle/patching/opatch';
import { SQLPATCH_LOGS, type PatchingHost } from '@/database/oracle/patching/HomeInventory';
import { DEFAULT_HOST_CLOCK, hostWallDate } from '@/database/oracle/time/OracleHostClock';
import { createSQLPlusSession, getOracleDatabase, hostClockOf, initOracleFilesystem, isSilentSqlPlus, serveOracleNetConnection, sqlPlusBatchInput } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { installOracleClientHooks } from './linux/oracleClientHooks';
import { runListenerControl } from '@/terminal/commands/ListenerControlUtility';
import { runSqlLoader } from '@/terminal/commands/sqlLoader';
import { runDbv } from '@/terminal/commands/dbVerify';
import { runDataPump } from '@/terminal/commands/dataPump';
import { runAdrci } from '@/terminal/commands/adrci';
import { runDgmgrl } from '@/terminal/commands/DgmgrlCommands';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman';
import { commandFileTranscript } from '@/terminal/subshells/rman/core/commandFileTranscript';
import { fileLines, scriptTranscript } from '@/terminal/subshells/rman/core/scriptTranscript';
import { parseRmanInvocation } from '@/terminal/subshells/rman/RmanInvocation';
import { rmanChecksSyntaxOnly, rmanCommandLineFailure, rmanMissingCmdfileFailure } from '@/terminal/subshells/rman/RmanCommandLine';
import { withTrailingNewline } from '@/bash/runtime/OutputLog';
import type { RmanRun } from './linux/LinuxCommandExecutor';
import type { HostCapableDevice } from '@/network';
import type { OsSecurityContext } from '@/database/oracle/security/types';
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
import { provisionPostfix } from './linux/mail/PostfixFiles';
import { selfSignedSmtpCert, type TlsServerConfig } from '../smtp/starttls';
import { yieldWhenSliceIsSpent } from '@/events/CooperativeYield';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { clientNlsOf, type EnvironmentLookup } from '@/database/oracle/nls/ClientNls';
import { rmanStartupFailure } from '@/terminal/subshells/rman/RmanClientNls';


const SMTPD_FIRST_PID = 3100;

const RMAN_ECHO_PROMPT = /^((?:RMAN|\d+)>)(?: |$)/;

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
    this.radiusd.setSqlConnector(oracleSqlConnector(this.id));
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
    this.postfix = this.createPostfix();
    this.executor.mailSubmission = this.postfix;
    const smtpConfig = { hostname: this.getHostname(), eventBus: this.getBus(), policy: this.postfix };
    this.smtpServer = new SmtpServer(this.getTcpStack(), smtpConfig, SMTP_PORT, { tls: smtpTls });
    this.smtpSubmissionServer = new SmtpServer(this.getTcpStack(), smtpConfig, SMTP_SUBMISSION_PORT, { tls: smtpTls });
    this.smtpImplicitTlsServer = new SmtpServer(this.getTcpStack(), smtpConfig, SMTP_SUBMISSION_TLS_PORT, { tls: smtpTls, implicitTls: true });

    installOracleClientHooks(this as unknown as HostCapableDevice, this.executor);
    this.executor._oracleProvision = () => initOracleFilesystem(this as unknown as HostCapableDevice);
    this.executor._oracleBootstrap = (args: string[], stdin?: string) =>
      SqlPlusSubShell.runBatch(this, args, sqlPlusBatchInput(args, stdin), this.localOracleCaller('sqlplus'), {
        silent: isSilentSqlPlus(args), environment: (name) => this.executor.commandEnvironment()[name],
      });
    // Both the interactive terminal and the programmatic shell path
    // (executeShellCommandSync / SSH / scripts) go through the same real
    // handlers so lsnrctl/tnsping never diverge.
    this.executor._oracleListener = (args: string[], stdin?: string) => {
      const run = runListenerControl(this as unknown as HostCapableDevice, args, stdin);
      this.syncTcpsListener();
      return run;
    };
    this.executor._oracleUtil = (cmd: string, args: string[], stdin?: string) => {
      if (cmd === 'adrci') {
        const run = runAdrci(this as unknown as HostCapableDevice, args, stdin ?? '');
        return { output: run.lines.join('\n'), exitCode: run.exitCode };
      }
      if (cmd === 'dgmgrl') {
        return runDgmgrl(this as unknown as HostCapableDevice, args, stdin, this.localOracleCaller('dgmgrl'), {
          files: this.executor.oracleClientFiles(), host: (command) => this.executor.execute(command),
        });
      }
      if (cmd === 'sqlldr') return runSqlLoader(this as unknown as HostCapableDevice, args, stdin ?? '');
      if (cmd === 'opatch') return runOpatch(args, this.patchingHost());
      if (cmd === 'datapatch') {
        return runDatapatchOn(this.patchingHost(), args, getOracleDatabase(this.id), this.localOracleCaller('datapatch'), (name) => this.executor.commandEnvironment()[name]);
      }
      if (cmd === 'dbv') {
        return runDbv(this as unknown as HostCapableDevice, args, this.executor.oracleDatafileFiles(), (name) => this.executor.commandEnvironment()[name], this.localOracleCaller('dbv'));
      }
      if (cmd !== 'expdp' && cmd !== 'impdp') return null;
      return runDataPump(cmd, this as unknown as HostCapableDevice, args, stdin ?? '');
    };
    // `rman target / <<EOF … EOF` and `echo "BACKUP …;" | rman target /`
    // drive the real reactive RMAN engine, not a banner-only stub.
    this.executor._oracleRman = (args: string[], stdin?: string) => {
      const steps = this.rmanScriptSteps(args, stdin);
      let step = steps.next();
      while (!step.done) step = steps.next();
      return step.value;
    };
    this.executor._oracleRmanAsync = async (args: string[], stdin?: string) => {
      const steps = this.rmanScriptSteps(args, stdin);
      let step = steps.next();
      while (!step.done) {
        await yieldWhenSliceIsSpent();
        step = steps.next();
      }
      return step.value;
    };
  }

  private patchingHost(): PatchingHost {
    const clock = hostClockOf(this as unknown as HostCapableDevice) ?? DEFAULT_HOST_CLOCK;
    return {
      hostname: this.getHostname(), now: () => hostWallDate(clock),
      append: (path, text) => {
        const { vfs } = this.executor;
        vfs.writeFile(path, `${vfs.readFile(path) ?? ''}${text}`, ORACLE_OS_UID, ORACLE_OS_GID, path.startsWith(SQLPATCH_LOGS) ? 0o022 : 0o027);
      },
    };
  }

  private tcpsPort: number | null = null;

  syncTcpsListener(): void {
    const stack = this.getTcpStack();
    if (this.tcpsPort !== null) {
      for (const address of ['0.0.0.0', '::']) { try { stack.closeListener(this.tcpsPort, address); } catch { /* idempotent */ } }
      this.tcpsPort = null;
    }
    const text = this.executor.vfs.readFile(`${ORACLE_CONFIG.HOME}/network/admin/listener.ora`);
    const endpoint = text === null ? null : parseTcpsEndpoint(text);
    if (endpoint === null) return;
    const wallet = parseWallet(this.executor.vfs.readFile(`${endpoint.walletDirectory}/${AUTO_LOGIN_FILE}`));
    const credential = wallet?.userCertificates[0];
    if (credential === undefined) return;
    const sqlnet = this.executor.vfs.readFile(`${ORACLE_CONFIG.HOME}/network/admin/sqlnet.ora`) ?? '';
    const clientAuthentication = /SSL_CLIENT_AUTHENTICATION\s*=\s*TRUE/i.test(sqlnet)
      ? { trustAnchors: wallet?.trustedCertificates ?? [] } : undefined;
    for (const address of ['0.0.0.0', '::']) {
      stack.listen(endpoint.port, {
        onAccept: (socket) => {
          const secured = secureOracleNetSocket(socket, { certificate: credential.certificate, privateKey: credential.privateKey }, clientAuthentication);
          if (!serveOracleNetConnection(this.id, secured)) secured.close();
        },
        identity: { pid: 2001, processName: 'tnslsnr' },
      }, address);
    }
    this.tcpsPort = endpoint.port;
    getOracleDatabase(this.id).instance.listener.tcpsPort = endpoint.port;
  }

  protected override acceptTnsConnection(socket: Parameters<typeof serveOracleNetConnection>[1] & { close(): void }): void {
    if (!serveOracleNetConnection(this.id, socket)) socket.close();
  }

  private localOracleCaller(program: string, user?: string): OsSecurityContext {
    initOracleFilesystem(this as unknown as HostCapableDevice);
    return this.executor.oracleCaller(program, user);
  }

  rmanBequeathLogonError(user?: string): string | undefined {
    const caller = this.localOracleCaller('rman', user);
    if (caller.isDbaGroup) return undefined;
    const probe = createSQLPlusSession(this.id, ['/', 'as', 'sysdba'], caller);
    if (probe.loginOutput.some((line) => line.includes(ORACLE_ERRORS.ORA_01017))) return ORACLE_ERRORS.ORA_01017;
    probe.session.disconnect();
    return undefined;
  }

  private *rmanScriptSteps(args: string[], stdin?: string): Generator<void, RmanRun> {
    const run = yield* this.rmanScriptRun(args, stdin);
    return run.logged ? run : { ...run, output: withTrailingNewline(run.output) };
  }

  private *rmanScriptRun(args: string[], stdin?: string): Generator<void, RmanRun & { logged?: boolean }> {
    const invocation = parseRmanInvocation(args);
    const commandLineFailure = rmanCommandLineFailure(args);
    if (commandLineFailure !== null) return { output: commandLineFailure, exitCode: 1 };
    const environment: EnvironmentLookup = (name) => this.executor.commandEnvironment()[name];
    const clientNls = clientNlsOf(environment);
    const startupFailure = rmanStartupFailure(clientNls);
    if (startupFailure !== null) return { output: startupFailure.join('\n'), exitCode: 1 };
    const vfs = this.executor.vfs;
    const cwd = this.executor.getCwd();
    let source = stdin ?? '';
    if (invocation.commandFile !== null) {
      const content = vfs.readFile(vfs.normalizePath(invocation.commandFile, cwd));
      if (content === null) {
        return { output: rmanMissingCmdfileFailure(invocation.commandFile), exitCode: 1 };
      }
      source = content;
    }
    const { subShell, banner, exited } = ReactiveRmanSubShell.create(this, args, { environment, bequeathLogonError: () => this.rmanBequeathLogonError() });
    if (exited) {
      subShell.dispose();
      return { output: banner.join('\n'), exitCode: 1 };
    }
    const out = [...banner];
    if (invocation.catalogScript !== undefined) {
      out.push(...subShell.processLine(`run { execute script '${invocation.catalogScript}'; }`).output, ...(out.at(-1) === '' ? [] : ['']), 'Recovery Manager complete.');
    } else {
      const readScript = (path: string): string | null => vfs.readFile(vfs.normalizePath(path, cwd));
      if (invocation.commandFile === null) yield* scriptTranscript(subShell, fileLines(source), out, { asInclude: false, closing: true, readScript });
      else yield* commandFileTranscript(subShell, fileLines(source), out, { fileName: invocation.commandFile, checkSyntaxOnly: rmanChecksSyntaxOnly(args), readScript });
    }
    subShell.dispose();
    const output = out.join('\n');
    const exitCode = /RMAN-00571|ORA-\d/.test(output) ? 1 : 0;
    if (invocation.logFile === null) return { output, exitCode };
    const user = this.executor.ctx();
    vfs.writeFile(vfs.normalizePath(invocation.logFile, cwd), `${output}\n`, user.uid, user.gid, user.umask, invocation.appendToLog);
    return { output: out.flatMap(line => RMAN_ECHO_PROMPT.exec(line)?.[1] ?? []).map(prompt => `${prompt} `).join(''), exitCode, logged: true };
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
