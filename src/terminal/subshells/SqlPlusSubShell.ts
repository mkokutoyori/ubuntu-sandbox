/**
 * SqlPlusSubShell — Interactive SQL*Plus sub-shell.
 *
 * Wraps the existing SQLPlusSession into the ISubShell interface,
 * decoupling Oracle database concerns from LinuxTerminalSession.
 */

import type { Equipment, HostCapableDevice } from '@/network';
import type { ClientProcess } from '@/network/equipment/HostCapabilities';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import type { ISubShell, SubShellResult } from './ISubShell';
import type { SQLPlusSession, SQLPlusResult } from '@/database/oracle/commands/SQLPlusSession';
import { pauseBeforeRetry, yieldToEventLoop } from '@/events/CooperativeYield';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import { createSQLPlusSession, initOracleFilesystem, type SqlPlusSessionOptions } from '@/terminal/commands/database';
import { isSilentSqlPlus, parseSqlPlusInvocation, withSplitLogon, type SqlPlusRun } from '@/terminal/commands/sqlPlusInvocation';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '@/database/oracle/OracleConfig';
import { clientNlsOf, type ClientNlsOutcome } from '@/database/oracle/nls/ClientNls';
import type { CompletionItem } from '@/terminal/completion/sql/types';
import { beforeCaret, wordEndAt } from '@/terminal/completion/caret';
import { INVALID_LOGON, SqlPlusLoginDialog } from '@/database/oracle/commands/SqlPlusLoginDialog';
import { parseRestrictLevel } from '@/database/oracle/commands/SqlPlusRestriction';
import { launchMarkup } from '@/database/oracle/commands/SqlPlusMarkup';
import { asksForUsage, asksForVersion, SQLPLUS_USAGE, SQLPLUS_VERSION_BANNER } from '@/database/oracle/commands/SqlPlusUsage';
import { SqlPlusCompleter } from './sqlplus/SqlPlusCompleter';
import { sqlPlusCompletionSources, sqlPlusMetadata } from './sqlplus/SqlPlusSources';
import { wireSqlPlusSession } from '@/terminal/commands/sqlPlusWiring';

/**
 * Snapshot the launching shell's OS identity — like a real sqlplus
 * process inherits the uid/groups of the shell that exec'd it. The dba
 * group membership read here is what gates `/ AS SYSDBA` (bequeath
 * authentication); OSUSER/MACHINE/TERMINAL feed V$SESSION and the audit
 * trail. Returns undefined on devices without a POSIX identity surface,
 * letting the engine fall back to its default context.
 */

const SQL_SLICE_MS = 12;

interface SqlPlusLaunch {
  readonly subShell: SqlPlusSubShell;
  readonly banner: string[];
  readonly loginOutput: string[];
  readonly startupOutput: string[];
  readonly exited: boolean;
  readonly exitCode?: number;
}
const SQLPLUS_USAGE_STATUS = 0;
const SQLPLUS_LOGON_EXHAUSTED = 1;
const SQLPLUS_LOGON_REFUSED = 1;
const SQLPLUS_STARTUP_FAILED = 1;
const LX_INVALID_CHARACTER_SET = 19;
const SQLPLUS_NLS_DATE_STATE = 2021;
const MESSAGE_NOT_FOUND_CODE = -1;

function sqlPlusStartupFailure(outcome: ClientNlsOutcome, silent: boolean): string[] | null {
  switch (outcome.kind) {
    case 'unsupported-character-set':
      return [oracleError(ORACLE_ERRORS.SQLPLUS_INITIALIZATION_ERROR, LX_INVALID_CHARACTER_SET), ORACLE_ERRORS.SQLPLUS_INVALID_CLIENT_CHARACTER_SET];
    case 'invalid-date-format':
      return [
        oracleError(ORACLE_ERRORS.SP2_0642, SQLPLUS_NLS_DATE_STATE, 1, oracleErrorCode(ORACLE_ERRORS.ORA_01821), 0), ORACLE_ERRORS.SQLPLUS_UNSAFE_TO_PROCEED,
        'ERROR:', oracleError(ORACLE_ERRORS.MESSAGE_NOT_FOUND, `-${String(-MESSAGE_NOT_FOUND_CODE).padStart(4, '0')}`, MESSAGE_NOT_FOUND_CODE),
        '', '', ...(silent ? [] : ['']), ORACLE_ERRORS.SP2_0152,
      ];
    case 'invalid-time-format':
      return ['ERROR:', ORACLE_ERRORS.ORA_01821, '', '', ORACLE_ERRORS.SP2_0152];
    default:
      return null;
  }
}

function terminalText(bytes: string): string {
  return bytes.endsWith('\n') && !bytes.endsWith('\n\n') ? bytes.slice(0, -1) : bytes;
}

function sqlPlusProcessTitle(args: readonly string[]): string {
  const { connArgs } = parseSqlPlusInvocation([...args]);
  const logon = connArgs?.[0];
  return ['sqlplus', ...args.map((arg) => (arg === logon ? ' '.repeat(arg.length) : arg))].join(' ');
}

export class SqlPlusSubShell implements ISubShell {
  readonly kind = 'sqlplus';
  readonly connection = 'subshell' as const;
  private session: SQLPlusSession;
  private prompt: string;
  private readonly completer: SqlPlusCompleter;
  private dialog: SqlPlusLoginDialog | null = null;
  private deferredScript: string | null = null;
  private clientLink: { readonly deviceId: string; readonly osCtx: OsSecurityContext | undefined; readonly bind: (session: SQLPlusSession) => void; readonly options: SqlPlusSessionOptions } | null = null;

  private constructor(session: SQLPlusSession, prompt: string, paths: (prefix: string) => readonly string[]) {
    this.session = session;
    this.prompt = prompt;
    this.completer = new SqlPlusCompleter(sqlPlusCompletionSources(() => this.session, paths), sqlPlusMetadata(() => this.session), () => this.session.pendingStatement());
  }

  get pendingLoginInput(): { readonly kind: 'password'; readonly promptText: string } | null {
    if (this.dialog?.askingPassword() === true) return { kind: 'password', promptText: this.session.shownText(this.dialog.prompt()) };
    return this.dialog === null ? this.session.pendingPasswordPrompt() : null;
  }

  static createClient(
    device: Equipment,
    args: string[],
    paths: (prefix: string) => readonly string[],
    bind: (session: SQLPlusSession) => void,
    osCtx: OsSecurityContext,
  ): SqlPlusLaunch {
    return SqlPlusSubShell.launch(device, args, paths, bind, osCtx, { clientOnly: true, silent: isSilentSqlPlus(args) });
  }

  private client: ClientProcess | null = null;

  private static launch(
    device: Equipment,
    launchArgs: string[],
    paths: (prefix: string) => readonly string[],
    bind: (session: SQLPlusSession) => void,
    osCtx: OsSecurityContext | undefined,
    launchOptions: SqlPlusSessionOptions,
  ): SqlPlusLaunch {
    const client = (device as HostCapableDevice).startClientProcess?.(sqlPlusProcessTitle(launchArgs), osCtx?.osUser) ?? null;
    if (client === null) return SqlPlusSubShell.launchClient(device, launchArgs, paths, bind, osCtx, launchOptions);
    const identified = osCtx === undefined ? undefined : { ...osCtx, clientPid: client.pid };
    const launched = client.run(() => SqlPlusSubShell.launchClient(device, launchArgs, paths, bind, identified, launchOptions));
    if (launched.exited) client.end(launched.exitCode ?? 0);
    else launched.subShell.client = client;
    return launched;
  }

  private inClient(work: () => SubShellResult): SubShellResult {
    return this.settled(this.client === null ? work() : this.client.run(work));
  }

  private settled(result: SubShellResult): SubShellResult {
    if (result.exit) this.client?.end(result.exitCode ?? 0);
    return result;
  }

  private static launchClient(
    device: Equipment,
    typedArgs: string[],
    paths: (prefix: string) => readonly string[],
    bind: (session: SQLPlusSession) => void,
    osCtx: OsSecurityContext | undefined,
    typedOptions: SqlPlusSessionOptions,
  ): SqlPlusLaunch {
    const deviceId = device.getId();
    const markup = launchMarkup(typedArgs);
    const launchArgs = [...markup.args];
    const launchOptions: SqlPlusSessionOptions = markup.csv === null ? typedOptions : { ...typedOptions, markup: markup.csv };
    const restrictAt = launchArgs.findIndex((arg) => /^-R(?:ESTRICT)?$/i.test(arg));
    const restrictLevel = restrictAt === -1 ? 0 : parseRestrictLevel(launchArgs[restrictAt + 1]);
    const informative = asksForVersion(launchArgs) ? SQLPLUS_VERSION_BANNER : markup.refusal !== null ? [...markup.refusal, ...SQLPLUS_USAGE] : restrictLevel === null || asksForUsage(launchArgs) ? SQLPLUS_USAGE : null;
    if (informative !== null) {
      const { session } = createSQLPlusSession(deviceId, [], osCtx, launchOptions);
      return { subShell: new SqlPlusSubShell(session, '', paths), banner: [], loginOutput: [], startupOutput: [...informative], exited: true, exitCode: SQLPLUS_USAGE_STATUS };
    }
    const startupFailure = sqlPlusStartupFailure(clientNlsOf(launchOptions.environment ?? (() => undefined)), launchOptions.silent === true);
    if (startupFailure !== null) {
      const { session } = createSQLPlusSession(deviceId, [], osCtx, launchOptions);
      return { subShell: new SqlPlusSubShell(session, '', paths), banner: [], loginOutput: [], startupOutput: startupFailure, exited: true, exitCode: SQLPLUS_STARTUP_FAILED };
    }
    const args = withSplitLogon(restrictAt === -1 ? launchArgs : [...launchArgs.slice(0, restrictAt), ...launchArgs.slice(restrictAt + 2)]);
    const options: SqlPlusSessionOptions = { ...launchOptions, restrictLevel };
    const isNoLogon = (arg: string): boolean => arg.toLowerCase() === '/nolog';
    const noLogon = args.some(isNoLogon);
    const invocation = args.filter((arg) => !isNoLogon(arg));
    const { connArgs, startScript } = parseSqlPlusInvocation(invocation);
    const scriptIndex = invocation.findIndex((arg) => arg.startsWith('@') && arg.length > 1);
    const logonWords = scriptIndex === -1 ? invocation : invocation.slice(0, scriptIndex);
    const logon = noLogon ? null : connArgs;
    const credentialsOf = (arg: string): string => (arg.includes('@') ? arg.slice(0, arg.indexOf('@')) : arg);
    const askPassword = logon !== null && logon[0] !== '/' && !credentialsOf(logon[0]).includes('/');
    const keepFailure = args.some((arg) => /^-l(ogon)?$/i.test(arg));
    const { session, banner, loginOutput } = createSQLPlusSession(deviceId, askPassword || logon === null ? [] : logonWords, osCtx, options);
    bind(session);
    const subShell = new SqlPlusSubShell(session, session.getPrompt(), paths);
    subShell.clientLink = { deviceId, osCtx, bind, options };
    if (session.passwordChangeOffered) {
      subShell.prompt = session.getPrompt();
      return { subShell, banner, loginOutput: [...loginOutput, ...session.passwordChangeHeader()], startupOutput: [], exited: false };
    }
    if (!noLogon && (askPassword || logon === null)) {
      const at = askPassword ? logon![0].indexOf('@') : -1;
      const asSysdba = /(^|\s)as\s+sysdba(\s|$)/i.test(logonWords.join(' '));
      subShell.dialog = new SqlPlusLoginDialog(askPassword
        ? { user: at < 0 ? logon![0] : logon![0].slice(0, at), identifier: at < 0 ? null : logon![0].slice(at + 1), asSysdba }
        : null);
      subShell.prompt = subShell.dialogPrompt();
      const missing = startScript === null ? null : session.scriptOpenError(startScript);
      if (startScript !== null && missing === null) subShell.deferredScript = startScript;
      return { subShell, banner, loginOutput: [], startupOutput: missing === null ? [] : [missing], exited: false };
    }
    const failed = loginOutput.some((line) => /^ERROR|ORA-\d/.test(line));
    if (failed && keepFailure) return { subShell, banner, loginOutput: [...loginOutput, session.shownText(ORACLE_ERRORS.SP2_0751)], startupOutput: [], exited: true, exitCode: SQLPLUS_LOGON_REFUSED };
    if (failed) {
      subShell.dialog = new SqlPlusLoginDialog(null);
      subShell.dialog.failed();
      subShell.prompt = subShell.dialogPrompt();
      return { subShell, banner, loginOutput, startupOutput: [], exited: false };
    }
    const profiles = session.runProfiles();
    if (profiles.exit) return { subShell, banner, loginOutput, startupOutput: profiles.output, exited: true, ...(profiles.exitCode !== undefined ? { exitCode: profiles.exitCode } : {}) };
    const startup = startScript === null ? null : subShell.processStartScript(startScript);
    return { subShell, banner, loginOutput, startupOutput: [...profiles.output, ...(startup?.output ?? [])], exited: startup?.exit === true, ...(startup?.exitCode !== undefined ? { exitCode: startup.exitCode } : {}) };
  }

  processStartScript(name: string): SubShellResult {
    return this.subShellResult(`@${name}`, this.session.processStartScript(name));
  }

  private dialogPrompt(): string {
    return this.clientLink?.options.silent === true || this.dialog === null ? '' : this.session.shownText(this.dialog.prompt());
  }

  private refuseLogon(output: readonly string[]): SubShellResult {
    const exhausted = this.dialog!.failed();
    this.prompt = this.dialogPrompt();
    return {
      output: [...output, ...(exhausted ? [this.session.shownText(ORACLE_ERRORS.SP2_0157)] : [])],
      exit: exhausted,
      ...(exhausted ? { exitCode: SQLPLUS_LOGON_EXHAUSTED } : {}),
      prompt: this.prompt,
    };
  }

  private continueLogin(line: string): SubShellResult {
    const dialog = this.dialog!;
    const reply = dialog.accept(line);
    if (reply.kind === 'ask-password') {
      this.prompt = this.dialogPrompt();
      return { output: [], exit: false, prompt: this.prompt, pendingInput: { kind: 'password', promptText: this.session.shownText(reply.promptText) } };
    }
    if (reply.kind === 'invalid') return this.refuseLogon(INVALID_LOGON.map((line) => this.session.shownText(line)));
    if (reply.kind === 'no-user') return this.refuseLogon(this.session.errorReport([ORACLE_ERRORS.ORA_01017]));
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
      const profiles = attempt.session.runProfiles();
      if (profiles.exit) return { output: [...attempt.loginOutput, ...profiles.output], exit: true, ...(profiles.exitCode !== undefined ? { exitCode: profiles.exitCode } : {}), prompt: this.prompt };
      const script = this.deferredScript;
      this.deferredScript = null;
      const ran = script === null ? null : this.processStartScript(script);
      return { output: [...attempt.loginOutput, ...profiles.output, ...(ran?.output ?? [])], exit: ran?.exit === true, ...(ran?.exitCode !== undefined ? { exitCode: ran.exitCode } : {}), prompt: this.prompt };
    }
    return this.refuseLogon(attempt.loginOutput);
  }

  static create(device: Equipment, args: string[], launchingUser?: string, environment?: (name: string) => string | undefined): SqlPlusLaunch {
    initOracleFilesystem(device);
    const osCtx = (device as HostCapableDevice).oracleCaller?.('sqlplus', launchingUser);
    const paths = (prefix: string): readonly string[] => (device as { getCompletions?(line: string): string[] }).getCompletions?.(`cat ${prefix}`) ?? [];
    return SqlPlusSubShell.launch(device, args, paths, (bound) => wireSqlPlusSession(device, bound, launchingUser), osCtx, { silent: isSilentSqlPlus(args), ...(environment === undefined ? {} : { environment }) });
  }

  static runBatch(device: Equipment, args: string[], input: readonly string[], osCtx: OsSecurityContext | undefined, options: SqlPlusSessionOptions): SqlPlusRun {
    const launched = SqlPlusSubShell.launch(device, args, () => [], (bound) => wireSqlPlusSession(device, bound, osCtx?.osUser), osCtx, options);
    const { subShell } = launched;
    let bytes = '';
    const write = (lines: readonly string[]): void => {
      for (const line of lines) bytes += `${line}\n`;
    };
    const finish = (exitCode: number): SqlPlusRun => {
      subShell.dispose();
      return { output: terminalText(bytes), exitCode };
    };
    if (options.silent !== true) write(launched.banner);
    write(launched.loginOutput);
    write(launched.startupOutput);
    if (launched.exited) return finish(launched.exitCode ?? 0);
    const pending = [...input];
    let hidden = subShell.pendingLoginInput !== null;
    if (hidden && pending.length > 0) {
      bytes += `${subShell.getPrompt()}\n`;
      const result = subShell.processLine(pending.splice(0).join('\n'));
      write(result.output);
      if (result.exit) return finish(result.exitCode ?? 0);
      hidden = result.pendingInput?.kind === 'password';
    }
    for (;;) {
      if (hidden) {
        bytes += `${subShell.getPrompt()}\n`;
        const result = subShell.processLine('');
        write(result.output);
        if (result.exit) return finish(result.exitCode ?? 0);
        hidden = result.pendingInput?.kind === 'password';
        continue;
      }
      bytes += subShell.getPrompt();
      const line = pending.shift();
      const result = line === undefined ? subShell.endOfInput() : subShell.processLine(line);
      write(result.output);
      if (result.exit) return finish(result.exitCode ?? 0);
      hidden = result.pendingInput?.kind === 'password';
    }
  }

  endOfInput(): SubShellResult {
    if (this.dialog !== null) return { output: [], exit: true, exitCode: 0, prompt: '' };
    return this.inClient(() => this.subShellResult('', this.session.endOfInput()));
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
    return this.processLine(value);
  }

  processLine(line: string): SubShellResult {
    return this.inClient(() => (this.dialog !== null ? this.continueLogin(line) : this.subShellResult(line, this.session.processLine(line))));
  }

  processLineCooperative(line: string): SubShellResult | Promise<SubShellResult> {
    if (this.dialog !== null) return this.processLine(line);
    const sliced = (): SQLPlusResult => this.session.processLineSliced(line, SQL_SLICE_MS);
    const first = this.client === null ? sliced() : this.client.run(sliced);
    if (first.continuation === undefined) return this.settled(this.subShellResult(line, first));
    return this.settleAcrossTurns(line, first);
  }

  private async settleAcrossTurns(line: string, pending: SQLPlusResult): Promise<SubShellResult> {
    let current = pending;
    while (current.continuation !== undefined) {
      await (current.waiting === true ? pauseBeforeRetry() : yieldToEventLoop());
      current = current.continuation();
    }
    return this.settled(this.subShellResult(line, current));
  }

  private subShellResult(line: string, result: SQLPlusResult): SubShellResult {
    this.prompt = result.prompt;
    if (result.logonFailed === true && this.clientLink !== null) {
      this.dialog = new SqlPlusLoginDialog(null);
      this.dialog.failed();
      this.prompt = this.dialogPrompt();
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
    this.client?.end(0);
  }
}
