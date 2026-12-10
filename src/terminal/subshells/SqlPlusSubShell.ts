/**
 * SqlPlusSubShell — Interactive SQL*Plus sub-shell.
 *
 * Wraps the existing SQLPlusSession into the ISubShell interface,
 * decoupling Oracle database concerns from LinuxTerminalSession.
 */

import type { Equipment, HostCapableDevice } from '@/network';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import type { ISubShell, SubShellResult } from './ISubShell';
import type { SQLPlusSession, SQLPlusResult } from '@/database/oracle/commands/SQLPlusSession';
import { yieldToEventLoop } from '@/events/CooperativeYield';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import { createSQLPlusSession, initOracleFilesystem, isSilentSqlPlus, parseSqlPlusInvocation, type SqlPlusSessionOptions } from '@/terminal/commands/database';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import type { CompletionItem } from '@/terminal/completion/sql/types';
import { beforeCaret, wordEndAt } from '@/terminal/completion/caret';
import { SqlPlusLoginDialog } from './sqlplus/SqlPlusLoginDialog';
import { SqlPlusCompleter } from './sqlplus/SqlPlusCompleter';
import { sqlPlusCompletionSources, sqlPlusMetadata } from './sqlplus/SqlPlusSources';
import { syncShellHostOf, wireSqlPlusSession, type SyncShellHost } from '@/terminal/commands/sqlPlusWiring';

/**
 * Snapshot the launching shell's OS identity — like a real sqlplus
 * process inherits the uid/groups of the shell that exec'd it. The dba
 * group membership read here is what gates `/ AS SYSDBA` (bequeath
 * authentication); OSUSER/MACHINE/TERMINAL feed V$SESSION and the audit
 * trail. Returns undefined on devices without a POSIX identity surface,
 * letting the engine fall back to its default context.
 */
function captureOsContext(device: Equipment, host: SyncShellHost | null, launchingUser?: string): OsSecurityContext | undefined {
  const capable = device as HostCapableDevice;
  const osUser = launchingUser
    ?? capable.getCurrentUser?.()
    ?? host?.executeShellCommandSync('whoami').trim();
  if (!osUser) return undefined;

  const groups = (host?.executeShellCommandSync(`id -Gn ${osUser}`) ?? '')
    .trim().split(/\s+/).filter(Boolean);
  const hostname = (host?.executeShellCommandSync('hostname') ?? '').trim() || 'localhost';
  return {
    osUser,
    osGroup: groups[0] ?? osUser,
    isDbaGroup: groups.includes('dba'),
    hostname,
    terminal: 'pts/0',
    program: `sqlplus@${hostname}`,
  };
}

const SQL_SLICE_MS = 12;
const SQLPLUS_LOGON_EXHAUSTED = 1;

export class SqlPlusSubShell implements ISubShell {
  readonly kind = 'sqlplus';
  readonly connection = 'subshell' as const;
  private session: SQLPlusSession;
  private prompt: string;
  private readonly completer: SqlPlusCompleter;
  private dialog: SqlPlusLoginDialog | null = null;
  private deferredScript: string | null = null;
  private clientLink: { readonly deviceId: string; readonly osCtx: OsSecurityContext; readonly bind: (session: SQLPlusSession) => void; readonly options: SqlPlusSessionOptions } | null = null;

  private constructor(session: SQLPlusSession, prompt: string, paths: (prefix: string) => readonly string[]) {
    this.session = session;
    this.prompt = prompt;
    this.completer = new SqlPlusCompleter(sqlPlusCompletionSources(() => this.session, paths), sqlPlusMetadata(() => this.session), () => this.session.pendingStatement());
  }

  get pendingLoginInput(): { readonly kind: 'password'; readonly promptText: string } | null {
    if (this.dialog?.askingPassword() === true) return { kind: 'password', promptText: this.dialog.prompt() };
    return this.dialog === null ? this.session.pendingPasswordPrompt() : null;
  }

  static createClient(
    device: Equipment,
    args: string[],
    paths: (prefix: string) => readonly string[],
    bind: (session: SQLPlusSession) => void,
    osCtx: OsSecurityContext,
  ): { subShell: SqlPlusSubShell; banner: string[]; loginOutput: string[]; startupOutput: string[]; exited: boolean; exitCode?: number } {
    const deviceId = device.getId();
    const noLogon = args.some((arg) => arg.toLowerCase() === '/nolog');
    const { connArgs, startScript } = parseSqlPlusInvocation(args.filter((arg) => arg.toLowerCase() !== '/nolog'));
    const logon = noLogon ? null : connArgs;
    const credentialsOf = (arg: string): string => (arg.includes('@') ? arg.slice(0, arg.indexOf('@')) : arg);
    const askPassword = logon !== null && logon[0] !== '/' && !credentialsOf(logon[0]).includes('/');
    const keepFailure = args.some((arg) => /^-l(ogon)?$/i.test(arg));
    const first = askPassword || logon === null ? [] : logon;
    const options = { clientOnly: true, silent: isSilentSqlPlus(args) };
    const { session, banner, loginOutput } = createSQLPlusSession(deviceId, first, osCtx, options);
    bind(session);
    const subShell = new SqlPlusSubShell(session, session.getPrompt(), paths);
    subShell.clientLink = { deviceId, osCtx, bind, options };
    const failed = loginOutput.some((line) => /^ERROR|ORA-\d/.test(line));
    if (session.passwordChangeOffered) {
      subShell.prompt = session.getPrompt();
      return { subShell, banner, loginOutput: [...loginOutput, ...session.passwordChangeHeader()], startupOutput: [], exited: false };
    }
    if (!noLogon && (askPassword || logon === null)) {
      const at = askPassword ? logon![0].indexOf('@') : -1;
      subShell.dialog = new SqlPlusLoginDialog(askPassword
        ? { user: at < 0 ? logon![0] : logon![0].slice(0, at), identifier: at < 0 ? null : logon![0].slice(at + 1), asSysdba: false }
        : null);
      subShell.prompt = subShell.dialog.prompt();
    } else if (failed && keepFailure) {
      return { subShell, banner, loginOutput, startupOutput: [], exited: true };
    } else if (failed) {
      subShell.dialog = new SqlPlusLoginDialog(null);
      subShell.dialog.failed();
      subShell.prompt = subShell.dialog.prompt();
    }
    const startup = startScript !== null && !failed && subShell.dialog === null ? subShell.processLine(`@${startScript}`) : null;
    return { subShell, banner, loginOutput: askPassword || logon === null ? [] : loginOutput, startupOutput: startup?.output ?? [], exited: startup?.exit === true, ...(startup?.exitCode !== undefined ? { exitCode: startup.exitCode } : {}) };
  }

  private continueLogin(line: string): SubShellResult {
    const dialog = this.dialog!;
    const reply = dialog.accept(line);
    if (reply.kind === 'ask-password') {
      this.prompt = dialog.prompt();
      return { output: [], exit: false, prompt: this.prompt, pendingInput: { kind: 'password', promptText: reply.promptText } };
    }
    const link = this.clientLink!;
    const attempt = createSQLPlusSession(link.deviceId, reply.args, link.osCtx, link.options);
    if (attempt.session.passwordChangeOffered) {
      link.bind(attempt.session);
      this.session = attempt.session;
      this.dialog = null;
      this.prompt = attempt.session.getPrompt();
      return { output: [...attempt.loginOutput, ...attempt.session.passwordChangeHeader()], exit: false, prompt: this.prompt, pendingInput: attempt.session.pendingPasswordPrompt()! };
    }
    if (!attempt.loginOutput.some((entry) => /^ERROR|ORA-\d/.test(entry))) {
      if (link.options.clientOnly === true) attempt.session.setClientOnly(true);
      link.bind(attempt.session);
      this.session = attempt.session;
      this.dialog = null;
      this.prompt = attempt.session.getPrompt();
      const script = this.deferredScript;
      this.deferredScript = null;
      const ran = script === null ? null : this.processLine(`@${script}`);
      return { output: [...attempt.loginOutput, ...(ran?.output ?? [])], exit: ran?.exit === true, prompt: this.prompt };
    }
    const exhausted = dialog.failed();
    this.prompt = dialog.prompt();
    return {
      output: [...attempt.loginOutput, ...(exhausted ? [ORACLE_ERRORS.SP2_0157] : [])],
      exit: exhausted,
      ...(exhausted ? { exitCode: SQLPLUS_LOGON_EXHAUSTED } : {}),
      prompt: this.prompt,
    };
  }

  /**
   * Factory: create a SQL*Plus sub-shell for a device.
   * Initialises the Oracle filesystem and creates the session.
   *
   * @returns The sub-shell, banner lines, and login output.
   * @throws If the session cannot be created (bad credentials, etc.).
   */
  static create(
    device: Equipment,
    args: string[],
    launchingUser?: string,
  ): { subShell: SqlPlusSubShell; banner: string[]; loginOutput: string[]; startupOutput: string[]; exited: boolean; exitCode?: number } {
    initOracleFilesystem(device);
    const deviceId = device.getId();
    const host = syncShellHostOf(device);
    const osCtx = captureOsContext(device, host, launchingUser);
    const { startScript, connArgs } = parseSqlPlusInvocation(args.filter((arg) => arg.toLowerCase() !== '/nolog'));
    const credentialsOf = (arg: string): string => (arg.includes('@') ? arg.slice(0, arg.indexOf('@')) : arg);
    const noLogon = args.some((arg) => arg.toLowerCase() === '/nolog');
    const askPassword = !noLogon && connArgs !== null && connArgs[0] !== '/' && !credentialsOf(connArgs[0]).includes('/');
    const askUserName = !noLogon && connArgs === null;
    const bind = (bound: SQLPlusSession): void => wireSqlPlusSession(device, bound, launchingUser);
    const options = { silent: isSilentSqlPlus(args) };
    const { session, banner, loginOutput } = createSQLPlusSession(deviceId, askPassword || askUserName ? [] : args, osCtx, options);
    bind(session);

    const subShell = new SqlPlusSubShell(session, session.getPrompt(), (prefix) => (device as { getCompletions?(line: string): string[] }).getCompletions?.(`cat ${prefix}`) ?? []);
    if (askUserName) {
      subShell.clientLink = { deviceId, osCtx, bind, options };
      subShell.dialog = new SqlPlusLoginDialog(null);
      subShell.prompt = subShell.dialog.prompt();
      const missing = startScript === null ? null : session.scriptOpenError(startScript);
      if (startScript !== null && missing === null) subShell.deferredScript = startScript;
      return { subShell, banner: banner.filter((line) => line !== 'Not connected.'), loginOutput: [], startupOutput: missing === null ? [] : [missing], exited: false };
    }
    if (askPassword) {
      const target = connArgs![0];
      const at = target.indexOf('@');
      subShell.clientLink = { deviceId, osCtx, bind, options };
      subShell.dialog = new SqlPlusLoginDialog({ user: at < 0 ? target : target.slice(0, at), identifier: at < 0 ? null : target.slice(at + 1), asSysdba: false });
      subShell.prompt = subShell.dialog.prompt();
      return { subShell, banner, loginOutput: [], startupOutput: [], exited: false };
    }
    const loggedIn = !loginOutput.some(line => /^ERROR|ORA-\d/.test(line));
    const startup = startScript !== null && loggedIn ? subShell.processLine(`@${startScript}`) : null;
    return {
      subShell,
      banner,
      loginOutput,
      startupOutput: startup?.output ?? [],
      exited: startup?.exit === true,
      ...(startup?.exitCode !== undefined ? { exitCode: startup.exitCode } : {}),
    };
  }

  getPrompt(): string {
    return this.prompt;
  }

  handleKey(e: KeyEvent): boolean {
    // Ctrl+D → exit
    if (e.key === 'd' && e.ctrlKey) return true; // signal handled by session
    // Ctrl+C → cancel current input (handled at session level)
    if (e.key === 'c' && e.ctrlKey) return true;
    // All other keys go to the view's text input
    return false;
  }

  handleInput(value: string): SubShellResult {
    return this.dialog === null ? this.processLine(value) : this.continueLogin(value);
  }

  processLine(line: string): SubShellResult {
    if (this.dialog !== null) return this.continueLogin(line);
    return this.subShellResult(line, this.session.processLine(line));
  }

  processLineCooperative(line: string): SubShellResult | Promise<SubShellResult> {
    if (this.dialog !== null) return this.continueLogin(line);
    const first = this.session.processLineSliced(line, SQL_SLICE_MS);
    if (first.continuation === undefined) return this.subShellResult(line, first);
    return this.settleAcrossTurns(line, first);
  }

  private async settleAcrossTurns(line: string, pending: SQLPlusResult): Promise<SubShellResult> {
    let current = pending;
    while (current.continuation !== undefined) {
      await yieldToEventLoop();
      current = current.continuation();
    }
    return this.subShellResult(line, current);
  }

  private subShellResult(line: string, result: SQLPlusResult): SubShellResult {
    this.prompt = result.prompt;
    if (result.logonFailed === true && this.clientLink?.options.clientOnly === true) {
      this.dialog = new SqlPlusLoginDialog(null);
      this.dialog.failed();
      this.prompt = this.dialog.prompt();
    }

    // Phase 7c: the OracleFilesystemSync adapter (auto-attached by
    // getOracleDatabase) now materialises alert log, spfile, datafiles
    // and processes by subscribing to oracle.* bus events. No manual
    // post-execute sync needed.

    const isClear = /^CLEAR\s+SCR/i.test(line.trim());
    return {
      output: result.output,
      exit: result.exit,
      ...(result.exitCode !== undefined ? { exitCode: result.exitCode } : {}),
      prompt: this.prompt,
      ...(result.pendingInput !== undefined ? { pendingInput: result.pendingInput } : {}),
      clearScreen: isClear,
      ...(result.hostShell === true ? { hostShell: true, ...(result.hostShellCommand !== undefined ? { hostShellCommand: result.hostShellCommand } : {}) } : {}),
    };
  }

  getCompletions(line: string): string[] {
    if (this.dialog !== null) return [];
    return this.session.withPrivilegeSnapshot(() => this.completer.complete(line).candidates);
  }

  getCompletionItems(line: string, cursor: number = line.length): readonly CompletionItem[] {
    if (this.dialog !== null) return [];
    return this.session.withPrivilegeSnapshot(() => this.completer.completeItems(line, cursor)?.items ?? this.completer.grammarItems(beforeCaret(line, cursor)).items);
  }

  completionStart(line: string, cursor: number = line.length): number | null {
    if (this.dialog !== null) return null;
    return this.session.withPrivilegeSnapshot(() => this.completer.completeItems(line, cursor)?.start ?? this.completer.complete(beforeCaret(line, cursor)).start);
  }

  completionEnd(line: string, cursor: number = line.length): number {
    return this.session.withPrivilegeSnapshot(() => this.completer.completeItems(line, cursor)?.end ?? wordEndAt(line, cursor));
  }

  diagnose(line: string): string | null {
    return this.dialog === null ? this.session.withPrivilegeSnapshot(() => this.completer.diagnose(line)) : null;
  }

  autoPairs(): boolean {
    return this.dialog === null;
  }

  completionStyle(): 'readline' {
    return 'readline';
  }

  dispose(): void {
    this.session.disconnect();
  }
}
