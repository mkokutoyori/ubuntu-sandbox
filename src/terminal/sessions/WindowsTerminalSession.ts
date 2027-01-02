import { oracleWantedBy } from '@/adapters/oracle/OraclePlatform';
import { VpnClientSubShell } from '@/terminal/subshells/VpnClientSubShell';
import { shellSpacesItsPrompt } from '@/terminal/core/promptSpacing';
import { greetingLinesOf } from '@/terminal/ssh/loginGreeting';
import type { CompletionItem } from '@/terminal/completion/sql/types';
/**
 * WindowsTerminalSession — Windows CMD + PowerShell terminal model.
 *
 * PowerShell is a sub-shell of cmd.exe, using the same ISubShell
 * interface as SQL*Plus is for Linux bash. Shell nesting is supported
 * via a stack of ISubShell instances (cmd → PS → cmd → PS → …).
 *
 * Features:
 *   - Sub-shell architecture: PowerShell & nested cmd via ISubShell
 *   - Shell nesting with stack (same pattern as Linux sub-shells)
 *   - Tab completion (PS cmdlets + device file paths)
 */

import { asksNetUserPassword, readNetUserPassword } from '../subshells/NetUserPassword';
import { SCREEN_REPAINT_MARK } from '@/network/protocols/ssh/server/SshScreenRepaint';
import { Equipment } from '@/network';
import { primaryShellKindFor } from '@/shell/shellKind';
import { execTerminalText } from '@/network/protocols/ssh/channels/ISshChannel';
import { sshReplyWithoutSession } from '@/network/protocols/ssh/SshClientCommandLine';
import { OPENSSH_WINDOWS_8_6 } from '@/network/protocols/ssh/OpenSshRelease';
import type { SshKeygenTerminal } from '@/network/protocols/ssh/keygen/KeygenTypes';
import { splitCmdArgs } from '@/network/devices/windows/cmdline';
import { SQLPLUS_RELEASE_LINE, SQLPLUS_VERSION_LINE } from '@/database/oracle/commands/SqlPlusRelease';
import type { SqlPlusShell } from '@/shell/adapters/SqlPlusShell';
import { parseSftpCommandLine } from '@/network/protocols/ssh/sftp/client/SftpCommandLine';
import {
  TerminalSession, TerminalTheme, SessionType, KeyEvent, nextLineId,
  withTimeout, DeviceOfflineError,
  type InputMode,
  type CompletionPopupSource,
} from './TerminalSession';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { planWinPingStream } from '@/network/devices/windows/WinPing';
import { runTracert } from '@/network/devices/windows/WinTracert';
import {
  parseGetCounterArgs, sampleCounterSet, formatCounterSnapshot, formatCounterSet,
  newRateState, GET_COUNTER_HELP,
} from '@/network/devices/windows/GetCounter';
import { parseWinPathpingArgs, runPathping } from '@/network/devices/windows/WinPathping';
import type { PingResult, TracerouteHopResult } from '@/network/devices/EndHost';
import type { SshSession } from '@/network/protocols/ssh/session/SshSession';
import { isOk } from '@/network/protocols/ssh/Result';
import { sshPathOfWindowsPath } from '@/network/protocols/ssh/localFs/WindowsSshLocalFs';
import { silentConnectIo, type DialledSsh } from '@/terminal/ssh/wireSshLogin';
import { connectionClosedLine, remoteTerminalOptions } from '@/terminal/ssh/remoteTerminal';
import { SshInteractiveSubShell } from '@/terminal/subshells/SshInteractiveSubShell';
import { parseSshCommandLine, WINDOWS_SSH_COMMAND_WORD, type ParsedSshLine } from '@/terminal/sessions/sshArgs';
import { parseBashPrompt } from '@/network/devices/linux/shell/BashPrompt';
import { firstConfiguredIp, establishedSessionLiveness } from '@/network/protocols/ssh/sessionLiveness';
import type { AsyncJobContext } from '@/terminal/async';
import type { WindowsShellSession } from '@/network/devices/windows/shell/WindowsShellSession';
import { PlainOutputFormatter, type IOutputFormatter } from '@/terminal/core/OutputFormatter';
import { classifyWindowsLines } from '@/terminal/core/windowsOutputStyle';
import { CompletionController, ReadlinePolicy, LastWordSource, FullLineSource, ghostRemainder, driveSubShellTab, hasSubShellCompletion, scanWords, subShellGhostRemainder, SubShellCompletionControllers, SubShellLineBuffer, RemoteGhost } from '@/terminal/completion';
import { CMD_COMPLETION_WORDS, completeWindowsPath, pathLooksLikeAPath } from '@/network/devices/windows/PathCompletion';
import type { SubShellTabHost } from '@/terminal/completion';
import { processSubShellLine, type ISubShell, type SubShellResult } from '@/terminal/subshells/ISubShell';
import { NslookupSubShell } from '@/terminal/subshells/NslookupSubShell';
import { launchTelnet } from '@/terminal/subshells/telnetLaunch';
import { WINDOWS_TELNET } from '@/terminal/subshells/telnetDialect';
import { findHostByAddress } from '@/network/devices/linux/network/HostLookup';
import { installDefaultShells } from '@/shell/registerDefaults';
import { PromiseInputBroker as PromiseInputBrokerCtor } from '@/shell/input';
import { MSTSC_COMMAND, launchRemoteDesktop } from '@/terminal/subshells/RemoteDesktopLaunch';
import { launchRunasWindow, runasWindowRequest } from '@/terminal/subshells/RunasLaunch';
import { ShellFactory } from '@/shell/ShellFactory';
import { ShellSubShellAdapter } from '@/shell/ShellSubShellAdapter';
import type { IShell } from '@/shell/IShell';
import { verifyRemoteCredentials } from '@/terminal/ssh/remoteCredentials';
import { parseRunasArgs, validateRunasUser, runasIncorrectPasswordMessage, runasPasswordPrompt } from '@/network/devices/windows/WinRunas';
import type { RunasUserSource } from '@/network/devices/windows/WinRunas';
import { pingStatusHeader, pingStatusRow } from '@/network/devices/windows/TestConnectionViews';
import { probeEchoes, pingStatusObject } from '@/network/devices/windows/TestConnectionProbe';
import type { PSObject } from '@/network/devices/windows/PSPipeline';

const WINDOWS_THEME: TerminalTheme = {
  sessionType: 'windows',
  backgroundColor: '#0c0c0c',
  textColor: '#cccccc',
  errorColor: '#f14c4c',
  promptColor: '#cccccc',
  fontFamily: "'Cascadia Mono', 'Consolas', 'Courier New', monospace",
  infoBarBg: '#0c0c0c',
  infoBarText: '#808080',
  infoBarBorder: '#333333',
  warningColor: '#cca700',
};

export class WindowsTerminalSession extends TerminalSession {
  bannerCleared: boolean = false;

  get cmdBanner(): string {
    return this.device instanceof WindowsPC ? this.device.cmdBanner().join('\n') : '';
  }
  tabSuggestions: string[] | null = null;

  private readonly rootCompletion =
    new CompletionController(new ReadlinePolicy({ caseInsensitive: true }));
  private readonly subShellCompletion = new SubShellCompletionControllers();

  private readonly _flowFormatter = new PlainOutputFormatter();
  private _onRequestClose?: () => void;
  private _onShellModeChange?: (mode: 'cmd' | 'powershell') => void;

  /** Active sub-shell (PowerShell or nested cmd). Null when in root cmd mode. */
  private activeSubShell: ISubShell | null = null;
  /** Stack of parent sub-shells for nesting (cmd → PS → cmd → …). */
  private subShellStack: ISubShell[] = [];
  /** Command history for the active sub-shell. */
  private subShellHistory: string[] = [];
  /** History navigation index for the active sub-shell (-1 = not navigating). */
  private subShellHistoryIndex: number = -1;
  /** Saved input before history navigation started. */
  private subShellSavedInput: string = '';
  /**
   * The pending input directive most recently requested by the active
   * sub-shell. When set, Enter on the host routes the collected value
   * back to the sub-shell via `handleInput` instead of `processLine`.
   */
  private subShellPendingInput: { kind: 'password' | 'text'; promptText: string } | null = null;

  /**
   * Per-terminal cmd.exe session — allocated on Windows machines so that
   * cwd / env / drive-cwd / history isolation is enforced per window.
   * Null when the underlying device does not support shell sessions.
   *
   * See terminal_gap.md §6.
   */
  shell: WindowsShellSession | null = null;

  constructor(id: string, device: Equipment, private readonly runAsAdministrator = false) {
    super(id, device);
    if (device instanceof WindowsPC) {
      this.shell = device.openShellSession();
      this.shell.inputReader = (prompt, preceding, secret) => this.askCommandInput(prompt, preceding, secret);
      this.registerTearDown(() => {
        this.activeSubShell?.dispose();
        for (const sub of this.subShellStack) sub.dispose();
        const s = this.shell;
        if (s && device instanceof WindowsPC) device.closeShellSession(s);
        this.shell = null;
      });
    }
  }

  /**
   * Route command execution through the per-terminal session when one is
   * allocated, so that `cd D:\foo` / `set FOO=bar` mutate only this window
   * and not any other terminal on the same machine.
   */
  protected override async executeOnDevice(
    command: string,
    timeoutMs?: number,
  ): Promise<string> {
    const dev = this.device;
    if (!dev.getIsPoweredOn()) throw new DeviceOfflineError(dev.getName());
    if (this.shell && dev instanceof WindowsPC) {
      const p = dev.executeCommandInSession(command, this.shell);
      return timeoutMs != null ? withTimeout(p, timeoutMs) : p;
    }
    return super.executeOnDevice(command, timeoutMs);
  }

  getSessionType(): SessionType { return 'windows'; }
  getTheme(): TerminalTheme { return WINDOWS_THEME; }
  protected getFlowFormatter(): IOutputFormatter { return this._flowFormatter; }

  private async askCommandInput(prompt: string, preceding?: string, secret = false): Promise<string | null> {
    if (!this.inputHostImpl.capabilities().interactive) return null;
    if (preceding !== undefined) {
      for (const line of preceding.split('\n')) this.addShellOutputLine(line);
      this.notify();
    }
    const broker = new PromiseInputBrokerCtor(this.inputHostImpl);
    return secret ? broker.password(prompt) : broker.ask(prompt);
  }

  protected override getFlowUser(): string {
    return this.shell?.user ?? super.getFlowUser();
  }

  /**
   * Current shell mode — derived from the active sub-shell type.
   * Used by UI components (TerminalModal, TerminalView) for display.
   */
  get shellMode(): 'cmd' | 'powershell' {
    if (this.activeSubShell instanceof ShellSubShellAdapter
        && this.activeSubShell.inner.kind === 'powershell') {
      return 'powershell';
    }
    return 'cmd';
  }

  /**
   * True when the current input line is being driven from either the
   * root cmd.exe loop or the PowerShell sub-shell — the two contexts
   * where a NATIVE Windows binary (ping, tracert, pathping, netstat)
   * behaves identically on real Windows and should stream identically
   * here too. False for every other sub-shell (sqlplus, rman, sftp,
   * nested SSH, …), where a bare `ping` typed inside them is not a
   * native-command invocation at all.
   *
   * This is the SINGLE gate the streaming interceptors below share —
   * exactly one implementation of "is native-command streaming valid
   * right now", reused instead of re-derived per command per shell.
   */
  private isNativeCommandStreamContext(): boolean {
    return !this.activeSubShell || this.shellMode === 'powershell';
  }

  /**
   * Shell stack depth — used by TerminalView to decide whether to show the CMD banner.
   * Returns an array-like with a length property for compatibility.
   */
  get shellStack(): { length: number } {
    return { length: this.subShellStack.length + (this.activeSubShell ? 1 : 0) };
  }

  override getStyledPrompt(): string {
    return this.activeSubShell?.getStyledPrompt?.() ?? this.getPrompt();
  }

  getPrompt(): string {
    if (this.activeSubShell) {
      return this.activeSubShell.getPrompt();
    }
    // Per-session cwd is authoritative when allocated (terminal_gap.md §6);
    // falls back to the device-wide cwd for non-Windows devices or when
    // the shell session has been disposed.
    if (this.device instanceof WindowsPC) return this.device.commandPrompt(this.shell);
    return `${(this.device as any).getCwd()}>`;
  }

  /**
   * Top of the active shell stack. When a sub-shell is pushed it's the
   * adapter wrapping that shell; otherwise null (root cmd path). The
   * adapter conforms to IShellBase via its inherited fields.
   */
  override get activeShell(): import('@/shell/IShellBase').IShellBase | null {
    return this.activeSubShell;
  }

  override get currentInputMode(): InputMode {
    if (this.inputHostImpl.hasPendingRequest()
        && (this.inputMode.type === 'password' || this.inputMode.type === 'interactive-text')) {
      return this.inputMode;
    }
    if ((this.pendingSshIO?.isWaitingForInput || this.pendingRunas) && this.inputMode.type === 'password') {
      return this.inputMode;
    }
    if (this.inputMode.type === 'remote-editor') {
      return this.inputMode;
    }
    // A sub-shell that asked for a password challenge takes priority over
    // the normal interactive-text input — the host must mask keystrokes.
    if (this.activeSubShell && this.subShellPendingInput) {
      const p = this.subShellPendingInput;
      return p.kind === 'password'
        ? { type: 'password', promptText: p.promptText }
        : { type: 'interactive-text', promptText: p.promptText };
    }
    if (this.activeSubShell) {
      // A foreground async stream owns the tty — hide the sub-shell prompt
      // input so the host renders the opacity-0 capture input instead and
      // Ctrl+C reaches the runtime's interrupt path.
      if (this.hasForegroundAsyncJob) return { type: 'normal' };
      return { type: 'interactive-text', promptText: this.activeSubShell.getPrompt() };
    }
    return this.inputMode;
  }

  protected override shellSpacesPrompt(): boolean {
    if (this.inputMode.type !== 'normal' || this.subShellPendingInput) return false;
    return this.activeSubShell ? shellSpacesItsPrompt(this.activeSubShell) : this.device instanceof WindowsPC;
  }

  getInfoBarContent() {
    return { left: '' }; // Windows terminal has no info bar
  }

  onRequestClose(cb: () => void): void { this._onRequestClose = cb; }
  onShellModeChange(cb: (mode: 'cmd' | 'powershell') => void): void { this._onShellModeChange = cb; }

  override markDisconnected(reason: string, notice?: string): void {
    for (const sub of [...this.subShellStack, ...(this.activeSubShell ? [this.activeSubShell] : [])]) sub.dispose();
    this.subShellStack = [];
    this.activeSubShell = null;
    super.markDisconnected(reason, notice);
  }

  async init(): Promise<void> {
    if (!this.runAsAdministrator || !(this.device instanceof WindowsPC)) return;
    await this.runPowerShellOneShot('Start-Process cmd -Verb RunAs');
    if (this.activeSubShell === null) this._onRequestClose?.();
  }

  // ── Key handling ────────────────────────────────────────────────

  handleKey(e: KeyEvent): boolean {
    if (this.disposed) return false;


    if (this.inputHostImpl.hasPendingRequest()) {
      if (this.handleBrokerKey(e)) return true;
    }

    if (this.inputMode.type === 'remote-editor') return false;

    if (this.pendingSshIO?.isWaitingForInput) return this.handleSshIOKey(e);

    // `runas` password challenge — same masked-input pattern as the SSH
    // one above, but a single attempt (no retry): real runas.exe fails
    // immediately on a wrong password rather than re-prompting.
    if (this.pendingRunas && this.inputMode.type === 'password') {
      if (e.key === 'Enter') {
        const pw = this.getPasswordBuf();
        this.setPasswordBuf('');
        void this.submitRunasPassword(pw);
        return true;
      }
      if (e.key === 'c' && e.ctrlKey) {
        this.pendingRunas = null;
        this.setPasswordBuf('');
        this.inputMode = { type: 'normal' };
        this.addLine('^C');
        this.notify();
        return true;
      }
      return false;
    }

    // Sub-shell asked for a pending input value (typically a nested ssh
    // password). Capture it via password/text mode and feed it back to
    // the sub-shell's handleInput on Enter. Ctrl+C aborts.
    if (this.activeSubShell instanceof VpnClientSubShell && e.key === 'c' && e.ctrlKey) {
      this.addLine('^C');
      this.setPasswordBuf('');
      this.setInputBuf('');
      this.activeSubShell.dispose();
      return true;
    }

    if (this.activeSubShell && this.subShellPendingInput) {
      if (e.key === 'Enter') {
        const value = this.subShellPendingInput.kind === 'password'
          ? this.getPasswordBuf()
          : this.getInputBuf();
        const directive = this.subShellPendingInput;
        this.subShellPendingInput = null;
        this.setPasswordBuf('');
        this.setInputBuf('');
        this.inputMode = { type: 'normal' };
        // Echo the prompt into scrollback once the user has submitted,
        // mirroring the OpenSSH challenge UX.
        if (directive.promptText) this.addLine(directive.kind === 'password' ? directive.promptText : `${directive.promptText}${value}`);
        this.feedSubShellInput(value);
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
      if (e.key === 'Tab') return true;
      return false; // Let the view drive char-by-char input.
    }

    // Sub-shell active (PowerShell or nested cmd) — route input there
    if (this.activeSubShell) {
      return this.handleSubShellKey(e);
    }

    return super.handleKey(e);
  }

  protected handleModeKey(_e: KeyEvent): boolean {
    return false; // Windows has no special modes (no pager, no boot keys)
  }

  protected handleNormalKey(e: KeyEvent): boolean {
    // Tab
    if (e.key === 'Tab') {
      this.onTab();
      return true;
    }

    // Clear tab suggestions on non-Tab key
    if (e.key !== 'Tab' && this.tabSuggestions) {
      this.tabSuggestions = null;
      this.notify();
    }

    // Escape → clear input
    if (e.key === 'Escape') {
      this.input = '';
      this.tabSuggestions = null;
      this.notify();
      return true;
    }

    // Ctrl+C
    if (e.key === 'c' && e.ctrlKey) {
      this.onCtrlC();
      return true;
    }

    if (e.key === 'l' && e.ctrlKey) {
      this.clear();
      this.bannerCleared = true;
      return true;
    }

    return super.handleNormalKey(e);
  }

  // ── Command execution (root cmd mode) ──────────────────────────

  private tryStartWinPingStream(commandLine: string): boolean {
    if (this.hasForegroundAsyncJob) return false;
    if (!this.isNativeCommandStreamContext()) return false;
    const dev = this.device;
    if (!(dev instanceof WindowsPC)) return false;
    const plan = planWinPingStream(dev, commandLine);
    if (plan === null) return false;
    const job = this.startAsyncCommand({
      mode: 'foreground', kind: plan.jobKind, command: commandLine, run: plan.run, onInterrupt: plan.onInterrupt,
    });
    return job !== null;
  }

  private tryStartWinTracertStream(commandLine: string): boolean {
    if (this.hasForegroundAsyncJob) return false;
    if (!this.isNativeCommandStreamContext()) return false;
    const dev = this.device;
    if (!(dev instanceof WindowsPC)) return false;
    const toks = commandLine.trim().split(/\s+/);
    if (toks[0].toLowerCase() !== 'tracert') return false;
    if (/[|<>&]/.test(commandLine)) return false;

    const job = this.startAsyncCommand({
      mode: 'foreground',
      kind: 'streaming',
      command: commandLine,
      run: async (ctx) => {
        await runTracert(
          toks.slice(1), dev.tracertHost(),
          (text) => { for (const line of text.split('\n')) ctx.sink.line(line); },
          () => ctx.cancelled());
      },
    });
    return job !== null;
  }

  private tryStartWinNetstatStream(commandLine: string): boolean {
    if (!this.isNativeCommandStreamContext()) return false;
    const dev = this.device;
    if (!(dev instanceof WindowsPC) || !this.shell) return false;
    if (/[|<>&]/.test(commandLine)) return false;
    const toks = commandLine.trim().split(/\s+/);
    if (toks[0].toLowerCase() !== 'netstat') return false;
    const last = toks[toks.length - 1];
    if (toks.length < 2 || !/^[1-9]\d*$/.test(last)) return false;
    const intervalMs = parseInt(last, 10) * 1000;
    const rendered = ['netstat', ...toks.slice(1, -1)].join(' ');
    const shell = this.shell;
    return this.startScrollingMonitor({
      commandLine,
      intervalMs,
      frame: () => dev.executeCommandInSession(rendered, shell),
    });
  }

  private tryStartWinPathpingStream(commandLine: string): boolean {
    if (this.hasForegroundAsyncJob) return false;
    if (!this.isNativeCommandStreamContext()) return false;
    const dev = this.device;
    if (!(dev instanceof WindowsPC)) return false;
    if (/[|<>&]/.test(commandLine)) return false;
    const toks = commandLine.trim().split(/\s+/);
    if (toks[0].toLowerCase() !== 'pathping') return false;
    const parsed = parseWinPathpingArgs(toks.slice(1));
    if (!parsed.targetStr) return false;

    const job = this.startAsyncCommand({
      mode: 'foreground',
      kind: 'streaming',
      command: commandLine,
      run: async (ctx) => {
        await runPathping(dev, parsed, {
          line: text => ctx.sink.line(text),
          error: text => ctx.sink.error(text),
          cancelled: () => ctx.cancelled(),
          delay: milliseconds => ctx.delay(milliseconds),
        });
      },
    });
    return job !== null;
  }

  private tryStartTestConnectionRepeat(line: string): boolean {
    if (this.hasForegroundAsyncJob) return false;
    if (this.shellMode !== 'powershell') return false;
    const dev = this.device;
    if (!(dev instanceof WindowsPC)) return false;
    if (/[|<>&;]|=|\$|\(/.test(line)) return false;
    const toks = line.trim().split(/\s+/);
    if (toks.length === 0 || toks[0].toLowerCase() !== 'test-connection') return false;

    let target = '';
    let repeat = false;
    let delaySec = 1;
    let bufferSize: number | undefined;
    for (let i = 1; i < toks.length; i++) {
      const a = toks[i];
      const al = a.toLowerCase();
      if (al === '-repeat') repeat = true;
      else if (al === '-delay' && toks[i + 1]) {
        const v = parseInt(toks[++i], 10);
        if (Number.isFinite(v) && v > 0) delaySec = v;
      } else if (al === '-buffersize' && toks[i + 1]) {
        const v = parseInt(toks[++i], 10);
        if (Number.isFinite(v) && v >= 0 && v <= 65500) bufferSize = v;
      } else if ((al === '-computername' || al === '-targetname') && toks[i + 1]) {
        target = stripQuotes(toks[++i]);
      } else if (!al.startsWith('-') && !target) {
        target = stripQuotes(a);
      }
    }
    if (!repeat || !target) return false;

    const job = this.startAsyncCommand({
      mode: 'foreground',
      kind: 'streaming',
      command: line,
      run: async (ctx) => {
        const source = dev.getHostname();
        for (const header of pingStatusHeader(target)) ctx.sink.line(header);
        let index = 0;
        while (!ctx.cancelled()) {
          const ip = dev.resolveHostnameSync(target);
          const [answer] = ip ? probeEchoes(dev, ip, 1, { bufferSize }) : [];
          const row = pingStatusObject(++index, source, target, ip?.toString() ?? '', answer ?? { success: false, rttMs: 0, status: 'TimedOut', replyFrom: null }, bufferSize);
          ctx.sink.line(pingStatusRow(row as unknown as PSObject));
          await ctx.delay(Math.max(100, delaySec * 1000));
        }
      },
    });
    return job !== null;
  }

  private tryStartGetContentWait(line: string): boolean {
    if (this.hasForegroundAsyncJob) return false;
    if (this.shellMode !== 'powershell') return false;
    const dev = this.device;
    if (!(dev instanceof WindowsPC) || !this.shell) return false;
    if (/[|<>&;]|=|\$|\(/.test(line)) return false;
    const toks = line.trim().split(/\s+/);
    if (toks.length === 0) return false;
    const head = toks[0].toLowerCase();
    if (head !== 'get-content' && head !== 'gc' && head !== 'cat' && head !== 'type') return false;

    let wait = false;
    let tail: number | null = null;
    let rawPath = '';
    for (let i = 1; i < toks.length; i++) {
      const a = toks[i];
      const al = a.toLowerCase();
      if (al === '-wait') wait = true;
      else if (al === '-tail' && toks[i + 1]) {
        const v = parseInt(toks[++i], 10);
        if (Number.isFinite(v) && v >= 0) tail = v;
      } else if ((al === '-path' || al === '-literalpath') && toks[i + 1]) {
        rawPath = stripQuotes(toks[++i]);
      } else if (!al.startsWith('-') && !rawPath) {
        rawPath = stripQuotes(a);
      }
    }
    if (!wait || !rawPath) return false;

    const fs = dev.getFileSystem();
    const shell = this.shell;
    const absPath = fs.normalizePath(rawPath, shell.cwd);
    let lastLength = 0;
    let primed = false;

    const job = this.startAsyncCommand({
      mode: 'foreground',
      kind: 'streaming',
      command: line,
      run: async (ctx) => {
        while (!ctx.cancelled()) {
          const r = fs.readFile(absPath);
          if (r.ok && typeof r.content === 'string') {
            const full = r.content;
            if (!primed) {
              primed = true;
              const initial = tail !== null && tail >= 0
                ? sliceTail(full, tail)
                : full;
              for (const ln of splitLines(initial)) ctx.sink.line(ln);
              lastLength = full.length;
            } else if (full.length > lastLength) {
              const fresh = full.slice(lastLength);
              for (const ln of splitLines(fresh)) ctx.sink.line(ln);
              lastLength = full.length;
            } else if (full.length < lastLength) {
              lastLength = 0;
              primed = false;
            }
          }
          await ctx.delay(1000);
        }
      },
    });
    return job !== null;
  }

  private tryStartGetCounter(line: string): boolean {
    if (this.hasForegroundAsyncJob) return false;
    if (this.shellMode !== 'powershell') return false;
    const dev = this.device;
    if (!(dev instanceof WindowsPC)) return false;
    if (/[|<>&;]|=|\$|\(/.test(line)) return false;
    const toks = line.trim().split(/\s+/);
    if (toks.length === 0 || toks[0].toLowerCase() !== 'get-counter') return false;

    const parsed = parseGetCounterArgs(toks.slice(1));
    if (parsed.showHelp) { this.addLine(GET_COUNTER_HELP); this.notify(); return true; }
    if (parsed.parseError) { this.addLine(parsed.parseError); this.notify(); return true; }

    if (parsed.listSet) {
      this.addLine(formatCounterSet(parsed.listSet));
      this.notify();
      return true;
    }

    const totalSamples = parsed.continuous ? -1 : Math.max(1, parsed.maxSamples);
    const intervalMs = Math.max(100, parsed.sampleInterval * 1000);

    if (totalSamples === 1) {
      const snap = sampleCounterSet(parsed.counters, dev, newRateState());
      for (const l of formatCounterSnapshot(dev.getHostname(), snap).split('\n')) this.addLine(l);
      this.notify();
      return true;
    }

    const rate = newRateState();
    const job = this.startAsyncCommand({
      mode: 'foreground',
      kind: 'streaming',
      command: line,
      run: async (ctx) => {
        let count = 0;
        while (!ctx.cancelled() && (totalSamples < 0 || count < totalSamples)) {
          const snap = sampleCounterSet(parsed.counters, dev, rate);
          for (const l of formatCounterSnapshot(dev.getHostname(), snap).split('\n')) ctx.sink.line(l);
          ctx.sink.line('');
          count++;
          if (totalSamples >= 0 && count >= totalSamples) break;
          await ctx.delay(intervalMs);
        }
      },
    });
    return job !== null;
  }

  protected override readonly interruptLineType = 'warning';

  protected override interruptForegroundCommand(): boolean {
    const dev = this.device;
    return dev instanceof WindowsPC && this.shell !== null && dev.interruptForeground(this.shell);
  }

  protected onEnter(): void | Promise<void> {
    if (this.hasForegroundAsyncJob) {
      this.input = '';
      this._inputBuf = '';
      this.notify();
      return;
    }
    if (this.holdTypedAhead()) return;
    // Drain BOTH buffers so tests / drivers that keep using
    // `setInputBuf` after the sub-shell stack has fully unwound still
    // reach the local cmd.exe instead of being silently swallowed.
    const cmd = this.input || this._inputBuf;
    this.input = '';
    this._inputBuf = '';
    this.tabSuggestions = null;
    // The 'input' record event is emitted by addEchoLine inside
    // executeCommand — recording here too would duplicate every typed
    // command in the session transcript.
    const done = this.executeCommand(cmd);
    this.notify();
    return done;
  }

  private async executeCommand(cmd: string): Promise<void> {
    const trimmed = cmd.trim();
    const prompt = this.getPrompt();

    this.addEchoLine(prompt, cmd);

    if (!trimmed) return;

    if (trimmed.toLowerCase() === 'exit') {
      this._onRequestClose?.();
      return;
    }

    this.pushHistory(trimmed);

    // Detect PowerShell launch from root cmd
    const lower = trimmed.toLowerCase();
    if (lower === 'powershell' || lower === 'powershell.exe' || lower === 'pwsh' || lower === 'pwsh.exe') {
      this.enterPowerShell();
      return;
    }

    const mstsc = MSTSC_COMMAND.exec(trimmed);
    const runas = runasWindowRequest(trimmed);
    if ((mstsc || runas) && this.device instanceof WindowsPC) {
      const broker = new PromiseInputBrokerCtor(this.inputHostImpl);
      const ask = (prompt: string, secret: boolean) => (secret ? broker.password(prompt) : broker.ask(prompt));
      const launched = runas ? await launchRunasWindow(this.device, runas, ask) : await launchRemoteDesktop(this.device, mstsc?.[1] ?? '', ask);
      if (launched.output.length > 0) this.emitWindowsOutput(launched.output.join('\n'));
      if (launched.childShell !== undefined) this.pushChildShell(launched.childShell);
      this.notify();
      return;
    }

    const nestedCmd = /^cmd(?:\.exe)?(?:\s+\/k\s+(.+))?$/i.exec(trimmed);
    if (nestedCmd) {
      this.enterNestedCmd();
      if (nestedCmd[1] !== undefined) await this.runInActiveSubShell(nestedCmd[1]);
      return;
    }

    // `powershell <command>` / `powershell -Command <command>` — real
    // powershell.exe treats an unswitched trailing argument as -Command,
    // runs it non-interactively in a fresh process, prints the result and
    // returns straight to cmd (no banner, no nested sub-shell).
    const psExecMatch = /^(powershell(?:\.exe)?|pwsh(?:\.exe)?)\s+(.+)$/i.exec(trimmed);
    if (psExecMatch) {
      await this.runPowerShellOneShot(psExecMatch[2]);
      return;
    }

    if (lower === 'cls') {
      this.clear();
      this.bannerCleared = true;
      return;
    }

    if (this.tryStartWinPingStream(trimmed)) return;
    if (this.tryStartWinTracertStream(trimmed)) return;
    if (this.tryStartWinNetstatStream(trimmed)) return;
    if (this.tryStartWinPathpingStream(trimmed)) return;

    const withoutSession = WINDOWS_SSH_COMMAND_WORD.test(trimmed)
      ? sshReplyWithoutSession(trimmed.split(/\s+/).slice(1), OPENSSH_WINDOWS_8_6)
      : null;
    if (withoutSession) {
      for (const line of withoutSession.output.split('\n')) this.addLine(line);
      this.notify();
      return;
    }

    const terminalProgram = /^(ssh-keygen|ssh-add)(\.exe)?(\s|$)/i.exec(trimmed);
    if (terminalProgram !== null && !/[|&<>^%]/.test(trimmed) && this.device instanceof WindowsPC) {
      const broker = new PromiseInputBrokerCtor(this.inputHostImpl);
      const terminal: SshKeygenTerminal = {
        print: (line) => { this.addLine(line); this.notify(); },
        ask: (question, hidden) => hidden
          ? broker.password(question, { trim: false })
          : broker.ask(question, { trim: false }),
      };
      const args = splitCmdArgs(trimmed).slice(1);
      if (terminalProgram[1].toLowerCase() === 'ssh-add') await this.device.runSshAddInteractive(args, terminal);
      else await this.device.runSshKeygenInteractive(args, terminal);
      this.notify();
      return;
    }

    if (/^sftp(\.exe)?(\s|$)/i.test(trimmed) && !/[|&<>^%]/.test(trimmed) && this.device instanceof WindowsPC) {
      if (await this.tryEnterSftpInteractive(trimmed, this.device)) {
        this.notify();
        return;
      }
    }

    // SSH interactive push: when the user types `ssh [user@]host` (no
    // remote command after the host), spawn an interactive remote
    // sub-shell against the resolved peer instead of falling through to
    // the device-level `cmdSsh` (which only prints the banner and the
    // closed line). Exec mode (`ssh user@host whoami`) falls through.
    if (WINDOWS_SSH_COMMAND_WORD.test(trimmed)) {
      if (await this.tryEnterSshInteractive(trimmed)) {
        this.notify();
        return;
      }
    }

    // `telnet host [port]` opens a real session on the remote VTY, the
    // same way `ssh` does — the device-level `cmdTelnet` only ever
    // printed a banner (docs/PRD-VTY-Transport.md §2.1 item 6).
    if (lower === 'telnet' || lower.startsWith('telnet ')) {
      await this.enterTelnet(trimmed.split(/\s+/).slice(1));
      return;
    }

    if (lower === 'runas' || lower.startsWith('runas ')) {
      if (await this.tryStartRunasInteractive(trimmed)) {
        this.notify();
        return;
      }
    }

    if (this.device instanceof WindowsPC && asksNetUserPassword(trimmed)
      && !await readNetUserPassword(this.device, (prompt, secret) => this.askThroughSsh(prompt, secret))) {
      this.notify();
      return;
    }

    if (lower === 'nslookup') {
      await this.enterNslookup();
      return;
    }

    const oracle = oracleWantedBy(trimmed);
    if (oracle !== null) await oracle;
    if (this.tryEnterSqlPlusClient(trimmed)) return;
    if (this.tryEnterOpenConnect(trimmed)) return;

    // Execute on device (root cmd)
    try {
      const result = await this.inForeground(() => this.executeOnDevice(trimmed));
      if (result !== undefined && result !== null && result !== '') {
        this.emitWindowsOutput(result);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'DeviceOfflineError') {
        if (!this.isDisconnected) {
          this.addLine('Device is powered off — session disconnected', 'error');
        }
        return;
      }
      if (err instanceof Error && err.name === 'CommandTimeoutError') {
        this.addLine('Command execution timed out', 'error');
      } else {
        this.addLine(`Error: ${err}`, 'error');
      }
    }

    this.notify();
    void this.drainTypedAhead();
  }

  private async tryEnterSftpInteractive(line: string, device: WindowsPC): Promise<boolean> {
    const args = splitCmdArgs(line).slice(1);
    const parsed = parseSftpCommandLine(args);
    if (parsed.kind !== 'parsed') return false;
    const destination = parsed.line.destination;
    if (destination === null || parsed.line.batchFile !== null) return false;
    const user = destination.user ?? device.getUserManager().currentUser;
    let opened: Awaited<ReturnType<WindowsPC['openSftpClientSession']>>;
    try {
      opened = await device.openSftpClientSession(args, '', this.createSshTerminalIO(), this.shell?.cwd);
    } finally {
      this.pendingSshIO = null;
      if (this.inputMode.type === 'password' || this.inputMode.type === 'interactive-text') {
        this.inputMode = { type: 'normal' };
      }
    }
    if (opened.kind === 'ended') {
      for (const text of opened.outcome.output.split('\n')) this.addLine(text, opened.outcome.exitCode === 0 ? 'normal' : 'error');
      return true;
    }
    const session = opened.session;
    for (const text of session.drain().replace(/\n$/, '').split('\n')) if (text !== '') this.addLine(text);
    if (session.finished) {
      session.close();
      return true;
    }
    installDefaultShells();
    const shell = ShellFactory.create('sftp', { device, user: device.getUserManager().currentUser, extras: { sftpSession: session } });
    this.activeSubShell = new ShellSubShellAdapter(shell);
    shell.activate();
    this._inputBuf = '';
    return true;
  }

  // ── SSH interactive intercept ──────────────────────────────────

  private parseInteractiveSsh(line: string): ParsedSshLine | null {
    const parsed = parseSshCommandLine(line, WINDOWS_SSH_COMMAND_WORD);
    if (parsed === null || parsed.host === '') return null;
    return parsed;
  }

  /**
   * `ssh [user@]host` typed at the prompt. The client resolves the name
   * with the machine's own resolver, asks the wire whether anything
   * answers on the port, then lets the SSH layer raise the host-key and
   * password dialogs when — and only when — the server asks for them.
   * Refusals, banners and the greeting all come from the server over the
   * connection; nothing about the remote is read from its object.
   * Returns `true` once the line was handled (a success or a printed
   * failure); `false` when it is not an interactive ssh (exec mode falls
   * through to the device-level command).
   */
  private async tryEnterSshInteractive(line: string): Promise<boolean> {
    const parsed = this.parseInteractiveSsh(line);
    if (!parsed) return false;

    if (!(this.device instanceof WindowsPC)) return false;
    const device = this.device;
    let dialled: DialledSsh;
    try {
      dialled = await device.dialSsh(splitCmdArgs(line.trim()).slice(1), this.createSshTerminalIO());
    } finally {
      this.pendingSshIO = null;
      if (this.inputMode.type === 'password' || this.inputMode.type === 'interactive-text') {
        this.inputMode = { type: 'normal' };
      }
      this.notify();
    }

    const { outcome, endpoint, release } = dialled;
    if (outcome.kind === 'cancelled') {
      this.addLine('^C');
      return true;
    }
    if (outcome.kind === 'rejected' || outcome.kind === 'unreachable') {
      if (outcome.message !== '') this.addLine(outcome.message);
      return true;
    }
    if (outcome.kind !== 'connected' || endpoint === null) return true;

    if (parsed.command !== null) {
      await this.runSshExec(outcome.session, parsed.command, release, parsed.requestTty === 'yes' || parsed.requestTty === 'force');
      if (parsed.requestTty !== undefined && parsed.requestTty !== 'no' && !parsed.quiet) this.addLine(connectionClosedLine(endpoint.host));
      return true;
    }
    if (!('channel' in outcome)) return true;

    const { session, channel } = outcome;
    const { user, host: typedHost, address: host } = endpoint;
    if (!parsed.quiet) {
      this.addLines(greetingLinesOf(channel));
    }
    const opening = (channel as { initialPrompt?: () => string | null }).initialPrompt?.() ?? null;
    const promptHost = (opening !== null ? parseBashPrompt(opening)?.hostname : undefined) ?? typedHost;
    this.activeSubShell = new SshInteractiveSubShell(
      session, channel, user, typedHost, `/home/${user}`,
      release,
      promptHost,
      establishedSessionLiveness(session, this.device, host),
      (footer) => this.onRemoteHangup(footer),
      (outputLine) => this.addLine(outputLine),
    );
    this._inputBuf = '';
    this.notify();
    return true;
  }

  private async askThroughSsh(prompt: string, secret: boolean): Promise<string | null> {
    try {
      return await this.createSshTerminalIO().readInput(prompt, secret);
    } finally {
      this.pendingSshIO = null;
      if (this.inputMode.type === 'password' || this.inputMode.type === 'interactive-text') this.inputMode = { type: 'normal' };
    }
  }

  private async runSshExec(session: SshSession, command: string, release: () => void, onTerminal: boolean): Promise<void> {
    try {
      const channel = session.openExecChannel(command, onTerminal ? remoteTerminalOptions({
        size: this.windowSize ?? undefined, show: (line) => this.addLine(line),
        ask: (prompt, secret) => this.askThroughSsh(prompt, secret),
      }) : undefined);
      if (!isOk(channel)) return;
      const result = await channel.value.execute();
      channel.value.close();
      const shown = execTerminalText(result);
      if (shown !== '') this.addLines(shown.replace(/\n$/, '').split('\n'));
    } finally {
      release();
      this.notify();
    }
  }

  private pendingRunas: { userName: string; command: string; saveCred: boolean } | null = null;

  private onRemoteHangup(footer: string): void {
    if (!this.activeSubShell) return;
    this.addLine(footer);
    this.exitSubShell();
    this.addLine(this.getPrompt());
    this.notify();
  }

  private remoteCredentialsAccepted(
    device: Equipment, user: string, password: string,
  ): boolean {
    return verifyRemoteCredentials(device, {
      user, password,
      host: '',
      port: 22,
      sourceIp: this.firstLocalIp() ?? '0.0.0.0',
      sourceHostname: (this.device as unknown as { getHostname(): string }).getHostname(),
    });
  }

  /**
   * `runas [/netonly] [/savecred] /user:X program` — real runas.exe always
   * prompts for the password (never leaks whether the account exists via
   * that prompt), but this simulator's pre-P11 messages already
   * distinguish "not recognized"/"disabled" before any prompt, and
   * windows-access-cmd.test.ts already asserts those exact messages via
   * the non-interactive `device.executeCommand()` path — so the
   * interactive path here keeps the same ordering for consistency rather
   * than hiding account existence.
   *
   * `/netonly` (PRD P12) never validates or prompts at all — real
   * semantics simplified to "run as the caller" (PRD §2.2). `/savecred`
   * skips the prompt on a subsequent invocation once a password has been
   * saved for that account.
   *
   * Returns false for malformed input (missing /user:, no command) so the
   * caller falls through to the device-level usage message.
   */
  private async tryStartRunasInteractive(line: string): Promise<boolean> {
    const args = line.split(/\s+/).slice(1);
    const parsed = parseRunasArgs(args);
    if (parsed.ok === false) return false;
    const { userName, command, netOnly, saveCred } = parsed.invocation;

    if (netOnly) {
      const dev = this.device as unknown as { runNetOnlyCommand?: (c: string) => Promise<string> };
      const result = await dev.runNetOnlyCommand?.(command) ?? '';
      if (result) this.emitWindowsOutput(result);
      return true;
    }

    const dev = this.device as unknown as RunasUserSource;
    const domainQualified = userName.includes('\\') || userName.includes('@');
    if (!domainQualified) {
      const validation = validateRunasUser(dev, userName);
      if (validation.ok === false) {
        this.addLine(validation.error, 'error');
        return true;
      }
    }

    if (saveCred) {
      const vault = this.device as unknown as {
        getSavedRunasCredential?: (u: string) => string | null;
        runAsUserVerified?: (u: string, c: string) => Promise<string>;
      };
      const saved = vault.getSavedRunasCredential?.(userName) ?? null;
      if (saved !== null) {
        const result = await vault.runAsUserVerified?.(userName, command) ?? '';
        if (result) this.emitWindowsOutput(result);
        return true;
      }
    }

    this.pendingRunas = { userName, command, saveCred };
    const promptText = runasPasswordPrompt(userName);
    this.inputMode = { type: 'password', promptText };
    this.addLine(promptText, 'prompt');
    return true;
  }

  private async enterTelnet(args: string[]): Promise<void> {
    const sub = await launchTelnet(args, {
      device: this.device,
      emit: (text, type) => this.addLine(text, type),
      dialect: WINDOWS_TELNET,
    });
    if (!sub) { this.notify(); return; }

    this.activeSubShell = sub;
    this._inputBuf = '';
    const opening = await sub.begin();
    for (const line of opening.output) this.addLine(line);
    if (opening.exit) { this.exitSubShell(); return; }
    this.notify();
  }

  private async enterNslookup(): Promise<void> {
    const dev = this.device instanceof WindowsPC ? this.device : null;
    const interpreter = dev?.getInteractiveNslookup() ?? null;
    if (!interpreter) {
      this.addLine("*** Can't find UnKnown: No DNS servers available", 'error');
      this.addLine('The DNS Client (Dnscache) service is not running.', 'error');
      this.notify();
      return;
    }
    const shell = new NslookupSubShell(interpreter);
    for (const line of await shell.bannerLines()) this.addLine(line);
    this.activeSubShell = shell;
    this._inputBuf = '';
    this.notify();
  }

  private async submitRunasPassword(password: string): Promise<void> {
    const pending = this.pendingRunas;
    this.pendingRunas = null;
    this.inputMode = { type: 'normal' };
    if (!pending) {
      this.notify();
      return;
    }

    const ok = this.remoteCredentialsAccepted(this.device, pending.userName, password);
    if (!ok) {
      this.addLine(runasIncorrectPasswordMessage(pending.command), 'error');
      this.notify();
      return;
    }

    if (pending.saveCred) {
      const vault = this.device as unknown as { saveRunasCredential?: (u: string, p: string) => void };
      vault.saveRunasCredential?.(pending.userName, password);
    }

    const dev = this.device as unknown as { runAsUserVerified?: (u: string, c: string, p?: string) => Promise<string> };
    const result = await dev.runAsUserVerified?.(pending.userName, pending.command, password) ?? '';
    if (result) this.emitWindowsOutput(result);
    this.notify();
  }

  private pickPrimaryShellKind(eq: Equipment): string {
    return primaryShellKindFor(eq);
  }

  /**
   * `powershell <command>` from cmd — real powershell.exe treats an
   * unswitched trailing argument (or the value of an explicit
   * `-Command`/`-c`) as a one-shot script: it runs in a fresh process,
   * prints the result, and exits without ever showing the interactive
   * banner or leaving cmd's prompt. Mirrors that by driving a throwaway
   * `WindowsPowerShellShell` through a single `processLine()` instead of
   * pushing it onto the sub-shell stack.
   */
  private async runPowerShellOneShot(argsText: string): Promise<void> {
    let command = argsText.trim();
    const commandFlag = /^-(?:command|c)\b\s*(.*)$/is.exec(command);
    if (commandFlag) command = commandFlag[1].trim();
    if ((command.startsWith('"') && command.endsWith('"'))
      || (command.startsWith("'") && command.endsWith("'"))) {
      command = command.slice(1, -1);
    }
    if (!command) {
      this.enterPowerShell();
      return;
    }

    // Real powershell.exe doesn't buffer a child process's stdout until
    // the whole one-shot invocation finishes — ping.exe's replies still
    // stream to the console as they arrive, exactly like `powershell ping
    // -t` interactively or plain `ping` at cmd. Route native streaming
    // commands through the SAME interceptors used by both other entry
    // points instead of letting them fall into the generic
    // `shell.processLine()` below, which awaits to completion and prints
    // everything at once.
    if (this.tryStartWinPingStream(command)) return;
    if (this.tryStartWinTracertStream(command)) return;
    if (this.tryStartWinPathpingStream(command)) return;
    if (this.tryStartWinNetstatStream(command)) return;

    installDefaultShells();
    const shell = ShellFactory.create('powershell', {
      device: this.device,
      user: 'User',
      cwd: this.shell?.cwd,
      extras: { forkFrom: this.shell },
    });
    shell.setInputHost?.(this.getInputHost());
    shell.activate();
    const result = await shell.processLine(command);
    if (result.styledOutput && result.styledOutput.length > 0) {
      for (const styled of result.styledOutput) this.addStyledLine(styled.segments, styled.lineType);
    } else if (result.output.length > 0) {
      this.emitWindowsOutput(result.output.join('\n'));
    }
    shell.deactivate();
    shell.dispose();
    if (result.childShell !== undefined) this.pushChildShell(result.childShell);
    this.notify();
  }

  // ── Sub-shell management ───────────────────────────────────────

  private tryEnterSqlPlusClient(line: string): boolean {
    const launch = /^(?:&\s*)?sqlplus(?:\.exe)?(?:\s+(.*))?$/i.exec(line.trim());
    if (launch === null || /[|&<>^%]/.test(launch[1] ?? '') || !(this.device instanceof WindowsPC)) return false;
    if (!this.device.oracleClientProgramPresent('sqlplus')) return false;
    const args = splitCmdArgs(launch[1] ?? '');
    if (args.some((arg) => /^-s(ilent)?$/i.test(arg))) return false;
    if (args.some((arg) => /^-v(ersion)?$/i.test(arg))) {
      for (const text of ['', SQLPLUS_RELEASE_LINE, SQLPLUS_VERSION_LINE, '']) this.addLine(text);
      this.notify();
      return true;
    }
    installDefaultShells();
    const shell = ShellFactory.create('sqlplus', {
      device: this.device,
      user: this.device.getUserManager().currentUser,
      launchLine: `sqlplus ${args.join(' ')}`.trim(),
    }) as SqlPlusShell;
    if (!shell.isReady) return false;
    for (const text of shell.getActivationBanner()) this.addLine(text);
    if (shell.exitedAtLaunch === true) {
      shell.dispose();
      this.notify();
      return true;
    }
    if (this.activeSubShell) this.subShellStack.push(this.activeSubShell);
    this.activeSubShell = new ShellSubShellAdapter(shell);
    this.subShellHistory = [];
    this.subShellHistoryIndex = -1;
    shell.activate();
    const initial = shell.initialPendingInput;
    if (initial !== null) this.subShellPendingInput = initial;
    this.notify();
    return true;
  }

  private enterPowerShell(): void {
    // Build a real `WindowsPowerShellShell` through the new shell layer
    // and wrap it in the adapter so it plugs into the existing sub-shell
    // stack mechanics (history, completion, special keys). The per-
    // terminal `WindowsShellSession` travels via `extras` so cwd / env
    // isolation between sibling terminals is preserved.
    installDefaultShells();
    const shell = ShellFactory.create('powershell', {
      device: this.device,
      user: 'User',
      cwd: this.shell?.cwd,
      extras: { forkFrom: this.shell },
    });
    shell.setInputHost?.(this.getInputHost());
    const adapter = new ShellSubShellAdapter(shell);

    if (this.activeSubShell) this.subShellStack.push(this.activeSubShell);
    this.activeSubShell = adapter;
    this.subShellHistory = [];
    this.subShellHistoryIndex = -1;

    for (const line of shell.getActivationBanner()) {
      this.addLine(line, 'ps-header');
    }
    shell.activate();
    this._onShellModeChange?.('powershell');
    this.notify();
  }

  private async runInActiveSubShell(line: string): Promise<void> {
    const result = await this.activeSubShell?.processLine(line);
    if (!result) return;
    if (result.styledOutput && result.styledOutput.length > 0) {
      for (const styled of result.styledOutput) this.addStyledLine(styled.segments, styled.lineType);
    } else if (result.output.length > 0) {
      this.emitWindowsOutput(result.output.join('\n'));
    }
    if (result.exit) this.exitSubShell();
    this.notify();
  }

  private enterNestedCmd(): void {
    // Same migration shape as enterPowerShell — the cmd sub-shell comes
    // through the factory now, so the rest of the system never imports
    // the concrete `CmdSubShell` class.
    installDefaultShells();
    const shell = ShellFactory.create('cmd', {
      device: this.device,
      user: 'User',
      cwd: this.shell?.cwd,
      extras: { forkFrom: this.shell },
    });
    shell.setInputHost?.(this.getInputHost());
    const adapter = new ShellSubShellAdapter(shell);

    if (this.activeSubShell) this.subShellStack.push(this.activeSubShell);
    this.activeSubShell = adapter;
    this.subShellHistory = [];
    this.subShellHistoryIndex = -1;

    for (const line of shell.getActivationBanner()) this.addLine(line);
    shell.activate();
    this._onShellModeChange?.('cmd');
    this.notify();
  }

  /**
   * Forward an out-of-band value (password / text) collected by the host
   * to the active sub-shell's `handleInput`. Mirrors the apply logic of
   * `processLine` so a successful auth pushes the child cleanly.
   */
  private async feedSubShellInput(value: string): Promise<void> {
    if (!this.activeSubShell || typeof this.activeSubShell.handleInput !== 'function') {
      this.notify();
      return;
    }
    const result = await this.activeSubShell.handleInput(value);
    if (result.clearScreen) { this.clear(); this.bannerCleared = true; }
    if (result.styledOutput && result.styledOutput.length > 0) {
      for (const styled of result.styledOutput) this.addStyledLine(styled.segments, styled.lineType);
    } else if (result.output.length > 0) {
      this.emitWindowsOutput(result.output.join('\n'));
    }
    if (result.exit) { this.exitSubShell(); return; }
    if (result.childShell) { this.pushChildShell(result.childShell); return; }
    if (result.pendingInput) {
      this.subShellPendingInput = result.pendingInput;
      if (result.pendingInput.kind === 'password') {
        this.inputMode = { type: 'password', promptText: result.pendingInput.promptText };
        this._passwordBuf = '';
      } else {
        this.inputMode = { type: 'interactive-text', promptText: result.pendingInput.promptText };
        this._inputBuf = '';
      }
    }
    this.notify();
  }

  private pushChildShell(child: IShell): void {
    child.setInputHost?.(this.getInputHost());
    const adapter = new ShellSubShellAdapter(child);
    if (this.activeSubShell) this.subShellStack.push(this.activeSubShell);
    this.activeSubShell = adapter;
    this.subShellHistory = [];
    this.subShellHistoryIndex = -1;
    for (const line of child.getActivationBanner()) this.addLine(line);
    child.activate();
    if (child.kind === 'powershell') this._onShellModeChange?.('powershell');
    else if (child.kind === 'cmd') this._onShellModeChange?.('cmd');
    this.notify();
  }

  private exitSubShell(): void {
    if (this.activeSubShell) {
      this.activeSubShell.dispose();
    }

    // Pop the parent sub-shell from the stack
    if (this.subShellStack.length > 0) {
      this.activeSubShell = this.subShellStack.pop()!;
    } else {
      this.activeSubShell = null;
    }

    this.subShellHistory = [];
    this.subShellHistoryIndex = -1;
    this.subShellSavedInput = '';

    this._onShellModeChange?.(this.shellMode);
    this.notify();
  }

  private tryEnterOpenConnect(line: string): boolean {
    const opened = /openconnect/i.test(line) && this.device instanceof WindowsPC ? this.device.openConnectOnConsole(line) : null;
    if (opened === null) return false;
    if (opened.output !== '') this.emitWindowsOutput(opened.output.replace(/\n$/, ''));
    const { handoff } = opened;
    if (handoff !== undefined) {
      if (this.activeSubShell) this.subShellStack.push(this.activeSubShell);
      this.activeSubShell = new VpnClientSubShell(handoff);
      handoff.onLine((text) => {
        for (const each of text.split('\n')) this.addLine(each);
        this.notify();
      });
      handoff.onQuestion((promptText, hidden) => {
        this.subShellPendingInput = { kind: hidden ? 'password' : 'text', promptText };
        this.inputMode = { type: hidden ? 'password' : 'interactive-text', promptText };
        this.notify();
      });
      handoff.onEnd(() => {
        this.subShellPendingInput = null;
        this.inputMode = { type: 'normal' };
        if (this.activeSubShell instanceof VpnClientSubShell) this.exitSubShell();
      });
      handoff.start();
    }
    this.notify();
    return true;
  }

  private typesIntoPowerShell(): boolean {
    return this.activeSubShell instanceof ShellSubShellAdapter && this.activeSubShell.inner.kind === 'powershell';
  }

  private runSubShellLine(line: string): void {
    if (this.tryEnterOpenConnect(line)) return;
    if (this.typesIntoPowerShell() && this.tryEnterSqlPlusClient(line)) return;
    if (line.trim() === 'runas' || line.trim().toLowerCase().startsWith('runas ')) {
      if (parseRunasArgs(line.split(/\s+/).slice(1)).ok) {
        void this.tryStartRunasInteractive(line).then(() => this.notify());
        return;
      }
    }

    const runLine = (): void => {
      const screenBase = this.lines.length;
      const onProgress = (text: string) => {
        if (text === SCREEN_REPAINT_MARK) this.lines = this.lines.slice(0, screenBase);
        else this.addShellOutputLine(text);
        this.notify();
      };
      const maybePromise = this.holdSubShellForeground(processSubShellLine(this.activeSubShell, line, onProgress));

      const applyResult = (result: SubShellResult & { _enterPowerShell?: boolean; _enterCmd?: boolean; childShell?: IShell }) => {
        if (result.clearScreen) {
          this.clear();
          this.bannerCleared = true;
        }

        // Prefer pre-styled output when the sub-shell provided it — that
        // way the host's vendor renderer never touches lines whose styling
        // was decided remotely (e.g. SSH'd bash's ANSI colors).
        if (result.styledOutput && result.styledOutput.length > 0) {
          for (const styled of result.styledOutput) {
            this.addStyledLine(styled.segments, styled.lineType);
          }
        } else if (result.output.length > 0) {
          this.emitWindowsOutput(result.output.join('\n'));
        }

        if (result.exit) {
          this.exitSubShell();
          return;
        }

        if (result.childShell) {
          this.pushChildShell(result.childShell);
          return;
        }

        if (result._enterPowerShell) {
          this.enterPowerShell();
          return;
        }
        if (result._enterCmd) {
          this.enterNestedCmd();
          return;
        }

        // Sub-shell asked for a pending input value (typically a nested
        // ssh password). Route the host into the matching input mode;
        // when Enter fires, handleSubShellPendingInput consumes the
        // collected value via shell.handleInput.
        if (result.pendingInput) {
          this.subShellPendingInput = result.pendingInput;
          if (result.pendingInput.kind === 'password') {
            this.inputMode = { type: 'password', promptText: result.pendingInput.promptText };
            this._passwordBuf = '';
          } else {
            this.inputMode = { type: 'interactive-text', promptText: result.pendingInput.promptText };
            this._inputBuf = '';
          }
          this.notify();
          return;
        }

        this.notify();
      };

      if (maybePromise instanceof Promise) {
        maybePromise.then(applyResult);
      } else {
        applyResult(maybePromise as SubShellResult & { _enterPowerShell?: boolean; _enterCmd?: boolean });
      }
    };
    if (this.tryOpenRemoteEditor(line, runLine)) return;
    runLine();
  }

  /**
   * Generic sub-shell key handler.
   * Works for PowerShell and nested cmd sub-shells.
   */
  private handleSubShellKey(e: KeyEvent): boolean {
    if (!this.activeSubShell) return false;
    if (this.handlePopupKey(e)) return true;

    if (e.key === 'Enter') {
      const typed = this._inputBuf;
      this._inputBuf = '';
      this.subShellHistoryIndex = -1;
      this.subShellSavedInput = '';
      this.addEchoLine(this.activeSubShell.getPrompt(), typed);

      // Push non-empty lines to sub-shell history
      if (typed.trim()) {
        this.subShellHistory = [...this.subShellHistory.slice(-199), typed];
      }

      const line = this.activeSubShell.collectLine ? this.activeSubShell.collectLine(typed) : typed;
      if (line === null) {
        this.notify();
        return true;
      }

      // Native commands (ping/tracert/pathping/netstat) stream identically
      // whether they're typed at cmd.exe or inside powershell.exe on real
      // Windows — reuse the SAME interceptors the root cmd loop uses
      // instead of a PowerShell-specific reimplementation. PS-only
      // constructs (Test-Connection -Repeat, Get-Content -Wait, …)
      // keep their own checks right below, unaffected.
      if (this.tryStartWinPingStream(line)) {
        this.notify();
        return true;
      }
      if (this.tryStartWinTracertStream(line)) {
        this.notify();
        return true;
      }
      if (this.tryStartWinPathpingStream(line)) {
        this.notify();
        return true;
      }
      if (this.tryStartWinNetstatStream(line)) {
        this.notify();
        return true;
      }
      if (this.tryStartTestConnectionRepeat(line)) {
        this.notify();
        return true;
      }
      if (this.tryStartGetContentWait(line)) {
        this.notify();
        return true;
      }
      if (this.tryStartGetCounter(line)) {
        this.notify();
        return true;
      }
      const oracle = this.typesIntoPowerShell() ? oracleWantedBy(line) : null;
      if (oracle === null) this.runSubShellLine(line);
      else void oracle.then(() => this.runSubShellLine(line));
      return true;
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

    // Escape → clear input
    if (e.key === 'Escape') {
      this._inputBuf = '';
      this.tabSuggestions = null;
      this.notify();
      return true;
    }

    // Ctrl+C → interrupt a running foreground async job first; otherwise
    // cancel the current input buffer (PowerShell prompt semantics).
    if (e.key === 'c' && e.ctrlKey) {
      if (this.activeSubShell.interruptForeground?.()) return true;
      if (this.asyncRuntime.interruptForeground()) return true;
      this._inputBuf = '';
      this.subShellHistoryIndex = -1;
      this.addLine(`${this.activeSubShell.getPrompt()}^C`);
      this.notify();
      return true;
    }

    if (e.key === 'l' && e.ctrlKey) {
      this.clear();
      this.bannerCleared = true;
      return true;
    }

    if (e.key === 'd' && e.ctrlKey) {
      const endsSubShell = !!(this.activeSubShell as { handleKey?: (k: KeyEvent) => boolean })
        .handleKey?.(e);
      if (endsSubShell) this.exitSubShell();
      return true;
    }

    // Tab completion in sub-shell (Shift+Tab cycles backwards, like PS).
    if (e.key === 'Tab') {
      this.onSubShellTab(e.shiftKey);
      return true;
    }

    // Any non-Tab key ends a completion cycle and clears the suggestions.
    this.subShellCompletion.reset();
    if (this.tabSuggestions) {
      this.tabSuggestions = null;
      this.notify();
    }

    // Let the view handle other keys (typing into the interactive-text input)
    return false;
  }

  // ── Tab completion ──────────────────────────────────────────────

  private onSubShellTab(reverse: boolean = false): void {
    const sub = this.activeSubShell;

    // Sub-shells that own their completion logic (PowerShell) get the
    // real PS console experience: Tab inserts the first match, repeated
    // Tab cycles forward, Shift+Tab cycles backward.
    if (hasSubShellCompletion(sub)) {
      driveSubShellTab(
        sub, this.subShellTabHost(), this.subShellCompletion, reverse);
      return;
    }

    // Fall back to device completions for sub-shells without their own.
    const source = new LastWordSource(
      (line) => this.device.getCompletions(line),
      { uniqueSpace: 'first-word' },
    );
    const out = this.rootCompletion.handleTab(this._inputBuf, source, false);
    if (!out.changed && out.suggestions === null) return;
    this._inputBuf = out.input;
    this.tabSuggestions = out.suggestions ? [...out.suggestions] : null;
    this.notify();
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
      caret: () => this.caretWithin(this.subShellLine.peek()),
      applyTab: (input, suggestions, caret) => {
        this.subShellLine.write(input);
        this.placeCaret(caret ?? input.length);
        this.tabSuggestions = suggestions ? [...suggestions] : null;
        this.notify();
      },
    };
  }

  private rootCompletionSource(): LastWordSource {
    // Root cmd tab completion runs in the per-session context so path
    // completion uses *this* terminal's cwd, not the device-wide shared one
    // (terminal_gap.md §6).
    const dev = this.device;
    return new LastWordSource(
      (line) => (this.shell && dev instanceof WindowsPC)
        ? dev.getCompletionsForSession(line, this.shell)
        : this.device.getCompletions(line),
      { uniqueSpace: 'first-word', wordStart: line => scanWords(line, CMD_COMPLETION_WORDS).typingStart },
    );
  }

  protected override handleBrokerKey(e: KeyEvent): boolean {
    if (e.key !== 'Tab') return super.handleBrokerKey(e);
    this.completeAnswer(e.shiftKey);
    return true;
  }

  private completeAnswer(reverse: boolean): void {
    const dev = this.device;
    if (this.currentInputMode.type !== 'interactive-text' || !(dev instanceof WindowsPC)) return;
    const typed = this._inputBuf;
    if (!pathLooksLikeAPath(typed)) return;
    const candidates = completeWindowsPath(dev.getFileSystem(), {
      token: typed,
      cwd: this.shell?.cwd ?? dev.getCwd(),
      home: dev.getEnvVars().get('USERPROFILE') ?? null,
      directoriesOnly: false,
      style: 'literal',
    });
    const out = this.subShellCompletion.select({}).handleTab(
      typed, new FullLineSource(() => candidates, { uniqueSpace: 'never' }), reverse,
    );
    if (!out.changed && out.suggestions === null) return;
    this._inputBuf = out.input;
    this.tabSuggestions = out.suggestions && out.suggestions.length > 1 ? [...out.suggestions] : null;
    this.notify();
  }

  protected onTab(): void {
    const out = this.rootCompletion.handleTab(this.input, this.rootCompletionSource(), false);
    if (!out.changed && out.suggestions === null) return;
    this.input = out.input;
    this.tabSuggestions = out.suggestions ? [...out.suggestions] : null;
    this.notify();
  }

  protected override appendAcceptedGhost(ghost: string): void {
    if (this.activeSubShell) this.subShellLine.write(this.subShellLine.read() + ghost);
    else this.input += ghost;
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
    if (shell === null || shell.getCompletionItems === undefined) return null;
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
    if (this.activeSubShell) return (this.remoteGhost.read(this.subShellLine.read()) ?? subShellGhostRemainder(this.activeSubShell, this.subShellLine.read()));
    if (this.inputMode.type !== 'normal') return null;
    return ghostRemainder(this.input, this.rootCompletionSource());
  }

  // ── Helpers ─────────────────────────────────────────────────────

  private isLocalWinShellOutput(): boolean {
    const sub = this.activeSubShell;
    if (!sub) return true;
    return sub instanceof ShellSubShellAdapter
      && (sub.inner.kind === 'powershell' || sub.inner.kind === 'cmd');
  }

  private emitWindowsOutput(text: string): void {
    const rows = this.isLocalWinShellOutput()
      ? classifyWindowsLines(text)
      : text.split('\n').map(t => ({ text: t, type: 'output' as const }));
    for (const r of rows) this.addLine(r.text, r.type);
  }
}

function stripQuotes(s: string): string {
  if (s.length >= 2 && ((s[0] === '"' && s.endsWith('"')) || (s[0] === "'" && s.endsWith("'")))) {
    return s.slice(1, -1);
  }
  return s;
}

function splitLines(content: string): string[] {
  if (content.length === 0) return [];
  const out = content.split(/\r?\n/);
  if (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out;
}

function sliceTail(content: string, tail: number): string {
  const lines = splitLines(content);
  if (lines.length <= tail) return content;
  return lines.slice(lines.length - tail).join('\n') + (content.endsWith('\n') ? '\n' : '');
}
