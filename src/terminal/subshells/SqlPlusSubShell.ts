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
import { createSQLPlusSession, initOracleFilesystem, parseSqlPlusInvocation } from '@/terminal/commands/database';
import { SqlPlusCompleter } from './sqlplus/SqlPlusCompleter';
import { sqlPlusCompletionSources } from './sqlplus/SqlPlusSources';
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

export class SqlPlusSubShell implements ISubShell {
  readonly kind = 'sqlplus';
  readonly connection = 'subshell' as const;
  private session: SQLPlusSession;
  private prompt: string;
  private readonly completer: SqlPlusCompleter;

  private constructor(session: SQLPlusSession, prompt: string, paths: (prefix: string) => readonly string[]) {
    this.session = session;
    this.prompt = prompt;
    this.completer = new SqlPlusCompleter(sqlPlusCompletionSources(session, paths));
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
  ): { subShell: SqlPlusSubShell; banner: string[]; loginOutput: string[]; startupOutput: string[]; exited: boolean } {
    initOracleFilesystem(device);
    const deviceId = device.getId();
    const host = syncShellHostOf(device);
    const osCtx = captureOsContext(device, host, launchingUser);
    const { session, banner, loginOutput } = createSQLPlusSession(deviceId, args, osCtx);
    wireSqlPlusSession(device, session, launchingUser);

    const subShell = new SqlPlusSubShell(session, session.getPrompt(), (prefix) => (device as { getCompletions?(line: string): string[] }).getCompletions?.(`cat ${prefix}`) ?? []);
    const { startScript } = parseSqlPlusInvocation(args);
    const loggedIn = !loginOutput.some(line => /^ERROR|ORA-\d/.test(line));
    const startup = startScript !== null && loggedIn ? subShell.processLine(`@${startScript}`) : null;
    return {
      subShell,
      banner,
      loginOutput,
      startupOutput: startup?.output ?? [],
      exited: startup?.exit === true,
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

  processLine(line: string): SubShellResult {
    return this.subShellResult(line, this.session.processLine(line));
  }

  processLineCooperative(line: string): SubShellResult | Promise<SubShellResult> {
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

    // Phase 7c: the OracleFilesystemSync adapter (auto-attached by
    // getOracleDatabase) now materialises alert log, spfile, datafiles
    // and processes by subscribing to oracle.* bus events. No manual
    // post-execute sync needed.

    const isClear = /^CLEAR\s+SCR/i.test(line.trim());
    return {
      output: result.output,
      exit: result.exit,
      prompt: result.prompt,
      clearScreen: isClear,
      ...(result.hostShell === true ? { hostShell: true, ...(result.hostShellCommand !== undefined ? { hostShellCommand: result.hostShellCommand } : {}) } : {}),
    };
  }

  getCompletions(line: string): string[] {
    return this.completer.complete(line).candidates;
  }

  completionStart(line: string): number | null {
    return this.completer.complete(line).start;
  }

  completionStyle(): 'readline' {
    return 'readline';
  }

  dispose(): void {
    this.session.disconnect();
  }
}
