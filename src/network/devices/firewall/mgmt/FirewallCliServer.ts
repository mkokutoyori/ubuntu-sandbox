import type { TcpStack } from '../../../tcp/TcpStack';
import { AdditionalRsaHostKey } from '../../../protocols/ssh/server/SshdRsaHostKey';
import type { AdminEndpoint, AdminTransport } from './AdminSessionTable';

export interface PeerEndpoints {
  readonly local: AdminEndpoint;
  readonly remote: AdminEndpoint;
}

function endpointsOf(socket: TcpStream): PeerEndpoints {
  return {
    local: { ip: socket.localIp, port: socket.localPort },
    remote: { ip: socket.remoteIp, port: socket.remotePort },
  };
}

export type AdminAccessKind = 'login-success' | 'login-failed' | 'logout';

export interface AdminLoginFacts {
  readonly username: string;
  readonly transport: AdminTransport;
  readonly local: AdminEndpoint;
  readonly remote: AdminEndpoint;
}
import type { TcpStream } from '../../../tcp/types';
import type { AuthMethodType, ISshAuthContext } from '../../../protocols/ssh/auth/ISshAuthMethod';
import type { ISftpFileSystem } from '../../../protocols/ssh/sftp/ISftpFileSystem';
import { RouterSftpFileSystem } from '../../../protocols/ssh/sftp/RouterSftpFileSystem';
import { SshHostKey, type SshKeyAlgorithm } from '../../../protocols/ssh/SshHostKey';
import { SSH_SERVER_IDENTIFICATION } from '../../../protocols/ssh/serverIdentification';
import { SshUserContext } from '../../../protocols/ssh/SshUserContext';
import {
  DEFAULT_SSH_SERVER_CONFIG,
  type ILinuxShell,
  type ISshServerContext,
  type SshServerConfig,
  type SshTransportPolicy,
} from '../../../protocols/ssh/server/ISshServerContext';
import type { SshAlgorithmPreferences } from '../../../protocols/ssh/transport/SshTransport';
import { SshServerHandler } from '../../../protocols/ssh/server/SshServerHandler';
import { TelnetServerHandler } from '../../../protocols/telnet/TelnetServerHandler';
import type {
  ITelnetServerContext, TelnetAdmission, TelnetAuthPrompt, TelnetSessionHandle,
  TelnetVtyShell,
} from '../../../protocols/telnet/ITelnetServerContext';
import type { ManagementPorts } from './ManagementAccess';
import {
  BANNER_ACCEPT_PROMPT, BannerAcceptance, type LoginBannerStage,
} from './LoginBanners';

export interface ManagementCli {
  execute(line: string): string;
  getPrompt(): string;
  completions?(input: string): readonly string[];
}

export interface FirewallCliServerDeps {
  tcp(): TcpStack;
  hostname(): string;
  ports(): ManagementPorts;
  createCli(user: string, origin: string): ManagementCli | null;
  authenticate(user: string, password: string, source: string): boolean;
  acceptsPublicKey(user: string, material: string, source: string): boolean;
  adminReaches(user: string, localAddress: string): boolean;
  knownAdmin(user: string): boolean;
  refuseSource(source: string): boolean;
  idleTimeoutMs(user?: string): number | null;
  sshIdentification(): string | undefined;
  sshAlgorithms(): SshAlgorithmPreferences;
  sshPasswordAllowed(): boolean;
  sshHostKeyAlgorithm(): SshKeyAlgorithm;
  runningConfig(): string;
  onLogin(session: AdminLoginFacts): void;
  onLogout(user: string): void;
  onAuthFailure(failure: AdminLoginFacts): void;
  bannerLines(stage: LoginBannerStage): readonly string[];
}

export class FirewallCliServer {
  private sshPort: number | null = null;
  private telnetPort: number | null = null;
  private hostKey: SshHostKey | null = null;
  private readonly rsaHostKey = new AdditionalRsaHostKey();
  private sessions = 0;

  constructor(private readonly deps: FirewallCliServerDeps) {}

  refresh(): void {
    const wanted = this.deps.ports();
    this.sshPort = this.rebind(this.sshPort, wanted.ssh, 'sshd',
      (socket) => this.serveSsh(socket));
    this.telnetPort = this.rebind(this.telnetPort, wanted.telnet, 'telnetd',
      (socket) => this.serveTelnet(socket));
  }

  detach(): void {
    const tcp = this.deps.tcp();
    if (this.sshPort !== null) tcp.closeListener(this.sshPort);
    if (this.telnetPort !== null) tcp.closeListener(this.telnetPort);
    this.sshPort = null;
    this.telnetPort = null;
  }

  private rebind(
    current: number | null, wanted: number, processName: string,
    serve: (socket: TcpStream) => void,
  ): number | null {
    if (current === wanted) return current;
    const tcp = this.deps.tcp();
    if (current !== null) tcp.closeListener(current);
    try {
      tcp.listen(wanted, {
        onAccept: (socket) => { serve(socket as TcpStream); },
        identity: { processName },
      });
    } catch {
      return null;
    }
    return wanted;
  }

  private serveSsh(socket: TcpStream): void {
    const context = new FirewallSshServerContext(
      this.deps, endpointsOf(socket), this.key(), this.rsaKey());
    new SshServerHandler(context).register(socket, socket.remoteIp);
  }

  private serveTelnet(socket: TcpStream): void {
    const context = new FirewallTelnetServerContext(
      this.deps, endpointsOf(socket), () => `line${this.sessions++}`);
    new TelnetServerHandler(context).register(socket, socket.remoteIp);
  }

  private key(): SshHostKey {
    const algorithm = this.deps.sshHostKeyAlgorithm();
    if (this.hostKey === null || this.hostKey.algorithm !== algorithm) {
      this.hostKey = SshHostKey.generate(this.deps.hostname(), algorithm, algorithm === 'ssh-rsa' ? 2048 : undefined);
    }
    return this.hostKey;
  }

  private rsaKey(): SshHostKey[] {
    return this.rsaHostKey.keysFor(this.deps.hostname(), this.deps.sshHostKeyAlgorithm(), this.deps.sshAlgorithms().hostKey);
  }
}

class FirewallSshServerContext implements ISshServerContext {
  readonly hostKey: SshHostKey;
  readonly config: Readonly<SshServerConfig>;
  readonly auth: ISshAuthContext;

  constructor(
    private readonly deps: FirewallCliServerDeps,
    private readonly peer: PeerEndpoints,
    hostKey: SshHostKey,
    private readonly extraHostKeys: SshHostKey[],
  ) {
    this.hostKey = hostKey;
    this.config = Object.freeze({ ...DEFAULT_SSH_SERVER_CONFIG, permitRootLogin: false });
    this.auth = this.buildAuthContext();
  }

  serverIdentification(): string {
    return this.deps.sshIdentification() ?? SSH_SERVER_IDENTIFICATION;
  }

  additionalHostKeys(): SshHostKey[] { return this.extraHostKeys; }

  transportPolicy(): SshTransportPolicy {
    const algorithms = this.deps.sshAlgorithms();
    return Object.keys(algorithms).length === 0 ? {} : { algorithms };
  }

  getFilesystem(): ISftpFileSystem {
    return new RouterSftpFileSystem({
      read: (path) => (path.includes('config') ? this.deps.runningConfig() : null),
      list: () => ['sys_config'],
    });
  }

  execIdleTimeoutMs(username?: string): number | null { return this.deps.idleTimeoutMs(username); }

  getShell(userCtx: SshUserContext): ILinuxShell {
    const cli = this.deps.createCli(userCtx.username, `ssh(${this.peer.remote.ip})`);
    if (!cli) {
      return {
        execute: async (line: string) => ({
          stdout: '', stderr: `${line}: no CLI on this device\n`, exitCode: 1,
        }),
      };
    }
    const disclaimer = new BannerAcceptance(this.deps.bannerLines('post'));
    return {
      execute: async (line: string) => {
        if (disclaimer.awaiting()) {
          const accepted = disclaimer.answer(line) === 'accepted';
          if (!accepted) this.deps.onLogout(userCtx.username);
          return { stdout: '', stderr: '', exitCode: 0, sessionEnded: !accepted };
        }
        const ends = closesSession(line, cli.getPrompt());
        const stdout = renderedLine(cli.execute(line));
        if (ends) this.deps.onLogout(userCtx.username);
        return { stdout, stderr: '', exitCode: 0, sessionEnded: ends };
      },
      getPrompt: () => (disclaimer.awaiting() ? BANNER_ACCEPT_PROMPT : cli.getPrompt()),
      getCompletions: cli.completions ? (line: string) => [...cli.completions!(line)] : undefined,
      subscribeAsyncOutput: (sink) => {
        if (disclaimer.awaiting()) queueMicrotask(() => sink(disclaimer.message()));
        return () => undefined;
      },
      supportsInlineHelp: true,
      posixShell: false,
    };
  }

  getBanner(): string | null {
    const lines = this.deps.bannerLines('pre');
    return lines.length === 0 ? null : lines.join('\n');
  }

  getMotd(): string { return ''; }
  getLastLogin(): string | null { return null; }

  recordLogin(user: string, _fromIp: string): void {
    this.deps.onLogin({ username: user, transport: 'ssh', ...this.peer });
  }

  recordLogout(user: string): void {
    this.deps.onLogout(user);
  }

  recordAuthFailure(user: string, _fromIp: string, method: string): void {
    if (method === 'publickey') return;
    this.deps.onAuthFailure({ username: user, transport: 'ssh', ...this.peer });
  }

  buildUserContext(username: string): SshUserContext | null {
    return this.deps.knownAdmin(username)
      ? new SshUserContext(username, 0, 0, [], '/') : null;
  }

  isClientBlocked(ip: string): boolean { return this.deps.refuseSource(ip); }

  permitEmptyPasswords(): boolean { return true; }

  private buildAuthContext(): ISshAuthContext {
    let attemptsLeft = this.config.maxAuthTries;
    return {
      checkPassword: (user, password) => {
        attemptsLeft = Math.max(0, attemptsLeft - 1);
        if (!this.deps.sshPasswordAllowed()) return false;
        return this.deps.adminReaches(user, this.peer.local.ip) && this.deps.authenticate(user, password, this.peer.remote.ip);
      },
      checkPublicKey: (user, material) => {
        attemptsLeft = Math.max(0, attemptsLeft - 1);
        return this.deps.adminReaches(user, this.peer.local.ip) && this.deps.acceptsPublicKey(user, material, this.peer.remote.ip);
      },
      getAttemptsRemaining: () => attemptsLeft,
      getAvailableMethods: (): readonly AuthMethodType[] => (this.deps.sshPasswordAllowed() ? ['publickey', 'password'] : ['publickey']),
    };
  }
}

class FirewallTelnetServerContext implements ITelnetServerContext {
  private cli: ManagementCli | null = null;
  private user: string | undefined;
  private disclaimer = new BannerAcceptance([]);

  constructor(
    private readonly deps: FirewallCliServerDeps,
    private readonly peer: PeerEndpoints,
    private readonly nextLine: () => string,
  ) {}

  hostname(): string { return this.deps.hostname(); }
  banner(): string | null {
    const lines = this.deps.bannerLines('pre');
    return lines.length === 0 ? null : lines.join('\n');
  }

  motd(): string | null {
    return this.disclaimer.awaiting() ? this.disclaimer.message() : null;
  }

  authHeader(): string | null { return null; }
  authPrompt(): TelnetAuthPrompt { return 'username-password'; }

  credentialPrompts(): { username: string; password: string } {
    return { username: `${this.deps.hostname()} login: `, password: 'Password: ' };
  }

  admit(sourceIp: string): TelnetAdmission {
    return this.deps.refuseSource(sourceIp)
      ? { accept: false, kind: 'acl' } : { accept: true };
  }

  authenticate(username: string | null, password: string): boolean {
    if (username === null) return false;
    const accepted = this.deps.adminReaches(username, this.peer.local.ip) && this.deps.authenticate(username, password, this.peer.remote.ip);
    if (!accepted) this.deps.onAuthFailure({ username, transport: 'telnet', ...this.peer });
    return accepted;
  }

  maxAuthAttempts(): number { return 3; }

  createShell(username: string | null): TelnetVtyShell | null {
    this.cli = this.deps.createCli(username ?? '', `telnet(${this.peer.remote.ip})`);
    const cli = this.cli;
    if (!cli) return null;
    this.disclaimer = new BannerAcceptance(this.deps.bannerLines('post'));
    const disclaimer = this.disclaimer;
    let ended = false;
    return {
      execute: (raw: string) => {
        if (disclaimer.awaiting()) {
          ended = disclaimer.answer(raw) === 'refused';
          if (ended) this.deps.onLogout(username ?? '');
          return '';
        }
        ended = closesSession(raw, cli.getPrompt());
        const rendered = renderedLine(cli.execute(raw));
        if (ended) this.deps.onLogout(username ?? '');
        return rendered;
      },
      getPrompt: () => (disclaimer.awaiting() ? BANNER_ACCEPT_PROMPT : cli.getPrompt()),
      lastEndedSession: () => ended,
    };
  }

  openSession(username: string, _fromIp: string): TelnetSessionHandle | null {
    this.user = username;
    this.deps.onLogin({ username, transport: 'telnet', ...this.peer });
    const line = this.nextLine();
    return { id: line, line };
  }

  closeSession(): void { this.cli = null; }

  idleTimeoutMs(): number | null { return this.deps.idleTimeoutMs(this.user); }
}

function renderedLine(text: string): string {
  if (text.length === 0) return '';
  return text.endsWith('\n') ? text : `${text}\n`;
}

function closesSession(line: string, prompt: string): boolean {
  const word = line.trim().toLowerCase();
  if (word !== 'exit' && word !== 'quit') return false;
  return !prompt.includes('(');
}
