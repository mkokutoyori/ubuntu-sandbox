import type { CompletionItem } from '@/terminal/completion/sql/types';
import { AbstractShell, type AbstractShellOptions } from '../AbstractShell';
import type { ShellLineResult } from '../IShell';

const HOST_COMPLETE = 'host command complete';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { rmanCommandLineFailure } from '@/terminal/subshells/rman/RmanCommandLine';

export class RmanShell extends AbstractShell {
  readonly kind = 'rman';

  private subShell: ReactiveRmanSubShell | null = null;
  private banner: readonly string[] = [];
  private hostShellOpen = false;
  readonly exitedAtLaunch: boolean;
  readonly launchExitCode: number | undefined;

  constructor(opts: AbstractShellOptions & { launchLine?: string }) {
    super(opts);
    const args = (opts.launchLine ?? 'rman').trim().split(/\s+/).slice(1);
    const commandLineFailure = rmanCommandLineFailure(args);
    this.exitedAtLaunch = commandLineFailure !== null;
    this.launchExitCode = commandLineFailure === null ? undefined : 1;
    if (commandLineFailure !== null) {
      this.banner = commandLineFailure.split('\n');
      return;
    }
    try {
      const created = ReactiveRmanSubShell.create(opts.device, args);
      this.subShell = created.subShell;
      this.banner = created.banner;
    } catch {
      /* device without RMAN — isReady remains false */
    }
  }

  get isReady(): boolean { return this.subShell !== null || this.exitedAtLaunch; }

  getPrompt(): string {
    return this.subShell?.getPrompt() ?? 'RMAN> ';
  }

  override getActivationBanner(): readonly string[] { return this.banner; }

  protected async dispatch(line: string): Promise<ShellLineResult> {
    if (!this.subShell) {
      return { output: ['rman: not available on this device'], exit: true };
    }
    const r = await this.subShell.processLine(line);
    const hostShell = r.hostShell === true ? this.openOsShell() : null;
    this.hostShellOpen = hostShell !== null;
    return {
      output: r.output ?? [],
      exit: r.exit,
      clearScreen: r.clearScreen,
      ...(hostShell === null ? {} : { childShell: hostShell }),
    };
  }

  override consumeResumeOutput(): readonly string[] {
    if (!this.hostShellOpen) return [];
    this.hostShellOpen = false;
    return [HOST_COMPLETE];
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

  completionStyle(): 'readline' {
    return 'readline';
  }

  protected override onDispose(): void { this.subShell?.dispose(); }
}
