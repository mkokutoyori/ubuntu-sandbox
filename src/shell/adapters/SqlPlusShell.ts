import type { CompletionItem } from '@/terminal/completion/sql/types';
/**
 * SqlPlusShell — concrete shell for the Oracle SQL*Plus REPL.
 *
 * Like {@link WindowsPowerShellShell}, this adapter currently delegates
 * to the legacy SqlPlusSubShell so the new layer can be introduced
 * without rewriting the SQL engine. It works against any device whose
 * `executeCommand('sqlplus …')` boots the engine — i.e. a LinuxServer
 * carrying Oracle.
 */

import { AbstractShell, type AbstractShellOptions } from '../AbstractShell';
import type { ShellLineResult } from '../IShell';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { bindWindowsClient, isOracleClientOnly, windowsClientIdentity, windowsClientPaths } from '@/terminal/subshells/sqlplus/windowsClient';
import { isSilentSqlPlus } from '@/terminal/commands/database';
import { processSubShellLine } from '@/terminal/subshells/ISubShell';

function launchEnvironment(opts: AbstractShellOptions): (name: string) => string | undefined {
  if (opts.context.env.size > 0) return (name) => opts.context.env.get(name);
  const device = opts.device as { editorEnvironmentVariable?: (name: string) => string | null };
  return (name) => device.editorEnvironmentVariable?.(name) ?? undefined;
}

export class SqlPlusShell extends AbstractShell {
  readonly kind = 'sqlplus';
  protected override exitWords: ReadonlySet<string> = new Set();

  private subShell: SqlPlusSubShell | null = null;
  private banner: readonly string[] = [];
  private launchExited = false;
  private launchStatus: number | undefined;

  constructor(opts: AbstractShellOptions & { launchLine?: string }) {
    super(opts);
    // Tokenise the launch line (e.g. `sqlplus / as sysdba`) into the
    // argv the SQL*Plus engine expects (after stripping the verb).
    const args = (opts.launchLine ?? 'sqlplus').trim().split(/\s+/).slice(1);
    try {
      const created = isOracleClientOnly(opts.device) && opts.device instanceof WindowsPC
        ? SqlPlusSubShell.createClient(opts.device, args, windowsClientPaths(opts.device), (session) => bindWindowsClient(opts.device as WindowsPC, session), windowsClientIdentity(opts.device))
        : SqlPlusSubShell.create(opts.device, args, opts.user, launchEnvironment(opts));
      this.subShell = created.subShell;
      this.banner = isSilentSqlPlus(args)
        ? [...created.loginOutput, ...created.startupOutput]
        : [...created.banner, ...created.loginOutput, ...created.startupOutput];
      this.launchExited = created.exited;
      this.launchStatus = created.exitCode;
    } catch {
      // Oracle FS not provisioned on this device — leave isReady false.
    }
  }

  get exitedAtLaunch(): boolean { return this.launchExited; }

  get launchExitCode(): number | undefined { return this.launchStatus; }

  /** True when the underlying engine accepted the launch (Oracle present). */
  get isReady(): boolean { return this.subShell !== null; }

  getPrompt(): string {
    return this.subShell?.getPrompt() ?? 'SQL> ';
  }

  override getCompletions(line: string): readonly string[] {
    return this.subShell?.getCompletions(line) ?? [];
  }

  completionItems(line: string, cursor?: number): readonly CompletionItem[] {
    return this.subShell?.getCompletionItems(line, cursor) ?? [];
  }

  completionStart(line: string, cursor?: number): number | null {
    return this.subShell?.completionStart(line, cursor) ?? null;
  }

  completionEnd(line: string, cursor?: number): number {
    return this.subShell?.completionEnd(line, cursor) ?? line.length;
  }

  autoPairs(): boolean {
    return this.subShell?.autoPairs() ?? false;
  }

  diagnose(line: string): string | null {
    return this.subShell?.diagnose(line) ?? null;
  }

  completionStyle(): 'readline' {
    return 'readline';
  }

  override getActivationBanner(): readonly string[] {
    return this.banner;
  }

  get initialPendingInput(): { readonly kind: 'password'; readonly promptText: string } | null {
    return this.subShell?.pendingLoginInput ?? null;
  }

  async handleInput(value: string): Promise<ShellLineResult> {
    const r = this.subShell === null ? null : await this.subShell.handleInput(value);
    if (r === null) return { output: [], exit: true };
    return { output: r.output, exit: r.exit, ...(r.exitCode !== undefined ? { exitCode: r.exitCode } : {}), ...(r.pendingInput === undefined ? {} : { pendingInput: r.pendingInput }) };
  }

  protected async dispatch(line: string): Promise<ShellLineResult> {
    if (!this.subShell) {
      return { output: ['sqlplus: not available on this device'], exit: true };
    }
    const r = await processSubShellLine(this.subShell, line);
    const hostShell = r.hostShell === true ? this.openOsShell() : null;
    if (hostShell !== null && r.hostShellCommand !== undefined) {
      const launched = await hostShell.processLine(r.hostShellCommand);
      const refused = !launched.pendingInput && launched.output.some(line => /^(?:su|sudo|bash|sh): /.test(line));
      const opened = launched.childShell ?? (refused ? undefined : hostShell);
      if (opened === undefined) hostShell.dispose();
      return {
        output: [...(r.output ?? []), ...launched.output],
        exit: r.exit,
        ...(opened === undefined ? {} : { childShell: opened }),
        ...(launched.pendingInput ? { pendingInput: launched.pendingInput } : {}),
      };
    }
    return {
      output: r.output ?? [],
      exit: r.exit,
      ...(r.exitCode !== undefined ? { exitCode: r.exitCode } : {}),
      clearScreen: r.clearScreen,
      ...(r.pendingInput === undefined ? {} : { pendingInput: r.pendingInput }),
      ...(hostShell === null ? {} : { childShell: hostShell }),
    };
  }

  protected override onDispose(): void { this.subShell?.dispose(); }
}
