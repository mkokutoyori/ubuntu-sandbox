import type { Equipment } from '@/network';
import { AbstractShell } from '../AbstractShell';
import type { ShellLineResult } from '../IShell';
import { ShellContext } from '../ShellContext';
import type { RichOutputLine, LineType } from '@/terminal/core/types';
import { styleWindowsOutput } from '@/terminal/core/windowsOutputStyle';
import { CONTINUATION_PROMPT } from '@/terminal/subshells/PowerShellSubShell';
import type { RdpDesktop, RdpDesktopScreen } from '@/network/devices/windows/server/rdp/RdpMessages';

export interface DesktopWindow extends RdpDesktop {
  readonly prompt: string;
  close(): void;
}

export interface RdpDesktopShellOptions {
  readonly device: Equipment;
  readonly user: string;
  readonly computerName: string;
  readonly desktop: DesktopWindow;
  readonly closedByServer?: (errorInfo: number | null) => { readonly output: readonly string[]; readonly exitCode: number };
}

function shown(screen: RdpDesktopScreen, closedByServer: RdpDesktopShellOptions['closedByServer']): ShellLineResult {
  const closing = screen.closed ? closedByServer?.(screen.errorInfo ?? null) : undefined;
  return {
    output: [...(screen.output === '' ? [] : screen.output.split('\n')), ...(closing?.output ?? [])],
    clearScreen: screen.cleared,
    exit: screen.closed,
    ...(closing === undefined ? {} : { exitCode: closing.exitCode }),
    ...(screen.pending === null ? {} : { pendingInput: screen.pending }),
  };
}

export class RdpDesktopShell extends AbstractShell {
  readonly kind = 'powershell';
  protected override exitWords: ReadonlySet<string> = new Set();
  protected override eofEndsSession = false;
  protected override passesTypedLines = true;

  private readonly desktop: DesktopWindow;
  private readonly closedByServer: RdpDesktopShellOptions['closedByServer'];

  constructor(opts: RdpDesktopShellOptions) {
    super({
      device: opts.device,
      user: opts.user,
      context: new ShellContext(opts.computerName, ShellContext.userCredentials(opts.user), ''),
    });
    this.desktop = opts.desktop;
    this.closedByServer = opts.closedByServer;
  }

  getPrompt(): string {
    return this.desktop.prompt;
  }

  protected override awaitsMoreInput(): boolean {
    return this.desktop.prompt === CONTINUATION_PROMPT;
  }

  protected async dispatch(line: string): Promise<ShellLineResult> {
    try {
      return shown(await this.desktop.type(line), this.closedByServer);
    } catch {
      return { output: [], exit: true };
    }
  }

  async handleInput(value: string): Promise<ShellLineResult> {
    try {
      const result = shown(await this.desktop.answer(value), this.closedByServer);
      return { ...result, styledOutput: this.synthesizeStyledOutput(result.output) };
    } catch {
      return { output: [], exit: true };
    }
  }

  protected override synthesizeStyledOutput(output: readonly string[], lineType: LineType = 'output'): RichOutputLine[] {
    if (lineType !== 'output') return super.synthesizeStyledOutput(output, lineType);
    return styleWindowsOutput(output);
  }

  protected override onDispose(): void {
    this.desktop.close();
  }
}
