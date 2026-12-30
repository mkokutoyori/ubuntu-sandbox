import type { NegotiatedAlgorithms } from '../transport/SshKexInit';
import type { WrittenChunk } from '@/bash/runtime/OutputLog';
import type { RequiredAuthentication } from './RequiredAuthentication';
import type { CompletionItem } from '@/terminal/completion/sql/types';
/**
 * ISshServerContext — contract every device implements to host an SSH server.
 *
 * The handler depends on this interface, not on concrete devices: Linux,
 * Windows or any future device only need to provide an adapter.
 *
 * Reference: DESIGN-SSH-SFTP.md section 8.
 */

import type { EditorSession } from '@/network/devices/linux/editors/EditorView';
import type { AgentPort } from '../agent/AgentService';
import type { ISshAuthContext, AuthMethodType } from '../auth/ISshAuthMethod';
import type { ISftpFileSystem } from '../sftp/ISftpFileSystem';
import type { SshHostKey } from '../SshHostKey';
import type { SshCertificate } from '../certificate/SshCertificate';
import type { SshUserContext } from '../SshUserContext';
import type { ISshServerEventBus } from './SshServerEvent';
import type { SshInteractiveShell } from './SshInteractiveShell';
import type { TcpStream } from '@/network/tcp/types';
import type { AuthorizedKey, AuthorizedKeyOptions, KeySource } from '../SshPureUtils';
import type { SshAlgorithmPreferences } from '../transport/SshTransport';
import type { NegotiatedAlgorithms } from '../transport/SshKexInit';
export type { SshUserContext };

export interface SshServerConfig {
  readonly listenPort: number;
  readonly maxAuthTries: number;
  readonly maxSessions?: number;
  readonly permitRootLogin: boolean;
  readonly passwordAuthentication: boolean;
  readonly pubkeyAuthentication: boolean;
  readonly kbdInteractiveAuthentication?: boolean;
  readonly authMethodOrder?: readonly ('publickey' | 'keyboard' | 'password')[];
  readonly clientAliveInterval?: number;
  readonly clientAliveCountMax?: number;
  readonly loginGraceTime?: number;
  readonly maxStartups?: { readonly start: number; readonly rate: number; readonly full: number };
}

export interface ILinuxShell {
  readonly greeting?: string;
  readonly streamSession?: unknown;
  takeSessionHold?(): number;
  execute(line: string, onProgress?: (text: string) => void, stdin?: string): Promise<{
    stdout: string;
    stderr: string;
    exitCode: number;
    chunks?: readonly WrittenChunk[];
    /**
     * The remote asked for the screen to be wiped (`cls` on cmd, `clear`
     * on a POSIX shell). Clearing is the client's job, so the intent has
     * to cross the wire (docs/PRD-SSH-Unification.md §4bis B4).
     */
    clearScreen?: boolean;
    /**
     * The remote's shell is waiting on one value (a password for an ssh
     * or su it just started). Collecting it is the client's job, so the
     * challenge crosses the wire and the answer comes back through
     * `provideInput` (docs/PRD-SSH-Unification.md §4bis B4).
     */
    pendingInput?: { kind: 'password' | 'text'; promptText: string };
    /** The line logged the session out, using the remote's own exit word. */
    sessionEnded?: boolean;
  }>;
  refuseInput?(): string;
  /** Feed back the value the client collected for a pending challenge. */
  provideInput?(value: string): Promise<{
    stdout: string;
    stderr: string;
    exitCode: number;
    clearScreen?: boolean;
    pendingInput?: { kind: 'password' | 'text'; promptText: string };
  }>;
  /**
   * Tab-completion candidates for a partial line, answered in this
   * shell's own context (its cwd, its CLI mode). Absent means the
   * remote offers no completion (docs/PRD-SSH-Unification.md §4bis B1).
   */
  getCompletions?(line: string): string[];
  completionDetail?(line: string, cursor?: number): { readonly items: readonly CompletionItem[]; readonly start: number; readonly end: number } | null;
  /** Completion that needs a round trip (a nested hop's own candidates). */
  getCompletionsAsync?(line: string): Promise<string[] | null>;
  /** Ctrl+C reaching a job that runs below this shell (a nested hop). */
  interrupt?(): boolean;
  /**
   * True when `?` is a help key on this remote rather than an ordinary
   * character — a network CLI, not a POSIX shell where `?` is a glob.
   * Lets a client offer inline help without breaking `ls ?.txt`.
   */
  readonly supportsInlineHelp?: boolean;
  /**
   * True when this remote is a POSIX shell. It settles the handful of
   * behaviours a client would otherwise have to assume: Ctrl+D is EOF
   * and logs out, and `clear` wipes the screen. cmd.exe ignores Ctrl+D
   * and does not know `clear`; on a vendor CLI `clear` is a real command
   * (`clear counters`) — so the client asks instead of assuming
   * (docs/PRD-SSH-Unification.md §4bis B4). Defaults to true.
   */
  readonly posixShell?: boolean;
  /**
   * Which login shell the channel lands on (`bash`, `cmd`, `cisco-ios`,
   * `huawei-vrp`): announced to the client, which would otherwise have to
   * read it off the peer machine.
   */
  readonly loginShellKind?: string;
  /**
   * The remote's own prompt as it stands right now. Read after each line,
   * since the command may have changed it (`cd`, `enable`,
   * `configure terminal`). Optional: a context that omits it leaves the
   * client rendering its own prompt exactly as before
   * (docs/PRD-SSH-Unification.md §3.1).
   */
  getPrompt?(): string;
  /**
   * True while a sub-shell launched on this channel (SQL*Plus, RMAN,
   * PowerShell, a future psql) owns the input. The client uses it to
   * know that `exit` pops that interpreter rather than closing the SSH
   * session (docs/PRD-SSH-Unification.md §4bis B2).
   */
  isNested?(): boolean;
  nestedCompletionStyle?(): 'readline' | 'cycling' | null;
  /**
   * Output this shell produces on its own, with no line to attach it to:
   * a router's `debug` traces and its `terminal monitor` syslog. The
   * handler pushes whatever arrives here down the channel as it happens.
   * Absent means the remote never speaks unprompted (every POSIX shell).
   */
  subscribeAsyncOutput?(sink: (line: string) => void): () => void;
  /**
   * Open an editor for `commandLine` on this channel, or return null
   * when the line opens none. The engine runs here, against the real
   * filesystem this shell already acts on — permissions, swap files and
   * `:!cmd` are the remote's own (docs/PRD-SSH-Unification.md §4bis B3).
   */
  openEditor?(commandLine: string): EditorSession | null | Promise<EditorSession | null>;
  /**
   * The editor a nested hop would open, reached through that hop's own
   * channel: this shell only relays keystrokes and screens, as the `ssh`
   * client of an intermediate host relays its pty.
   */
  editorRelay?(): EditorRelay | null;
  /** The client's terminal changed size (window-change, RFC 4254 §6.7). */
  setWindowSize?(rows: number, cols: number): void;
  /** Release any per-session resources (e.g. a real LinuxShellSession's `-bash` process table entry). */
  dispose?(): void;
}

export const SSHD_MAX_AUTH_TRIES_REASON = 'Too many authentication failures';

export interface SshTransportPolicy {
  readonly algorithms?: SshAlgorithmPreferences;
  readonly groupExchangeMinBits?: number;
  readonly extInfo?: boolean;
}

export interface HostCertificateBinding {
  readonly certificate: SshCertificate;
  readonly hostKey: SshHostKey;
}

export interface ISshServerContext {
  readonly hostKey: SshHostKey;
  readonly connectionLimitScope?: object;
  nowMs?(): number;
  additionalHostKeys?(): SshHostKey[];
  hostCertificates?(): HostCertificateBinding[];
  readonly config: Readonly<SshServerConfig>;
  readonly auth: ISshAuthContext;
  getFilesystem(userCtx: SshUserContext, clientIp?: string): ISftpFileSystem;
  /**
   * @param opts.interactive True for a persistent `shell_open`/`shell_input`
   * channel (a real pty — colorized output, hung-up on close); false/omitted
   * for a one-shot `exec` (no pty — no color, exits gracefully). Only
   * Linux's implementation currently distinguishes the two.
   */
  getShell(
    userCtx: SshUserContext, cwd: string,
    opts?: {
      interactive?: boolean; clientIp?: string; clientPort?: number; agent?: AgentPort;
      exec?: { readonly environment: ReadonlyMap<string, string>; readonly pty: { term: string; columns: number; rows: number } | null; readonly keyOptions: AuthorizedKeyOptions | null };
    },
  ): ILinuxShell;
  acceptsEnvironment?(name: string): boolean;
  userPolicyRefusal?(user: string, address: string): string | null;
  ptyPermitted?(user: SshUserContext, clientIp: string, keyOptions: AuthorizedKeyOptions | null): boolean;
  agentForwardingPermitted?(user: SshUserContext, clientIp: string, keyOptions: AuthorizedKeyOptions | null): boolean;
  accountLocked?(user: string): boolean;
  holdSession?(user: SshUserContext, clientIp: string, seconds: number): void;
  /**
   * Optional per-channel real-time job runtime (streaming `ping`, Ctrl+C
   * interrupt). SshServerHandler constructs one per `shell_open` and tries
   * it before falling back to `getShell().execute()` for every line. Only
   * Linux implements this; Cisco/Huawei/Windows remote shells are
   * unaffected and always use the plain one-shot `getShell()` path.
   */
  createInteractiveShell?(userCtx: SshUserContext): SshInteractiveShell | null;
  /**
   * How long an interactive shell channel may sit idle before the server
   * hangs it up, in milliseconds — a network CLI's `exec-timeout` on the
   * line the session landed on. Null (or an absent implementation) means
   * the line never times out, which is what a POSIX sshd does.
   */
  execIdleTimeoutMs?(username?: string): number | null;
  getMotd(session?: { readonly user: string; readonly ip: string; readonly port?: number }): string;
  getLastLogin(user: string): string | null;
  recordLogin(user: string, fromIp: string, algorithms?: NegotiatedAlgorithms | null): void;
  attachTerminal?(user: string, fromIp: string): void;
  /**
   * Optional logout hook fired by SshServerHandler when an authenticated
   * session ends (channel close, client disconnect, or transport drop).
   * Implementations publish
   * `windows.account.logoff` on Windows so the Security event log
   * receives 4634 in addition to the 4624/4625 it already gets.
   */
  recordLogout?(user: string, fromIp: string): void;
  /**
   * Optional auth-failure hook used by SshServerHandler when the handshake or
   * password/pubkey check is rejected (analysis doc §1.4/§1.5). Implementations
   * append to /var/log/auth.log.
   */
  recordAuthFailure?(user: string, fromIp: string, reason: string): void;
  clientPort?(fromIp: string): number | undefined;
  connectionClosed?(user: string, fromIp: string, fromPort?: number): void;
  connectionEnded?(fromIp: string, port: number | undefined): void;
  /**
   * Build a fully-populated SshUserContext from /etc/passwd (real uid/gid/groups/home).
   * Returns null when the user does not exist on this system.
   */
  buildUserContext(username: string): SshUserContext | null;
  /**
   * Optional reactive event bus. When provided, SshServerHandler uses it
   * instead of allocating its own, so reactive subscribers attached to the
   * context (logger, throttler) see every event.
   */
  readonly events?: ISshServerEventBus;
  /**
   * Optional rate-limit gate. Returning true makes SshServerHandler refuse
   * authentication attempts from the given IP without consulting `auth`.
   */
  isClientBlocked?(ip: string, user?: string): boolean;
  /**
   * Optional empty-password gate. Used by the handler before delegating to
   * `auth.checkPassword`. Defaults to "rejected" when not implemented.
   */
  permitEmptyPasswords?(): boolean;
  /**
   * Pre-auth banner text from sshd_config's `Banner` file directive.
   * The handler surfaces it in the protocol-hello reply so clients can
   * display it before prompting for credentials (real OpenSSH emits
   * SSH_MSG_USERAUTH_BANNER).
   */
  getBanner?(): string | null;
  bannerFor?(user: string, clientIp: string): string | null;
  serverIdentification?(): string;
  transportPolicy?(): SshTransportPolicy;
  transportEstablished?(clientIp: string, algorithms: NegotiatedAlgorithms): void;
  openDirectTcpip?(request: DirectTcpipRequest): Promise<DirectTcpipOutcome>;
  openRemoteForward?(request: RemoteForwardRequest): RemoteForwardOutcome;
  accountNames?(): SftpAccountNames;
  rsyncAccounts?(): RsyncAccounts | null;
  rootMayLogIn?(method: 'password' | 'publickey', keyForcesCommand?: boolean): boolean;
  admittedKey?(user: string, publicKey: string, source: KeySource): AuthorizedKey | null;
  readonly shellReadsScripts?: boolean;
  originalCommandLine?(forced: string, asked: string): string;
  forcedCommand?(user: SshUserContext, clientIp: string, keyOptions: AuthorizedKeyOptions | null): string | null;
  loginShellRefusal?(user: SshUserContext, clientIp?: string): { readonly output: string; readonly exitCode: number } | null;
  subsystemAdmitted?(name: string, user: SshUserContext): boolean;
  sftpService?(user: SshUserContext, clientIp: string, launch: SftpLaunch, keyOptions: AuthorizedKeyOptions | null): SftpServicePlan;
  sftpSessionRoot?(user: SshUserContext, clientIp?: string): string;
  readonly maxAuthTriesDisconnect?: string;
  maxAuthTriesFor?(user: string, clientIp: string): number;
  requiredAuthentication?(user: string, clientIp: string): RequiredAuthentication;
  authMethodEnabled?(user: string, clientIp: string, method: 'password' | 'publickey' | 'keyboard-interactive'): boolean;
  availableMethodsFor?(user: string, clientIp: string): readonly AuthMethodType[];
}

export interface DirectTcpipRequest {
  readonly user: SshUserContext;
  readonly clientIp: string;
  readonly keyOptions: AuthorizedKeyOptions | null;
  readonly host: string;
  readonly port: number;
}

import type { SftpAccountNames } from '../sftp/SftpWireSession';
import type { RsyncAccounts } from '@/network/protocols/rsync/RsyncEntry';
import type { SftpLaunch, SftpServicePlan } from './SftpServicePlan';
import type { EditorRelay } from '@/shell/SubShellStack';

export interface RemoteForwardRequest {
  readonly user: SshUserContext;
  readonly clientIp: string;
  readonly keyOptions: AuthorizedKeyOptions | null;
  readonly bindAddress: string;
  readonly port: number;
  readonly onConnection: (stream: TcpStream) => void;
}

export type RemoteForwardOutcome =
  | { readonly kind: 'listening'; readonly port: number; readonly stop: () => void }
  | { readonly kind: 'prohibited' }
  | { readonly kind: 'bind-failed' };

export type DirectTcpipOutcome =
  | { readonly kind: 'open'; readonly stream: TcpStream }
  | { readonly kind: 'prohibited' }
  | { readonly kind: 'connect-failed'; readonly reason: string };

export const DEFAULT_SSH_SERVER_CONFIG: SshServerConfig = Object.freeze({
  listenPort: 22,
  maxAuthTries: 6,
  permitRootLogin: true,
  passwordAuthentication: true,
  pubkeyAuthentication: true,
});
