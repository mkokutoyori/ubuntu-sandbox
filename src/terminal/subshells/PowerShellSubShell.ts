/**
 * PowerShellSubShell — Interactive PowerShell sub-shell.
 *
 * Wraps the PowerShell interpreter into the ISubShell interface,
 * making PowerShell a proper sub-shell of cmd.exe (just like
 * SQL*Plus is a sub-shell of bash).
 *
 * Supports nesting: from PowerShell you can type "cmd" to get
 * a nested CmdSubShell, and from there "powershell" again, etc.
 */

import { beforeCaret, wordEndAt } from '@/terminal/completion/caret';
import type { CompletionItem } from '@/terminal/completion/sql/types';
import type { Equipment } from '@/network';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import type { ISubShell, SubShellResult } from './ISubShell';
import { PromiseInputBroker as PromiseInputBrokerPS } from '@/shell/input';
import { isRegistryPath } from '@/network/devices/windows/PSRegistryProvider';
import { NativeCommandNeedsAsync, translateNativeAnswer, nativeNotRecognized } from '@/powershell/nativeAsync';
import { PWSH_BANNER } from '@/network/devices/windows/PSConstants';
import { PSInterpreter, PSRuntimeError } from '@/powershell/interpreter/PSInterpreter';
import { PSParserError } from '@/powershell/parser/PSParserError';
import { powershellInputIsIncomplete } from '@/powershell/lexer/PSInputCompleteness';
import { createWindowsPSProviders } from '@/powershell/providers/WindowsPSProviders';
import { WindowsPC } from '@/network/devices/WindowsPC';
import type { WindowsShellSession } from '@/network/devices/windows/shell/WindowsShellSession';
import { credentialFromValue } from '@/powershell/cmdlets/core/RemotingCmdlets';
import { WinRmPowerShellShell } from '@/shell/adapters/WinRmPowerShellShell';
import { MSTSC_COMMAND, launchRemoteDesktop, typedLinePrompt, type CredentialPrompt } from './RemoteDesktopLaunch';
import { openElevatedLaunch } from './ElevatedLaunch';
import { makePSCredential, formatPSCredentialTable } from '@/powershell/credential/PSCredential';
import { qualifiedLocation } from '@/powershell/runtime/PSPathInfo';
import type { ParameterValueKind } from '@/powershell/cmdlets/ICmdlet';
import { scanWords, type WordScan } from '@/terminal/completion/words';
import { completeWindowsPath } from '@/network/devices/windows/PathCompletion';
import { completeProviderPath, type ProviderPathSources } from './PowerShellProviderPaths';

/**
 * Tokens that bypass the interpreter and are handed straight to the
 * device's cmd engine. Only `ping` / `tracert` remain — their handlers
 * (cmdPing / cmdTracert) are async and the PSRuntime tree-walker is
 * sync, so making them real ICmdlets is gated on an async-runtime
 * conversion. `$variables` in their arguments are expanded by the
 * interpreter first, so the bypass is not a second variable scope.
 *
 * Every other native (ipconfig / netsh / arp / route / getmac /
 * systeminfo / ver / nslookup / net) is a real ICmdlet wired to
 * INetworkProvider.runSyncNativeCommand().
 *
 * PS-cmdlet aliases (ls / dir / cd / pwd / cat / type / cp / mv / rm /
 * del / ren / mkdir / rmdir / hostname / whoami) are also first-class
 * ICmdlets in the interpreter's core registry.
 */
export const CONTINUATION_PROMPT = '>> ';

const ACTION_PREFERENCES = ['Continue', 'Ignore', 'Inquire', 'SilentlyContinue', 'Stop', 'Suspend'] as const;
const ACTION_PREFERENCE_PARAMETERS: ReadonlySet<string> = new Set(['erroraction', 'warningaction', 'informationaction']);

const POWERSHELL_WORDS: WordScan = { quotes: ["'", '"'], breakers: '|;&({', separators: ',>', escape: '`' };

export class PowerShellSubShell implements ISubShell {
  readonly kind = 'powershell';
  readonly connection = 'subshell' as const;
  private interp: PSInterpreter;
  private device: Equipment;
  private commandHistory: string[] = [];
  private pendingLines: string[] = [];
  /**
   * Owning terminal's cmd.exe shell session. When set, every command
   * dispatched through this sub-shell runs inside a session swap-window so
   * the interpreter, the legacy executor, and any cmd-command delegation
   * observe THIS terminal's cwd / env / driveCwd — not the device-wide
   * shared fields (terminal_gap.md §7.x).
   */
  private session: WindowsShellSession | null = null;
  private userPromptText: string | null = null;
  private hostPid: number | undefined;

  private constructor(device: Equipment) {
    this.device = device;
    // The interpreter and the legacy executor look at the same per-device
    // state (Phase 4 relocation): registry / event-log / network maps /
    // VPN connections all live on the WindowsPC itself, not on the
    // executor. createWindowsPSProviders picks them up directly from the
    // device. Non-Windows devices keep the default NULL_PROVIDERS.
    this.interp = device instanceof WindowsPC
      ? new PSInterpreter(
          createWindowsPSProviders(device), { edition: device.getWindowsEdition(), registry: device.cmdletOverlay },
        )
      : new PSInterpreter();
  }

  /**
   * Factory: create a PowerShell sub-shell for a Windows device.
   *
   * @param device  The Windows device hosting the sub-shell.
   * @param opts.initialCwd  Optional starting cwd — pass the parent
   *  WindowsShellSession's cwd so PowerShell launched from terminal A
   *  doesn't inherit terminal B's cwd via the device-wide shared field
   *  (terminal_gap.md §7.5). When omitted, falls back to the device cwd
   *  for backwards-compat with callers that do not yet thread a session.
   * @returns The sub-shell and banner lines.
   */
  static create(
    device: Equipment,
    opts?: { initialCwd?: string; session?: WindowsShellSession | null },
  ): { subShell: PowerShellSubShell; banner: string[] } {
    const subShell = new PowerShellSubShell(device);
    subShell.session = opts?.session ?? null;
    // Prefer the caller-provided cwd (per-terminal session); fall back to
    // the device's shared cwd so legacy call sites still work.
    if (opts?.initialCwd && !subShell.session) (device as unknown as { setCwd(p: string): void }).setCwd(opts.initialCwd);
    // Wire env-var resolution so $env:APPDATA etc. return Windows-accurate values
    subShell.interp.envVarHook = (name: string) => subShell.deviceEnvVar(name);
    // Wire Test-Path to filesystem + registry
    subShell.interp.testPathHook = (path: string) => subShell.devicePathExists(path);
    subShell.interp.historyHook = () => subShell.commandHistory;
    if (device instanceof WindowsPC) {
      subShell.hostPid = device.beginPowerShellHost();
      subShell.interp.setVariable('PID', subShell.hostPid);
    }
    return {
      subShell,
      banner: PWSH_BANNER.split('\n'),
    };
  }

  getPrompt(): string {
    if (this.pendingLines.length > 0) return CONTINUATION_PROMPT;
    if (this.userPromptText !== null) return this.userPromptText;
    const location = this.interp.foreignLocation()
      ?? this.session?.cwd ?? (this.device as unknown as { getCwd(): string }).getCwd();
    return `PS ${qualifiedLocation(location)}> `;
  }

  private promptFunctionText(): string {
    const { session, device } = this;
    return session !== null && !session.disposed && device instanceof WindowsPC
      ? device.runInSessionSync(session, () => this.interp.userPrompt())
      : this.interp.userPrompt();
  }

  private deviceEnvVar(name: string): string | null {
    const device = this.device as unknown as { getEnvVars?(): Map<string, string> };
    return device.getEnvVars?.().get(name.toUpperCase()) ?? null;
  }

  private devicePathExists(path: string): boolean {
    const device = this.device as unknown as {
      registry?: { testPath(p: string): boolean };
      getFileSystem?(): { normalizePath(p: string, cwd: string): string; exists(p: string): boolean };
      getCwd(): string;
    };
    if (isRegistryPath(path)) return device.registry?.testPath(path) ?? false;
    const fs = device.getFileSystem?.();
    if (!fs) return false;
    return fs.exists(fs.normalizePath(path, device.getCwd()));
  }

  awaitsMoreInput(): boolean { return this.pendingLines.length > 0; }

  collectLine(line: string): string | null {
    const typed = line.replace(/\r?\n$/, '');
    if (this.pendingLines.length === 0 && !powershellInputIsIncomplete(typed)) return typed;
    this.pendingLines.push(typed);
    const joined = this.pendingLines.join('\n');
    if (powershellInputIsIncomplete(joined)) return null;
    this.pendingLines = [];
    return joined;
  }

  handleKey(e: KeyEvent): boolean {
    // Ctrl+D → ignored in PowerShell (not a Unix shell)
    if (e.key === 'd' && e.ctrlKey) return true;
    // Ctrl+C → cancel current input (handled at session level)
    if (e.key === 'c' && e.ctrlKey) {
      this.pendingLines = [];
      return true;
    }
    // All other keys go to the view's text input
    return false;
  }

  setInputHost(host: import('@/shell/input').InputHost): void {
    this._broker = new PromiseInputBrokerPS(host);
  }
  private _broker: import('@/shell/input').InputBroker | null = null;

  async processLine(line: string): Promise<SubShellResult> {
    const result = await this.runLine(line);
    if (result.exit || this.pendingLines.length > 0) return result;
    this.userPromptText = this.interp.hasUserPrompt() ? this.promptFunctionText() : null;
    return result.prompt === '' ? result : { ...result, prompt: this.getPrompt() };
  }

  private async runLine(line: string): Promise<SubShellResult> {
    const command = this.collectLine(line);
    if (command === null) return { output: [], exit: false, prompt: this.getPrompt() };
    const trimmed = command.trim();
    const afterFinalBacktick = /`\s+$/.test(command) ? command.slice(command.trimEnd().length) : '';

    if (trimmed.toLowerCase() === 'exit') {
      if (this.device instanceof WindowsPC) this.device.endPowerShellHost(true, this.hostPid);
      return { output: [], exit: true, prompt: this.getPrompt() };
    }

    const readHostHit = await this.tryReadHostIntercept(trimmed);
    if (readHostHit) return readHostHit;

    const getCredentialHit = await this.tryGetCredentialIntercept(trimmed);
    if (getCredentialHit) return getCredentialHit;

    const effective = await this.resolveEmbeddedReadHost(trimmed);
    if (effective === null) return { output: [], exit: false, prompt: this.getPrompt() };

    // Track history for Get-History
    if (trimmed) {
      this.commandHistory.push(trimmed);
    }
    // "cmd" / "cmd.exe" → signal to the session that a nested cmd is needed.
    // The banner is intentionally NOT included in `output` here: the
    // session's enterNestedCmd() owns banner rendering via
    // CmdSubShell.create(). Returning it both places duplicated the
    // "Microsoft Windows [Version …]" header (terminal_gap.md §9.3).
    if (trimmed.toLowerCase() === 'cmd' || trimmed.toLowerCase() === 'cmd.exe') {
      return {
        output: [],
        exit: false,
        prompt: this.getPrompt(),
        // The session detects this via a special marker
        _enterCmd: true,
      } as SubShellResult & { _enterCmd: boolean };
    }

    const enterPsMatch = /^(?:enter-pssession|etsn)\b(.*)$/i.exec(trimmed);
    if (enterPsMatch) {
      return this.tryEnterPSSession(enterPsMatch[1]);
    }

    const mstscMatch = MSTSC_COMMAND.exec(trimmed);
    if (mstscMatch && this.device instanceof WindowsPC) {
      return this.openRemoteDesktop(this.device, mstscMatch[1] ?? '');
    }

    // cls / clear-host / clear → clear screen
    const lower = trimmed.toLowerCase();
    if (lower === 'cls' || lower === 'clear-host' || lower === 'clear') {
      return { output: [], exit: false, prompt: this.getPrompt(), clearScreen: true };
    }

    // Dispatch inside the owning terminal's session window when one is
    // attached. Inside the window, `device.getCwd()` and any
    // `device.executeCmdCommand(...)` delegation observe THIS terminal's
    // cwd / env (terminal_gap.md §7.x).
    if (this.device instanceof WindowsPC) this.device.notePowerShellPrompt(this.getPrompt());
    const dispatch = async (): Promise<string | null> => this.dispatchCommand(effective + afterFinalBacktick);

    const shown: string[] = [];
    if (this.device instanceof WindowsPC) this.device.attachElevationPrompt(this.windowsPrompt(this.device, shown));
    const result = (this.session && this.device instanceof WindowsPC)
      ? await this.device.runInSession(this.session, dispatch)
      : await dispatch();
    const elevated = this.device instanceof WindowsPC ? this.device.takeElevatedLaunch() : null;
    const launched = elevated !== null && this.device instanceof WindowsPC ? await openElevatedLaunch(this.device, elevated) : null;

    const output = [
      ...shown,
      ...(result !== null && result !== undefined && result !== '' ? result.split('\n') : []),
      ...(launched?.output ?? []),
    ];

    // Le seul endroit par lequel passe une commande PowerShell exécutée
    // sur cette machine — donc le seul où la journaliser une fois, ni
    // plus ni moins. Les deux stratégies décident ; celle-ci ne fait
    // qu'annoncer.
    if (this.device instanceof WindowsPC) {
      this.device.recordPowerShellExecution(trimmed, output.join('\n'));
    }

    if (launched?.childShell !== undefined) {
      return { output, exit: false, prompt: launched.childShell.getPrompt(), childShell: launched.childShell };
    }

    return {
      output,
      exit: false,
      prompt: this.getPrompt(),
    };
  }

  private async tryEnterPSSession(argsStr: string): Promise<SubShellResult> {
    const compMatch = /-ComputerName\s+(\S+)/i.exec(argsStr);
    const bareMatch = !compMatch ? /^\s*(\S+)/.exec(argsStr) : null;
    const computerName = (compMatch?.[1] ?? bareMatch?.[1] ?? '').replace(/^["']|["']$/g, '');
    const credMatch = /-Credential\s+(\S+)/i.exec(argsStr);

    if (!computerName) {
      return { output: ['Enter-PSSession : Cannot bind argument to parameter \'ComputerName\' because it is an empty string.'], exit: false, prompt: this.getPrompt() };
    }
    if (!(this.device instanceof WindowsPC)) {
      return { output: [`Enter-PSSession : Connecting to remote server ${computerName} failed.`], exit: false, prompt: this.getPrompt() };
    }

    const fail = (message: string) => ({
      output: [`Enter-PSSession : Connecting to remote server ${computerName} failed with the following error message: ${message}`],
      exit: false,
      prompt: this.getPrompt(),
    });

    const credential = credMatch
      ? credentialFromValue(credMatch[1].startsWith('$') ? this.interp.getVariable(credMatch[1].slice(1)) : credMatch[1])
      : undefined;
    const opening = await this.device.openWinRmRunspace(computerName, credential);
    if (opening.ok === false) return fail(opening.error);

    const childShell = new WinRmPowerShellShell({
      device: this.device, user: credential?.username ?? this.device.getUserManager().currentUser, computerName, runspace: opening.runspace,
    });
    return { output: [], exit: false, prompt: childShell.getPrompt(), childShell };
  }

  private windowsPrompt(device: WindowsPC, shown: string[]): CredentialPrompt {
    const broker = this._broker;
    return broker !== null && broker.capabilities().interactive
      ? (prompt, secret) => (secret ? broker.password(prompt) : broker.ask(prompt))
      : typedLinePrompt(device, shown);
  }

  private async openRemoteDesktop(device: WindowsPC, argsStr: string): Promise<SubShellResult> {
    const shown: string[] = [];
    const launched = await launchRemoteDesktop(device, argsStr, this.windowsPrompt(device, shown));
    const childShell = launched.childShell;
    return {
      output: [...shown, ...launched.output], exit: false,
      prompt: childShell === undefined ? this.getPrompt() : childShell.getPrompt(),
      ...(childShell === undefined ? {} : { childShell }),
    };
  }

  private async dispatchCommand(line: string): Promise<string | null> {
    const device = this.device as unknown as {
      runProgram(commandLine: string, stdin?: string): Promise<{ output: string; exitCode: number }>;
    };
    try {
      this.interp.beginInteractive(line);
    } catch (e) {
      return this.formatInterpreterError(e, line);
    }
    for (;;) {
      try {
        return this.interp.resumeInteractive();
      } catch (e) {
        if (await this.interp.settleAwaited(e)) continue;
        if (!(e instanceof NativeCommandNeedsAsync)) return this.formatInterpreterError(e, line);
        const answer = await device.runProgram(e.commandLine, e.stdin ?? undefined);
        this.interp.provideNativeResult({
          output: translateNativeAnswer(this.interp.typedCommandName(e.command), answer.output),
          exitCode: answer.exitCode,
          notRecognized: nativeNotRecognized(e.command, answer.output),
        });
      }
    }
  }

  private formatInterpreterError(e: unknown, source: string): string {
    if (e instanceof PSParserError) return e.renderConcise(source);
    if (e instanceof PSRuntimeError) return this.interp.describeFailure(e);
    if (e instanceof Error) return e.message;
    return String(e);
  }

  getCompletions(line: string): string[] {
    const { done, typing } = scanWords(this.statementContext(line), POWERSHELL_WORDS);
    const commandWord = done[0] ?? '';
    const previous = done[done.length - 1] ?? '';

    if (typing.startsWith('$')) return this.completeVariable(typing);
    if (done.length === 0) return this.completeCommandPosition(typing);
    if (typing.startsWith('-')) return this.completeParameter(commandWord, typing);

    if (previous.startsWith('-')) {
      const preference = ACTION_PREFERENCE_PARAMETERS.has(previous.slice(1).toLowerCase());
      if (preference) return this.completeFromList(ACTION_PREFERENCES, typing);
      const kind = this.interp.getParameterValueKind(commandWord, previous);
      if (kind === 'path') return this.completePath(typing, false);
      if (kind === 'directory') return this.completePath(typing, true);
      if (kind !== null) return this.completeParameterValue(kind, typing);
    }
    const positional = done.length === 1 ? this.interp.getPositionalValueKind(commandWord) : null;
    return this.completePath(typing, positional === 'directory');
  }

  getCompletionItems(line: string, cursor: number = line.length): readonly CompletionItem[] {
    return this.getCompletions(beforeCaret(line, cursor)).map((text) => ({ text, kind: 'keyword' as const }));
  }

  completionEnd(line: string, cursor: number = line.length): number {
    return wordEndAt(line, cursor);
  }

  completionStart(line: string, cursor: number = line.length): number {
    return this.completionStartOf(beforeCaret(line, cursor));
  }

  private completionStartOf(line: string): number {
    const context = this.statementContext(line);
    return Math.max(0, scanWords(context, POWERSHELL_WORDS).typingStart - (context.length - line.length));
  }

  private statementContext(line: string): string {
    return [...this.pendingLines, line].join('\n');
  }

  private completeCommandPosition(typing: string): string[] {
    if (/[\\/]/.test(typing) || typing.startsWith('.')) return this.completePath(typing, false);
    const prefix = typing.toLowerCase();
    return this.interp.listCommandNames()
      .filter(name => name.toLowerCase().startsWith(prefix))
      .sort((left, right) => left.toLowerCase().localeCompare(right.toLowerCase()));
  }

  private completeParameterValue(kind: ParameterValueKind, token: string): string[] {
    return this.completeFromList(this.interp.getParameterValues(kind), token);
  }

  private completeFromList(values: readonly string[], token: string): string[] {
    const quote = token.startsWith('"') || token.startsWith("'") ? token[0] : '';
    const stem = (quote ? token.slice(1) : token).toLowerCase();
    return values
      .filter(v => v.toLowerCase().startsWith(stem))
      .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
      .map(v => (/\s/.test(v) ? `"${v}"` : v));
  }

  private completeVariable(token: string): string[] {
    // Keep an optional scope prefix ($env:, $script:, $global:).
    const m = /^\$((?:env|script|global|local|using|private):)?(.*)$/i.exec(token);
    if (!m) return [];
    const scope = m[1] ?? '';
    const stem = (m[2] ?? '').toLowerCase();
    const AUTO = [
      '$_', '$args', '$error', '$false', '$true', '$null', '$input',
      '$home', '$host', '$pid', '$pwd', '$profile', '$psitem',
      '$pscommandpath', '$psscriptroot', '$psversiontable', '$lastexitcode',
      '$matches', '$foreach', '$switch', '$this', '$ofs',
    ];
    if (scope) {
      const names = scope.toLowerCase() === 'env:'
        ? this.envNames()
        : this.interp.listVariableNames();
      return names
        .filter(n => n.toLowerCase().startsWith(stem))
        .map(n => `$${scope}${n}`)
        .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    }
    const live = this.interp.listVariableNames().map(n => `$${n}`);
    const pool = [...new Set([...AUTO, ...live])];
    return pool
      .filter(v => v.toLowerCase().startsWith(`$${stem}`))
      .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  }

  private envNames(): string[] {
    if (!(this.device instanceof WindowsPC)) return [];
    try {
      return [...this.device.getEnvVars().keys()];
    } catch { return []; }
  }

  private completeParameter(commandWord: string, token: string): string[] {
    const stem = token.slice(1).toLowerCase(); // drop leading '-'
    const COMMON = [
      'Verbose', 'Debug', 'ErrorAction', 'WarningAction', 'InformationAction',
      'ErrorVariable', 'WarningVariable', 'InformationVariable', 'OutVariable',
      'OutBuffer', 'PipelineVariable', 'WhatIf', 'Confirm',
    ];
    const declared = commandWord
      ? this.interp.getCommandParameters(commandWord)
      : [];
    const pool = [...new Set([...declared, ...COMMON])];
    return pool
      .filter(p => p.toLowerCase().startsWith(stem))
      .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
      .map(p => `-${p}`);
  }

  private completePath(token: string, directoriesOnly: boolean): string[] {
    const provider = completeProviderPath(this.providerPathSources(), token);
    if (provider !== null) return provider;
    if (!(this.device instanceof WindowsPC)) return [];
    return completeWindowsPath(this.device.getFileSystem(), {
      token,
      cwd: this.session?.cwd ?? this.device.getCwd(),
      home: this.device.getEnvVars().get('USERPROFILE') ?? null,
      directoriesOnly,
      style: 'powershell',
    });
  }

  private providerPathSources(): ProviderPathSources {
    const device = this.device;
    return {
      registrySubkeys: path => (device instanceof WindowsPC ? device.registry.listSubkeyNames(path) : []),
      environmentNames: () => this.envNames(),
    };
  }

  dispose(): void {
    if (this.device instanceof WindowsPC) this.device.endPowerShellHost(false, this.hostPid);
  }

  private async resolveEmbeddedReadHost(line: string): Promise<string | null> {
    if (!this._broker || !this._broker.capabilities().interactive) return line;
    if (!/\(\s*Read-Host\b/i.test(line)) return line;
    let out = '';
    let i = 0;
    while (i < line.length) {
      if (line[i] === '(' && /^\(\s*Read-Host\b/i.test(line.slice(i))) {
        const close = matchingParen(line, i);
        if (close !== -1) {
          const parsed = parseReadHost(line.slice(i + 1, close).trim());
          const prompt = readHostPromptText(parsed?.prompt ?? null);
          const entered = parsed?.secure
            ? await this._broker.password(prompt)
            : await this._broker.ask(prompt);
          if (entered === null) return null;
          out += embeddedReadHostSubstitution(entered, parsed?.secure ?? false);
          i = close + 1;
          continue;
        }
      }
      out += line[i];
      i++;
    }
    return out;
  }

  private async tryReadHostIntercept(line: string): Promise<SubShellResult | null> {
    if (!this._broker) return null;
    if (!this._broker.capabilities().interactive) return null;
    const parsed = parseReadHost(line);
    if (!parsed) return null;
    const prompt = readHostPromptText(parsed.prompt);
    const value = parsed.secure
      ? await this._broker.password(prompt)
      : await this._broker.ask(prompt);
    if (parsed.bindTo) {
      this.interp.setVariable(parsed.bindTo, value ?? '');
      return { output: [], exit: false, prompt: this.getPrompt() };
    }
    return {
      output: value === null ? [] : [value],
      exit: false,
      prompt: this.getPrompt(),
    };
  }

  /**
   * `Get-Credential` (PRD-Nslookup-Dig-Rndc-Runas.md §2.1.7/P13) — same
   * subshell-level string interception as `Read-Host` above (the tree-walking
   * interpreter has no async/interactive-broker access, so neither cmdlet
   * has a normal `ICmdlet` — both are handled here, before the interpreter
   * ever sees the line). Prompts for a user name (unless `-UserName`/a bare
   * positional was given) then a masked password, and binds a real
   * `PSCredentialValue` — not a plain string — to the target variable.
   */
  private async tryGetCredentialIntercept(line: string): Promise<SubShellResult | null> {
    if (!this._broker) return null;
    if (!this._broker.capabilities().interactive) return null;
    const parsed = parseGetCredential(line);
    if (!parsed) return null;

    let userName = parsed.userName;
    if (!userName) {
      const namePrompt = parsed.message ? `${parsed.message}\nUser name:` : 'User name:';
      const entered = await this._broker.ask(namePrompt);
      if (entered === null) return { output: [], exit: false, prompt: this.getPrompt() };
      userName = entered;
    }

    const password = await this._broker.password(`Password for user ${userName}:`);
    if (password === null) return { output: [], exit: false, prompt: this.getPrompt() };

    const cred = makePSCredential(userName, password);
    if (parsed.bindTo) {
      this.interp.setVariable(parsed.bindTo, cred);
      return { output: [], exit: false, prompt: this.getPrompt() };
    }
    return { output: formatPSCredentialTable(cred), exit: false, prompt: this.getPrompt() };
  }
}

interface ParsedReadHost {
  bindTo: string | null;
  prompt: string | null;
  secure: boolean;
}

function readHostPromptText(prompt: string | null): string {
  return prompt === null || prompt === '' ? '' : `${prompt}: `;
}

function matchingParen(line: string, open: number): number {
  let depth = 0;
  let quote: '"' | "'" | null = null;
  for (let i = open; i < line.length; i++) {
    const c = line[i];
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

function embeddedReadHostSubstitution(entered: string, secure: boolean): string {
  const escaped = entered.replace(/'/g, "''");
  return secure
    ? `(ConvertTo-SecureString '${escaped}' -AsPlainText -Force)`
    : `'${escaped}'`;
}

function parseReadHost(line: string): ParsedReadHost | null {
  const m = line.match(/^\s*(?:\$([A-Za-z_][A-Za-z_0-9]*)\s*=\s*)?Read-Host\b(.*)$/i);
  if (!m) return null;
  const tail = m[2].trim();
  let secure = false;
  let prompt: string | null = null;
  const tokens = tokenizePS(tail);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (/^-AsSecureString$/i.test(t)) { secure = true; continue; }
    if (/^-MaskInput$/i.test(t))      { secure = true; continue; }
    if (/^-Prompt$/i.test(t) && i + 1 < tokens.length) { prompt = tokens[++i]; continue; }
    if (prompt === null && !t.startsWith('-')) { prompt = t; continue; }
  }
  return { bindTo: m[1] ?? null, prompt, secure };
}

interface ParsedGetCredential {
  bindTo: string | null;
  userName: string | null;
  message: string | null;
}

function parseGetCredential(line: string): ParsedGetCredential | null {
  const m = line.match(/^\s*(?:\$([A-Za-z_][A-Za-z_0-9]*)\s*=\s*)?Get-Credential\b(.*)$/i);
  if (!m) return null;
  const tail = m[2].trim();
  let userName: string | null = null;
  let message: string | null = null;
  const tokens = tokenizePS(tail);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (/^-UserName$/i.test(t) && i + 1 < tokens.length) { userName = tokens[++i]; continue; }
    if (/^-Message$/i.test(t) && i + 1 < tokens.length) { message = tokens[++i]; continue; }
    if (i === 0 && !t.startsWith('-')) { userName = t; continue; }
  }
  return { bindTo: m[1] ?? null, userName, message };
}

function tokenizePS(line: string): string[] {
  const out: string[] = [];
  let buf = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) { quote = null; continue; }
      buf += c; continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === ' ' || c === '\t') { if (buf) { out.push(buf); buf = ''; } continue; }
    buf += c;
  }
  if (buf) out.push(buf);
  return out;
}
