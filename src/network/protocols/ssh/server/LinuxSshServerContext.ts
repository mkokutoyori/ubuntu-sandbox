/**
 * LinuxSshServerContext — Adapter exposing a Linux machine to SshServerHandler.
 *
 * Wires together: VirtualFileSystem (data), LinuxUserManager (auth + uid
 * lookup) and the host name (for the deterministic host key). Instantiated
 * by LinuxMachine when starting sshd.
 *
 * Reference: DESIGN-SSH-SFTP.md section 8.
 */


import { oracleWantedBy } from '@/adapters/oracle/OraclePlatform';
import { copyRlimits } from '@/network/devices/linux/limits/ResourceLimits';
import type { RequiredAuthentication } from './RequiredAuthentication';
import { installedVersionIn } from '@/network/devices/linux/packages/PackageState';
import { opensshServerIdentification } from '../serverIdentification';
import { simulationNowMs } from '@/network/core/SystemClock';
import { readSshdConfig } from './SshdConfigText';
import { UBUNTU_2204_SSHD_CONFIG } from './UbuntuSshdConfigFile';
import { hostnameOf, type HostnameSource } from '@/network/devices/linux/KernelHostname';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import type { LinuxUserManager } from '@/network/devices/linux/LinuxUserManager';
import type { LinuxCommandExecutor } from '@/network/devices/linux/LinuxCommandExecutor';
import { LinuxMachine } from '@/network/devices/LinuxMachine';
import type { AuthMethodType, ISshAuthContext, SshPeer } from '../auth/ISshAuthMethod';
import type { ISftpFileSystem } from '../sftp/ISftpFileSystem';
import { LinuxSftpFSAdapter } from '../sftp/LinuxSftpFSAdapter';
import { PermissionCheckingFSDecorator } from '../sftp/PermissionCheckingFSDecorator';
import { isOk } from '../Result';
import type { SftpAccountNames } from '../sftp/SftpWireSession';
import { ChrootedSftpFileSystem } from '../sftp/ChrootedSftpFileSystem';
import { SshHostKey } from '../SshHostKey';
import { certificateOfMaterial, plainKeyOfMaterial } from './UserCertificateAdmission';
import { SshdCertificateService } from './SshdCertificateService';
import { SshUserContext } from '../SshUserContext';
import {
  DEFAULT_SSH_SERVER_CONFIG,
  SSHD_MAX_AUTH_TRIES_REASON,
  type ILinuxShell,
  type ISshServerContext,
  type SshServerConfig,
} from './ISshServerContext';
import {
  SshServerEventBus,
  type ISshServerEventBus,
} from './SshServerEvent';
import { SshSyslogger } from '../logging/SshSyslogger';
import { SshdPam } from './SshdPam';
import { SshdServerConfig, handlerConfigOf } from './SshdServerConfig';
import type {
  DirectTcpipOutcome, DirectTcpipRequest, HostCertificateBinding, RemoteForwardOutcome, RemoteForwardRequest, SshTransportPolicy,
} from './ISshServerContext';
import { parseRekeyLimit } from '../transport/RekeyLimit';
import { sshdAlgorithmPreferences } from './SshdAlgorithmDirectives';
import { configuredHostKeyPaths, hostKeyFromFile, provisionHostKeyFiles, type HostKeyFileAccess } from './SshdHostKeyFiles';
import {
  computeFingerprint, findAdmittedKey, permitOpenAllows, sshWildcardMatches,
  type AuthorizedKey, type AuthorizedKeyOptions, type KeySource,
} from '../SshPureUtils';
import { parseDialAddress, socketStream } from '@/network/tcp/dial';
import { VtyInteraction } from '@/shell/interaction/VtyInteraction';
import { isDialFailure } from '@/network/tcp/types';
import { PortNumber } from '@/network/core/ports/PortNumber';
import { Fail2banAgent } from '../security/Fail2banAgent';
import { readFail2banJail, type Fail2banJailSettings } from '../security/Fail2banJailConfig';
import { IPAddress, IPv6Address } from '@/network/core/types';
import { SshdAccessPolicy } from './SshdAccessPolicy';
import type { RsyncAccounts } from '@/network/protocols/rsync/RsyncEntry';
import { accountsOf } from '@/network/devices/linux/rsync/LinuxRsyncClient';
import { isInternalSftp, sftpProgramOf, type SftpLaunch, type SftpServicePlan } from './SftpServicePlan';
import { parseSftpServerArguments, SFTP_SERVER_USAGE, splitCommandWords } from '../sftp/server/SftpServerOptions';
import { keysFromCommand } from './AuthorizedKeysCommand';
import { planRemoteLinuxStream } from './linuxInteractiveStreams';
import { SshInteractiveShell } from './SshInteractiveShell';
import { SubShellStack, type SubShellStackStep } from '@/shell/SubShellStack';
import { NestedSshLogin, type NestedSshLaunch } from '@/shell/NestedSshLogin';
import { firstConfiguredIp } from '@/network/protocols/ssh/sessionLiveness';
import type { Equipment } from '@/network/equipment/Equipment';
import { LinuxEditorFsContext } from '@/terminal/sessions/LinuxEditorFsContext';
import { openFullScreenProgram } from '@/network/devices/linux/editors/FullScreenPrograms';
import { installDefaultEditors } from '@/network/devices/linux/editors/registerEditors';
import { SSHD_LISTEN_BACKLOG } from '@/network/devices/linux/ports/ListenBacklogs';
import { formatLoginDate } from '../loginBanner';
import { withTrailingNewline } from '@/bash/runtime/OutputLog';
import { FIRST_PSEUDO_TERMINAL } from '@/network/devices/linux/tty/TtyDevice';
import { splitShellWords } from '@/bash/runtime/ShellWords';
import { installDefaultShells } from '@/shell/registerDefaults';

interface AccountTokens { readonly name: string; readonly uid: number; readonly home: string }

function expandAccountTokens(text: string, account: AccountTokens): string {
  const values: Readonly<Record<string, string>> = { h: account.home, u: account.name, U: String(account.uid), '%': '%' };
  return text.replace(/%([huU%])/g, (_whole, token: string) => values[token]);
}

interface PathRefusal { readonly path: string; readonly subject: 'file' | 'directory' }

const SSHD_CONFIG_PATH = '/etc/ssh/sshd_config';
const HOST_KEY_PATH = '/etc/ssh/ssh_host_ed25519_key';
const HOST_KEY_PUB_PATH = '/etc/ssh/ssh_host_ed25519_key.pub';
const DEFAULT_HOST_KEY_PATHS = [
  '/etc/ssh/ssh_host_rsa_key', '/etc/ssh/ssh_host_ecdsa_key', '/etc/ssh/ssh_host_ed25519_key',
];
const ETC_SSH_DIR = '/etc/ssh';
const SSHD_CONFIG_DROP_IN_DIR = '/etc/ssh/sshd_config.d';

/** Render a sub-shell's output lines the way the wire expects stdout. */
function joinLines(lines: readonly string[]): string {
  if (lines.length === 0) return '';
  return lines.join('\n') + '\n';
}


export interface LinuxSshServerContextOptions {
  /** Pre-wired event bus. If omitted a fresh one is created. */
  bus?: ISshServerEventBus;
  /** Enable /var/log/auth.log production. Default: true. */
  enableSyslog?: boolean;
  fail2ban?: Fail2banAgent | null;
  /**
   * The LinuxMachine this context serves. Passed through to
   * `createInteractiveShell()` so SshServerHandler can offer real-time
   * streaming (`ping`) over an interactive shell channel. Omitted by tests
   * that construct a bare context without a full device — those simply
   * don't get streaming (createInteractiveShell returns null).
   */
  device?: unknown;
}

const NOT_IN_BTMP: ReadonlySet<string> = new Set(['publickey', 'hostbased', 'unknown']);
const SUDO_IN_LINE = /(?:^|[;&|(]\s*|\s&&\s+)sudo\s/;
const SUDO_VALIDATE = 'sudo -v';
const UNAUDITED_FAILURES: ReadonlySet<string> = new Set(['max_auth_tries', 'account_expired', 'pam_account_denied', 'password_expired']);

export class LinuxSshServerContext implements ISshServerContext {
  readonly hostKey: SshHostKey;
  readonly config: Readonly<SshServerConfig>;
  readonly auth: ISshAuthContext;
  readonly sshdConfig: SshdServerConfig;
  readonly events: ISshServerEventBus;
  readonly fail2ban: Fail2banAgent | null;
  private readonly syslogger: SshSyslogger | null;
  readonly rawConfig: string;
  readonly maxAuthTriesDisconnect = SSHD_MAX_AUTH_TRIES_REASON;
  private cachedEffective: SshdServerConfig | null = null;
  private cachedPolicy: SshdAccessPolicy | null = null;
  private readonly device: unknown;
  private readonly rootLoginOverride: boolean | undefined;

  constructor(
    private readonly vfs: VirtualFileSystem,
    private readonly userManager: LinuxUserManager,
    private readonly hostnameSource: HostnameSource,
    config: Partial<SshServerConfig> = {},
    private readonly executor: LinuxCommandExecutor | null = null,
    /**
     * Optional callback running through the device's full command pipeline
     * (network / service / bash). Used by LinuxMachine to route remote
     * shells through `executeCommand`, which covers `ip`, `arp`, `ping`
     * and the systemctl family in addition to the bash interpreter.
     */
    private readonly fullExecutor:
      | ((line: string) => Promise<string>)
      | null = null,
    opts: LinuxSshServerContextOptions = {},
  ) {
    this.ensureEtcSshFiles();
    this.hostKey = this.loadOrGenerateHostKey();
    this.sshdConfig = this.loadOrGenerateSshdConfig();
    this.config = Object.freeze({
      ...DEFAULT_SSH_SERVER_CONFIG,
      ...handlerConfigOf(this.sshdConfig),
      ...config,
    });
    this.auth = this.buildAuthContext();
    this.events = opts.bus ?? new SshServerEventBus();
    this.events.on('auth_success', (event) => {
      if (event.kind === 'auth_success' && this.device instanceof LinuxMachine) {
        this.device.sshConnectionAuthenticated(event.ip, event.port, event.user);
      }
    });
    this.device = opts.device ?? null;
    this.rootLoginOverride = config.permitRootLogin;

    // Reactive subsystems: each one is independent and only needs the bus.
    this.syslogger = (opts.enableSyslog ?? true)
      ? new SshSyslogger(this.vfs, this.events, {
          hostname: this.hostnameSource,
          port: this.sshdConfig.ports[0] ?? 22,
          // The pid of the REAL sshd in this machine's process table, not
          // a fresh random one: `ps`, `sshd[<pid>]` in auth.log and
          // `journalctl -u ssh` describe one daemon and must name it the
          // same way. Falls back to the random default only when no sshd
          // process exists to point at.
          sshdPid: this.executor?.processMgr?.list({ comm: 'sshd' })[0]?.pid,
          // Hand the device's journal in so SSH events surface in
          // `journalctl -u sshd`, not just in /var/log/auth.log.
          logMgr: this.executor?.logMgr,
          logLevel: () => this.effectiveSshdServerConfig().logLevel,
          pidFor: (ip, port) => this.connectionPid(ip, port),
        })
      : null;

    this.events.on('auth_failure', (event) => {
      if (event.kind === 'auth_failure' && !UNAUDITED_FAILURES.has(event.reason)) this.auditRefusedLogin(event.user, event.validUser !== false, event.ip, event.port);
    });
    this.events.on('auth_invalid_user', (event) => {
      if (event.kind === 'auth_invalid_user') this.auditRefusedLogin(event.user, false, event.ip, event.port);
    });

    const jailHost = this.executor;
    if (opts.fail2ban !== undefined) {
      this.fail2ban = opts.fail2ban;
    } else {
      this.fail2ban = jailHost
        ? new Fail2banAgent(
            {
              execute: (args) => ({ exitCode: jailHost.iptables.execute(args).exitCode }),
            },
            {
              appendLog: (line) => {
                const prev = this.vfs.readFile('/var/log/fail2ban.log') ?? '';
                this.vfs.writeFile('/var/log/fail2ban.log', prev + line + '\n', 0, 0, 0o022);
              },
            },
            {
              jail: this.loadFail2banJail(),
              isActive: () => jailHost.serviceMgr.isActive('fail2ban'),
              pid: () => jailHost.serviceMgr.status('fail2ban')?.mainPid,
              logs: {
                read: (path) => this.vfs.readFile(path),
                onWrite: (path, listener) => this.vfs.onWrite(path, listener),
              },
              isOwnAddress: (ip) => this.isOwnAddress(ip),
              journal: {
                log: (action) => jailHost.logMgr.logDaemon('fail2ban-server', action, undefined, 'fail2ban'),
              },
            },
          )
        : null;
    }

    this.rawConfig = readSshdConfig(this.vfs);
  }

  rereadFail2banJail(): void {
    this.fail2ban?.reconfigure(this.loadFail2banJail());
  }

  stopFail2banJail(): void {
    this.fail2ban?.stop();
  }

  /** PermitEmptyPasswords gate consulted by SshServerHandler. */
  permitEmptyPasswords(): boolean {
    return this.sshdConfig.permitEmptyPasswords;
  }

  shutdown(): void {
    this.syslogger?.dispose();
  }

  /** Re-read /etc/ssh/sshd_config and return a fresh context (SSH-07-R6). */
  reloadConfig(): LinuxSshServerContext {
    return new LinuxSshServerContext(
      this.vfs, this.userManager, this.hostnameSource, {}, this.executor, this.fullExecutor,
      { device: this.device, fail2ban: this.fail2ban },
    );
  }

  /**
   * Real-time job runtime for one shell channel (streaming `ping`, Ctrl+C
   * interrupt). Returns null when this context was built without a device
   * reference (bare unit-test contexts) — SshServerHandler falls back to
   * the plain one-shot `getShell()` round trip in that case.
   */
  createInteractiveShell(_userCtx: SshUserContext): SshInteractiveShell | null {
    if (!this.device) return null;
    return new SshInteractiveShell((line, hooks) => planRemoteLinuxStream(this.device, line, hooks));
  }

  /**
   * Modern (Match-block aware) view of sshd_config, captured at the
   * moment this context was constructed. Callers SHOULD use this rather
   * than re-parsing /etc/ssh/sshd_config every login, so changes to the
   * on-disk file are only honoured after `systemctl reload ssh` (the
   * real sshd behaviour). The text snapshot lives in {@link rawConfig}.
   */
  effectiveSshdServerConfig(): SshdServerConfig {
    if (!this.cachedEffective) this.cachedEffective = SshdServerConfig.parse(this.rawConfig);
    return this.cachedEffective;
  }

  private accessPolicy(): SshdAccessPolicy {
    this.cachedPolicy ??= SshdAccessPolicy.over(
      this.effectiveSshdServerConfig(), (user) => this.userManager.getUserGroups(user).map((g) => g.name),
      (from) => (this.device instanceof LinuxMachine ? this.device.sshServerEndpoint(from) : null),
    );
    return this.cachedPolicy;
  }

  async openDirectTcpip(request: DirectTcpipRequest): Promise<DirectTcpipOutcome> {
    const permitted = this.accessPolicy().permitsLocalForward(request.user.username, request.clientIp, request.host, request.port);
    const keyOptions = request.keyOptions;
    const keyRefuses = keyOptions?.noPortForwarding === true
      || (keyOptions?.permitOpen !== undefined
        && !permitOpenAllows(keyOptions.permitOpen, request.host, request.port));
    if (!permitted || keyRefuses) return { kind: 'prohibited' };
    if (!(this.device instanceof LinuxMachine)) return { kind: 'prohibited' };
    const address = parseDialAddress(request.host)
      ?? parseDialAddress((await this.device.resolveHostname(request.host))?.toString() ?? '');
    if (!address) return { kind: 'connect-failed', reason: this.device.lookupFailure(request.host) };
    if (!PortNumber.isValid(request.port)) return { kind: 'connect-failed', reason: 'Invalid argument' };
    const dialed = await this.device.tcpDial(address, PortNumber.of(request.port));
    if (!isDialFailure(dialed)) return { kind: 'open', stream: socketStream(dialed) };
    const reasons = { refused: 'Connection refused', timeout: 'Connection timed out', unreachable: 'No route to host' };
    return { kind: 'connect-failed', reason: reasons[dialed.dialFailed] };
  }

  transportPolicy(): SshTransportPolicy {
    const rekeyLimit = parseRekeyLimit(this.sshdConfig.rekeyLimit);
    const algorithms = {
      ...sshdAlgorithmPreferences(this.rawConfig),
      ...(rekeyLimit === null ? {} : { rekeyLimit }),
    };
    return Object.keys(algorithms).length === 0 ? {} : { algorithms };
  }

  rsyncAccounts(): RsyncAccounts | null {
    return this.executor === null || !this.vfs.exists('/usr/bin/rsync') ? null : accountsOf(this.userManager);
  }

  accountNames(): SftpAccountNames {
    return {
      user: (uid) => this.userManager.uidToName(uid),
      group: (gid) => this.userManager.gidToName(gid),
    };
  }

  openRemoteForward(request: RemoteForwardRequest): RemoteForwardOutcome {
    const subject = this.accessPolicy().connection(request.user.username, request.clientIp);
    const policy = this.effectiveSshdServerConfig();
    if (!policy.permitsRemoteForward(subject) || request.keyOptions?.noPortForwarding === true) {
      return { kind: 'prohibited' };
    }
    if (!(this.device instanceof LinuxMachine)) return { kind: 'prohibited' };
    const stack = this.device.getTcpStack();
    try {
      const listener = stack.listen(request.port, {
        backlog: SSHD_LISTEN_BACKLOG,
        reuseAddress: true,
        onAccept: (socket) => request.onConnection(socketStream(socket)),
        ownerUid: request.user.uid,
        identity: { pid: this.connectionPid(request.clientIp, this.clientPort(request.clientIp)) ?? this.device.sshdPid(), processName: 'sshd' },
      }, policy.remoteForwardBindAddress(subject, request.bindAddress));
      return {
        kind: 'listening', port: listener.localPort,
        stop: () => stack.closeListener(listener.localPort, listener.localIp),
      };
    } catch {
      return { kind: 'bind-failed' };
    }
  }

  admittedKey(user: string, publicKey: string, source: KeySource): AuthorizedKey | null {
    if (this.accessPolicy().refusal(user, source.ip) !== null) return null;
    if (!this.authMethodEnabled(user, source.ip, 'publickey')) return null;
    const userEntry = this.userManager.getUser(user);
    if (!userEntry) return null;
    const files = this.trustedKeyFiles(user, userEntry, source);
    const certificate = certificateOfMaterial(publicKey);
    if (certificate !== null) return this.certificates().admit(user, userEntry, certificate, source, files[0] ?? null);
    const plain = plainKeyOfMaterial(publicKey);
    if (plain !== null && this.certificates().revocationRefusal(user, plain, source) !== null) return null;
    for (const file of files) {
      const admitted = findAdmittedKey(file.text, publicKey, source);
      if (admitted !== null) return admitted;
    }
    const offered = plain === null ? null : this.keysOfCommand(user, userEntry, plain.algorithm, publicKey, source);
    return offered === null ? null : findAdmittedKey(offered, publicKey, source);
  }

  private keysOfCommand(
    user: string, account: { readonly uid: number; readonly home: string }, type: string, material: string, source: KeySource,
  ): string | null {
    const executor = this.executor;
    if (executor === null) return null;
    const { authorizedKeysCommand: command, authorizedKeysCommandUser: runAs } = this.accessPolicy().view(user, source.ip);
    return keysFromCommand({
      command, runAs, account: { name: user, uid: account.uid, home: account.home },
      key: { type, material, fingerprint: computeFingerprint(material) },
    }, {
      words: (line) => {
        const split = splitShellWords(line);
        return split.unterminatedQuote ? null : split.words;
      },
      accountExists: (name) => this.userManager.getUser(name) !== undefined,
      programExists: (path) => this.vfs.resolveInode(path) !== null,
      unsafePath: (path) => this.unsafeKeyPath(path, { uid: 0, home: '/' }),
      run: (words, name) => {
        const ran = executor.runAsUserSync(name, () => executor.runNonInteractive(
          () => executor.executeChild(words.map((word) => `'${word.replace(/'/g, `'\\''`)}'`).join(' '))));
        return { output: ran.stdout ?? ran.output, status: ran.status };
      },
      log: (level, text) => { if (source.ip !== '') this.events.emit({ kind: 'auth_log', level, text }); },
    });
  }

  private trustedKeyFiles(
    user: string, account: { readonly uid: number; readonly gid: number; readonly home: string }, source: KeySource,
  ): { readonly path: string; readonly text: string }[] {
    const reader = this.buildUserContext(user);
    if (reader === null) return [];
    const guarded = new PermissionCheckingFSDecorator(new LinuxSftpFSAdapter(this.vfs, account.uid, account.gid), reader);
    const files: { path: string; text: string }[] = [];
    for (const entry of this.accessPolicy().view(user, source.ip).authorizedKeysFile) {
      if (entry.toLowerCase() === 'none') continue;
      const expanded = expandAccountTokens(entry, { name: user, uid: account.uid, home: account.home });
      const path = expanded.startsWith('/') ? expanded : `${account.home.replace(/\/$/, '')}/${expanded}`;
      const read = guarded.readFile(path);
      if (!isOk(read)) continue;
      const refusal = this.sshdConfig.strictModes ? this.unsafeKeyPath(path, account) : null;
      if (refusal !== null) {
        if (source.ip !== '') {
          this.events.emit({ kind: 'auth_strict_modes_refused', user, ip: source.ip, ...refusal, port: this.clientPort(source.ip) });
        }
        continue;
      }
      files.push({ path, text: read.value });
    }
    return files;
  }

  nowMs(): number {
    return this.executor === null ? simulationNowMs() : this.executor.simulatedDate().getTime();
  }

  private certificateService: SshdCertificateService | null = null;

  private certificates(): SshdCertificateService {
    this.certificateService ??= new SshdCertificateService({
      config: () => this.effectiveSshdServerConfig(),
      viewOf: (user, address) => this.accessPolicy().view(user, address),
      readFile: (path) => this.vfs.readFile(path),
      emit: (event) => this.events.emit(event),
      nowMs: () => this.nowMs(),
    });
    return this.certificateService;
  }

  readonly shellReadsScripts = true;

  forcedCommand(user: SshUserContext, clientIp: string, keyOptions: AuthorizedKeyOptions | null): string | null {
    return this.accessPolicy().forceCommand(user.username, clientIp) ?? keyOptions?.command ?? null;
  }

  sftpSessionRoot(user: SshUserContext, clientIp?: string): string {
    const fs = this.getFilesystem(user, clientIp);
    return fs.getEntryType(user.homeDirectory) === 'directory' ? user.homeDirectory : '/';
  }

  sftpService(
    user: SshUserContext, clientIp: string, launch: SftpLaunch, keyOptions: AuthorizedKeyOptions | null,
  ): SftpServicePlan {
    const subsystems = this.effectiveSshdServerConfig().subsystems;
    const forced = this.forcedCommand(user, clientIp, keyOptions);
    let commandLine: string;
    if (forced !== null) {
      commandLine = forced;
    } else if (launch.kind === 'command') {
      commandLine = launch.command;
    } else {
      const configured = launch.name === 'sftp' ? subsystems.sftp : subsystems.extras.get(launch.name) ?? null;
      if (configured === null || launch.name !== 'sftp') return { kind: 'unavailable' };
      commandLine = configured;
    }
    const chroot = this.chrootDirectoryFor(user, clientIp);
    if (chroot !== null) {
      const violation = this.chrootViolation(chroot);
      if (violation !== null) {
        this.events.emit({ kind: 'session_fatal', user: user.username, text: violation });
        return { kind: 'exits', stdout: '', stderr: '', exitCode: 255 };
      }
    }
    if (isInternalSftp(commandLine)) return this.servePlan('internal-sftp', commandLine);
    const refusal = this.loginShellRefusal(user, clientIp);
    if (refusal !== null) return { kind: 'exits', stdout: refusal.output, stderr: '', exitCode: refusal.exitCode };
    const program = commandLine.trim().split(/\s+/)[0] ?? '';
    const insideRoot = chroot === null ? program : `${chroot.replace(/\/$/, '')}${program}`;
    const shell = (this.userManager.getUser(user.username)?.shell ?? '/bin/bash');
    const shellName = shell.slice(shell.lastIndexOf('/') + 1);
    const absent = this.vfs.resolveInode(insideRoot, true) === null;
    if (absent || (this.vfs.resolveInode(insideRoot, true)!.permissions & 0o111) === 0) {
      const reason = absent ? 'No such file or directory' : 'Permission denied';
      const dash = shellName === 'sh' || shellName === 'dash';
      const stderr = dash
        ? `${shellName}: 1: ${program}: ${absent ? 'not found' : 'Permission denied'}\n`
        : `${shellName}: line 1: ${program}: ${reason}\n`;
      return { kind: 'exits', stdout: '', stderr, exitCode: absent ? 127 : 126 };
    }
    if (sftpProgramOf(program) === 'sftp-server') return this.servePlan('sftp-server', commandLine);
    return {
      kind: 'runs',
      run: async () => {
        const result = await this.getShell(user, user.homeDirectory).execute(commandLine);
        return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode };
      },
    };
  }

  private servePlan(program: 'sftp-server' | 'internal-sftp', commandLine: string): SftpServicePlan {
    const parsed = parseSftpServerArguments(splitCommandWords(commandLine).slice(1));
    if (parsed.kind === 'serve') return { kind: 'serve', program, options: parsed.options, diagnostics: parsed.diagnostics };
    if (parsed.kind === 'fatal') return { kind: 'exits', stdout: '', stderr: `${parsed.message}\n`, exitCode: 255 };
    return { kind: 'exits', stdout: '', stderr: `${SFTP_SERVER_USAGE}\n`, exitCode: 1 };
  }

  private chrootViolation(chroot: string): string | null {
    const parts = chroot.split('/').filter((part) => part !== '');
    let path = '';
    for (const part of ['', ...parts]) {
      path = part === '' ? '/' : `${path === '/' ? '' : path}/${part}`;
      const inode = this.vfs.resolveInode(path, true);
      if (inode === null) return `chroot directory "${chroot}" does not exist`;
      if (inode.uid !== 0 || (inode.permissions & 0o022) !== 0) {
        return `bad ownership or modes for chroot directory${path === chroot ? '' : ' component'} "${path}"`;
      }
    }
    return null;
  }

  loginShellRefusal(user: SshUserContext, clientIp?: string): { readonly output: string; readonly exitCode: number } | null {
    const shell = this.userManager.getUser(user.username)?.shell ?? '/bin/bash';
    const chroot = this.chrootDirectoryFor(user, clientIp);
    if (chroot !== null) {
      const violation = this.chrootViolation(chroot);
      if (violation !== null) {
        this.events.emit({ kind: 'session_fatal', user: user.username, text: violation });
        return { output: '', exitCode: 255 };
      }
      if (this.vfs.resolveInode(`${chroot.replace(/\/$/, '')}${shell}`, true) === null) {
        return { output: `${shell}: No such file or directory\n`, exitCode: 1 };
      }
    }
    const program = shell.slice(shell.lastIndexOf('/') + 1);
    if (program === 'nologin') return { output: 'This account is currently not available.\n', exitCode: 1 };
    if (program === 'false') return { output: '', exitCode: 1 };
    return null;
  }

  rootMayLogIn(method: 'password' | 'publickey', keyForcesCommand?: boolean): boolean {
    if (this.rootLoginOverride !== undefined) return this.rootLoginOverride;
    const policy = this.effectiveSshdServerConfig().effectiveFor({ user: 'root' }).permitRootLogin;
    if (policy === 'yes') return true;
    if (method !== 'publickey') return false;
    if (policy === 'prohibit-password') return true;
    return policy === 'forced-commands-only' && keyForcesCommand !== false;
  }

  bannerFor(user: string, clientIp: string): string | null {
    const path = this.accessPolicy().bannerPath(user, clientIp);
    return path === null ? null : this.vfs.readFile(path);
  }

  /** Banner text shown before authentication (SSH-07-R8). */
  getBanner(): string | null {
    if (!this.sshdConfig.bannerPath) return null;
    return this.vfs.readFile(this.sshdConfig.bannerPath);
  }

  getFilesystem(userCtx: SshUserContext, clientIp?: string): ISftpFileSystem {
    const fs = new LinuxSftpFSAdapter(this.vfs, userCtx.uid, userCtx.gid, (path) => this.executor?.unixFileDevice(path) ?? 0);
    const chroot = this.chrootDirectoryFor(userCtx, clientIp);
    return chroot ? new ChrootedSftpFileSystem(fs, chroot) : fs;
  }

  /**
   * `ChrootDirectory` for this account, global or from the first matching
   * `Match` block. A real sshd confines the session itself; here it was
   * applied only by a client that resolved the remote VFS in memory, so
   * the same account escaped its chroot the moment the transfer went
   * over the wire.
   */
  private chrootDirectoryFor(user: SshUserContext, clientIp?: string): string | null {
    const configured = this.accessPolicy().view(user.username, clientIp).chrootDirectory;
    return configured === null || configured.toLowerCase() === 'none'
      ? null : expandAccountTokens(configured, { name: user.username, uid: user.uid, home: user.homeDirectory });
  }

  accountLocked(user: string): boolean {
    if (this.effectiveSshdServerConfig().usePam) return false;
    const entry = this.userManager.getUser(user) as { locked?: boolean; password?: string } | undefined;
    if (entry?.locked === true || entry?.password === '!') return true;
    const shadow = this.vfs.readFile('/etc/shadow') ?? '';
    const line = shadow.split('\n').find((l) => l.startsWith(`${user}:`));
    return line !== undefined && (line.split(':')[1] ?? '').startsWith('!');
  }

  holdSession(user: SshUserContext, clientIp: string, seconds: number): void {
    if (this.device instanceof LinuxMachine) {
      this.device.scheduleSshLogout(user.username, clientIp, seconds, true, this.clientPort(clientIp));
    }
  }

  ptyPermitted(user: SshUserContext, clientIp: string, keyOptions: AuthorizedKeyOptions | null): boolean {
    if (keyOptions?.noPty === true) return false;
    return this.accessPolicy().permitsTty(user.username, clientIp);
  }

  agentForwardingPermitted(user: SshUserContext, clientIp: string, keyOptions: AuthorizedKeyOptions | null): boolean {
    if (keyOptions?.noAgentForwarding === true) return false;
    return this.accessPolicy().agentForwarding(user.username, clientIp);
  }

  requiredAuthentication(user: string, clientIp: string): RequiredAuthentication {
    return this.accessPolicy().requiredAuthentication(user, clientIp);
  }

  maxAuthTriesFor(user: string, clientIp: string): number {
    return this.accessPolicy().maxAuthTries(user, clientIp);
  }

  authMethodEnabled(user: string, clientIp: string, method: 'password' | 'publickey' | 'keyboard-interactive'): boolean {
    return this.accessPolicy().methodEnabled(user, clientIp, method);
  }

  availableMethodsFor(user: string, clientIp: string): readonly AuthMethodType[] {
    return this.accessPolicy().availableMethods(user, clientIp, { publickey: true, password: true, keyboardInteractive: true });
  }

  userPolicyRefusal(user: string, address: string): string | null {
    return this.accessPolicy().refusal(user, address);
  }

  acceptsEnvironment(name: string): boolean {
    return this.effectiveSshdServerConfig().acceptEnv.some((pattern) => sshWildcardMatches(pattern, name));
  }

  private execEnvironment(
    user: SshUserContext,
    exec: NonNullable<Parameters<ISshServerContext['getShell']>[2]>['exec'] & object,
  ): Map<string, string> {
    const environment = new Map<string, string>();
    for (const [name, value] of exec.environment) environment.set(name, value);
    if (this.effectiveSshdServerConfig().permitUserEnvironment) {
      const file = this.vfs.readFile(`${user.homeDirectory}/.ssh/environment`) ?? '';
      for (const line of file.split('\n')) {
        const entry = /^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*?)\s*$/.exec(line);
        if (entry) environment.set(entry[1], entry[2]);
      }
    }
    for (const [name, value] of exec.keyOptions?.environment ?? []) environment.set(name, value);
    if (exec.pty === null || exec.keyOptions?.noPty === true) {
      environment.set('SSH_NO_TTY', '1');
      return environment;
    }
    environment.set('COLUMNS', String(exec.pty.columns));
    environment.set('LINES', String(exec.pty.rows));
    environment.set('TERM', exec.pty.term);
    return environment;
  }

  getShell(
    userCtx: SshUserContext, cwd: string,
    opts?: Parameters<ISshServerContext['getShell']>[2],
  ): ILinuxShell {
    // Real per-session isolation: a dedicated LinuxShellSession (its own
    // cwd/env/su-stack, exactly like a real pty) so commands run as the
    // AUTHENTICATED user, not whatever user the device's single shared
    // ambient LinuxCommandExecutor happens to be sitting in. Without
    // this, `ssh alice@host` then `whoami` would print the device's
    // ambient console user instead of "alice" — SshServerHandler calls
    // getShell() once per shell channel and reuses the returned object
    // (see `shell_open`), so this session persists correctly across the
    // channel's lifetime and is torn down via ILinuxShell.dispose().
    if (this.device instanceof LinuxMachine) {
      const device = this.device;
      const interactive = opts?.interactive ?? false;
      // An account can exist in /etc/passwd with no home on disk
      // (`useradd` without -m). Real sshd reports "Could not chdir to home
      // directory" and starts the session in `/` rather than in a
      // directory that isn't there.
      const startCwd = this.vfs.exists(cwd) ? cwd : '/';
      const onTerminal = opts?.exec !== undefined && opts.exec.pty !== null && opts.exec.keyOptions?.noPty !== true;
      const environment = opts?.exec ? this.execEnvironment(userCtx, opts.exec) : new Map<string, string>();
      if (opts?.clientIp) {
        const clientPort = opts.clientPort ?? 0;
        const server = device.sshServerEndpoint(opts.clientIp) ?? { address: firstConfiguredIp(device as unknown as Equipment) ?? '0.0.0.0', port: 22 };
        environment.set('SSH_CONNECTION', `${opts.clientIp} ${clientPort} ${server.address} ${server.port}`);
        environment.set('SSH_CLIENT', `${opts.clientIp} ${clientPort} ${server.port}`);
      }
      const agentSocket = opts?.agent === undefined ? null : device.bindForwardedAgent(userCtx.username, opts.agent);
      if (agentSocket !== null) environment.set('SSH_AUTH_SOCK', agentSocket.path);
      const session = device.openShellSession({
        clientIp: opts?.clientIp,
        user: userCtx.username, cwd: startCwd, environment, remoteCommand: opts?.exec !== undefined,
        parentPid: (opts?.clientIp ? this.connectionPid(opts.clientIp, opts.clientPort) : undefined) ?? device.sshdPid(),
        terminalName: opts?.clientIp ? device.sshTerminalOf(userCtx.username, opts.clientIp, opts.clientPort) : undefined,
        readsTerminal: opts?.exec === undefined, terminal: environment.get('SSH_NO_TTY') !== '1',
      });
      if (opts?.exec) device.takeSessionHold();
      // `sqlplus` / `rman` typed over SSH must push their REPL on this
      // side of the wire — the client only exchanges lines and a prompt,
      // so a client-side sub-shell stack would never see them.
      installDefaultShells();
      installDefaultEditors();
      const subShells = new SubShellStack({
        device: device as unknown as Equipment,
        user: userCtx.username,
        primaryKind: 'bash',
      });
      const nestedSsh = new NestedSshLogin();
      let challengeOwner: 'login' | 'stack' | 'plan' | null = null;
      const runLine = (line: string, stdin?: string): Promise<string> =>
        device.executeCommandInSession(line, session, { color: interactive || onTerminal, stdin });
      const dialogue = new VtyInteraction({
        shell: { interactionPlanFor: (line: string) => device.interactionPlanInSession(line, session) },
        device,
        run: (line: string) => runLine(line),
        settle: (output: string) => output,
      });
      let afterAuthentication: string | null = null;
      const settledDialogue = async (output: string) => {
        const pending = dialogue.lastPendingInput() ?? undefined;
        const next = afterAuthentication;
        if (pending !== undefined || next === null || session.lastExitCode !== 0) {
          return stepResult(output === '' ? [] : [output], session.lastExitCode, pending, 'plan');
        }
        afterAuthentication = null;
        const said = await runLine(next);
        return stepResult([output, said].filter((text) => text !== ''), session.lastExitCode, undefined, 'plan');
      };
      const stepResult = (
        output: readonly string[], exitCode: number, pendingInput: SubShellStackStep['pendingInput'],
        owner: 'login' | 'stack' | 'plan',
      ) => {
        challengeOwner = pendingInput === undefined ? null : owner;
        return { stdout: joinLines(output), stderr: '', exitCode, ...(pendingInput ? { pendingInput } : {}) };
      };
      const loginResult = (launch: NestedSshLaunch) => {
        const banner = launch.childShell ? subShells.push(launch.childShell) : [];
        return stepResult([...launch.output, ...banner], 0, launch.pendingInput, 'login');
      };
      return {
        greeting: session.greeting,
        streamSession: session,
        loginShellKind: 'bash',
        takeSessionHold: () => device.takeSessionHold(),
        refuseInput: () => 'sudo: no password was provided\nsudo: a password is required\n',
        provideInput: async (value: string) => {
          if (challengeOwner === 'plan') {
            return settledDialogue(await dialogue.handleInput(value));
          }
          if (challengeOwner === 'stack' && subShells.active) {
            const routed = await subShells.answer(value);
            return stepResult(routed.output, routed.exitCode, routed.pendingInput, 'stack');
          }
          return loginResult(await nestedSsh.answer(value));
        },
        execute: async (line: string, onProgress?: (text: string) => void, stdin?: string) => {
          if (subShells.active) {
            const routed = await subShells.process(line, onProgress);
            return stepResult(routed.output, routed.exitCode, routed.pendingInput, 'stack');
          }
          nestedSsh.abandon();
          challengeOwner = null;
          const oracle = oracleWantedBy(line);
          if (oracle !== null) await oracle;
          const launched = interactive ? subShells.launch(line) : null;
          if (launched) return { stdout: joinLines(launched), stderr: '', exitCode: 0 };
          if (interactive) {
            const ssh = await nestedSsh.launch(line, {
              defaultUser: session.user,
              sourceIp: firstConfiguredIp(device as unknown as Equipment) ?? '0.0.0.0',
              sourceHostname: device.getSshHostname(),
              sourceDevice: device as unknown as Equipment,
            });
            if (ssh) return loginResult(ssh);
            if (device.interactionPlanInSession(line, session) !== null) {
              const output = await dialogue.execute(line);
              return stepResult(output === '' ? [] : [output], session.lastExitCode, dialogue.lastPendingInput() ?? undefined, 'plan');
            }
          }
          if (onTerminal) {
            const asks = device.interactionPlanInSession(line, session) !== null ? line
              : SUDO_IN_LINE.test(line) && device.interactionPlanInSession(SUDO_VALIDATE, session) !== null ? SUDO_VALIDATE : null;
            if (asks !== null) {
              afterAuthentication = asks === line ? null : line;
              return settledDialogue(await dialogue.execute(asks));
            }
          }
          if (opts?.exec !== undefined && !onTerminal) {
            const ran = await device.runRemoteCommandInSession(line, session, stdin);
            return { ...ran, ...(session.exitStatus === null ? {} : { sessionEnded: true }) };
          }
          const stdout = opts?.exec === undefined ? await runLine(line, stdin) : withTrailingNewline(await runLine(line, stdin));
          // The shell session's own `$?`, captured by the command pipeline.
          // Guessing it from the output text used to report success for
          // anything the pattern missed — `false`, a failing grep, a
          // missing file.
          return { stdout, stderr: '', exitCode: session.lastExitCode, ...(session.exitStatus === null ? {} : { sessionEnded: true }) };
        },
        // Completion runs inside this channel's own session, so paths
        // resolve against its cwd rather than the device-wide one.
        getCompletions: (line: string) =>
          [...(subShells.getCompletions(line) ?? device.getCompletionsForSession(line, session))],
        getCompletionsAsync: (line: string) => subShells.getCompletionsAsync(line),
        completionDetail: (line: string, cursor?: number) => subShells.completionDetail(line, cursor),
        interrupt: () => subShells.interruptForeground(),
        editorRelay: () => subShells.editorRelay(),
        isNested: () => subShells.active,
        nestedCompletionStyle: () => subShells.completionStyle(),
        // The engine runs here, on this channel's own session: the file
        // it opens, the permissions it obeys and the swap file it drops
        // are the remote's, not the client's.
        setWindowSize: (rows: number, cols: number) => {
          session.windowSize = { rows, cols };
          subShells.resize(rows, cols);
        },
        openEditor: (commandLine: string) => {
          installDefaultEditors();
          return openFullScreenProgram(device.screenLineBehindLinks(commandLine), {
            fs: new LinuxEditorFsContext(device, session),
            owner: userCtx.username,
            windowSize: session.windowSize,
            runCommand: (line) => device.executeCommandInSession(line, session),
          });
        },
        getPrompt: () => {
          const nested = subShells.getPrompt();
          if (nested !== null) return nested;
          return device.shellPromptOf(session);
        },
        // A persistent shell channel ends by hanging up (real terminal
        // close); a one-shot exec ran its single command to completion,
        // so its shell exits normally instead.
        dispose: () => {
          nestedSsh.abandon();
          subShells.dispose();
          agentSocket?.release();
          device.closeShellSession(session, { graceful: !interactive });
        },
      };
    }

    // BRD SSH-05/SSH-04: bare test contexts built without a resolvable
    // device fall back to the shared ambient pipeline (`fullExecutor`)
    // when available, since it covers network commands (ip, arp, ping)
    // and systemctl in addition to the bash interpreter. Fall back to the
    // executor's bash-only path, then to an informative stub. No real
    // device (LinuxMachine.getSshServerContext()) ever takes this path.
    const executor = this.executor;
    const full = this.fullExecutor;
    if (full) {
      return {
        execute: async (line: string) => {
          const stdout = await full(line);
          const exitCode = /command not found|Permission denied/.test(stdout)
            ? 1
            : 0;
          return { stdout, stderr: '', exitCode };
        },
      };
    }
    if (executor) {
      return {
        execute: async (line: string) => {
          const stdout = executor.execute(line);
          const exitCode = /command not found|Permission denied/.test(stdout)
            ? 1
            : 0;
          return { stdout, stderr: '', exitCode };
        },
      };
    }
    return {
      execute: async (line: string) => ({
        stdout: `${line}: shell execution not wired (no executor)\n`,
        stderr: '',
        exitCode: 0,
      }),
    };
  }

  getMotd(session?: { readonly user: string; readonly ip: string; readonly port?: number }): string {
    const policy = this.effectiveSshdServerConfig();
    if (session !== undefined && this.hushLogin(session.user)) return '';
    const pam = this.sshdPam();
    if (pam !== null && session !== undefined) {
      return `${pam.sessionMessages({ ip: session.ip, port: session.port }).join('')}${this.previousLoginLine(session.user, policy.printLastLog)}`;
    }
    const lastLogin = session === undefined ? '' : this.previousLoginLine(session.user, policy.printLastLog);
    if (!policy.printMotd) return lastLogin;
    return `${lastLogin}${this.vfs.readFile('/etc/motd') ?? ''}`;
  }

  private previousLoginLine(user: string, printLastLog: boolean): string {
    const previous = this.executor?.lastlog.getPrevious(user);
    if (!printLastLog || previous === undefined) return '';
    return `Last login: ${formatLoginDate(new Date(previous.when))} from ${previous.sourceHost}\n`;
  }

  private hushLogin(user: string): boolean {
    const home = this.userManager.getUser(user)?.home ?? `/home/${user}`;
    return this.vfs.exists(`${home}/.hushlogin`);
  }

  getLastLogin(user: string): string | null {
    const entry = this.executor?.lastlog.getCurrent(user);
    if (!entry) return null;
    return `Last login: ${new Date(entry.when).toUTCString()} from ${entry.sourceHost}`;
  }

  recordLogin(user: string, fromIp: string): void {
    this.openPamSession(user, fromIp);
    if (this.device instanceof LinuxMachine) this.device.openSshSessionRecord(user, fromIp, fromIp, false);
  }

  attachTerminal(user: string, fromIp: string): void {
    if (this.device instanceof LinuxMachine) this.device.attachSshTerminal(user, fromIp, this.clientPort(fromIp));
    else this.executor?.lastlog.record(user, fromIp, FIRST_PSEUDO_TERMINAL);
  }

  serverIdentification(): string {
    return opensshServerIdentification(installedVersionIn(this.vfs, 'openssh-server'));
  }

  clientPort(fromIp: string): number | undefined {
    const machine = this.device as { sshClientPort?: (ip: string) => number } | null;
    return machine?.sshClientPort?.(fromIp);
  }

  private auditRefusedLogin(user: string, valid: boolean, ip: string, port: number | undefined): void {
    const pid = this.connectionPid(ip, port) ?? 0;
    this.executor?.recordAuditLogin(pid, { name: valid ? user : '(invalid user)', id: null, tty: 'sshd', success: false, addr: ip });
  }

  openPamSession(user: string, fromIp: string): void {
    const pam = this.sshdPam();
    const uid = this.userManager.getUser(user)?.uid;
    if (pam === null || this.executor === null || uid === undefined) return;
    const state = pam.openSession(user, { ip: fromIp, port: this.clientPort(fromIp) });
    const pid = this.connectionPid(fromIp, this.clientPort(fromIp));
    const connection = pid === undefined ? undefined : this.executor.processMgr.get(pid);
    if (connection !== undefined) connection.rlimits = copyRlimits(state.limits);
  }

  connectionClosed(user: string, fromIp: string, fromPort?: number): void {
    this.pamAuth?.closeSession({ ip: fromIp, port: fromPort ?? this.clientPort(fromIp) });
    const machine = this.device as { sshWireConnectionClosed?: (u: string, ip: string, port?: number) => void } | null;
    machine?.sshWireConnectionClosed?.(user, fromIp, fromPort);
  }

  recordAuthFailure(user: string, fromIp: string, reason: string): void {
    if (NOT_IN_BTMP.has(reason)) return;
    if (this.device instanceof LinuxMachine) this.device.recordFailedSshLogin(user || 'invalid user', fromIp);
  }

  /** Build an SshUserContext for the authenticated user from /etc/passwd. */
  buildUserContext(username: string): SshUserContext | null {
    const user = this.userManager.getUser(username);
    if (!user) return null;
    const groups = this.userManager
      .getUserGroups(username)
      .map((g) => g.gid);
    return new SshUserContext(
      user.username,
      user.uid,
      user.gid,
      groups,
      user.home,
    );
  }

  // ─── private ─────────────────────────────────────────────────────

  private ensureEtcSshFiles(): void {
    if (!this.vfs.exists(ETC_SSH_DIR)) {
      this.vfs.mkdirp(ETC_SSH_DIR, 0o755, 0, 0);
    }
    if (!this.vfs.exists(SSHD_CONFIG_DROP_IN_DIR)) {
      this.vfs.mkdirp(SSHD_CONFIG_DROP_IN_DIR, 0o755, 0, 0);
    }
  }

  private loadFail2banJail(): Fail2banJailSettings | null {
    const reading = readFail2banJail({
      readFile: (path) => this.vfs.readFile(path),
      listDirectory: (path) => this.vfs.listDirectory(path)?.map((entry) => entry.name) ?? null,
    });
    return reading.kind === 'enabled' ? reading.jail : null;
  }

  private isOwnAddress(ip: string): boolean {
    const host = this.device as { isLocalAddress?: (address: IPAddress) => boolean; isLocalAddress6?: (address: IPv6Address) => boolean } | null;
    try {
      return ip.includes(':') ? host?.isLocalAddress6?.(new IPv6Address(ip)) === true : host?.isLocalAddress?.(new IPAddress(ip)) === true;
    } catch {
      return false;
    }
  }

  private hostKeyFiles(): HostKeyFileAccess {
    return {
      exists: (path) => this.vfs.exists(path),
      read: (path) => this.vfs.readFile(path),
      write: (path, content, secret) => {
        this.vfs.writeFile(path, content, 0, 0, 0o022);
        this.vfs.chmod(path, secret ? 0o600 : 0o644);
      },
      writeDeferred: (path, produce, secret, declaredSize) => {
        this.vfs.createDeferredFileAt(path, produce, secret ? 0o600 : 0o644, 0, 0, declaredSize);
      },
    };
  }

  additionalHostKeys(): SshHostKey[] {
    const paths = configuredHostKeyPaths(this.rawConfig, DEFAULT_HOST_KEY_PATHS);
    return paths
      .filter((path) => path !== HOST_KEY_PATH)
      .flatMap((path) => hostKeyFromFile(this.hostKeyFiles(), path) ?? []);
  }

  hostCertificates(): HostCertificateBinding[] {
    return this.certificates().hostCertificates([this.hostKey, ...this.additionalHostKeys()]);
  }

  private loadOrGenerateHostKey(): SshHostKey {
    provisionHostKeyFiles(this.hostKeyFiles(), ETC_SSH_DIR, '/', hostnameOf(this.hostnameSource));
    const pub = this.vfs.readFile(HOST_KEY_PUB_PATH) ?? '';
    const priv = this.vfs.readFile(HOST_KEY_PATH) ?? '';
    return SshHostKey.fromFiles(pub.trim().split(/\s+/)[1] ?? pub.trim(), priv.trim(), 'ssh-ed25519');
  }

  private loadOrGenerateSshdConfig(): SshdServerConfig {
    if (this.vfs.readFile(SSHD_CONFIG_PATH)) return SshdServerConfig.parse(readSshdConfig(this.vfs));
    this.vfs.writeFile(SSHD_CONFIG_PATH, UBUNTU_2204_SSHD_CONFIG, 0, 0, 0o022);
    this.vfs.chmod(SSHD_CONFIG_PATH, 0o644);
    return SshdServerConfig.parse(readSshdConfig(this.vfs));
  }

  private pamAuth: SshdPam | null = null;

  private sshdPam(): SshdPam | null {
    if (this.executor === null || !this.effectiveSshdServerConfig().usePam) return null;
    this.pamAuth ??= new SshdPam(
      this.executor.pam,
      (peer) => ({
        tag: 'sshd',
        pid: this.connectionPid(peer.ip, peer.port) ?? (this.device as { sshdPid?: () => number } | null)?.sshdPid?.(),
        unit: 'ssh',
      }),
      () => this.permitEmptyPasswords(),
      (user, address) => this.userManager.getUser(user) !== undefined && this.accessPolicy().refusal(user, address) === null,
      () => this.rootMayLogIn('password'),
      (text, peer) => this.events.emit({ kind: 'auth_log', level: 'error', text, peer }),
    );
    return this.pamAuth;
  }

  closePamSession(fromIp: string): void {
    const peer = { ip: fromIp, port: this.clientPort(fromIp) };
    this.pamAuth?.closeSession(peer);
    this.pamAuth?.end(peer);
  }

  connectionEnded(fromIp: string, port: number | undefined): void {
    this.pamAuth?.end({ ip: fromIp, port });
    if (this.device instanceof LinuxMachine) this.device.endSshConnectionProcess(fromIp, port);
  }

  private connectionPid(ip: string, port: number | undefined): number | undefined {
    return this.device instanceof LinuxMachine ? this.device.sshConnectionPid(ip, port) : undefined;
  }

  private buildAuthContext(): ISshAuthContext {
    let attemptsLeft = this.config.maxAuthTries;
    const passwordAttempt = (user: string, password: string, peer: SshPeer | undefined): boolean => {
      attemptsLeft = Math.max(0, attemptsLeft - 1);
      if (!this.userAllowed(user, peer?.ip)) return false;
      if (!this.authMethodEnabled(user, peer?.ip ?? '', 'password')) return false;
      const pam = this.sshdPam();
      if (pam === null) return this.userManager.passwordMatches(user, password);
      if (!pam.isPasswordAuthenticationOpen(peer)) return false;
      return pam.authenticatePassword(user, password, peer);
    };
    return {
      checkPassword: (user, password) => passwordAttempt(user, password, undefined),
      checkPasswordAsync: async (user, password, peer) => passwordAttempt(user, password, peer),
      authenticateDecoy: async (user, password, peer) => {
        const pam = this.sshdPam();
        if (pam !== null && this.authMethodEnabled(user, peer?.ip ?? '', 'password') && pam.isPasswordAuthenticationOpen(peer)) {
          pam.refuseThroughPam(user, password, peer);
        }
      },
      checkPublicKey: (user, publicKey) => this.admittedKey(user, publicKey, { ip: '' }) !== null,
      acceptsWithoutCredential: () => false,
      getAttemptsRemaining: () => attemptsLeft,
      getAvailableMethods: (): readonly AuthMethodType[] => {
        const methods: AuthMethodType[] = [];
        if (this.config.pubkeyAuthentication) methods.push('publickey');
        if (this.config.passwordAuthentication) methods.push('password');
        if (this.config.kbdInteractiveAuthentication) methods.push('keyboard-interactive');
        return methods;
      },
      keyboardInteractive: (peer) => {
        if (!this.effectiveSshdServerConfig().usePam) return null;
        const pam = this.sshdPam();
        if (pam !== null) return pam.challenge(peer);
        return {
          device: 'pam',
          name: '',
          instruction: '',
          prompts: [{ prompt: 'Password: ', echo: false }],
          verify: (user, responses) => this.userAllowed(user)
            && this.userManager.passwordMatches(user, responses[0] ?? ''),
        };
      },
      checkAccountLifecycle: (user, peer) => this.sshdPam()?.account(user, peer) ?? this.userManager.accountLifecycleGate(user),
    };
  }

  /**
   * Enforce sshd_config user-acceptance rules. Order mirrors real OpenSSH:
   *   1. DenyUsers  — explicit reject wins.
   *   2. AllowUsers — when set, only listed patterns may log in.
   *   3. DenyGroups — reject if any of user's groups match.
   *   4. AllowGroups — when set, at least one group must match.
   *   5. PermitRootLogin — root is gated last.
   */
  private userAllowed(user: string, address?: string): boolean {
    if (user === 'root' && !this.rootMayLogIn('password')) return false;
    return this.accessPolicy().refusal(user, address) === null;
  }

  private unsafeKeyPath(path: string, account: { readonly uid: number; readonly home: string }): PathRefusal | null {
    const real = this.vfs.realpath(path);
    if (real === null) return null;
    const unsafe = (at: string): boolean => {
      const inode = this.vfs.resolveInode(at, true);
      return inode === null || (inode.uid !== account.uid && inode.uid !== 0) || (inode.permissions & 0o022) !== 0;
    };
    if (unsafe(real)) return { path: real, subject: 'file' };
    const home = this.vfs.realpath(account.home);
    for (let directory = parentOf(real); ; directory = parentOf(directory)) {
      if (unsafe(directory)) return { path: directory, subject: 'directory' };
      if (directory === home || directory === '/') return null;
    }
  }
}

function parentOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/')) || '/';
}
