import type { NegotiatedAlgorithms } from '../../../protocols/ssh/transport/SshKexInit';
import type { TcpStack } from '../../../tcp/TcpStack';
import { AdditionalRsaHostKey } from '../../../protocols/ssh/server/SshdRsaHostKey';
import type { AdminEndpoint, AdminTransport } from './AdminSessionTable';

import type { CommandInteractionPlan, InteractionPlanContext } from '@/shell/interaction/CommandInteraction';
import { VtyInteraction } from '@/shell/interaction/VtyInteraction';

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
  readonly algorithms?: NegotiatedAlgorithms;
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
  interactionPlanFor?(line: string, context?: InteractionPlanContext): CommandInteractionPlan | null;
  closesSession?(line: string): boolean;
  subscribeOutput?(sink: (line: string) => void): () => void;
  takePendingAsync?(): Promise<string> | null;
}

export interface ManagementDialect {
  readonly telnetPrompt: TelnetAuthPrompt;
  readonly telnetCredentialPrompts?: { readonly username: string; readonly password: string };
  readonly telnetAttempts: number;
  passwordAdmitted(transport: AdminTransport): boolean;
  linePasswordMatches(typed: string): boolean;
  greeting(user: string, transport?: 'ssh' | 'telnet'): string;
  preLogin?(): readonly string[];
  signIn?(transport: 'ssh' | 'telnet', user: string, password: string, source: string): Promise<boolean>;
}

export const DEFAULT_MANAGEMENT_DIALECT: ManagementDialect = Object.freeze({
  telnetPrompt: 'username-password',
  telnetAttempts: 3,
  passwordAdmitted: () => true,
  linePasswordMatches: () => false,
  greeting: () => '',
} as const);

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
  sshHostKeys(): readonly SshHostKey[];
  runningConfig(): string;
  onLogin(session: AdminLoginFacts): void;
  onLogout(user: string): void;
  onAuthFailure(failure: AdminLoginFacts): void;
  bannerLines(stage: LoginBannerStage): readonly string[];
  dialect(): ManagementDialect;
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
      this.deps, endpointsOf(socket), this.key(), this.otherKeys());
    new SshServerHandler(context).register(socket, socket.remoteIp);
  }

  private serveTelnet(socket: TcpStream): void {
    const context = new FirewallTelnetServerContext(
      this.deps, endpointsOf(socket), () => `line${this.sessions++}`);
    new TelnetServerHandler(context).register(socket, socket.remoteIp);
  }

  private key(): SshHostKey {
    const [declared] = this.deps.sshHostKeys();
    if (declared !== undefined) return declared;
    const algorithm = this.deps.sshHostKeyAlgorithm();
    if (this.hostKey === null || this.hostKey.algorithm !== algorithm) {
      this.hostKey = SshHostKey.generate(this.deps.hostname(), algorithm, algorithm === 'ssh-rsa' ? 2048 : undefined);
    }
    return this.hostKey;
  }

  private otherKeys(): SshHostKey[] {
    const declared = this.deps.sshHostKeys();
    if (declared.length > 0) return declared.slice(1);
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
    const dialogue = dialogueWith(cli);
    return {
      provideInput: async (value: string) => ({
        stdout: renderedLine(await dialogue.handleInput(value)), stderr: '', exitCode: 0,
        pendingInput: dialogue.lastPendingInput() ?? undefined,
      }),
      execute: async (line: string) => {
        if (disclaimer.awaiting()) {
          const accepted = disclaimer.answer(line) === 'accepted';
          if (!accepted) this.deps.onLogout(userCtx.username);
          return { stdout: '', stderr: '', exitCode: 0, sessionEnded: !accepted };
        }
        const ends = closesSession(line, cli);
        const stdout = renderedLine(await dialogue.execute(line));
        if (ends) this.deps.onLogout(userCtx.username);
        return { stdout, stderr: '', exitCode: 0, sessionEnded: ends, pendingInput: dialogue.lastPendingInput() ?? undefined };
      },
      getPrompt: () => (disclaimer.awaiting() ? BANNER_ACCEPT_PROMPT : cli.getPrompt()),
      getCompletions: cli.completions ? (line: string) => [...cli.completions!(line)] : undefined,
      subscribeAsyncOutput: (sink) => {
        if (disclaimer.awaiting()) queueMicrotask(() => sink(disclaimer.message()));
        return cli.subscribeOutput?.(sink) ?? (() => undefined);
      },
      supportsInlineHelp: true,
      posixShell: false,
    };
  }

  getBanner(): string | null {
    const lines = this.deps.bannerLines('pre');
    return lines.length === 0 ? null : lines.join('\n');
  }

  getMotd(client: { user: string }): string { return this.deps.dialect().greeting(client.user, 'ssh'); }
  getLastLogin(): string | null { return null; }

  recordLogin(user: string, _fromIp: string, algorithms?: NegotiatedAlgorithms | null): void {
    this.deps.onLogin({ username: user, transport: 'ssh', ...this.peer, ...(algorithms ? { algorithms } : {}) });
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
    const dialect = this.deps.dialect();
    return {
      ...(dialect.signIn === undefined ? {} : {
        checkPasswordAsync: async (user: string, password: string) => {
          attemptsLeft = Math.max(0, attemptsLeft - 1);
          return this.deps.sshPasswordAllowed() && dialect.passwordAdmitted('ssh') && await dialect.signIn!('ssh', user, password, this.peer.remote.ip);
        },
      }),
      checkPassword: (user, password) => {
        attemptsLeft = Math.max(0, attemptsLeft - 1);
        if (!this.deps.sshPasswordAllowed() || !this.deps.dialect().passwordAdmitted('ssh')) return false;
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
  private open = false;
  private disclaimer = new BannerAcceptance([]);

  constructor(
    private readonly deps: FirewallCliServerDeps,
    private readonly peer: PeerEndpoints,
    private readonly nextLine: () => string,
  ) {}

  hostname(): string { return this.deps.hostname(); }
  banner(): string | null {
    const lines = this.deps.dialect().preLogin?.() ?? this.deps.bannerLines('pre');
    return lines.length === 0 ? null : lines.join('\n');
  }

  motd(): string | null {
    if (this.disclaimer.awaiting()) return this.disclaimer.message();
    return this.deps.dialect().greeting(this.user ?? '', 'telnet') || null;
  }

  authHeader(): string | null { return null; }
  authPrompt(): TelnetAuthPrompt { return this.deps.dialect().telnetPrompt; }

  credentialPrompts(): { username: string; password: string } {
    return this.deps.dialect().telnetCredentialPrompts ?? { username: `${this.deps.hostname()} login: `, password: 'Password: ' };
  }

  admit(sourceIp: string): TelnetAdmission {
    return this.deps.refuseSource(sourceIp)
      ? { accept: false, kind: 'acl' } : { accept: true };
  }

  authenticate(username: string | null, password: string): boolean | Promise<boolean> {
    if (this.authPrompt() === 'password') return this.deps.dialect().linePasswordMatches(password);
    if (username === null || !this.deps.dialect().passwordAdmitted('telnet')) return false;
    const dialect = this.deps.dialect();
    if (dialect.signIn !== undefined) {
      return dialect.signIn('telnet', username, password, this.peer.remote.ip).then((granted) => this.admitted(username, granted));
    }
    return this.admitted(username, this.deps.adminReaches(username, this.peer.local.ip) && this.deps.authenticate(username, password, this.peer.remote.ip));
  }

  private admitted(username: string, accepted: boolean): boolean {
    if (!accepted) this.deps.onAuthFailure({ username, transport: 'telnet', ...this.peer });
    return accepted;
  }

  maxAuthAttempts(): number { return this.deps.dialect().telnetAttempts; }

  createShell(username: string | null): TelnetVtyShell | null {
    this.cli = this.deps.createCli(username ?? '', `telnet(${this.peer.remote.ip})`);
    const cli = this.cli;
    if (!cli) return null;
    this.disclaimer = new BannerAcceptance(this.deps.bannerLines('post'));
    const disclaimer = this.disclaimer;
    let ended = false;
    const dialogue = dialogueWith(cli);
    return {
      lastPendingInput: () => dialogue.lastPendingInput(),
      handleInput: async (value: string) => renderedLine(await dialogue.handleInput(value)),
      execute: (raw: string) => {
        if (disclaimer.awaiting()) {
          ended = disclaimer.answer(raw) === 'refused';
          if (ended) this.loggedOut(username ?? '');
          return '';
        }
        ended = closesSession(raw, cli);
        if (ended) this.loggedOut(username ?? '');
        const output = dialogue.execute(raw);
        return typeof output === 'string' ? renderedLine(output) : output.then(renderedLine);
      },
      getPrompt: () => (disclaimer.awaiting() ? BANNER_ACCEPT_PROMPT : cli.getPrompt()),
      lastEndedSession: () => ended,
      subscribeAsyncOutput: (sink) => cli.subscribeOutput?.(sink) ?? (() => undefined),
    };
  }

  openSession(username: string, _fromIp: string): TelnetSessionHandle | null {
    this.user = username;
    this.open = true;
    this.deps.onLogin({ username, transport: 'telnet', ...this.peer });
    const line = this.nextLine();
    return { id: line, line };
  }

  closeSession(): void {
    this.cli = null;
    this.loggedOut(this.user ?? '');
  }

  private loggedOut(user: string): void {
    if (!this.open) return;
    this.open = false;
    this.deps.onLogout(user);
  }

  idleTimeoutMs(): number | null { return this.deps.idleTimeoutMs(this.user); }
}

function renderedLine(text: string): string {
  if (text.length === 0) return '';
  return text.endsWith('\n') ? text : `${text}\n`;
}

function dialogueWith(cli: ManagementCli): VtyInteraction {
  return new VtyInteraction({ shell: cli.interactionPlanFor === undefined ? null : cli, device: null, run: (line) => { const output = cli.execute(line); return cli.takePendingAsync?.() ?? output; }, settle: (output) => output });
}

function closesSession(line: string, cli: ManagementCli): boolean {
  if (cli.closesSession !== undefined) return cli.closesSession(line);
  const prompt = cli.getPrompt();
  const word = line.trim().toLowerCase();
  if (word !== 'exit' && word !== 'quit') return false;
  return !prompt.includes('(');
}
