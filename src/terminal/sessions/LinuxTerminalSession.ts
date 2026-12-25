import {
  closeUnitEdit, fullScreenEditor, isFullScreenEditor, openUnitEdit, parseUnitEditArguments, unitEditorWords,
  type UnitEditRequest, type UnitEditSession,
} from '@/network/devices/linux/systemd/UnitEdit';
import { plainPrompt } from '@/bash/runtime/PromptString';
import type { CompletionItem } from '@/terminal/completion/sql/types';
/**
 * LinuxTerminalSession — Ubuntu terminal emulation model.
 *
 * Features ported from the original Terminal.tsx:
 *   - Interactive multi-step prompts (sudo, su, passwd, adduser)
 *   - ANSI color support (handled in the view via AnsiRenderer)
 *   - Text editors (nano, vi, vim) via EditorOverlay
 *   - Colored prompt (user@host:path$)
 *   - Tab completion
 */

import { installedVersionIn } from '@/network/devices/linux/packages/PackageState';
import { execTerminalText } from '@/network/protocols/ssh/channels/ISshChannel';
import { ubuntuOpenSshRelease } from '@/network/protocols/ssh/OpenSshRelease';
import { SCREEN_REPAINT_MARK } from '@/network/protocols/ssh/server/SshScreenRepaint';
import { simulationDate, simulationNowMs } from '@/network/core/SystemClock';

import type { StrictHostKeyChecking } from '@/network/protocols/ssh/SshConnectOptions';
import { Equipment } from '@/network';
import { sshUnreachableReason } from '@/terminal/ssh/wireSshLogin';
import { connectionClosedLine, remoteTerminalOptions } from '@/terminal/ssh/remoteTerminal';
import { IPAddress } from '@/network/core/types';
import { PortNumber } from '@/network/core/ports/PortNumber';
import { parseDialAddress, type DialAddress } from '@/network/tcp/dial';
import { findHostByAddress } from '@/network/devices/linux/network/HostLookup';
import { createPing, type PingRun } from '@/network/devices/linux/commands/net/Ping';
import { runTraceroute } from '@/network/devices/linux/commands/net/Traceroute';
import { isSilentSqlPlus } from '@/terminal/commands/database';
import { parseMtrArgs, MtrHopStats, formatMtrFrame, MTR_USAGE, MTR_VERSION, type MtrHopProbe } from '@/network/devices/linux/Mtr';
import { parseWatchArgs } from '@/network/devices/linux/coreutils/WatchRunner';
import { parseIpMonitorSpec } from '@/network/devices/linux/LinuxIpCommand';
import { parseVmstatArgs, vmstatHeader, formatVmstatRow } from '@/network/devices/linux/system/Vmstat';
import {
  parseMpstatArgs,
  mpstatColumnHeader,
  formatMpstatRow,
  formatMpstatAverageRow,
  MpstatAccumulator,
} from '@/network/devices/linux/system/Mpstat';
import {
  parsePidstatArgs,
  pidstatColumnHeader,
  formatPidstatCpuRow,
  formatPidstatMemRow,
  formatPidstatAverageCpuRow,
  formatPidstatAverageMemRow,
  PidstatAccumulator,
  type PidstatCpuRow,
  type PidstatMemRow,
} from '@/network/devices/linux/system/Pidstat';
import { parseIostatArgs, renderIostatReport } from '@/network/devices/linux/system/Iostat';
import {
  parseDstatArgs, formatDstatHeader, formatDstatRow, newDstatRateState,
  DSTAT_USAGE, DSTAT_VERSION, DSTAT_LISTING,
} from '@/network/devices/linux/system/Dstat';
import { interleaveTcpdumpStreams, runTcpdump } from '@/network/devices/linux/network/tcpdump/TcpdumpRunner';
import { planLinuxStream, planCaptureTool, captureToolInvocation, type StreamPlan, type StreamScreen } from '@/terminal/streams/LinuxStreamPlans';
import { primaryShellKindFor } from '@/shell/shellKind';
import {
  TerminalSession, TerminalTheme, SessionType,
  KeyEvent, InputMode, withTimeout, DeviceOfflineError,
  type CompletionPopupSource,
} from './TerminalSession';
import { followArguments, snapshotCommand } from '@/network/devices/linux/journal/JournalFollow';
import type { VipwEdit } from '@/network/devices/linux/shadow/Vipw';
import { LinuxMachine } from '@/network/devices/LinuxMachine';
import { RdpDesktopShell } from '@/shell/adapters/RdpDesktopShell';
import { sudoersTextSyntax } from '@/network/devices/linux/iam/VisudoCheck';
import { parseVisudoArguments } from '@/network/devices/linux/commands/iam/Visudo';
import { SUDOERS_PATH } from '@/network/devices/linux/iam/SudoPolicyEngine';
import { validateCrontabContent } from '@/network/devices/linux/cron/CrontabParser';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import { AnsiOutputFormatter, type IOutputFormatter } from '@/terminal/core/OutputFormatter';
import { CompletionController, ReadlinePolicy, LastWordSource, ghostRemainder, driveSubShellTab, subShellGhostRemainder, SubShellCompletionControllers, SubShellLineBuffer, RemoteGhost } from '@/terminal/completion';
import {
  bashPromptParts, collapseHome, formatBashPrompt, parseBashPrompt,
} from '@/network/devices/linux/shell/BashPrompt';
import type { SubShellTabHost } from '@/terminal/completion';
import { toInteractiveSteps } from '@/terminal/flows/planAdapter';
import { analyzeBashInput } from '@/bash/incompleteInput';
import {
  parseReadInvocation as parseReadInvocationLib,
  performInteractiveRead as performInteractiveReadLib,
  PromiseInputBroker as PromiseInputBrokerLib,
} from '@/shell/input';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { AtSubShell } from '@/terminal/subshells/AtSubShell';
import type { InteractiveHandoff, InteractiveHandoffPort } from '@/network/devices/linux/InteractiveHandoff';
import { NsupdateSubShell } from '@/terminal/subshells/NsupdateSubShell';
import { nsupdateNamesAFile } from '@/network/dns/update/NsupdateScript';
import { parseNsupdateKeyOption } from '@/network/dns/update/NsupdateScript';
import type { TsigKey } from '@/network/dns/tsig/Tsig';
import { FtpSubShell } from '@/terminal/subshells/FtpSubShell';
import { FtpClientSession } from '@/network/ftp/FtpClientSession';
import { AdrciSubShell } from '@/terminal/subshells/AdrciSubShell';
import { DEFAULT_OS_CONTEXT } from '@/database/oracle/security/types';
import { ListenerControlUtility } from '@/terminal/commands/ListenerControlUtility';
import { ListenerControlSubShell } from '@/terminal/subshells/ListenerControlSubShell';
import { DgmgrlSubShell } from '@/terminal/subshells/DgmgrlSubShell';
import { DgmgrlClient, dgmgrlConversation, type DgmgrlConversation } from '@/terminal/commands/DgmgrlCommands';
import { adrciBanner, adrciInterpreterOn } from '@/terminal/commands/adrci';
import { NslookupSubShell } from '@/terminal/subshells/NslookupSubShell';
import { BindNslookupInterpreter } from '@/network/devices/linux/commands/dns/BindNslookupInterpreter';
import { readResolverIP } from '@/network/devices/linux/commands/dns/resolverIP';
import { RemoteShellSubShell } from '@/terminal/subshells/RemoteShellSubShell';
import { OpenSslSClientSubShell } from '@/terminal/subshells/OpenSslSClientSubShell';
import { OpenSslSServerSubShell } from '@/terminal/subshells/OpenSslSServerSubShell';
import { SshInteractiveSubShell } from '@/terminal/subshells/SshInteractiveSubShell';
import { NetkitTelnetSubShell, deviceWireDeps } from '@/terminal/subshells/NetkitTelnetSubShell';
import { establishedSessionLiveness, peerLiveness } from '@/network/protocols/ssh/sessionLiveness';
import type { EditorView } from '@/network/devices/linux/editors/EditorView';
import { editorLaunchFailure, launchedFilePath, parseEditorArgs, parseEditorLaunch, isEditorSegment, withRcfiles } from '@/network/devices/linux/editors/editorLaunch';
import { LinuxEditorFsContext } from './LinuxEditorFsContext';
import { matchFullScreenProgram, openFullScreenProgram } from '@/network/devices/linux/editors/FullScreenPrograms';
import { installDefaultEditors } from '@/network/devices/linux/editors/registerEditors';
import { localEditorTransport } from '@/terminal/editors/LocalEditorTransport';
import {
  createRemoteEditorController,
  type RemoteEditorTransport,
} from '@/terminal/editors/RemoteEditorController';
import { installDefaultShells } from '@/shell/registerDefaults';
import { ShellFactory } from '@/shell/ShellFactory';
import { ShellSubShellAdapter } from '@/shell/ShellSubShellAdapter';
import { LinuxBashShell } from '@/shell/adapters/LinuxBashShell';
import { ShellContext } from '@/shell/ShellContext';
import { SqlPlusShell } from '@/shell/adapters/SqlPlusShell';
import { RmanShell } from '@/shell/adapters/RmanShell';
import type { ITerminalIO } from '@/network/protocols/ssh/session/TerminalSshInteractionHandler';
import type { SftpClientSession } from '@/network/protocols/ssh/sftp/client/SftpClientCommand';
import { parseSftpCommandLine } from '@/network/protocols/ssh/sftp/client/SftpCommandLine';
import { SshSession } from '@/network/protocols/ssh/session/SshSession';
import {
  OPENSSH_DEFAULT_IDENTITY_FILES,
  SshConnectOptionsBuilder,
  sshClientAlgorithms,
  sshClientAuthentication,
  type SshClientAuthentication,
} from '@/network/protocols/ssh/SshConnectOptions';
import { sshReplyWithoutSession } from '@/network/protocols/ssh/SshClientCommandLine';
import { OPENSSH_UBUNTU_22_04 } from '@/network/protocols/ssh/OpenSshRelease';
import { SilentSshInteractionHandler } from '@/network/protocols/ssh/session/ISshInteractionHandler';
import { TerminalSshInteractionHandler } from '@/network/protocols/ssh/session/TerminalSshInteractionHandler';
import { QueuedTerminalIO, QueuedTerminalIOCancelled } from '@/network/protocols/ssh/session/QueuedTerminalIO';
import { isOk } from '@/network/protocols/ssh/Result';
import { isSshKeygenCapableHost } from '@/network/equipment/HostCapabilities';
import { splitShellWords } from '@/bash/runtime/ShellWords';
import { parseScpEndpoint } from '@/network/protocols/ssh/Scp';
import { parseScpCommandLine } from '@/network/protocols/ssh/scp/ScpCommandLine';
import type { SshPortForward } from '@/network/devices/linux/network/SshPortForward';
import type { SshClientHandle } from '@/network/devices/linux/network/SshClientProcess';
import {
  parseSshArgs,
  type ParsedSshArgs,
} from './sshArgs';
import {
  linuxClientLayout, resolveClientInvocation, splitSshCommandLine, type ClientInvocation,
} from '@/network/protocols/ssh/client/SshClientInvocation';
import { proxyJumpRoute } from '@/network/protocols/ssh/client/ProxyJumpRoute';
import type { SshClientSettings } from '@/network/protocols/ssh/client/SshClientSettings';
import type { ISshLocalFs } from '@/network/protocols/ssh/ISshLocalFs';
import { PROXY_CLOSED, tunnelThrough } from '@/network/devices/linux/network/SshProxyJump';
import type { SshAlgorithmPreferences } from '@/network/protocols/ssh/transport/SshTransport';
import type { TcpConnector } from '@/network/tcp/types';
import { processSubShellLine, type ISubShell } from '@/terminal/subshells/ISubShell';
import { CC } from '@/network/devices/linux/tty/Termios';
import { echoedControl, echoesInput, interruptsOn } from '@/network/devices/linux/tty/TtyLineDiscipline';
import { dataPumpClientOn } from '@/terminal/commands/dataPump';
import { ClientDialogSubShell, type PromptingClient } from '@/terminal/subshells/ClientDialogSubShell';
import { sqlLoaderOn } from '@/terminal/commands/sqlLoader';
import { Orapwd } from '@/database/oracle/passwordfile/Orapwd';
import { handleLsnrctl, handleTnsping, handleDbca, handleAdrci } from '@/terminal/commands/OracleCommands';
import type { FlowContext, InteractiveStep } from '@/terminal/core/types';

import { localListenerFailure, NO_LOCAL_FORWARDING, remoteForwardReport } from '@/network/protocols/ssh/ForwardOpening';

interface ResolvedSshInvocation extends ParsedSshArgs {
  readonly jumps: readonly SshClientSettings[];
  readonly jumpLoop?: string;
  readonly certificateFiles?: readonly string[];
  readonly knownHosts?: { readonly user: readonly string[]; readonly global: readonly string[] };
}

// ─── Theme ────────────────────────────────────────────────────────

const LINUX_THEME: TerminalTheme = {
  sessionType: 'linux',
  backgroundColor: '#300a24',
  textColor: '#ffffff',
  errorColor: '#ef2929',
  promptColor: '#ffffff',
  fontFamily: "'Ubuntu Mono', 'Fira Code', 'Cascadia Code', 'Consolas', 'Monaco', monospace",
  infoBarBg: '#2c0a1f',
  infoBarText: '#c0a0b0',
  infoBarBorder: '#5c3d50',
};

// ─── Session ──────────────────────────────────────────────────────

const VISUDO_CHOICES = [
  'Options are:', '  (e)dit sudoers file again', '  e(x)it without saving changes to sudoers file',
  '  (Q)uit and save changes to sudoers file (DANGER!)', '',
];

const PAGERS: ReadonlySet<string> = new Set(['less', 'more']);

export class LinuxTerminalSession extends TerminalSession {
  currentPath: string;
  currentUser: string;
  private readonly _flowFormatter = new AnsiOutputFormatter();
  /** Tab suggestions currently shown (null = hidden) */
  tabSuggestions: string[] | null = null;
  private readonly rootCompletion =
    new CompletionController(new ReadlinePolicy({ caseInsensitive: false }));
  private readonly subShellCompletion = new SubShellCompletionControllers();
  /** Active sub-shell (SQL*Plus, or any future REPL). Null when in normal bash mode. */
  private activeSubShell: ISubShell | null = null;

  /**
   * Accumulated physical lines of a not-yet-complete command (open quote,
   * trailing `\`, dangling connector, open block, or here-document). Null
   * when no continuation is in progress. Drives the PS2 `>` prompt.
   */
  private _continuationBuffer: string | null = null;
  /**
   * The delimiter the accumulation is waiting for, when the reason for the
   * continuation is a here-document specifically. Null for every other
   * reason. Ctrl+D and Tab behave differently inside a here-document body
   * than inside an open quote or block, and this is what tells them apart.
   */
  private _pendingHeredocDelimiter: string | null = null;
  /** Line number the current here-document body started on, for the EOF warning. */
  private _heredocStartLine = 0;

  /**
   * Top of the active shell stack — for IShellBase introspection. When
   * a sub-shell (sqlplus, rman, sftp, SSH push) is pushed, surface it;
   * otherwise null (native bash is driven inline by the session for
   * historical reasons, predating the IShell layer).
   */
  override get activeShell(): import('@/shell/IShellBase').IShellBase | null {
    return this.activeSubShell;
  }
  /** Command history for the active sub-shell. */
  private subShellHistory: string[] = [];
  /** History navigation index for the active sub-shell (-1 = not navigating). */
  private subShellHistoryIndex: number = -1;
  /** Saved input before history navigation started. */
  private subShellSavedInput: string = '';

  private sshTrail: ReadonlyArray<{ host: string; user: string }> = [];

  /**
   * Reactive SSH IO: holds the QueuedTerminalIO that bridges the async SSH
   * connection layer (host-key prompts, password prompts) to the terminal's
   * key-handling pipeline. Non-null only while an SSH connection is in progress.
   */

  /**
   * Per-terminal shell session (allocated on Linux machines). Holds the
   * cwd/env/su-stack/job-table/history that belong to *this* terminal
   * exclusively. Null when running on a non-Linux device (e.g. a future
   * embedded board falling back to the legacy shared executor).
   *
   * See terminal_gap.md §2.
   */
  shell: LinuxShellSession | null = null;

  /**
   * Pending tail of a compound command (`mkdir foo && nano foo/x &&
   * cat foo/x`) whose middle segment was an editor invocation. The
   * editor overlay takes over the UI; once it exits, we resume the
   * chain. Null while no editor is suspended.
   *
   * Each element is a [connector, command] pair: connector is the
   * operator that ties the segment to the editor's exit code
   * ('&&' = only-on-success, '||' = only-on-failure, ';' = always).
   */
  private _pendingChainAfterEditor: Array<{ connector: ';' | '&&' | '||'; cmd: string }> | null = null;

  /**
   * Local-bash IShell instance the session delegates plain-command
   * execution to. Created lazily so the per-terminal LinuxShellSession
   * (which holds cwd / env / suStack / lastExitCode) is already
   * allocated; shares the session by passing `preexistingSession` so
   * cwd updates propagate seamlessly between the legacy path and the
   * shell-driven path. Null when the underlying device is not a
   * `LinuxMachine` (synthetic test doubles).
   */
  private rootBash: LinuxBashShell | null = null;
  /** Pending input asked for by the root bash shell (nested ssh password). */
  private rootBashPendingInput: { kind: 'password' | 'text'; promptText: string } | null = null;

  private ensureRootBash(): LinuxBashShell | null {
    if (!(this.device instanceof LinuxMachine) || !this.shell) return null;
    // Re-create when the bound session no longer matches the active one.
    // The previous instance is disposed (no-op on the session itself: it
    // doesn't own it) so its internal state is freed.
    const sessionDrifted = this.rootBash !== null
      && (this.rootBash as unknown as { session: LinuxShellSession | null }).session !== this.shell;
    if (this.rootBash && !sessionDrifted) return this.rootBash;
    if (this.rootBash && sessionDrifted) {
      this.rootBash.deactivate();
      this.rootBash.dispose();
      this.rootBash = null;
    }
    const creds = this.shell.user === 'root'
      ? ShellContext.rootCredentials()
      : ShellContext.userCredentials(this.shell.user);
    const ctx = new ShellContext(
      this.device.getHostname?.() ?? 'localhost',
      creds,
      this.shell.cwd,
    );
    this.rootBash = new LinuxBashShell({
      device: this.device,
      user: this.shell.user,
      context: ctx,
      connection: 'console',
      preexistingSession: this.shell,
      ownsSession: false,
    });
    this.rootBash.setInputHost(this.getInputHost());
    this.rootBash.activate();
    return this.rootBash;
  }

  /**
   * Push an IShell as the session's active sub-shell, wrapping it in a
   * ShellSubShellAdapter so the legacy stack mechanics (handleSubShellKey,
   * sub-shell history) keep working unchanged.
   */
  private pushIShellAsSubShell(child: import('@/shell').IShell): void {
    if (child.exitedAtLaunch === true) {
      if (child.launchExitCode !== undefined && this.shell) this.shell.lastExitCode = child.launchExitCode;
      for (const line of child.getActivationBanner()) this.addLine(line);
      child.dispose();
      this.notify();
      return;
    }
    if (typeof child.setInputHost === 'function') child.setInputHost(this.getInputHost());
    const adapter = new ShellSubShellAdapter(child);
    if (this.activeSubShell) this.iShellSubStack.push(this.activeSubShell);
    this.activeSubShell = adapter;
    for (const line of child.getActivationBanner()) this.addLine(line);
    child.activate();
    const initial = child.initialPendingInput ?? null;
    if (initial !== null) this.subShellPendingInput = initial;
    this.notify();
  }

  /** Stack of paused sub-shells when nesting through bash-driven launches. */
  private iShellSubStack: import('@/terminal/subshells/ISubShell').ISubShell[] = [];

  /**
   * The pending input directive most recently requested by the active
   * sub-shell. Routes the next Enter to subshell.handleInput.
   */
  private subShellPendingInput: { kind: 'password' | 'text'; promptText: string } | null = null;

  /**
   * Forward a value the host collected after a pendingInput directive
   * to the active sub-shell's handleInput.
   */
  private async feedSubShellInput(value: string): Promise<void> {
    if (!this.activeSubShell || typeof this.activeSubShell.handleInput !== 'function') {
      this.notify(); return;
    }
    const result = await this.activeSubShell.handleInput(value);
    if (result.styledOutput && result.styledOutput.length > 0) {
      for (const styled of result.styledOutput) this.addStyledLine(styled.segments, styled.lineType);
    } else {
      for (const line of result.output) this.addLine(line);
    }
    if (result.exit) { this.exitSubShell(result.exitCode); return; }
    if (result.childShell) { this.pushIShellAsSubShell(result.childShell); return; }
    if (result.pendingInput) {
      this.subShellPendingInput = result.pendingInput;
      this.inputMode = result.pendingInput.kind === 'password'
        ? { type: 'password', promptText: result.pendingInput.promptText }
        : { type: 'interactive-text', promptText: result.pendingInput.promptText };
    }
    this.notify();
  }

  /**
   * Forward a value the host collected after a pendingInput directive
   * to the root bash shell's `handleInput`. Mirrors the apply logic of
   * executeCommand so the shell can either push a child (auth ok), ask
   * for another attempt (auth retry) or emit a final error.
   */
  private async feedRootBashInput(value: string): Promise<void> {
    const shell = this.rootBash;
    if (!shell || typeof shell.handleInput !== 'function') { this.notify(); return; }
    const result = await shell.handleInput(value);
    if (result.styledOutput && result.styledOutput.length > 0) {
      for (const styled of result.styledOutput) this.addStyledLine(styled.segments, styled.lineType);
    } else {
      for (const line of result.output) this.addLine(line);
    }
    if (result.childShell) { this.pushIShellAsSubShell(result.childShell); return; }
    if (result.pendingInput) {
      this.rootBashPendingInput = result.pendingInput;
      this.inputMode = result.pendingInput.kind === 'password'
        ? { type: 'password', promptText: result.pendingInput.promptText }
        : { type: 'interactive-text', promptText: result.pendingInput.promptText };
    }
    this.notify();
  }

  protected override applyWindowSize(rows: number, cols: number): void {
    if (this.shell) this.shell.windowSize = { rows, cols };
    this.activeSubShell?.resize?.(rows, cols);
    for (const sub of this.iShellSubStack) sub.resize?.(rows, cols);
  }

  private adoptWindowSize(shell: LinuxShellSession): LinuxShellSession {
    const size = this.windowSize;
    if (size !== null) shell.windowSize = size;
    return shell;
  }

  constructor(id: string, device: Equipment) {
    super(id, device);
    // Allocate a dedicated -bash on the device when possible so multiple
    // terminals on the same machine have isolated cwd / env / su stack.
    if (device instanceof LinuxMachine) {
      this.shell = this.adoptWindowSize(device.openShellSession({ onDesktop: true }));
      this.currentPath = this.shell.cwd;
      this.currentUser = this.shell.user;
      // Make sure the terminal tears down its session when the manager
      // disposes it (closing tty, killing -bash, releasing pts slot).
      this.registerTearDown(() => {
        const s = this.shell;
        if (s && device instanceof LinuxMachine) {
          device.closeShellSession(s);
        }
        this.shell = null;
      });
    } else {
      this.currentPath = this.device.getCwd?.() || '/home/user';
      this.currentUser = this.device.getCurrentUser?.() || 'user';
    }
  }

  protected getFlowFormatter(): IOutputFormatter { return this._flowFormatter; }

  protected override getFlowUser(): string {
    return this.shell?.user ?? this.currentUser;
  }

  /**
   * Route every command through the per-terminal shell session so that
   * cwd / env / su stack mutations stay local to this terminal. Falls back
   * to the shared executor only when no session has been allocated (e.g.
   * the device is not a LinuxMachine).
   */
  protected override async executeOnDevice(
    command: string,
    timeoutMs?: number,
  ): Promise<string> {
    const dev = this.device;
    if (!dev.getIsPoweredOn()) throw new DeviceOfflineError(dev.getName());
    if (this.shell && dev instanceof LinuxMachine) {
      const promise = dev.executeCommandInSession(command, this.shell);
      return timeoutMs != null ? withTimeout(promise, timeoutMs) : promise;
    }
    return super.executeOnDevice(command, timeoutMs);
  }

  // ── Template implementations ────────────────────────────────────

  getSessionType(): SessionType { return 'linux'; }
  getTheme(): TerminalTheme { return LINUX_THEME; }

  getPrompt(): string {
    return this.activeSubShell ? this.activeSubShell.getPrompt() : plainPrompt(this.getStyledPrompt());
  }

  override getStyledPrompt(): string {
    if (this.activeSubShell) return this.activeSubShell.getStyledPrompt?.() ?? this.activeSubShell.getPrompt();
    if (this.shell && this.device instanceof LinuxMachine) {
      return this._continuationBuffer === null ? this.device.shellPromptOf(this.shell) : this.device.continuationPromptOf(this.shell);
    }
    if (this._continuationBuffer !== null) return '> ';
    const user = this.currentUser;
    return formatBashPrompt(bashPromptParts({
      user,
      root: user === 'root',
      hostname: this.device.getHostname() || 'localhost',
      cwd: this.currentPath,
      home: homeDirectoryOn(this.device, user),
    }));
  }

  getInfoBarContent() {
    // The InfoBar identifies the local terminal modal — it must NOT change
    // when the user `ssh`-pushes onto a remote.
    const local = this.getLocalDevice();
    const hostname = local.getHostname() || 'localhost';
    const path = collapseHome(this.currentPath, homeDirectoryOn(local, this.currentUser));
    return { left: `${this.currentUser}@${hostname}: ${path}` };
  }

  getLocalDevice(): Equipment {
    return this.device;
  }

  async init(): Promise<void> {
    // Linux terminal has no boot sequence — ready immediately. We
    // pre-register the default shells so bash's SUBSHELL_TRIGGERS find
    // the SqlPlus / RMAN / SFTP adapters when the user invokes them.
    installDefaultShells();
    const greeting = this.shell?.greeting ?? '';
    if (greeting !== '') for (const line of greeting.replace(/\n$/, '').split('\n')) this.addLine(line);
  }

  // ── Input mode ──────────────────────────────────────────────────

  override get currentInputMode(): InputMode {
    if (this.inputHostImpl.hasPendingRequest()
        && (this.inputMode.type === 'password' || this.inputMode.type === 'interactive-text')) {
      return this.inputMode;
    }
    // Reactive SSH IO takes priority: the SSH layer is waiting for user input
    // (password or host-key confirmation). inputMode is set by the IO adapter's
    // beginPrompt(), so just returning it is enough — but we gate here first so
    // handleKey() can route to handleSshIOKey() before any flow/sub-shell check.
    if (this.pendingSshIO?.isWaitingForInput) {
      return this.inputMode;
    }
    // An editor opened on the remote owns the screen the same way a
    // local one does — the SSH sub-shell underneath is suspended until
    // the engine exits (docs/PRD-SSH-Unification.md §4bis B3).
    if (this.inputMode.type === 'remote-editor') {
      return this.inputMode;
    }
    // Pending password / text driven by a sub-shell or by the root bash:
    // those take priority over the regular interactive-text mode so the
    // view masks keystrokes for a password challenge.
    if (this.activeSubShell && this.subShellPendingInput) {
      const p = this.subShellPendingInput;
      return p.kind === 'password'
        ? { type: 'password', promptText: p.promptText }
        : { type: 'interactive-text', promptText: p.promptText };
    }
    if (this.rootBashPendingInput) {
      const p = this.rootBashPendingInput;
      return p.kind === 'password'
        ? { type: 'password', promptText: p.promptText }
        : { type: 'interactive-text', promptText: p.promptText };
    }
    if (this.activeSubShell) {
      return { type: 'interactive-text', promptText: this.activeSubShell.getPrompt() };
    }
    if (this.isFlowActive) {
      return this.inputMode; // already set by advanceFlow()
    }
    return this.inputMode;
  }

  // ── Key handling ────────────────────────────────────────────────

  handleKey(e: KeyEvent): boolean {
    if (this.disposed) return false;

    if (this.inputHostImpl.hasPendingRequest()) {
      if (this.handleBrokerKey(e)) return true;
    }

    // Reactive SSH IO: the SSH layer is awaiting user input (password or
    // host-key confirmation). Handle Enter/Ctrl+C here; everything else
    // falls through to the view's input element (character typing).
    if (this.pendingSshIO?.isWaitingForInput) {
      return this.handleSshIOKey(e);
    }

    // Root-bash asked for a password / text value (nested ssh launched
    // from the local console). Enter feeds the value back through
    // shell.handleInput, Ctrl+C cancels.
    if (this.rootBashPendingInput) {
      if (e.key === 'Enter') {
        const value = this.rootBashPendingInput.kind === 'password'
          ? this.getPasswordBuf() : this.getInputBuf();
        const directive = this.rootBashPendingInput;
        this.rootBashPendingInput = null;
        this.setPasswordBuf('');
        this.setInputBuf('');
        this.inputMode = { type: 'normal' };
        if (directive.promptText) this.addLine(directive.kind === 'password' ? directive.promptText : `${directive.promptText}${value}`);
        void this.feedRootBashInput(value);
        return true;
      }
      if (e.key === 'c' && e.ctrlKey) {
        this.rootBashPendingInput = null;
        this.setPasswordBuf('');
        this.setInputBuf('');
        this.inputMode = { type: 'normal' };
        this.addLine('^C');
        this.notify();
        return true;
      }
      return false; // let the view drive char-by-char input
    }

    // Sub-shell asked for a pending input value (typically a nested ssh
    // password). Capture it via password/text mode and feed it back to
    // the sub-shell's handleInput on Enter. Ctrl+C aborts.
    if (this.activeSubShell && this.subShellPendingInput) {
      if (e.key === 'Enter') {
        const value = this.subShellPendingInput.kind === 'password'
          ? this.getPasswordBuf() : this.getInputBuf();
        const directive = this.subShellPendingInput;
        this.subShellPendingInput = null;
        this.setPasswordBuf('');
        this.setInputBuf('');
        this.inputMode = { type: 'normal' };
        if (directive.promptText) this.addLine(directive.kind === 'password' ? directive.promptText : `${directive.promptText}${value}`);
        void this.feedSubShellInput(value);
        return true;
      }
      if (e.key === 'c' && e.ctrlKey) {
        this.subShellPendingInput = null;
        this.setPasswordBuf('');
        this.setInputBuf('');
        this.inputMode = { type: 'normal' };
        this.addLine('^C');
        this.notify();
        return true;
      }
      return false;
    }

    // Sub-shell active (SQL*Plus, etc.) — route input there
    if (this.activeSubShell) {
      return this.handleSubShellKey(e);
    }

    // Flow engine active — delegate to base class handlers
    if (this.isFlowActive) {
      if (this.inputMode.type === 'password') return this.handleFlowPasswordKey(e);
      if (this.inputMode.type === 'interactive-text') return this.handleFlowTextKey(e);
    }

    // Editor mode is handled by the view component (NanoEditor / VimEditor)
    if (this.inputMode.type === 'editor' || this.inputMode.type === 'remote-editor') return false;

    if (e.key === 'd' && e.ctrlKey && this.input === '') {
      // Ctrl+D inside an open here-document ends the document, it does not
      // end the shell: bash warns and runs the command with the body it
      // has. Nothing here may close the session or the SSH connection.
      if (this._pendingHeredocDelimiter !== null) { void this.endHeredocAtEof(); return true; }
      this.addEchoLine(this.getPrompt(), '');
      void this.executeCommand('exit', { echo: false });
      return true;
    }

    return super.handleKey(e);
  }

  protected override pendingHeredocDelimiter(): string | null {
    return this._pendingHeredocDelimiter;
  }

  /**
   * Ctrl+C at a PS2 prompt abandons the whole accumulated command, whatever
   * kept it open — an open quote, a block, or a here-document body. Without
   * this the buffer survived the interrupt and the next line typed was
   * silently appended to a command the user believed cancelled.
   */
  protected override isInterruptKey(e: KeyEvent): boolean {
    const termios = this.shell?.ttyDevice.tcgetattr();
    return termios === undefined ? super.isInterruptKey(e) : interruptsOn(termios, e);
  }

  protected override interruptEcho(): string {
    const termios = this.shell?.ttyDevice.tcgetattr();
    return termios === undefined ? super.interruptEcho() : echoedControl(termios.cc[CC.VINTR]);
  }

  protected override onCtrlC(): void {
    // Cleared before the base class echoes `^C`, so the line it prints
    // carries PS1 rather than the PS2 being abandoned.
    this._continuationBuffer = null;
    this._pendingHeredocDelimiter = null;
    super.onCtrlC();
  }

  /**
   * `bash: warning: here-document at line N delimited by end-of-file
   * (wanted 'DELIM')` — then the command runs with the partial body. The
   * lexer already accepts a here-document left open at EOF, so the text is
   * handed over exactly as accumulated, with no delimiter line.
   */
  private endHeredocAtEof(): void | Promise<void> {
    const accumulated = this._continuationBuffer ?? '';
    const delimiter = this._pendingHeredocDelimiter;
    this._continuationBuffer = null;
    this._pendingHeredocDelimiter = null;
    this.addLine(this.getPrompt());
    this.addLine(
      `bash: warning: here-document at line ${this._heredocStartLine} `
      + `delimited by end-of-file (wanted \`${delimiter}')`,
    );
    const done = this.executeCommand(accumulated, { echo: false });
    this.notify();
    return done;
  }

  /**
   * Key handler used while a reactive SSH IO prompt is active.
   * Submits input on Enter, cancels on Ctrl+C, suppresses history navigation.
   */
  protected handleModeKey(_e: KeyEvent): boolean {
    // All mode handling is done in the overridden handleKey above
    return false;
  }

  protected handleNormalKey(e: KeyEvent): boolean {
    // Tab
    if (e.key === 'Tab') {
      // A here-document body is free text, not a command line: readline
      // does not complete there, it just takes the tab. `<<-` even relies
      // on leading tabs being typeable.
      if (this._pendingHeredocDelimiter !== null) {
        this.setInput(this.input + '\t');
        return true;
      }
      this.onTab();
      return true;
    }

    // Clear tab suggestions on any non-Tab key
    if (this.tabSuggestions && e.key !== 'Tab') {
      this.tabSuggestions = null;
      this.notify();
    }

    return super.handleNormalKey(e);
  }

  // ── Command execution ───────────────────────────────────────────

  protected onEnter(): void | Promise<void> {
    // While a `tail -f` stream is active, Enter just emits a blank line
    // (matching real bash behaviour); the only way out is Ctrl+C.
    if (this.hasForegroundAsyncJob) {
      this.addLine('');
      this.input = '';
      this.notify();
      return;
    }
    if (this.holdTypedAhead()) return;
    // Drain BOTH input buffers — `this.input` is the canonical local
    // console buffer, `_inputBuf` is the sub-shell buffer. When a
    // sub-shell unwinds back to the root bash, programmatic drivers /
    // tests that keep using `setInputBuf` should still reach the local
    // shell instead of being silently dropped. Real interactive use
    // only fills one buffer at a time; the OR is a no-op there.
    const cmd = this.input || this._inputBuf;
    this.input = '';
    this._inputBuf = '';
    this.tabSuggestions = null;

    // Interactive line continuation (PS2): only on the local root bash,
    // never inside a sub-shell / SSH device shell / active flow. Accumulate
    // physical lines until the command is lexically complete, echoing each
    // at the current prompt exactly like real bash.
    if (!this.activeSubShell && !this.isFlowActive) {
      const accumulated = this._continuationBuffer !== null
        ? `${this._continuationBuffer}\n${cmd}`
        : cmd;
      const analysis = analyzeBashInput(accumulated);
      if (!analysis.complete) {
        this.addEchoLine(this.getPrompt(), cmd);
        if (this._continuationBuffer === null && analysis.heredocDelimiter) {
          this._heredocStartLine = accumulated.split('\n').length;
        }
        this._continuationBuffer = accumulated;
        this._pendingHeredocDelimiter = analysis.heredocDelimiter ?? null;
        this.notify();
        return;
      }
      if (this._continuationBuffer !== null) {
        // Final line of a multi-line command: echo it, then run the whole
        // accumulated text without re-echoing (executeCommand echoes the
        // first line; the continuation lines were already echoed live).
        this.addEchoLine(this.getPrompt(), cmd);
        this._continuationBuffer = null;
        this._pendingHeredocDelimiter = null;
        const doneMulti = this.executeCommand(accumulated, { echo: false });
        this.notify();
        return doneMulti;
      }
    }

    // The 'input' record event is emitted by addEchoLine inside
    // executeCommand — recording here too would duplicate every typed
    // command in the session transcript.
    const done = this.executeCommand(cmd);
    this.notify();
    return done;
  }

  protected override interruptForegroundCommand(): boolean {
    const dev = this.device;
    return dev instanceof LinuxMachine && this.shell !== null && dev.interruptForeground(this.shell);
  }

  private plannedStreamScreen(): StreamScreen {
    let baseLen = this.lines.length;
    return {
      mark: () => { baseLen = this.lines.length; },
      beginFrame: () => { this.lines = this.lines.slice(0, baseLen); },
    };
  }

  private tryStartPlannedStream(commandLine: string): boolean {
    if (this.hasForegroundAsyncJob) return false;
    const dev = this.device;
    if (!(dev instanceof LinuxMachine) || !this.shell) return false;
    const plan = planLinuxStream(dev, this.shell, commandLine, this.plannedStreamScreen());
    return plan !== null && this.runStreamPlan(commandLine, plan);
  }

  private runStreamPlan(commandLine: string, plan: StreamPlan): boolean {
    if (plan.kind === 'notice') {
      for (const line of plan.lines) this.addLine(line);
      this.notify();
      return true;
    }
    const job = this.startAsyncCommand({
      mode: 'foreground',
      kind: plan.jobKind,
      command: commandLine,
      prepare: plan.prepare,
      run: plan.run,
      onInterrupt: plan.onInterrupt,
    });
    return job !== null;
  }

  private async tryInteractiveRead(line: string): Promise<boolean> {
    if (!/^\s*read\b/.test(line)) return false;
    if (/[|<>]/.test(line)) return false;
    const typed = parseReadInvocationLib(line.trim());
    if (!typed) return false;
    if (!this.shell) return false;
    const parsed = { ...typed, silent: typed.silent || !echoesInput(this.shell.ttyDevice.tcgetattr()) };
    const broker = new PromiseInputBrokerLib(this.getInputHost());
    if (!broker.capabilities().interactive) return false;
    const ifs = this.shell.env.get('IFS') ?? ' \t\n';
    const outcome = await performInteractiveReadLib(broker, parsed, { ifs });
    if (!outcome.handled) return false;
    if (outcome.cancelled) {
      this.shell.lastExitCode = 130;
      return true;
    }
    for (const b of outcome.bindings ?? []) this.shell.env.set(b.name, b.value);
    this.shell.lastExitCode = 0;
    return true;
  }

  private editedCommandLine(line: string): string {
    if (!/^fc(\s|$)/.test(line) || /[|;&<>()$`]/.test(line)) return line;
    if (this.shell === null || !(this.device instanceof LinuxMachine)) return line;
    return this.device.fixCommandInSession(this.shell, splitShellWords(line).words.slice(1)) ?? line;
  }

  override get history(): readonly string[] {
    return this.shell === null || this.activeSubShell !== null ? this.typedLines : this.shell.memory.history.lines();
  }

  override set history(lines: readonly string[]) {
    this.typedLines = lines;
  }

  private async executeCommand(line: string, opts?: { echo?: boolean }): Promise<void> {

    // Multi-line commands assembled by the PS2 continuation loop already
    // echoed each physical line live; re-echoing here would duplicate them.
    if (opts?.echo !== false) this.addEchoLine(this.getPrompt(), line);

    // A pending visudo "What now?" recovery prompt consumes the very next
    // line typed (e/x/Q) before anything else is interpreted as a command.
    if (this.tryVisudoPromptResponse(line.trim())) return;
    if (this.tryCrontabPromptResponse(line.trim())) return;

    const read = this.shell !== null && this.device instanceof LinuxMachine
      ? this.device.readTypedLine(this.shell, line) : { kind: 'run' as const, line, echo: '' };
    this.pushHistory(line.trim());
    if (read.kind === 'edit') { this.input = read.line; return; }
    const announced = read.kind === 'stop' ? read.output : read.echo;
    if (announced !== '') this.addLines(announced.replace(/\n$/, '').split('\n'));
    if (read.kind === 'stop') return;
    const cmd = read.line;
    const typed = this.editedCommandLine(cmd.trim());
    const trimmed = this.resolveActionLine(typed);

    // Intercept `tail -f` / `tail -F` — open a streaming follow on the
    // VFS through the unified async runtime; appended bytes flow into the
    // terminal until Ctrl+C cancels the foreground job.
    if (this.tryStartPlannedStream(trimmed)) return;
    if (this.tryCrontabEdit(trimmed)) return;
    if (this.tryVisudoEdit(trimmed)) return;
    if (this.tryVipwEdit(trimmed)) return;
    if (this.tryUnitEdit(trimmed)) return;
    if (await this.tryInteractiveRead(trimmed)) return;
    const behindLinks = (segment: string): string => (this.device instanceof LinuxMachine ? this.device.screenLineBehindLinks(segment) : segment);
    if (await this.tryOpenFullScreen(behindLinks(trimmed))) return;

    // Intercept editor commands — at top level OR embedded in a chain
    // (`mkdir foo && nano foo/x`). The chain is parsed up to the first
    // editor invocation: the prefix runs through the device, then the
    // editor opens with its tail stashed in _pendingChainAfterEditor.
    // On editor exit we resume the tail using the exit code semantics
    // (`&&` only on success, `||` only on failure, `;` always).
    const chain = parseShellChain(trimmed).map((segment) => ({ ...segment, cmd: behindLinks(segment.cmd) }));
    const editorIdx = chain.findIndex((seg) => isEditorSegment(seg.cmd));
    if (editorIdx >= 0) {
      const prefix = chain.slice(0, editorIdx);
      const editorSeg = chain[editorIdx];
      const tail = chain.slice(editorIdx + 1);
      // Run prefix; only open editor if connector semantics permit.
      // For top-level (no prefix) editor invocation we open straight away.
      if (prefix.length === 0) {
        if (this.openEditorFromCmd(editorSeg.cmd)) {
          if (tail.length > 0) this._pendingChainAfterEditor = tail;
          return;
        }
      } else {
        const prefixCmd = prefix.map((s, i) => i === 0 ? s.cmd : `${s.connector} ${s.cmd}`).join(' ');
        this.runPrefixThenEditor(prefixCmd, editorSeg, tail);
        return;
      }
    }

    // Intercept Oracle CLI tools (only if no sudo prefix). sqlplus and
    // rman now flow through LinuxBashShell's SUBSHELL_TRIGGERS — bash
    // creates the IShell-backed adapter via ShellFactory, the session
    // pushes the child via pushIShellAsSubShell. We keep the legacy
    // helpers below for tools the bash layer does not intercept yet.
    if (!trimmed.startsWith('sudo ')) {
      const noSudo = trimmed;
      const parts = noSudo.split(/\s+/);
      const words = splitShellWords(noSudo).words;
      if (parts[0] === 'sftp') {
        this.enterSftp(words.slice(1));
        return;
      }
      if (parts[0] === 'ftp') {
        this.enterFtp(parts.slice(1));
        return;
      }
      if (parts[0] === 'nslookup' && parts.length === 1) {
        await this.enterNslookup();
        return;
      }
      if (parts[0] === 'nsupdate' && !nsupdateNamesAFile(parts.slice(1))) {
        this.enterNsupdate(parts.slice(1));
        return;
      }
      if (parts[0] === 'ssh') {
        await this.enterSsh(words.slice(1));
        return;
      }
      if (parts[0] === 'telnet') {
        await this.enterTelnet(parts.slice(1));
        return;
      }
      if (parts[0] === 'ssh-keygen' && !/[$`|;&<>()*?]/.test(noSudo)) {
        await this.enterSshKeygen(splitShellWords(noSudo).words.slice(1));
        return;
      }
      if (parts[0] === 'xfreerdp' && this.device instanceof LinuxMachine && this.device.commandInstalled('xfreerdp') && !/[$`|;&<>()*?]/.test(noSudo)) {
        await this.enterXfreerdp(this.device, words.slice(1));
        return;
      }
      if (parts[0] === 'ssh-copy-id') {
        this.enterSshCopyId(words.slice(1));
        return;
      }
      if (parts[0] === 'scp') {
        this.enterScp(words.slice(1));
        return;
      }
      if (parts[0] === 'lsnrctl') {
        if (parts.length === 1) this.enterListenerControl();
        else handleLsnrctl(this.device, words.slice(1), (text, type) => this.addLine(text, type), this.shell ?? undefined);
        this.notify();
        return;
      }
      if (parts[0] === 'tnsping') {
        handleTnsping(this.device, words.slice(1), (text, type) => this.addLine(text, type), this.shell ?? undefined);
        this.notify();
        return;
      }
      if (parts[0] === 'dbca') {
        handleDbca(this.device, parts.slice(1), (text, type) => this.addLine(text, type));
        this.notify();
        return;
      }
      const passwordFiles = parts[0] === 'orapwd' ? this.device.oracleClientFiles?.(this.shell ?? undefined) : undefined;
      if (passwordFiles) {
        this.converseWith(new Orapwd(words.slice(1), passwordFiles));
        this.notify();
        return;
      }
      if (parts[0] === 'adrci') {
        if (parts.length === 1) this.enterAdrci();
        else handleAdrci(this.device, words.slice(1), (text, type) => this.addLine(text, type));
        this.notify();
        return;
      }
      const conversation = parts[0] === 'dgmgrl' ? dgmgrlConversation(words.slice(1)) : null;
      if (conversation !== null) {
        this.enterDgmgrl(conversation);
        this.notify();
        return;
      }
      if (parts[0] === 'expdp' || parts[0] === 'impdp') {
        this.converseWith(dataPumpClientOn(parts[0], this.device, words.slice(1)));
        this.notify();
        return;
      }
      if (parts[0] === 'sqlldr') {
        this.converseWith(sqlLoaderOn(this.device, words.slice(1), this.shell ?? undefined));
        this.notify();
        return;
      }
    }

    // Check if this command needs interactive prompts
    // (handles sudo password for `sudo sqlplus`, sudo passwd, su, etc.)
    if (this.startInteractiveFlow(trimmed)) {
      return;
    }

    // Delegate plain-command execution to the local LinuxBashShell so
    // ANSI parsing, history hand-off and styled output go through the
    // same pipeline as SSH-pushed bash. The shell shares this session's
    // LinuxShellSession (preexistingSession) so cwd/env/suStack stay in
    // sync with the legacy paths that still mutate state directly.
    try {
      const shell = this.ensureRootBash();
      if (shell) {
        const result = await this.withInteractiveTerminal(() => this.inForeground(() => shell.processLine(trimmed)));
        const handoff = this.interactiveHandoff();
        if (handoff !== null) {
          for (const line of result.output) this.addLine(line);
          this.enterHandoff(handoff);
          return;
        }
        // Shell explicitly asked for a clear (clear / cls / reset), OR
        // ANSI clear-screen sequence — wipe scrollback like a real tty.
        const joined = result.output.join('\n');
        if (result.clearScreen
            || joined.includes('\x1b[2J')
            || joined.includes('\x1b[H')) {
          this.clear();
        } else if (result.styledOutput && result.styledOutput.length > 0) {
          for (const styled of result.styledOutput) {
            this.addStyledLine(styled.segments, styled.lineType);
          }
        } else {
          for (const line of result.output) this.addLine(line);
        }
        if (result.childShell) {
          // Bash recognised a sub-shell launcher (sqlplus, rman, ssh, …)
          // and produced a child IShell. The session pushes it through
          // its sub-shell stack so existing handleSubShellKey / pop
          // mechanics keep working unchanged.
          this.pushIShellAsSubShell(result.childShell);
        }
        if (result.pendingInput) {
          // The shell asks the host terminal for a password / text
          // value. Linux uses its own pendingSshPush flow for top-level
          // ssh; for shell-emitted pendingInput we mirror the Windows
          // contract: set inputMode and route the next Enter to
          // shell.handleInput via feedRootBashInput.
          this.rootBashPendingInput = result.pendingInput;
          this.inputMode = result.pendingInput.kind === 'password'
            ? { type: 'password', promptText: result.pendingInput.promptText }
            : { type: 'interactive-text', promptText: result.pendingInput.promptText };
        }
        if (result.exit) {
          this._onRequestClose?.();
        }
      } else {
        // Fall back to the legacy direct call for synthetic test doubles
        // that are not real LinuxMachines.
        const raw = await this.executeOnDevice(trimmed);
        if (raw) {
          if (raw.includes('\x1b[2J') || raw.includes('\x1b[H')) this.clear();
          else this.addLine(raw);
        }
      }
      this.syncDeviceState();
      void this.drainTypedAhead();
    } catch (err) {
      if (err instanceof Error && err.name === 'DeviceOfflineError') {
        // The bus-driven path (TerminalManager.onDevicePoweredOff) already
        // writes a "Connection to <host> lost: device powered off." notice
        // and flips the session to `disconnected` mode. Only emit the
        // ad-hoc "Connection lost" line when the session is NOT yet in
        // that state — otherwise the two notices stack on top of each
        // other (terminal_gap.md §9.4).
        if (!this.isDisconnected) {
          this.addLine(`\x1b[31mConnection lost: device is powered off\x1b[0m`, 'error');
          this.inputMode = { type: 'normal' };
        }
      } else if (err instanceof Error && err.name === 'CommandTimeoutError') {
        this.addLine(`\x1b[31mCommand timed out\x1b[0m`, 'error');
      } else {
        this.addLine(`Error: ${err}`, 'error');
      }
    }
  }

  private handoffPort(): InteractiveHandoffPort | undefined {
    return (this.device as { executor?: InteractiveHandoffPort }).executor;
  }

  private interactiveHandoff(): InteractiveHandoff | null {
    return this.handoffPort()?.takeInteractiveHandoff() ?? null;
  }

  private async withInteractiveTerminal<T>(run: () => Promise<T>): Promise<T> {
    const port = this.handoffPort();
    if (port === undefined) return run();
    port.interactiveTerminal = true;
    port.interactiveOutput = (line) => { this.addLine(line); this.notify(); };
    try {
      return await run();
    } finally {
      port.interactiveTerminal = false;
      port.interactiveOutput = null;
    }
  }

  protected override executeInFlow(command: string): Promise<string> {
    return this.withInteractiveTerminal(() => super.executeInFlow(command));
  }

  private enterHandoff(handoff: InteractiveHandoff): void {
    switch (handoff.kind) {
      case 'tls-client':
        this.activeSubShell = new OpenSslSClientSubShell(handoff.channel, handoff.version, (line) => { this.addLine(line); this.notify(); });
        break;
      case 'at':
        this.activeSubShell = new AtSubShell(handoff.typing);
        break;
      default:
        this.activeSubShell = new OpenSslSServerSubShell(handoff.controller);
    }
    this._inputBuf = '';
    this.notify();
  }

  // ── Tab completion ──────────────────────────────────────────────

  protected override appendAcceptedGhost(ghost: string): void {
    if (this.activeSubShell) this.subShellLine.write(this.subShellLine.read() + ghost);
    else this.input += ghost;
  }

  private rootCompletionSource(): LastWordSource {
    const dev = this.device;
    return new LastWordSource(
      (line) => (this.shell && dev instanceof LinuxMachine)
        ? dev.getCompletionsForSession(line, this.shell)
        : this.device.getCompletions(line),
      { uniqueSpace: 'first-word' },
    );
  }

  protected onTab(): void {
    // Tab completion must run in *this* terminal's session context so that
    // path completion sees the per-session cwd, not the device-wide shared one.
    const out = this.rootCompletion.handleTab(this.input, this.rootCompletionSource(), false);
    const said = this.shell && this.device instanceof LinuxMachine ? this.device.takeCompletionOutput(this.shell) : '';
    for (const line of said === '' ? [] : said.split('\n')) this.addLine(line);
    if (said === '' && !out.changed && out.suggestions === null) return;
    this.input = out.input;
    this.tabSuggestions = out.suggestions ? [...out.suggestions] : null;
    this.notify();
  }

  override inputDiagnosis(): string | null {
    const shell = this.activeSubShell;
    return shell === null || shell.diagnose === undefined ? null : shell.diagnose(this.subShellLine.read());
  }

  protected override autoPairing(): boolean {
    return this.activeSubShell?.autoPairs?.() === true;
  }

  protected override popupSource(): CompletionPopupSource | null {
    const shell = this.activeSubShell;
    if (shell === null || this.subShellPendingInput !== null || shell.getCompletionItems === undefined) return null;
    const line = this.subShellLine.read();
    const cursor = this.caretWithin(line);
    const start = shell.completionStart?.(line, cursor);
    if (start === null || start === undefined) return null;
    return { line, items: shell.getCompletionItems(line, cursor), start, end: shell.completionEnd?.(line, cursor) ?? line.length };
  }

  protected override popupLineNow(): string | null {
    return this.activeSubShell ? this.subShellLine?.peek() ?? null : null;
  }

  protected override writePopupLine(text: string, caret: number): void {
    this.subShellLine.write(text);
    this.placeCaret(caret);
  }

  protected override computeGhostSuggestion(): string | null {
    if (this.activeSubShell) return this.subShellPendingInput === null ? (this.remoteGhost.read(this.subShellLine.read()) ?? subShellGhostRemainder(this.activeSubShell, this.subShellLine.read())) : null;
    if (this.inputMode.type !== 'normal') return null;
    return ghostRemainder(this.input, this.rootCompletionSource());
  }

  // ── Editor integration ──────────────────────────────────────────

  private async tryOpenFullScreen(commandLine: string): Promise<boolean> {
    installDefaultEditors();
    const dev = this.device;
    const shell = this.shell;
    if (!(dev instanceof LinuxMachine) || shell === null) return false;
    if (!PAGERS.has(matchFullScreenProgram(commandLine) ?? '')) return false;
    const opened = await openFullScreenProgram(commandLine, {
      fs: new LinuxEditorFsContext(dev, shell),
      owner: shell.user,
      windowSize: shell.windowSize,
      runCommand: (line) => this.executeOnDevice(line),
    });
    if (opened === null) return false;
    const view = opened.view;
    const controller = createRemoteEditorController(localEditorTransport(opened), view, () => this.onRemoteEditorUpdate());
    this.inputMode = { type: 'remote-editor', editorType: 'less', filePath: view.filePath, controller };
    this.notify();
    return true;
  }

  private openEditorFromCmd(cmd: string): boolean {
    const elevated = cmd.startsWith('sudo ');
    const noSudo = elevated ? cmd.slice(5).trim() : cmd;
    const parts = splitShellWords(noSudo).words;
    const restricted = parts[0] === 'rnano';
    const head = restricted ? 'nano' : parts[0];
    if (head !== 'nano' && head !== 'vi' && head !== 'vim') return false;
    const arguments_ = restricted ? ['-R', ...parts.slice(1)] : parts.slice(1);
    if (!elevated || !this.shell || this.shell.uid === 0) return this.openEditor(head, arguments_);
    return this.beginElevated(cmd, 'enter_editor', { editorCmd: head, args: arguments_ });
  }

  private _editorElevation: { user: string; uid: number; gid: number } | null = null;

  private beginElevated(command: string, entry: 'enter_editor' | 'enter_unit_edit', payload: unknown): boolean {
    const shell = this.shell;
    if (!shell) return false;
    const steps = this.buildDeviceFlowSteps(command, shell.user, shell.uid);
    if (steps === null) return false;
    this.startFlowFromSteps(steps.map((step) => (step.type === 'execute' && step.action
      ? {
        ...step,
        action: async (ctx: FlowContext) => {
          ctx.metadata.set(entry, JSON.stringify(payload));
        },
      }
      : step)), command);
    return true;
  }

  private openEditorAsRoot(editorCmd: 'nano' | 'vi' | 'vim', args: string[]): boolean {
    return this.withElevatedEditor(() => this.openEditor(editorCmd, args));
  }

  private withElevatedEditor(open: () => boolean): boolean {
    const shell = this.shell;
    if (!shell) return false;
    this._editorElevation = { user: shell.user, uid: shell.uid, gid: shell.gid };
    shell.user = 'root';
    shell.uid = 0;
    shell.gid = 0;
    if (open()) return true;
    this.restoreAfterElevatedEditor();
    return false;
  }

  private restoreAfterElevatedEditor(): void {
    const saved = this._editorElevation;
    const shell = this.shell;
    this._editorElevation = null;
    if (saved === null || !shell) return;
    shell.user = saved.user;
    shell.uid = saved.uid;
    shell.gid = saved.gid;
  }

  /**
   * Run the chain segments leading up to an editor, then open the editor
   * (respecting the segment's connector). Implemented separately so the
   * `mkdir foo && nano foo/x` UX matches a real shell: the prefix's
   * stdout/stderr is rendered before the editor takes over.
   */
  private async runPrefixThenEditor(
    prefixCmd: string,
    editorSeg: { connector: ';' | '&&' | '||'; cmd: string },
    tail: Array<{ connector: ';' | '&&' | '||'; cmd: string }>,
  ): Promise<void> {
    let prefixExitCode = 0;
    try {
      const result = await this.executeOnDevice(prefixCmd);
      if (result) this.addLine(result);
      // The executor's lastExitCode is captured back into the session
      // by executeCommandInSession's captureStateInto.
      prefixExitCode = this.shell?.lastExitCode ?? 0;
    } catch (err) {
      if (err instanceof Error && err.name !== 'DeviceOfflineError') {
        this.addLine(`Error: ${err}`, 'error');
      }
      prefixExitCode = 1;
    }
    // Connector semantics — does the editor segment run?
    const shouldRun = shouldExecuteSegment(editorSeg.connector, prefixExitCode);
    if (!shouldRun) {
      // Editor is skipped — fall through to the tail with the prefix's exit.
      if (tail.length > 0) {
        void this.executeChain(tail, prefixExitCode);
      }
      return;
    }
    if (this.openEditorFromCmd(editorSeg.cmd)) {
      if (tail.length > 0) this._pendingChainAfterEditor = tail;
      return;
    }
    void this.executeChain([{ connector: ';', cmd: editorSeg.cmd }, ...tail], prefixExitCode);
  }

  /**
   * Resume an interrupted chain after the editor exits. Each remaining
   * segment is gated by its connector against the running exit code.
   */
  private async executeChain(
    chain: Array<{ connector: ';' | '&&' | '||'; cmd: string }>,
    initialExitCode: number,
  ): Promise<void> {
    let exitCode = initialExitCode;
    let i = 0;
    while (i < chain.length) {
      const seg = chain[i];
      if (!shouldExecuteSegment(seg.connector, exitCode)) {
        i++;
        continue;
      }
      // Editor in the resumed tail? Stop here, open it, stash the rest.
      if (isEditorSegment(seg.cmd)) {
        if (this.openEditorFromCmd(seg.cmd)) {
          const remainder = chain.slice(i + 1);
          if (remainder.length > 0) this._pendingChainAfterEditor = remainder;
          return;
        }
      }
      // Otherwise run it like a normal command via executeOnDevice.
      try {
        const r = await this.executeOnDevice(seg.cmd);
        if (r) this.addLine(r);
        exitCode = this.shell?.lastExitCode ?? 0;
      } catch (err) {
        if (err instanceof Error && err.name !== 'DeviceOfflineError') {
          this.addLine(`Error: ${err}`, 'error');
        }
        exitCode = 1;
      }
      i++;
    }
    this.syncDeviceState();
  }

  private _pendingCrontabEdit: { user: string; tmpPath: string } | null = null;

  private tryCrontabEdit(commandLine: string): boolean {
    const dev = this.device;
    if (!(dev instanceof LinuxMachine) || !this.shell) return false;
    let toks = commandLine.trim().split(/\s+/);
    if (toks[0] === 'sudo') toks = toks.slice(1);
    if (toks[0] !== 'crontab' || !toks.includes('-e')) return false;

    const current = dev.getCurrentUser();
    const uIdx = toks.indexOf('-u');
    const user = uIdx >= 0 ? (toks[uIdx + 1] ?? current) : current;
    if (user !== current && current !== 'root') {
      this.addLine('crontab: must be privileged to use -u');
      return true;
    }

    dev.logCrontab('BEGIN EDIT', user);
    if (!dev.hasCrontab(user)) this.addLine(`no crontab for ${user} - using an empty one`);
    const template = dev.crontabEditTemplate(user);
    const tmpPath = `/tmp/crontab.${Math.floor(Math.random() * 1e6)}/crontab`;
    dev.writeFileFromEditorInSession(tmpPath, template, this.shell);
    this._pendingCrontabEdit = { user, tmpPath };
    this.openEditor(this.preferredEditor(), [tmpPath]);
    return true;
  }

  /** L'éditeur que `sensible-editor` choisirait : `$VISUAL`, puis `$EDITOR`. */
  private preferredEditor(): 'nano' | 'vi' | 'vim' {
    const linked = this.device instanceof LinuxMachine ? this.device.screenLineBehindLinks('editor') : 'nano';
    const v = (this.shell?.env.get('VISUAL') || this.shell?.env.get('EDITOR') || linked).toLowerCase();
    return v.includes('nano') ? 'nano' : v.includes('vim') ? 'vim' : v.includes('vi') ? 'vi' : 'nano';
  }

  /**
   * Le refus de `crontab -e`, et sa question. Le vrai ne jette pas une
   * édition fautive : il la garde et demande s'il faut la reprendre.
   */
  private _pendingCrontabPrompt: { user: string; tmpPath: string } | null = null;

  private tryCrontabPromptResponse(commandLine: string): boolean {
    const pending = this._pendingCrontabPrompt;
    if (!pending) return false;
    const answer = commandLine.trim().toLowerCase();
    if (answer === 'y') {
      this._pendingCrontabPrompt = null;
      this._pendingCrontabEdit = pending;
      this.openEditor(this.preferredEditor(), [pending.tmpPath]);
      return true;
    }
    if (answer === 'n') {
      this._pendingCrontabPrompt = null;
      this.addLine(`crontab: edits left in ${pending.tmpPath}`);
      if (this.device instanceof LinuxMachine) this.device.logCrontab('END EDIT', pending.user);
      this.notify();
      return true;
    }
    this.addLine('Do you want to retry the same edit? (y/n) ');
    this.notify();
    return true;
  }

  private finishCrontabEdit(saved: boolean): void {
    const pending = this._pendingCrontabEdit;
    this._pendingCrontabEdit = null;
    this.inputMode = { type: 'normal' };
    const dev = this.device;
    if (!saved || !(dev instanceof LinuxMachine) || !this.shell) {
      this.addLine('No modification made');
      if (dev instanceof LinuxMachine) dev.logCrontab('END EDIT', pending!.user);
      this.notify();
      return;
    }
    const content = dev.readFileForEditorInSession(pending!.tmpPath, this.shell) ?? '';
    // Le vrai annonce l'installation avant de valider, puis se dédit si
    // le fichier ne passe pas. L'ordre est celui du relevé, pas une
    // approximation : les deux lignes sortent dans cet ordre-là.
    this.addLine('crontab: installing new crontab');
    const refus = validateCrontabContent(content, pending!.tmpPath);
    if (refus.length > 0) {
      for (const l of refus) this.addLine(l);
      this._pendingCrontabPrompt = pending;
      this.addLine('Do you want to retry the same edit? (y/n) ');
      this.notify();
      return;
    }
    dev.installCrontabContent(content, pending!.user, pending!.tmpPath);
    dev.logCrontab('END EDIT', pending!.user);
    this.notify();
  }

  private _pendingVisudoEdit: { targetPath: string; tmpPath: string } | null = null;
  /** Set when a save was rejected for a syntax error — the exact real
   *  visudo "What now?" recovery prompt, awaiting e/x/Q on the next line. */
  private _pendingVisudoPrompt: { targetPath: string; tmpPath: string } | null = null;

  /** Print real visudo's "What now?" recovery menu after a rejected save. */
  private printVisudoWhatNow(lines: readonly string[]): void {
    for (const line of lines) this.addLine(line);
    this.addLine('What now? ');
  }

  /** Consumes the next typed line as the response to printVisudoWhatNow(). */
  private tryVisudoPromptResponse(commandLine: string): boolean {
    const pending = this._pendingVisudoPrompt;
    if (!pending) return false;
    const answer = commandLine.trim();
    const dev = this.device;

    if (answer === 'e') {
      this._pendingVisudoPrompt = null;
      this._pendingVisudoEdit = pending;
      const content = (dev instanceof LinuxMachine && this.shell)
        ? dev.readFileForEditorInSession(pending.tmpPath, this.shell) ?? ''
        : '';
      const editorVar = (this.shell?.env.get('VISUAL') || this.shell?.env.get('EDITOR') || 'vi').toLowerCase();
      const editorCmd: 'nano' | 'vi' | 'vim' = editorVar.includes('nano') ? 'nano' : editorVar.includes('vim') ? 'vim' : 'vi';
      this.openEditor(editorCmd, [pending.tmpPath]);
      void content; // buffer already lives at tmpPath — openEditor re-reads it
      return true;
    }
    if (answer === 'x') {
      this._pendingVisudoPrompt = null;
      this.notify();
      return true;
    }
    if (answer === 'Q') {
      this._pendingVisudoPrompt = null;
      if (dev instanceof LinuxMachine && this.shell) {
        const content = dev.readFileForEditorInSession(pending.tmpPath, this.shell) ?? '';
        dev.writeFileFromEditorInSession(pending.targetPath, content, this.shell);
        dev.setSudoersFilePermissions(pending.targetPath);
      }
      this.notify();
      return true;
    }
    // Any other input: invalid choice — real visudo re-prompts.
    this.printVisudoWhatNow(VISUDO_CHOICES);
    this.notify();
    return true;
  }

  /**
   * `visudo` (no `-c`) — real visudo edits a *temp copy* of the target
   * file and only installs it if the saved content parses cleanly,
   * guaranteeing /etc/sudoers is never left syntactically broken (which
   * would lock every admin out of sudo). `-c`/`-c -f` stay on the normal
   * LinuxCommand dispatch path (Visudo.ts) since they never touch the
   * editor at all.
   */
  private tryVisudoEdit(commandLine: string): boolean {
    const dev = this.device;
    if (!(dev instanceof LinuxMachine) || !this.shell) return false;
    const trimmedCmd = commandLine.trim();
    const isSudo = trimmedCmd.startsWith('sudo ');
    let toks = trimmedCmd.split(/\s+/);
    if (isSudo) toks = toks.slice(1);
    if (toks[0] !== 'visudo') return false;
    const parsed = parseVisudoArguments(toks.slice(1));
    if (parsed.ok === false || ['c', 'h', 'V', 'x'].some((flag) => parsed.invocation.flags.has(flag))) return false;

    // Session-scoped, not device-global: after `sudo su -` in THIS
    // terminal, `this.shell.user` is 'root' even though the device's
    // legacy executor-wide current user (dev.getCurrentUser()) never
    // changes — the same distinction every other check in this method
    // already respects via the `InSession` VFS calls below.
    const isRoot = this.shell.user === 'root';
    if (!isRoot && !(isSudo && dev.canSudo())) {
      this.addLine('visudo: you must be root to run visudo');
      return true;
    }

    const targetPath = dev.resolveAbsolutePathInSession(parsed.invocation.file ?? SUDOERS_PATH, this.shell);
    const existing = dev.readFileForEditorInSession(targetPath, this.shell) ?? '';

    const tmpPath = `${targetPath}.tmp`;
    dev.writeFileFromEditorInSession(tmpPath, existing, this.shell);
    this._pendingVisudoEdit = { targetPath, tmpPath };

    const editorVar = (this.shell.env.get('VISUAL') || this.shell.env.get('EDITOR') || 'vi').toLowerCase();
    const editorCmd: 'nano' | 'vi' | 'vim' = editorVar.includes('nano') ? 'nano' : editorVar.includes('vim') ? 'vim' : 'vi';
    this.openEditor(editorCmd, [tmpPath]);
    return true;
  }

  private pendingVipwEdit: VipwEdit | null = null;

  private showToolResult({ output, stderr, exitCode }: { readonly output: string; readonly stderr: string; readonly exitCode: number }): void {
    const shown = `${stderr}${output}`.replace(/\n$/, '');
    if (shown !== '') for (const line of shown.split('\n')) this.addLine(line);
    if (this.shell) this.shell.lastExitCode = exitCode;
  }

  private tryVipwEdit(commandLine: string): boolean {
    const dev = this.device;
    if (!(dev instanceof LinuxMachine) || !this.shell) return false;
    const [program, ...args] = commandLine.trim().split(/\s+/);
    if ((program !== 'vipw' && program !== 'vigr') || this.shell.user !== 'root') return false;
    const { result, edit } = dev.openVipw(program, args);
    this.showToolResult(result);
    this.pendingVipwEdit = edit;
    if (edit === null) this.notify();
    else this.openEditor(this.preferredEditor(), [edit.draft]);
    return true;
  }

  private finishVipwEdit(): void {
    const edit = this.pendingVipwEdit;
    this.pendingVipwEdit = null;
    this.inputMode = { type: 'normal' };
    if (edit !== null && this.device instanceof LinuxMachine) this.showToolResult(this.device.closeVipw(edit, 'sensible-editor', 0));
    this.notify();
  }

  private finishVisudoEdit(saved: boolean): void {
    const pending = this._pendingVisudoEdit;
    this._pendingVisudoEdit = null;
    this.inputMode = { type: 'normal' };
    const dev = this.device;
    if (!saved || !(dev instanceof LinuxMachine) || !this.shell) {
      if (pending !== null) this.addLine(`visudo: ${pending.tmpPath} unchanged`);
      this.notify();
      return;
    }
    const content = dev.readFileForEditorInSession(pending!.tmpPath, this.shell) ?? '';
    const syntax = sudoersTextSyntax(pending!.targetPath, content);
    if (!syntax.ok) {
      // Real visudo never silently discards a rejected save — it asks
      // what to do next (re-edit / discard / force-save anyway).
      this._pendingVisudoPrompt = pending!;
      this.printVisudoWhatNow(syntax.stderr);
    } else {
      dev.writeFileFromEditorInSession(pending!.targetPath, content, this.shell);
      // Real visudo always leaves sudoers-family files root-owned 0440,
      // regardless of the editing session's umask — a world/group-writable
      // (or non-root-owned) sudoers file is a privilege-escalation hole.
      dev.setSudoersFilePermissions(pending!.targetPath);
    }
    this.notify();
  }

  private _pendingUnitEdit: UnitEditSession | null = null;

  private tryUnitEdit(commandLine: string): boolean {
    if (!(this.device instanceof LinuxMachine) || !this.shell || /[;&|<>`$()]/.test(commandLine)) return false;
    const { words } = splitShellWords(commandLine);
    const elevated = words[0] === 'sudo';
    const [program, ...args] = elevated ? words.slice(1) : words;
    if (program !== 'systemctl') return false;
    const request = parseUnitEditArguments(args);
    const shell = this.shell;
    const editor = elevated ? 'nano' : unitEditorWords((name) => shell.env.get(name))[0];
    if (request === null || !isFullScreenEditor(editor)) return false;
    if (!elevated || shell.uid === 0) {
      this.openUnitEditor(request, unitEditorWords((name) => (elevated ? undefined : shell.env.get(name))));
      return true;
    }
    return this.beginElevated(commandLine, 'enter_unit_edit', request);
  }

  private openUnitEditor(request: UnitEditRequest, editorWords: readonly string[]): boolean {
    const dev = this.device;
    const editor = fullScreenEditor(editorWords[0]);
    if (!(dev instanceof LinuxMachine) || !this.shell || editor === null) return false;
    const opening = dev.editUnitsInSession(this.shell, (host) => openUnitEdit(request, host));
    if ('messages' in opening) {
      this.shell.lastExitCode = 1;
      this.addLines([...opening.messages]);
      this.notify();
      return false;
    }
    this._pendingUnitEdit = opening.session;
    if (this.openEditor(editor, [...editorWords.slice(1), ...opening.session.files.map(({ temporary }) => temporary)])) return true;
    this.finishUnitEdit();
    return false;
  }

  private finishUnitEdit(): void {
    const pending = this._pendingUnitEdit;
    this._pendingUnitEdit = null;
    this.inputMode = { type: 'normal' };
    if (pending === null || !(this.device instanceof LinuxMachine) || !this.shell) return;
    const { messages, exitCode } = this.device.editUnitsInSession(this.shell, (host) => closeUnitEdit(pending, host));
    this.shell.lastExitCode = exitCode;
    this.addLines(messages);
    this.notify();
  }

  private openEditor(editorCmd: 'nano' | 'vi' | 'vim', args: string[]): boolean {
    const parsed = parseEditorArgs(editorCmd, args);
    if (parsed === null) return false;
    const dev = this.device;
    const launchFs = this.shell && dev instanceof LinuxMachine ? new LinuxEditorFsContext(dev, this.shell) : null;
    const launch = launchFs === null ? parsed : withRcfiles(launchFs, parsed);
    const { filePath, nano, initialCursorLine, initialCursorCol } = launch;
    if (launchFs !== null && editorLaunchFailure(launchFs, launch) !== null) return false;

    // No filename given: a genuinely unnamed buffer. Resolving '' against
    // the cwd would collapse to the cwd's OWN directory path (VFS
    // normalizePath treats '' as "no extra segment"), so `^O`/`:w` would
    // silently target the directory itself — skip resolution entirely and
    // leave both paths empty; the engines already handle an empty
    // filePath correctly (nano's Write Out prompt starts blank, vim's :w
    // reports E32 until a real name is typed).
    if (!filePath) {
      this.inputMode = {
        type: 'editor',
        editorType: editorCmd,
        filePath: '',
        absolutePath: '',
        content: '',
        isNewFile: true,
        nano: nano ?? undefined,
        displayName: '',
        initialCursorLine,
        initialCursorCol,
      };
      this.notify();
      return true;
    }

    // Resolve against the per-terminal cwd when a shell session is owned
    // (terminal_gap.md §10.1) — falls back to the device's shared cwd for
    // non-Linux devices.
    const absolutePath = launchFs !== null
      ? launchedFilePath(launchFs, launch)
      : this.device.resolveAbsolutePath?.(filePath) ?? filePath;
    const existingContent = (this.shell && dev instanceof LinuxMachine)
      ? dev.readFileForEditorInSession(absolutePath, this.shell)
      : this.device.readFileForEditor?.(absolutePath) ?? null;
    const isNewFile = existingContent === null;

    this.inputMode = {
      type: 'editor',
      editorType: editorCmd,
      filePath: absolutePath,
      absolutePath,
      content: existingContent ?? '',
      isNewFile,
      nano: nano ?? undefined,
      displayName: filePath,
      initialCursorLine,
      initialCursorCol,
    };
    this.notify();
    return true;
  }

  override editorSave(content: string, filePath: string): void {
    const dev = this.device;
    if (this.shell && dev instanceof LinuxMachine) {
      dev.writeFileFromEditorInSession(filePath, content, this.shell);
    } else {
      this.device.writeFileFromEditor?.(filePath, content);
    }
  }

  /**
   * Called by the view when an editor exits. If the editor was opened
   * as part of a compound command (`mkdir foo && nano foo/x`), run the
   * tail of the chain — see openEditor / executeChain (§10.3).
   * `saved=true` corresponds to exit-with-save (e.g. nano ^X→Y, vim :wq),
   * making the editor "succeed" for chain semantics; `saved=false`
   * corresponds to an abort (nano ^X→N, vim :q!), exit code 1.
   */
  override editorExit(saved: boolean = true, notice: string = ''): void {
    if (this._pendingUnitEdit) this.finishUnitEdit();
    this.restoreAfterElevatedEditor();
    if (this._pendingCrontabEdit) { this.finishCrontabEdit(saved); return; }
    if (this._pendingVisudoEdit) { this.finishVisudoEdit(saved); return; }
    if (this.pendingVipwEdit) { this.finishVipwEdit(); return; }
    this.inputMode = { type: 'normal' };
    if (notice !== '') this.addLines(notice.replace(/\n$/, '').split('\n'));
    const tail = this._pendingChainAfterEditor;
    this._pendingChainAfterEditor = null;
    this.notify();
    if (tail && tail.length > 0) {
      // Drive the rest of the chain asynchronously so the React tree
      // can settle out of the editor overlay first.
      void this.executeChain(tail, saved ? 0 : 1);
    }
  }

  // ── Device state sync ───────────────────────────────────────────

  private syncDeviceState(): void {
    // When the terminal owns a shell session, the per-session state is
    // authoritative — reading device.getCwd() would leak the shared default
    // and cause cross-terminal cwd bleed-through (cf. terminal_gap.md §2).
    if (this.shell) {
      this.currentPath = this.shell.cwd;
      this.currentUser = this.shell.user;
      this.notify();
      return;
    }
    // SSH-pushed onto a non-Linux device (no LinuxShellSession on the
    // remote). The SSH user we authenticated as is the authoritative
    // identity for the duration of the push; reading the device's
    // local-console user would drift back to e.g. 'user' on a Windows
    // host and break the prompt mid-session.
    const cwd = this.device.getCwd?.();
    if (cwd) this.currentPath = cwd;
    this.currentUser = this.device.getCurrentUser?.() ?? 'user';
    this.notify();
  }

  // ── Close callback ─────────────────────────────────────────────

  private _onRequestClose?: () => void;
  onRequestClose(cb: () => void): void { this._onRequestClose = cb; }

  // ── Interactive flow ────────────────────────────────────────────

  /**
   * Check if a command needs interactive prompts and start the flow if so.
   * Returns true if a flow was started, false otherwise.
   */
  private resolveActionLine(command: string): string {
    const aliases = this.shell?.memory.aliases;
    if (aliases === undefined || aliases.size === 0) return command;
    const trimmed = command.replace(/^\s+/, '');
    const m = /^(\S+)(\s[\s\S]*)?$/.exec(trimmed);
    if (!m) return command;
    let head = m[1];
    let rest = m[2] ?? '';
    const seen = new Set<string>();
    while (!seen.has(head)) {
      seen.add(head);
      const alias = aliases.get(head);
      if (!alias) break;
      const tokens = alias.tokens();
      if (tokens.length === 0) break;
      head = tokens[0];
      const tail = tokens.slice(1).join(' ');
      rest = (tail ? ' ' + tail : '') + rest;
    }
    return head + rest;
  }

  /**
   * Command-owned interactive flows (IoC): the DEVICE declares the
   * sudo/su/passwd/adduser dialogue via `interactionPlanFor`; this session
   * renders it. The session's only contributions are its per-terminal
   * identity and the subshell-entry patches (rman/sqlplus) below.
   */
  private buildDeviceFlowSteps(
    command: string,
    currentUser: string,
    currentUid: number,
  ): InteractiveStep[] | null {
    if (this.device instanceof LinuxMachine && this.shell) {
      const plan = this.device.interactionPlanInSession(command, this.shell);
      return plan === null ? null : toInteractiveSteps(plan);
    }
    const device = this.device as unknown as {
      interactionPlanFor?: (
        line: string,
        ctx?: { currentUser?: string; currentUid?: number },
      ) => import('@/shell/interaction/CommandInteraction').CommandInteractionPlan | null;
    };
    if (typeof device.interactionPlanFor !== 'function') return null;
    const plan = device.interactionPlanFor(command, { currentUser, currentUid });
    return plan ? toInteractiveSteps(plan) : null;
  }

  private startInteractiveFlow(command: string): boolean {
    // Use the per-terminal shell session's identity, not the device-wide
    // executor's: `su`/`sudo -s` push a frame onto *this* terminal's shell
    // (see executeOnDevice), so after `su root` the device-level user is
    // still stale. Reading it here would mis-classify a root terminal as
    // non-root and skip the `adduser` / `passwd` interactive flows.
    const currentUser = this.shell ? this.shell.user : this.device.getCurrentUser?.() ?? 'user';
    const currentUid = this.shell ? this.shell.uid : this.device.getCurrentUid?.() ?? 0;

    const noSudo = command.startsWith('sudo ') ? command.slice(5).trim() : command;
    const cmdParts = noSudo.split(/\s+/);
    if (cmdParts[0] === 'rman' && command.startsWith('sudo ')) {
      const steps = this.buildDeviceFlowSteps(command, currentUser, currentUid);
      if (steps) {
        const rmanArgs = cmdParts.slice(1);
        const patchedSteps: InteractiveStep[] = steps.map(step => {
          if (step.type === 'execute' && step.action) {
            return {
              ...step,
              action: async (ctx: FlowContext) => {
                ctx.metadata.set('enter_rman', JSON.stringify(rmanArgs));
              },
            };
          }
          return step;
        });
        this.startFlowFromSteps(patchedSteps, command);
        return true;
      }
    }
    if (cmdParts[0] === 'sqlplus' && command.startsWith('sudo ')) {
      const steps = this.buildDeviceFlowSteps(command, currentUser, currentUid);
      if (steps) {
        // Replace the generic execute step with sqlplus entry
        const sqlplusArgs = cmdParts.slice(1);
        const patchedSteps: InteractiveStep[] = steps.map(step => {
          if (step.type === 'execute' && step.action) {
            return {
              ...step,
              action: async (ctx: FlowContext) => {
                ctx.metadata.set('enter_sqlplus', JSON.stringify(sqlplusArgs));
              },
            };
          }
          return step;
        });
        this.startFlowFromSteps(patchedSteps, command);
        return true;
      }
    }

    const captureTool = captureToolInvocation(command);
    if (captureTool !== null && captureTool.elevated) {
      const steps = this.buildDeviceFlowSteps(command, currentUser, currentUid);
      if (steps) {
        this.startFlowFromSteps(steps.map((step) => (step.type === 'execute' && step.action
          ? {
            ...step,
            action: async (ctx: FlowContext) => {
              ctx.metadata.set('enter_capture_tool', JSON.stringify({ command, argv: captureTool.argv }));
            },
          }
          : step)), command);
        return true;
      }
    }

    const steps = this.buildDeviceFlowSteps(command, currentUser, currentUid);
    if (!steps) return false;

    this.startFlowFromSteps(steps, command);
    return true;
  }

  /** Post-flow hook: sync device state and handle special actions (e.g. enter sqlplus). */
  protected override onFlowComplete(ctx: FlowContext): void {
    const handoff = this.interactiveHandoff();
    if (handoff !== null) {
      this.syncDeviceState();
      this.enterHandoff(handoff);
      return;
    }
    const captureTool = ctx.metadata.get('enter_capture_tool') as string | undefined;
    if (captureTool) {
      const { command, argv } = JSON.parse(captureTool) as { command: string; argv: string[] };
      const dev = this.device;
      if (dev instanceof LinuxMachine && this.shell) this.runStreamPlan(command, planCaptureTool(dev, this.shell, argv, true));
      return;
    }
    const editorLaunch = ctx.metadata.get('enter_editor') as string | undefined;
    if (editorLaunch) {
      const { editorCmd, args } = JSON.parse(editorLaunch) as { editorCmd: 'nano' | 'vi' | 'vim'; args: string[] };
      this.openEditorAsRoot(editorCmd, args);
      return;
    }
    const unitEdit = ctx.metadata.get('enter_unit_edit') as string | undefined;
    if (unitEdit) {
      const request = JSON.parse(unitEdit) as UnitEditRequest;
      this.withElevatedEditor(() => this.openUnitEditor(request, unitEditorWords(() => undefined)));
      return;
    }
    const rmanArgs = ctx.metadata.get('enter_rman') as string | undefined;
    if (rmanArgs) {
      this.enterRman(JSON.parse(rmanArgs));
      return;
    }
    const sqlplusArgs = ctx.metadata.get('enter_sqlplus') as string | undefined;
    if (sqlplusArgs) {
      this.enterSqlPlus(JSON.parse(sqlplusArgs));
      return;
    }
    const ftpMeta = ctx.metadata.get('enter_ftp') as string | undefined;
    if (ftpMeta) {
      const { host, port, user } = JSON.parse(ftpMeta) as { host: string; port?: number; user: string };
      const password = ctx.values.get('ftp_password') ?? '';
      this.connectAndEnterFtp(host, port, user, password);
      return;
    }
    // enter_ssh is no longer set — enterSsh() now calls connectAndEnterSsh()
    // directly using the reactive QueuedTerminalIO approach.
    const sshCopyMeta = ctx.metadata.get('enter_ssh_copy_id') as string | undefined;
    if (sshCopyMeta) {
      const meta = JSON.parse(sshCopyMeta) as { args: string[] };
      const password = ctx.values.get('ssh_copy_id_password') ?? '';
      void this.runSshCopyId(meta, password);
      return;
    }
    const scpMeta = ctx.metadata.get('enter_scp') as string | undefined;
    if (scpMeta) {
      const meta = JSON.parse(scpMeta) as { args: string[] };
      const password = ctx.values.get('scp_password') ?? '';
      void this.runScp(meta, password);
      return;
    }
    this.syncDeviceState();
  }

  // ── Sub-shell management ───────────────────────────────────────

  private enterSqlPlus(args: string[]): void {
    try {
      installDefaultShells();
      const shell = ShellFactory.create('sqlplus', {
        device: this.device,
        user: this.shell ? this.shell.user : this.currentUser,
        launchLine: `sqlplus ${args.join(' ')}`.trim(),
      }) as SqlPlusShell;
      if (!shell.isReady) {
        this.addLine('bash: sqlplus: command not found', 'error');
        this.notify();
        return;
      }
      if (shell.exitedAtLaunch === true) {
        if (shell.launchExitCode !== undefined && this.shell) this.shell.lastExitCode = shell.launchExitCode;
        for (const line of shell.getActivationBanner()) this.addLine(line);
        shell.dispose();
        this.notify();
        return;
      }
      this.activeSubShell = new ShellSubShellAdapter(shell);
      for (const line of shell.getActivationBanner()) this.addLine(line);
      if (!isSilentSqlPlus(args)) this.addLine('');
      shell.activate();
      this._inputBuf = '';
      const initial = shell.initialPendingInput;
      if (initial !== null) {
        this.subShellPendingInput = initial;
        this.inputMode = { type: 'password', promptText: initial.promptText };
      }
      this.notify();
    } catch (err) {
      this.addLine(`bash: sqlplus: ${err instanceof Error ? err.message : String(err)}`, 'error');
      this.notify();
    }
  }

  private enterRman(args: string[]): void {
    try {
      installDefaultShells();
      const shell = ShellFactory.create('rman', {
        device: this.device,
        user: this.currentUser,
        launchLine: `rman ${args.join(' ')}`.trim(),
      }) as RmanShell;
      if (!shell.isReady) {
        this.addLine('bash: rman: command not found', 'error');
        this.notify();
        return;
      }
      if (shell.exitedAtLaunch) {
        if (shell.launchExitCode !== undefined && this.shell) this.shell.lastExitCode = shell.launchExitCode;
        for (const line of shell.getActivationBanner()) this.addLine(line);
        shell.dispose();
        this.notify();
        return;
      }
      this.activeSubShell = new ShellSubShellAdapter(shell);
      for (const line of shell.getActivationBanner()) this.addLine(line);
      shell.activate();
      this._inputBuf = '';
      this.notify();
    } catch (err) {
      this.addLine(`bash: rman: ${err instanceof Error ? err.message : String(err)}`, 'error');
      this.notify();
    }
  }

  private enterSftp(args: string[]): void {
    const parsed = parseSftpCommandLine(args);
    if (parsed.kind !== 'parsed') {
      const text = parsed.kind === 'usage'
        ? `${parsed.diagnostic === null ? '' : `${parsed.diagnostic}\n`}${OPENSSH_UBUNTU_22_04.sftpUsage}`
        : parsed.message;
      for (const line of text.split('\n')) this.addLine(line, 'error');
      this.notify();
      return;
    }
    void this.connectAndEnterSftp(args);
  }

  private async connectAndEnterSftp(args: string[]): Promise<void> {
    const machine = this.device as unknown as {
      executor?: {
        openSftpClientSession(args: string[], password: string, io: ITerminalIO): Promise<
          | { kind: 'opened'; session: SftpClientSession }
          | { kind: 'ended'; outcome: { output: string; exitCode: number } }
        >;
      };
    };
    if (machine.executor === undefined) {
      this.addLine('sftp: this device does not support SFTP', 'error');
      this.notify();
      return;
    }
    let opened: Awaited<ReturnType<NonNullable<typeof machine.executor>['openSftpClientSession']>>;
    try {
      opened = await machine.executor.openSftpClientSession(args, '', this.createSshTerminalIO());
    } finally {
      this.pendingSshIO = null;
      if (this.inputMode.type === 'password' || this.inputMode.type === 'interactive-text') {
        this.inputMode = { type: 'normal' };
      }
    }
    if (opened.kind === 'ended') {
      for (const line of opened.outcome.output.split('\n')) this.addLine(line, opened.outcome.exitCode === 0 ? 'normal' : 'error');
      this._inputBuf = '';
      this.notify();
      return;
    }
    const session = opened.session;
    const announce = (text: string): void => {
      for (const line of text.replace(/\n$/, '').split('\n')) if (line !== '') this.addLine(line);
    };
    announce(session.drain());
    if (session.batchScript !== null) {
      const outcome = await session.runScript(session.batchScript);
      announce(outcome.output);
      this._inputBuf = '';
      this.notify();
      return;
    }
    if (session.finished) {
      session.close();
      this._inputBuf = '';
      this.notify();
      return;
    }
    installDefaultShells();
    const shell = ShellFactory.create('sftp', {
      device: this.device,
      user: this.currentUser,
      extras: { sftpSession: session },
    });
    this.activeSubShell = new ShellSubShellAdapter(shell);
    shell.activate();
    this._inputBuf = '';
    this.notify();
  }

  /** `ftp [user@]host [port]` (PRD-FTP-SFTP.md §2.1.11) — like `enterSftp()`, but for the plain FTP engine (`FtpClientSession`). */
  private enterFtp(args: string[]): void {
    const positional = args.filter((a) => !a.startsWith('-'));
    const target = positional[0] ?? '';
    if (!target) {
      this.addLine('usage: ftp [user@]host [port]', 'error');
      this.notify();
      return;
    }
    const user = target.includes('@') ? target.split('@')[0] : this.currentUser;
    const host = target.includes('@') ? target.split('@')[1] : target;
    const port = positional[1] ? parseInt(positional[1], 10) : undefined;

    const steps: InteractiveStep[] = [
      {
        type: 'password',
        prompt: 'Password: ',
        mask: 'hidden',
        storeAs: 'ftp_password',
      },
      {
        type: 'execute',
        action: async (ctx: FlowContext) => {
          ctx.metadata.set('enter_ftp', JSON.stringify({ host, port, user }));
        },
      },
    ];
    this.startFlowFromSteps(steps, `ftp ${target}`);
  }

  private connectAndEnterFtp(host: string, port: number | undefined, user: string, password: string): void {
    const dev = this.device as unknown as {
      executor?: {
        vfs?: import('@/network/devices/linux/VirtualFileSystem').VirtualFileSystem;
        userMgr?: { getUser(name: string): { uid?: number; gid?: number; home?: string } | undefined };
      };
      getTcpStack?: () => import('@/network/tcp/TcpStack').TcpStack;
    };
    const localVfs = dev.executor?.vfs;
    if (!localVfs || !dev.getTcpStack) {
      this.addLine('ftp: this device does not support FTP', 'error');
      this.notify();
      return;
    }

    const userEntry = dev.executor?.userMgr?.getUser(this.currentUser);
    const homeDir = userEntry?.home ?? `/home/${this.currentUser}`;
    const localIp = this.lookupSourceIp();
    const client = new FtpClientSession(dev.getTcpStack(), host, localIp, port);

    const banner = client.connect();
    if (!banner || banner.code !== 220) {
      this.addLine(`ftp: connect: Connection refused`, 'error');
      this.notify();
      return;
    }
    this.addLine(banner.lines.join('\n'));

    const userReply = client.sendCommand({ verb: 'USER', argument: user });
    const passReply = client.sendCommand({ verb: 'PASS', argument: password });
    if (!passReply || passReply.code !== 230) {
      this.addLine(passReply?.lines.join('\n') ?? 'Login failed.', 'error');
      client.close();
      this.notify();
      return;
    }
    if (userReply) this.addLine(userReply.lines.join('\n'));
    this.addLine(passReply.lines.join('\n'));

    const shell = new FtpSubShell({
      client,
      localVfs,
      localUid: userEntry?.uid ?? 1000,
      localGid: userEntry?.gid ?? 1000,
      localHome: homeDir,
      localCwd: this.currentPath,
    });
    this.activeSubShell = shell;
    this._inputBuf = '';
    this.notify();
  }

  /** `nslookup` with no arguments (PRD-Nslookup-Dig-Rndc-Runas.md §2.1.1) — real `nslookup(1)`'s interactive `>` REPL. */
  private enterNsupdate(args: string[]): void {
    const dev = this.device as unknown as {
      net?: import('@/network/devices/linux/LinuxNetKernel').LinuxNetKernel;
      executor?: import('@/network/devices/linux/LinuxCommandExecutor').LinuxCommandExecutor;
    };
    const sender = dev.executor?.dnsUpdateSender?.();
    if (!dev.net || !sender) {
      this.addLine('nsupdate: no DNS support on this host', 'error');
      this.notify();
      return;
    }
    let key: TsigKey | undefined;
    for (let i = 0; i < args.length; i++) {
      if (args[i] !== '-y') continue;
      const parsed = parseNsupdateKeyOption(args[i + 1] ?? '');
      if (typeof parsed === 'string') {
        this.addLine(parsed, 'error');
        this.notify();
        return;
      }
      key = parsed;
    }
    const net = dev.net;
    this.activeSubShell = new NsupdateSubShell({
      send: sender,
      resolve: (name) => Promise.resolve(net.resolveHostname(name)),
      key,
    });
    this._inputBuf = '';
    this.notify();
  }

  private async enterNslookup(): Promise<void> {
    const dev = this.device as unknown as {
      net?: import('@/network/devices/linux/LinuxNetKernel').LinuxNetKernel;
      executor?: import('@/network/devices/linux/LinuxCommandExecutor').LinuxCommandExecutor;
    };
    if (!dev.net || !dev.executor) {
      this.addLine('nslookup: this device does not support DNS lookups', 'error');
      this.notify();
      return;
    }
    const initialServer = readResolverIP(dev.executor);
    const net = dev.net;
    const shell = new NslookupSubShell(new BindNslookupInterpreter({
      query: (s, n, t, ms) => net.queryDns(s, n, t, ms),
      initialServer,
    }));
    for (const line of await shell.bannerLines()) this.addLine(line);
    this.activeSubShell = shell;
    this._inputBuf = '';
    this.notify();
  }

  private converseWith(client: PromptingClient): void {
    const reply = client.start();
    for (const line of reply.lines) this.addLine(line);
    if (reply.prompt === null) {
      if (this.shell) this.shell.lastExitCode = reply.exitCode;
      return;
    }
    this.activeSubShell = new ClientDialogSubShell(client, reply.prompt);
    this.subShellPendingInput = reply.prompt;
    this._inputBuf = '';
  }

  private enterAdrci(): void {
    const shell = new AdrciSubShell(adrciInterpreterOn(this.device));
    for (const line of adrciBanner(this.device)) this.addLine(line);
    this.activeSubShell = shell;
    this._inputBuf = '';
  }

  private enterListenerControl(): void {
    const utility = new ListenerControlUtility(this.device, this.shell ?? undefined);
    for (const line of utility.welcome()) this.addLine(line);
    this.activeSubShell = new ListenerControlSubShell(utility, () => (this.device as { syncTcpsListener?: () => void }).syncTcpsListener?.());
    this._inputBuf = '';
  }

  private enterDgmgrl({ logon, silent }: DgmgrlConversation): void {
    const caller = this.device.oracleCaller?.('dgmgrl', this.shell?.user ?? this.currentUser) ?? DEFAULT_OS_CONTEXT;
    const client = new DgmgrlClient(this.device, caller, silent, {
      files: this.device.oracleClientFiles?.(this.shell ?? undefined),
    });
    for (const line of [...client.banner(), ...(logon === null ? [] : client.connect(logon).lines)]) this.addLine(line);
    this.activeSubShell = new DgmgrlSubShell(client, this.device.getId());
    this._inputBuf = '';
  }

  // ── ssh entry point ─────────────────────────────────────────────

  /**
   * Parse `ssh [options] [user@]host [command...]` and start either an
   * interactive sub-shell (BRD SSH-04) or a one-shot exec (BRD SSH-05).
   *
   * Supported flags: -p <port>, -i <keyfile>, -o StrictHostKeyChecking=value.
   */
  private async enterSsh(args: string[]): Promise<void> {
    const machine = this.device instanceof LinuxMachine ? this.device : null;
    const withoutSession = sshReplyWithoutSession(args, ubuntuOpenSshRelease(machine === null ? undefined : installedVersionIn({ readFile: (path) => machine.readTextFile(path) }, 'openssh-client')));
    const parsed = withoutSession ? null : parseSshArgs(args);
    if (!parsed) {
      for (const line of (withoutSession?.output ?? OPENSSH_UBUNTU_22_04.sshUsage).split('\n')) {
        this.addLine(line, withoutSession?.exitCode === 0 ? 'normal' : 'error');
      }
      this.notify();
      return;
    }
    // BRD SSH-06: merge ~/.ssh/config defaults under CLI overrides.
    const merged = this.resolveSshInvocation(parsed, args);
    if (merged.jumpLoop !== undefined) {
      this.addLine(merged.jumpLoop, 'error');
      this.notify();
      return;
    }
    // Reactive approach: connect directly — password (and host-key confirmation)
    // are prompted lazily by TerminalSshInteractionHandler via QueuedTerminalIO,
    // only when the SSH layer actually needs them (e.g. public-key auth succeeds
    // silently without ever asking for a password). `merged` carries
    // `hashKnownHosts` from CLI `-o` / ~/.ssh/config (analysis doc §1.6).
    //
    // Audit 03, constat CRITIQUE §1.b: non-Linux targets (Cisco/Huawei/
    // Windows) used to go through `tryEnterCrossVendorSsh()`, which
    // verified the password with a direct `sshHost.evaluate()` method
    // call — zero bytes on the wire — even though these devices already
    // run a real SshServerHandler on a real TcpStack.listen(22, ...)
    // (Router.ts, WindowsPC.ts). Every target now goes through the same
    // real SshSession/TcpStack pipeline Linux targets always used; the
    // security policy that pre-check enforced (login block-for,
    // quiet-mode ACL) is preserved via RouterSshServerContext's
    // isClientBlocked/recordAuthFailure hooks, now reachable from a real
    // auth exchange instead of a local call.
    await this.connectAndEnterSsh(merged, args);
  }

  /**
   * `telnet host [port]` — one real TCP connection to the remote VTY,
   * then a sub-shell over it. Every line printed afterwards is the
   * remote device's own text: the login dialog, the prompt and the
   * command output all come off the wire
   * (docs/PRD-VTY-Transport.md §2.1 item 6).
   */
  private async enterTelnet(args: string[]): Promise<void> {
    const executor = (this.device as unknown as {
      executor?: {
        vfs?: { readFile(p: string): string | null };
        userMgr: { currentUser: string; currentUid: number; getUser(name: string): { uid: number } | undefined };
        exportedEnvironment(): Array<[string, string]>;
        getWindowSize(): { rows: number; cols: number };
      };
    }).executor;
    const vfs = executor?.vfs;
    const sub = new NetkitTelnetSubShell({
      ...deviceWireDeps(this.device, vfs ? { readFile: (p: string) => vfs.readFile(p) } : undefined),
      environment: () => {
        const entries = executor ? executor.exportedEnvironment() : [];
        return entries.some(([name]) => name === 'TERM') ? entries : [...entries, ['TERM', 'xterm']];
      },
      user: () => (executor ? { name: executor.userMgr.currentUser, uid: executor.userMgr.currentUid } : null),
      lookupUser: (name) => executor?.userMgr.getUser(name) ?? null,
      hostname: () => this.device.getHostname(),
      size: () => (executor ? executor.getWindowSize() : null),
      readFile: (p: string) => (vfs ? vfs.readFile(p) : null),
    });
    const opening = await sub.begin(args);
    for (const line of opening.output) this.addLine(line);
    if (opening.exit) { this.notify(); return; }
    this.activeSubShell = sub;
    this._inputBuf = '';
    this.notify();
  }

  private lookupSourceIp(): string {
    const portsObj = (this.device as unknown as { ports?: Map<string, { getIPAddress: () => { toString(): string } | null }> }).ports;
    if (portsObj) {
      for (const p of portsObj.values()) {
        const ip = p.getIPAddress?.();
        if (ip) return ip.toString();
      }
    }
    return '0.0.0.0';
  }

  private async connectAndEnterSsh(
    meta: {
      userAtHost: string;
      port: number;
      identityFiles: readonly string[];
      strict: StrictHostKeyChecking | undefined;
      command: string | null;
      hashKnownHosts?: boolean;
      jumps?: readonly SshClientSettings[];
      certificateFiles?: readonly string[];
      knownHosts?: { readonly user: readonly string[]; readonly global: readonly string[] };
      localForwards?: readonly SshPortForward[];
      remoteForwards?: readonly SshPortForward[];
      dynamicForwards?: readonly SshPortForward[];
      forwardAgent?: boolean;
      requestTty?: 'yes' | 'no' | 'force';
      authentication?: SshClientAuthentication;
      algorithms?: SshAlgorithmPreferences;
      quiet?: boolean;
    },
    args: readonly string[],
  ): Promise<void> {
    const dev = this.device as unknown as {
      executor?: {
        vfs?: unknown;
        userMgr?: {
          getUser(name: string): { uid?: number; gid?: number; home?: string } | undefined;
        };
      };
      tcpConnect?: (host: string, port: number) => Promise<unknown>;
    };
    const localVfs = dev.executor?.vfs;
    if (!localVfs) {
      this.addLine('ssh: this device does not support SSH', 'error');
      this.notify();
      return;
    }
    const tcpConnector: TcpConnector = dialConnector(this.device);
    const userEntry = dev.executor?.userMgr?.getUser(this.currentUser);
    const homeDir = userEntry?.home ?? `/home/${this.currentUser}`;
    const user = meta.userAtHost.includes('@')
      ? meta.userAtHost.split('@')[0]
      : this.currentUser;
    const typedHost = meta.userAtHost.includes('@')
      ? meta.userAtHost.split('@')[1]
      : meta.userAtHost;

    // Un vrai client résout le nom AVANT d'ouvrir la moindre socket, et
    // s'arrête là s'il n'y arrive pas. Sans cette étape, `ssh localhost`
    // descendait jusqu'à la pile TCP avec le mot « localhost » pour
    // adresse, où il levait une exception non rattrapée.
    const host = await this.resolveSshHost(typedHost);
    if (!host) {
      this.addLine(
        `ssh: Could not resolve hostname ${typedHost}: Name or service not known`,
        'error',
      );
      this.notify();
      return;
    }

    const localDevice = this.getLocalDevice();
    const localAgent = localDevice instanceof LinuxMachine ? localDevice.sshAgentPort() : undefined;
    const newSession = (connector: TcpConnector, io: QueuedTerminalIO): SshSession => new SshSession({
      tcpConnector: connector,
      ...(localAgent === undefined ? {} : { agent: localAgent }),
      vfs: localVfs as never,
      localUser: this.currentUser,
      localUid: userEntry?.uid ?? 1000,
      localGid: userEntry?.gid ?? 1000,
      knownHostsPath: `${homeDir}/.ssh/known_hosts`,
      interactionHandler: new TerminalSshInteractionHandler(io),
    });

    const jumpSessions: SshSession[] = [];
    const releaseJumps = (): void => {
      for (const jump of jumpSessions.splice(0).reverse()) jump.disconnect();
    };
    const refusals: string[] = [];
    let dialled = host;
    let connector = tcpConnector;
    const hops = meta.jumps ?? [];
    for (const hop of hops) {
      const hopHost = await this.resolveSshHost(hop.hostName);
      if (!hopHost) {
        this.addLine(`ssh: Could not resolve hostname ${hop.hostName}: Name or service not known`, 'error');
        releaseJumps();
        this.notify();
        return;
      }
      if (jumpSessions.length === 0) dialled = hopHost;
      const hopUser = hop.user;
      const hopPort = hop.port;
      const hopIo = this.createSshTerminalIO();
      const hopSession = newSession(connector, hopIo);
      const hopOptions = SshConnectOptionsBuilder.create()
        .host(hopHost).user(hopUser).port(hopPort)
        .strictHostKeyChecking(hop.strictHostKeyChecking ?? 'ask')
        .knownHosts({ user: hop.userKnownHostsFiles, global: hop.globalKnownHostsFiles })
        .hashKnownHosts(hop.hashKnownHosts)
        .authentication(sshClientAuthentication(hop.optionValues))
        .algorithms(sshClientAlgorithms(hop.optionValues));
      for (const id of this.autoDiscoverIdentityFiles(hop.identityFiles)) hopOptions.addIdentityFile(id);
      for (const file of hop.certificateFiles) hopOptions.addCertificateFile(file);
      if (!await this.connectSshSession(hopSession, hopOptions.build(), hopHost, hopPort, hopUser, jumpSessions.length === 0, refusals)) {
        releaseJumps();
        return;
      }
      jumpSessions.push(hopSession);
      connector = tunnelThrough(hopSession, refusals);
    }

    const io = this.createSshTerminalIO();
    const session = newSession(connector, io);

    const builder = SshConnectOptionsBuilder.create()
      .host(host)
      .user(user)
      .port(meta.port)
      .strictHostKeyChecking(meta.strict ?? 'ask');
    if (meta.hashKnownHosts) builder.hashKnownHosts(true);
    if (meta.authentication) builder.authentication(meta.authentication);
    if (meta.algorithms) builder.algorithms(meta.algorithms);
    if (meta.knownHosts) builder.knownHosts(meta.knownHosts);
    for (const id of this.autoDiscoverIdentityFiles(meta.identityFiles)) {
      builder.addIdentityFile(id);
    }
    for (const file of meta.certificateFiles ?? []) builder.addCertificateFile(file);

    if (!await this.connectSshSession(session, builder.build(), host, meta.port, user, hops.length === 0, refusals)) {
      releaseJumps();
      return;
    }

    if (meta.forwardAgent && localAgent !== undefined) session.forwardAgent(localAgent);

    if (meta.command) {
      const onTerminal = meta.requestTty === 'yes' || meta.requestTty === 'force';
      const channelResult = session.openExecChannel(meta.command, {
        forwardAgent: meta.forwardAgent === true, ...(onTerminal ? remoteTerminalOptions({
          size: this.windowSize, show: (line) => this.addLine(line), ask: (prompt, secret) => io.readInput(prompt, secret),
        }) : {}),
      });
      if (!isOk(channelResult)) {
        this.addLine('ssh: failed to open exec channel', 'error');
        session.disconnect();
        releaseJumps();
        this.notify();
        return;
      }
      const exec = await channelResult.value.execute();
      const shown = exec.unshownStdout === undefined && exec.written !== undefined
        ? exec.written : [{ fd: 1 as const, text: execTerminalText(exec) }];
      for (const { fd, text } of shown) {
        if (text === '') continue;
        for (const line of text.replace(/\n$/, '').split('\n')) this.addLine(line, fd === 1 ? undefined : 'error');
      }
      if (onTerminal && !meta.quiet) this.addLine(connectionClosedLine(host));
      channelResult.value.close();
      session.disconnect();
      releaseJumps();
      this.notify();
      return;
    }

    // BRD SSH-04: interactive — try to push the remote device onto the
    // terminal stack so the user gets a true remote shell (editors,
    // tab-completion, history). If the remote machine cannot be
    // resolved (e.g. tests using a synthetic SshServerHandler), fall
    // back to RemoteShellSubShell which forwards each line as an exec.
    const client = this.device instanceof LinuxMachine && this.shell
      ? this.device.openSshClientProcess(args, session, this.shell)
      : null;
    this.openSshForwards(session, client, meta);
    const onSessionEnd = () => {
      if (client !== null) client.retire();
      else session.disconnect();
      releaseJumps();
      this.sshTrail = [];
    };
    if (hops.length > 0) {
      this.sshTrail = [
        ...hops.map((hop) => ({ host: hop.hostName, user: hop.user })),
        { host: typedHost, user },
      ];
    }

    // Every vendor is driven over the real, authenticated SSH channel.
    // The server shells became stateful (A2/A3), publish their prompt
    // and completion (A1/B1), stack their own sub-shells (B2), host
    // their own editors (B3) and raise their own challenges (B4), so
    // one client driver is left (docs/PRD-SSH-Unification.md §4bis).
    const channelResult = session.openShellChannel({ forwardAgent: meta.forwardAgent === true });
    if (isOk(channelResult)) {
      const channel = channelResult.value;
      if (!meta.quiet) {
        const greeting = (channel as { initialMotd?: () => string | null }).initialMotd?.() ?? '';
        for (const greetingLine of greeting.replace(/\n+$/, '').split('\n')) {
          if (greetingLine.length > 0) this.addLine(greetingLine);
        }
      }
      const opening = (channel as { initialPrompt?: () => string | null }).initialPrompt?.() ?? null;
      const promptHost = (opening !== null ? parseBashPrompt(opening)?.hostname : undefined) ?? host;
      this.activeSubShell = new SshInteractiveSubShell(
        session, channel, user, host, `/home/${user}`, onSessionEnd,
        promptHost,
        establishedSessionLiveness(session, this.device, dialled),
        (footer) => this.onRemoteHangup(footer),
        (line) => this.addLine(line),
      );
      const size = this.windowSize;
      if (size !== null) this.activeSubShell.resize?.(size.rows, size.cols);
      this._inputBuf = '';
      this.notify();
      return;
    }

    this.activeSubShell = new RemoteShellSubShell(session, user, host, `/home/${user}`);
    this._inputBuf = '';
    this.notify();
  }

  private async connectSshSession(
    session: SshSession,
    options: ReturnType<SshConnectOptionsBuilder['build']>,
    host: string,
    port: number,
    user: string,
    probeFromHere: boolean,
    tunnelRefusals: readonly string[],
  ): Promise<boolean> {
    const reachable = probeFromHere ? this.remoteLivenessProbe(host) : null;
    if (reachable && !reachable()) {
      this.addLine(`ssh: connect to host ${host} port ${port}: ${sshUnreachableReason(this.device, host)}`, 'error');
      session.disconnect();
      this.pendingSshIO = null;
      this.notify();
      return false;
    }

    let result: Awaited<ReturnType<typeof session.connect>> | null = null;
    let cancelled = false;
    try {
      result = await session.connect(options);
    } catch (err) {
      if (err instanceof QueuedTerminalIOCancelled) {
        cancelled = true;
      } else {
        throw err;
      }
    } finally {
      this.pendingSshIO = null;
      if (this.inputMode.type === 'password' || this.inputMode.type === 'interactive-text') {
        this.inputMode = { type: 'normal' };
      }
      this.notify();
    }

    if (cancelled) {
      this.addLine('^C', 'normal');
      session.disconnect();
      this.notify();
      return false;
    }

    if (tunnelRefusals.length > 0 && (!result || !isOk(result))) {
      for (const line of [...tunnelRefusals, 'stdio forwarding failed', PROXY_CLOSED]) this.addLine(line, 'error');
      session.disconnect();
      this.notify();
      return false;
    }

    if (!result || !isOk(result)) {
      const errKind = result
        ? (result as { error: { kind: string } }).error.kind
        : 'UNKNOWN';
      if (errKind !== 'AUTH_FAILED') {
        const msg =
          errKind === 'CONNECTION_REFUSED'
            ? `ssh: connect to host ${host} port ${port}: Connection refused`
            : errKind === 'CONNECTION_TIMEOUT'
            ? `ssh: connect to host ${host} port ${port}: Connection timed out`
            : errKind === 'HOST_KEY_REJECTED' || errKind === 'HOST_KEY_CHANGED'
            ? 'Host key verification failed.'
            : errKind === 'KEX_FAILED'
            ? (result as { error: { message: string } }).error.message
            : `${user}@${host}: Permission denied (publickey,password).`;
        this.addLine(msg, 'error');
      }
      session.disconnect();
      this.notify();
      return false;
    }
    return true;
  }

  /**
   * SSH-03-R9: when the user did not pass -i, auto-discover the standard
   * identity files in ~/.ssh/. Returns the original list when at least one
   * `-i` was supplied (CLI explicit choice wins).
   */
  private autoDiscoverIdentityFiles(
    explicit: readonly string[],
  ): string[] {
    if (explicit.length > 0) return [...explicit];
    const dev = this.device as unknown as {
      executor?: {
        vfs?: import('@/network/devices/linux/VirtualFileSystem').VirtualFileSystem;
        userMgr?: { getUser(name: string): { home?: string } | undefined };
      };
    };
    const localVfs = dev.executor?.vfs;
    if (!localVfs) return [];
    const home =
      dev.executor?.userMgr?.getUser(this.currentUser)?.home ??
      `/home/${this.currentUser}`;
    return OPENSSH_DEFAULT_IDENTITY_FILES
      .map((name) => `${home}/.ssh/${name}`)
      .filter((p) => localVfs.exists(p));
  }

  private resolveSshInvocation(parsed: ParsedSshArgs, args: readonly string[]): ResolvedSshInvocation {
    const dev = this.device as unknown as {
      executor?: {
        vfs?: import('@/network/devices/linux/VirtualFileSystem').VirtualFileSystem;
        userMgr?: { getUser(name: string): { uid?: number; home?: string } | undefined };
      };
    };
    const localVfs = dev.executor?.vfs;
    if (!localVfs) return { ...parsed, jumps: [] };
    const account = dev.executor?.userMgr?.getUser(this.currentUser);
    const cwd = this.shell?.cwd ?? '/';
    const invocation: ClientInvocation = {
      flags: splitSshCommandLine([...args]).flags,
      target: parsed.userAtHost,
      fs: localVfs as unknown as ISshLocalFs,
      localUser: this.currentUser,
      localHostName: this.device.getHostname(),
      uid: account?.uid ?? 1000,
      layout: linuxClientLayout(account?.home ?? `/home/${this.currentUser}`),
    };
    const settings = resolveClientInvocation(invocation);
    const route = proxyJumpRoute(invocation, settings);
    return {
      ...parsed,
      userAtHost: `${settings.user}@${settings.hostName}`,
      port: settings.port,
      identityFiles: settings.identityFiles.map((file) => localVfs.normalizePath(file, cwd)),
      certificateFiles: settings.certificateFiles.map((file) => localVfs.normalizePath(file, cwd)),
      strict: settings.strictHostKeyChecking,
      hashKnownHosts: settings.hashKnownHosts,
      knownHosts: { user: settings.userKnownHostsFiles, global: settings.globalKnownHostsFiles },
      forwardAgent: settings.forwardAgent,
      authentication: sshClientAuthentication(settings.optionValues),
      algorithms: sshClientAlgorithms(settings.optionValues),
      jumps: route.kind === 'loop' ? [] : route.hops,
      ...(route.kind === 'loop' ? { jumpLoop: route.message } : {}),
    };
  }

  private async enterXfreerdp(machine: LinuxMachine, args: string[]): Promise<void> {
    const broker = new PromiseInputBrokerLib(this.getInputHost());
    const show = (text: string): void => {
      for (const line of text.replace(/\n$/, '').split('\n')) this.addLine(line);
      this.notify();
    };
    const outcome = await machine.runXfreerdpInteractive(args, {
      write: (_descriptor, text) => show(text),
      readLine: (prompt) => broker.ask(prompt, { trim: false }),
      readSecret: (prompt) => broker.password(prompt, { trim: false }),
    }, this.shell ?? undefined);
    if (this.shell) this.shell.lastExitCode = outcome.exitCode;
    const session = outcome.session;
    if (session === undefined) {
      this.notify();
      return;
    }
    const opening = await session.desktop.open();
    const { username, host } = session.settings;
    this.pushIShellAsSubShell(new RdpDesktopShell({
      device: this.device, user: username ?? '', computerName: host ?? '', desktop: session.desktop,
      closedByServer: (errorInfo) => ({ output: [], exitCode: session.closedByServer(errorInfo) }),
    }));
    if (opening.output !== '') show(opening.output);
    if (opening.pending !== null) {
      this.subShellPendingInput = opening.pending;
      this.inputMode = opening.pending.kind === 'password'
        ? { type: 'password', promptText: opening.pending.promptText }
        : { type: 'interactive-text', promptText: opening.pending.promptText };
      this.notify();
    }
  }

  private async enterSshKeygen(args: string[]): Promise<void> {
    if (!isSshKeygenCapableHost(this.device)) {
      this.addLine('ssh-keygen: this device has no filesystem', 'error');
      this.notify();
      return;
    }
    const broker = new PromiseInputBrokerLib(this.getInputHost());
    await this.device.runSshKeygenInteractive(args, {
      print: (line) => { this.addLine(line); this.notify(); },
      ask: (prompt, hidden) => hidden
        ? broker.password(prompt, { trim: false })
        : broker.ask(prompt, { trim: false }),
    });
    this.notify();
  }

  // ── ssh-copy-id ─────────────────────────────────────────────────

  /**
   * Parse `ssh-copy-id [-i identity] [user@]host` then collect the password.
   * BRD SSH-03-R5.
   */
  private enterSshCopyId(args: string[]): void {
    const target = [...args].reverse().find((word) => !word.startsWith('-')) ?? '';
    const displayTarget = target.includes('@') ? target : `${this.currentUser}@${target}`;
    const steps: InteractiveStep[] = [
      {
        type: 'password',
        prompt: `${displayTarget}'s password: `,
        mask: 'hidden',
        storeAs: 'ssh_copy_id_password',
      },
      {
        type: 'execute',
        action: async (ctx: FlowContext) => {
          ctx.metadata.set('enter_ssh_copy_id', JSON.stringify({ args }));
        },
      },
    ];
    this.startFlowFromSteps(steps, `ssh-copy-id ${target}`);
  }

  private async runSshCopyId(meta: { args: string[] }, password: string): Promise<void> {
    const machine = this.device as unknown as {
      executor?: { runSshCopyIdAsync(args: string[], password: string): Promise<{ output: string; exitCode: number }> };
    };
    const outcome = await machine.executor?.runSshCopyIdAsync(meta.args, password);
    for (const line of (outcome?.output ?? '').split('\n')) this.addLine(line);
    this.notify();
  }

  // ── scp ─────────────────────────────────────────────────────────

  private enterScp(args: string[]): void {
    const parsed = parseScpCommandLine(args);
    if (parsed.kind === 'rejected') {
      const lines = parsed.diagnostic === null ? [] : [parsed.diagnostic];
      for (const line of [...lines, ...OPENSSH_UBUNTU_22_04.scpUsage.split('\n')]) this.addLine(line, 'error');
      this.notify();
      return;
    }
    const remote = parsed.line.operands.map(parseScpEndpoint).find((endpoint) => endpoint.remote);
    if (remote === undefined) {
      void this.runScp({ args }, '');
      return;
    }
    const steps: InteractiveStep[] = [
      {
        type: 'password',
        prompt: `${remote.user ?? this.currentUser}@${remote.host}'s password: `,
        mask: 'hidden',
        storeAs: 'scp_password',
      },
      {
        type: 'execute',
        action: async (ctx: FlowContext) => {
          ctx.metadata.set('enter_scp', JSON.stringify({ args }));
        },
      },
    ];
    this.startFlowFromSteps(steps, `scp ${args.join(' ')}`);
  }

  private async runScp(meta: { args: string[] }, password: string): Promise<void> {
    const machine = this.device as unknown as {
      executor?: { runSshTransportAsync(command: 'scp', args: string[], password: string): Promise<{ output: string; exitCode: number }> };
    };
    const outcome = await machine.executor?.runSshTransportAsync('scp', meta.args, password);
    for (const line of (outcome?.output ?? '').split('\n')) if (line) this.addLine(line, outcome?.exitCode === 0 ? undefined : 'error');
    this.notify();
  }

  /** Common helper: auth-only SshSession used by ssh-copy-id. */
  private async connectSshForBatch(
    userAtHost: string,
    password: string,
  ): Promise<SshSession | null> {
    const dev = this.device as unknown as {
      executor?: {
        vfs?: import('@/network/devices/linux/VirtualFileSystem').VirtualFileSystem;
        userMgr?: { getUser(name: string): { uid?: number; gid?: number; home?: string } | undefined };
      };
      tcpConnect?: (host: string, port: number) => Promise<unknown>;
    };
    const localVfs = dev.executor?.vfs;
    if (!localVfs) return null;
    const tcpConnector: TcpConnector = dialConnector(this.device);
    const userEntry = dev.executor?.userMgr?.getUser(this.currentUser);
    const homeDir = userEntry?.home ?? `/home/${this.currentUser}`;
    const user = userAtHost.split('@')[0];
    const host = userAtHost.split('@')[1] ?? userAtHost;
    const interaction = new SilentSshInteractionHandler(password);
    const session = new SshSession({
      tcpConnector,
      vfs: localVfs,
      localUser: this.currentUser,
      localUid: userEntry?.uid ?? 1000,
      localGid: userEntry?.gid ?? 1000,
      knownHostsPath: `${homeDir}/.ssh/known_hosts`,
      interactionHandler: interaction,
    });
    const builder = SshConnectOptionsBuilder.create()
      .host(host)
      .user(user)
      .port(22)
      .strictHostKeyChecking('accept-new')
      .password(password);
    for (const id of this.autoDiscoverIdentityFiles([])) {
      builder.addIdentityFile(id);
    }
    const result = await session.connect(builder.build());
    if (!isOk(result)) {
      const refusal = interaction.warnings.length > 0
        ? interaction.warnings
        : [`${user}@${host}: Permission denied (publickey,password).`];
      for (const line of refusal.flatMap((w) => w.split('\n'))) this.addLine(line, 'error');
      this.notify();
      return null;
    }
    return session;
  }

  /**
   * Open `line` as an editor on the remote when the active sub-shell is
   * an SSH session and the remote accepts it. The engine stays on the
   * remote; the overlay drives it through a proxy over the same channel.
   * Returns false when the line is not an editor invocation at all, so
   * the caller runs it as a normal command.
   */
  /**
   * Generic sub-shell key handler.
   * Works for SQL*Plus and any future ISubShell implementations.
   */
  private handleSubShellKey(e: KeyEvent): boolean {
    if (!this.activeSubShell) return false;
    if (this.handlePopupKey(e)) return true;

    const intercepted = this.activeSubShell.interceptKey?.(e, this._inputBuf);
    if (intercepted) {
      void Promise.resolve(intercepted).then((result) => {
        if (result.clearInput) this._inputBuf = '';
        for (const outputLine of result.output) this.addLine(outputLine);
        if (result.exit) this.exitSubShell(result.exitCode);
        else this.notify();
      });
      return true;
    }

    if (e.key === 'Enter') {
      return this.submitSubShellLine(this._inputBuf);
    }

    // Arrow Up → sub-shell history previous
    if (e.key === 'ArrowUp') {
      if (this.subShellHistory.length === 0) return true;
      if (this.subShellHistoryIndex === -1) {
        this.subShellSavedInput = this._inputBuf;
        this.subShellHistoryIndex = this.subShellHistory.length - 1;
      } else if (this.subShellHistoryIndex > 0) {
        this.subShellHistoryIndex--;
      }
      this._inputBuf = this.subShellHistory[this.subShellHistoryIndex] || '';
      this.notify();
      return true;
    }

    // Arrow Down → sub-shell history next
    if (e.key === 'ArrowDown') {
      if (this.subShellHistoryIndex === -1) return true;
      const idx = this.subShellHistoryIndex + 1;
      if (idx >= this.subShellHistory.length) {
        this.subShellHistoryIndex = -1;
        this._inputBuf = this.subShellSavedInput;
        this.subShellSavedInput = '';
      } else {
        this.subShellHistoryIndex = idx;
        this._inputBuf = this.subShellHistory[idx] || '';
      }
      this.notify();
      return true;
    }

    // Ctrl+L → clear screen
    if (e.key === 'l' && e.ctrlKey) {
      this.clear();
      this.notify();
      return true;
    }

    if (e.key === 'c' && e.ctrlKey) {
      if (this.activeSubShell.interruptForeground?.()) {
        this.notify();
        return true;
      }
      this._inputBuf = '';
      this.subShellHistoryIndex = -1;
      this.addLine(`${this.activeSubShell.getPrompt()}^C`);
      this.notify();
      return true;
    }

    if (e.key === 'd' && e.ctrlKey) {
      // Consult the inner shell — only POSIX-style shells (bash, sftp,
      // sqlplus, …) honour Ctrl+D as EOF. cmd.exe and PowerShell do not.
      // The ShellSubShellAdapter forwards to its IShell's classifyKey and
      // returns true iff the action is `eof`. We pop only then.
      const isEof = !!(this.activeSubShell as { handleKey?: (e: KeyEvent) => boolean })
        .handleKey?.(e);
      const eofLine = isEof ? this.activeSubShell.endOfFileLine?.() ?? null : null;
      if (eofLine !== null) return this.submitSubShellLine(eofLine, '');
      if (isEof) this.exitSubShell();
      return true;
    }

    // Tab is ALWAYS consumed while a sub-shell is active — even when the
    // sub-shell offers no completions — so it never leaks to the browser's
    // native focus navigation.
    if (e.key === 'Tab') {
      this.onSubShellTab(e.shiftKey ?? false);
      return true;
    }

    // `?` is a help key on a network CLI and an ordinary character on a
    // POSIX shell, so only a remote that advertises inline help gets the
    // interception — `ls ?.txt` over SSH to Linux still types a `?`.
    if (e.key === '?' && !e.ctrlKey && !e.altKey && !e.metaKey
        && this.subShellOffersInlineHelp()) {
      void this.showSubShellInlineHelp();
      return true;
    }

    // Any other key ends a completion cycle and clears the suggestions.
    this.subShellCompletion.reset();
    if (this.tabSuggestions) {
      this.tabSuggestions = null;
      this.notify();
    }

    // Let the view handle other keys (typing into the interactive-text input)
    return false;
  }

  private subShellOffersInlineHelp(): boolean {
    const sub = this.activeSubShell as { supportsInlineHelp?: () => boolean } | null;
    return sub?.supportsInlineHelp?.() === true;
  }

  /**
   * Echo the composed line with `?`, print the device's help, then hand
   * the line back for editing — what a real console does when `?` is
   * pressed mid-command (docs/PRD-SSH-Unification.md §4bis B1).
   */
  private async showSubShellInlineHelp(): Promise<void> {
    const sub = this.activeSubShell as
      { inlineHelpAsync?: (line: string) => Promise<string[]>; getPrompt(): string } | null;
    if (!sub?.inlineHelpAsync) return;
    const line = this._inputBuf;
    this.addEchoLine(sub.getPrompt(), `${line}?`);
    for (const helpLine of await sub.inlineHelpAsync(line)) this.addLine(helpLine);
    this.notify();
  }

  private onSubShellTab(reverse: boolean): void {
    driveSubShellTab(
      this.activeSubShell, this.subShellTabHost(), this.subShellCompletion, reverse);
  }

  private readonly remoteGhost = new RemoteGhost();

  override setInput(value: string): void {
    super.setInput(value);
    this.refreshRemoteGhost();
  }

  override setInputBuf(value: string): void {
    super.setInputBuf(value);
    this.refreshRemoteGhost();
  }

  override setCaret(position: number | null): void {
    super.setCaret(position);
    this.refreshRemoteGhost();
  }

  private refreshRemoteGhost(): void {
    this.remoteGhost.clear();
    if (!this.isGhostTextEnabled() || !this.activeSubShell) return;
    const line = this.subShellLine.read();
    const cursor = this.caretWithin(line);
    this.remoteGhost.request(this.activeSubShell, line, () => this.subShellLine.read() === line && this.caretWithin(line) === cursor, () => this.notify(), cursor);
  }

  private readonly subShellLine = new SubShellLineBuffer({
    input: () => this.input,
    setInput: (value) => { this.input = value; },
    buffer: () => this._inputBuf,
    setBuffer: (value) => { this._inputBuf = value; },
  });

  private subShellTabHost(): SubShellTabHost {
    return {
      readBuffer: () => this.subShellLine.read(),
      applyTab: (input, suggestions) => {
        this.subShellLine.write(input);
        this.tabSuggestions = suggestions ? [...suggestions] : null;
        this.notify();
      },
    };
  }

  /**
   * The remote hung the line up with nothing typed here — an IOS VTY
   * `exec-timeout` firing server-side. Real ssh prints its footer the
   * moment the socket dies and hands the shell back, so the footer and
   * the local prompt land without waiting for the next keypress.
   */
  private onRemoteHangup(footer: string): void {
    if (!this.activeSubShell) return;
    this.addLine(footer);
    this.exitSubShell();
    this.addLine(this.getPrompt());
    this.notify();
  }

  private submitSubShellLine(line: string, typed = line): boolean {
    if (!this.activeSubShell) return true;
    this._inputBuf = '';
    this.subShellHistoryIndex = -1;
    this.subShellSavedInput = '';
    this.addEchoLine(this.activeSubShell.getPrompt(), typed);

    // Push non-empty lines to sub-shell history
    if (line.trim()) {
      this.subShellHistory = [...this.subShellHistory.slice(-199), line];
    }

    // An editor typed in a remote session opens on the remote, where
    // the file is. Only once the remote declines does the line run as
    // an ordinary command (docs/PRD-SSH-Unification.md §4bis B3).
    const runLine = (): void => {
      const screenBase = this.lines.length;
      const onProgress = (text: string) => {
        if (text === SCREEN_REPAINT_MARK) this.lines = this.lines.slice(0, screenBase);
        else this.addShellOutputLine(text);
        this.notify();
      };
      const maybePromise = this.holdSubShellForeground(processSubShellLine(this.activeSubShell, line, onProgress));

      const applyResult = (result: import('@/terminal/subshells/ISubShell').SubShellResult & { childShell?: import('@/shell').IShell }) => {
        if (result.clearScreen) this.clear();

        if (result.styledOutput && result.styledOutput.length > 0) {
          for (const styled of result.styledOutput) this.addStyledLine(styled.segments, styled.lineType);
        } else {
          for (const outputLine of result.output) this.addLine(outputLine);
        }

        if (result.exit) {
          this.exitSubShell(result.exitCode);
          return;
        }
        // Sub-shell launched a deeper child (sqlplus → spooled, nested
        // ssh, …). Push it through the same IShell stacking mechanic so
        // the OuterRemoteShell / OuterCmd / OuterPS sees no difference.
        if (result.childShell) {
          this.pushIShellAsSubShell(result.childShell);
          return;
        }
        // Sub-shell asked the host for a password / text value. Mirror
        // the Windows contract: set inputMode, then route Enter back
        // through shell.handleInput via feedSubShellInput.
        if (result.pendingInput) {
          this.subShellPendingInput = result.pendingInput;
          this.inputMode = result.pendingInput.kind === 'password'
            ? { type: 'password', promptText: result.pendingInput.promptText }
            : { type: 'interactive-text', promptText: result.pendingInput.promptText };
        }
        this.notify();
      };

      if (maybePromise instanceof Promise) {
        maybePromise.then(applyResult);
      } else {
        applyResult(maybePromise);
      }
    };
    if (this.tryOpenRemoteEditor(line, runLine)) return true;
    runLine();
    return true;
  }

  private exitSubShell(exitCode?: number): void {
    if (exitCode !== undefined && this.shell) this.shell.lastExitCode = exitCode;
    if (this.activeSubShell) {
      this.activeSubShell.dispose();
      this.activeSubShell = null;
    }
    const resumed = this.iShellSubStack.pop();
    if (resumed !== undefined) {
      this.activeSubShell = resumed;
      for (const line of resumed.consumeResumeOutput?.() ?? []) this.addLine(line);
      this._inputBuf = '';
      this.inputMode = { type: 'normal' };
      this.notify();
      return;
    }
    this._inputBuf = '';
    this.subShellHistory = [];
    this.subShellHistoryIndex = -1;
    this.subShellSavedInput = '';
    this.inputMode = { type: 'normal' };
    this.sshTrail = [];
    this.notify();
  }

  // ── SSH device push/pop (BRD SSH-04) ───────────────────────────

  /**
   * Switch the terminal to operate on a remote device. Saves the
   * current device + cwd + user on a stack, swaps to the remote, runs
   * `onConnected` (typically: print MOTD + Last login), and notifies.
   *
   * The terminal stays in normal bash mode — every subsequent command
   * is dispatched against the remote `LinuxMachine.executeCommand`,
   * editors open on the remote, tab completion uses the remote VFS.
   */
  /**
   * Is there a usable path to `host` from THIS device, before `ssh`
   * connects. Read off the cabled topology rather than dialled: the
   * connection `ssh` is about to open is the one that settles the
   * question, and a throwaway handshake before it made the server log an
   * accept/close pair for a connection no client ever had
   * (docs/PRD-Link-State.md §2.1 P6).
   */
  private remoteLivenessProbe(host: string): (() => boolean) | undefined {
    if (!IPAddress.tryParse(host)) return undefined;
    return peerLiveness(this.device, host);
  }

  /**
   * Le nom que l'opérateur a tapé, ramené à une adresse — ce qu'un vrai
   * client ssh fait AVANT d'ouvrir quoi que ce soit.
   *
   * Rien ne le faisait : `ssh localhost` descendait jusqu'à
   * `TcpStack.resolveEgress`, qui construisait `new IPAddress('localhost')`
   * et levait. L'exception remontait par une promesse non rattrapée, donc
   * l'utilisateur voyait une trace de pile au lieu d'une session ou d'un
   * refus.
   *
   * L'ordre est celui du résolveur réel : une adresse littérale passe
   * telle quelle, puis `/etc/hosts` de la machine locale — c'est lui qui
   * porte `localhost` —, puis les noms d'équipements du réseau simulé.
   * `null` signifie « nom inconnu », et l'appelant rend alors le message
   * d'OpenSSH plutôt que d'appeler une adresse qui n'existe pas.
   */
  private async resolveSshHost(host: string): Promise<string | null> {
    if (IPAddress.tryParse(host)) return host;
    const machine = this.device instanceof LinuxMachine ? this.device : null;
    const resolved = machine === null ? null : await machine.resolveHostname(host);
    if (resolved !== null) return resolved.toString();
    const vfs = (this.device as unknown as {
      executor?: { vfs?: { readFile(p: string): string | null } };
    }).executor?.vfs;
    const found = findHostByAddress(
      host,
      vfs ? { readFile: (p: string) => vfs.readFile(p) } : undefined,
      this.device as never,
    );
    return found?.ip ?? null;
  }

  get isInsideSshSession(): boolean {
    return this.activeSubShell?.connection === 'ssh';
  }

  private openSshForwards(
    session: SshSession,
    client: SshClientHandle | null,
    meta: {
      localForwards?: readonly SshPortForward[];
      remoteForwards?: readonly SshPortForward[];
      dynamicForwards?: readonly SshPortForward[];
    },
  ): void {
    const machine = this.device instanceof LinuxMachine ? this.device : null;
    const local = [...(meta.localForwards ?? []), ...(meta.dynamicForwards ?? [])];
    let opened = 0;
    for (const forward of local) {
      const opening = machine !== null && client !== null
        ? machine.openSshLocalForward(
          forward, session, client.pid, this.shell?.uid ?? 0, (line) => this.addLine(line, 'error'))
        : 'permission-denied';
      if (opening === 'opened') {
        opened += 1;
        continue;
      }
      for (const line of localListenerFailure(forward.bindAddress, forward.listenPort, opening)) this.addLine(line);
    }
    if (local.length > 0 && opened === 0) this.addLine(NO_LOCAL_FORWARDING);
    for (const forward of meta.remoteForwards ?? []) {
      const bound = machine === null ? null : machine.openSshRemoteForward(forward, session);
      const report = remoteForwardReport(forward.listenPort, bound, forward.destHost!, forward.destPort!);
      if (report !== null) this.addLine(report);
    }
  }

  /**
   * Snapshot of the SSH stack for the UI layer. Returns one entry per
   * pushed remote, oldest first; `current` is the active host name. The
   * UI uses this to render an "SSH connected to <host>" banner so the
   * user always sees they are not on their local machine even though
   * the prompt and tab-completion now mirror the remote.
   */
  getSshContextInfo(): {
    active: boolean;
    chain: readonly { host: string; user: string }[];
    current: string | null;
  } {
    const chain = this.sshTrail;
    const current = chain.length > 0 ? chain[chain.length - 1].host : null;
    return {
      active: chain.length > 0,
      chain,
      current,
    };
  }
}

// ── IP → device resolver (BRD SSH-04) ───────────────────────────

function homeDirectoryOn(device: Equipment, user: string): string {
  return device instanceof LinuxMachine
    ? device.homeDirectoryOf(user)
    : user === 'root' ? '/root' : `/home/${user}`;
}

// ── ssh CLI argument parser ─────────────────────────────────────

// ── Shell-chain parsing (used by the editor-in-chain dispatcher) ──────

/**
 * Split a command line on top-level `&&`, `||`, and `;` operators while
 * respecting quotes (single, double) and escapes. Operators inside
 * quoted strings are ignored — exactly the semantics POSIX shells use.
 *
 * Returns segments paired with the connector that ties the segment to
 * its predecessor (`;` for the first segment, meaning "run unconditionally").
 *
 * Pipes (`|`) and process substitutions are left embedded in the segment
 * — only conditional/sequence chaining matters for the editor flow.
 */
export function parseShellChain(
  line: string,
): Array<{ connector: ';' | '&&' | '||'; cmd: string }> {
  const segments: Array<{ connector: ';' | '&&' | '||'; cmd: string }> = [];
  let cur = '';
  let connector: ';' | '&&' | '||' = ';';
  let quote: '"' | "'" | null = null;
  let escape = false;

  const push = () => {
    const cmd = cur.trim();
    if (cmd.length > 0) segments.push({ connector, cmd });
    cur = '';
  };

  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (escape) { cur += c; escape = false; continue; }
    if (c === '\\' && quote !== "'") { cur += c; escape = true; continue; }
    if (quote) {
      cur += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { cur += c; quote = c; continue; }

    // Operators outside quotes.
    if (c === '&' && line[i + 1] === '&') {
      push();
      connector = '&&';
      i++;
      continue;
    }
    if (c === '|' && line[i + 1] === '|') {
      push();
      connector = '||';
      i++;
      continue;
    }
    if (c === ';') {
      push();
      connector = ';';
      continue;
    }
    cur += c;
  }
  push();
  return segments;
}

export { isEditorSegment } from '@/network/devices/linux/editors/editorLaunch';

/** Connector gating: should this segment run given the previous exit code? */
export function shouldExecuteSegment(
  connector: ';' | '&&' | '||',
  previousExitCode: number,
): boolean {
  if (connector === ';') return true;
  if (connector === '&&') return previousExitCode === 0;
  return previousExitCode !== 0;
}

function dialConnector(device: unknown): TcpConnector {
  const dev = device as {
    tcpDial?(destination: DialAddress, port: PortNumber): Promise<unknown>;
    tcpConnect?(host: string, port: number): Promise<unknown>;
  };
  return (host, port) => {
    const destination = parseDialAddress(host);
    const dialled = PortNumber.isValid(port) ? PortNumber.of(port) : null;
    if (destination && dialled && dev.tcpDial) {
      return dev.tcpDial(destination, dialled) as ReturnType<TcpConnector>;
    }
    return (dev.tcpConnect?.(host, port) ?? Promise.resolve(null)) as ReturnType<TcpConnector>;
  };
}
