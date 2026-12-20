import type { Equipment } from '@/network';
import { AbstractShell } from '../AbstractShell';
import type { ShellLineResult } from '../IShell';
import { ShellContext } from '../ShellContext';
import type { RichOutputLine, LineType } from '@/terminal/core/types';
import { styleWindowsOutput } from '@/terminal/core/windowsOutputStyle';
import { CONTINUATION_PROMPT } from '@/terminal/subshells/PowerShellSubShell';
import type { RdpDesktopScreen, RdpRemoteDesktop } from '@/network/devices/windows/server/rdp/RdpSession';

export interface RdpDesktopShellOptions {
  readonly device: Equipment;
  readonly user: string;
  readonly computerName: string;
  readonly desktop: RdpRemoteDesktop;
}

function shown(screen: RdpDesktopScreen): ShellLineResult {
  return {
    output: screen.output === '' ? [] : screen.output.split('\n'),
    clearScreen: screen.cleared,
    exit: screen.closed,
    ...(screen.pending === null ? {} : { pendingInput: screen.pending }),
  };
}

export class RdpDesktopShell extends AbstractShell {
  readonly kind = 'powershell';
  protected override exitWords: ReadonlySet<string> = new Set();
  protected override eofEndsSession = false;
  protected override passesTypedLines = true;

  private readonly desktop: RdpRemoteDesktop;

  constructor(opts: RdpDesktopShellOptions) {
    super({
      device: opts.device,
      user: opts.user,
      context: new ShellContext(opts.computerName, ShellContext.userCredentials(opts.user), ''),
    });
    this.desktop = opts.desktop;
  }

  getPrompt(): string {
    return this.desktop.prompt;
  }

  protected override awaitsMoreInput(): boolean {
    return this.desktop.prompt === CONTINUATION_PROMPT;
  }

  protected async dispatch(line: string): Promise<ShellLineResult> {
    try {
      return shown(await this.desktop.type(line));
    } catch {
      return { output: [], exit: true };
    }
  }

  async handleInput(value: string): Promise<ShellLineResult> {
    try {
      const result = shown(await this.desktop.answer(value));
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
