/**
 * CmdSubShell — Nested cmd.exe sub-shell.
 *
 * Used when the user types "cmd" from within PowerShell.
 * Delegates command execution to the device's executeCmdCommand().
 * Supports launching a nested PowerShell from within.
 * Batch files run through the device's batch interpreter, like any other line.
 */

import type { Equipment } from '@/network';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import type { ISubShell, SubShellResult } from './ISubShell';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { MSTSC_COMMAND, launchRemoteDesktop, typedLinePrompt } from './RemoteDesktopLaunch';
import { asksNetUserPassword, readNetUserPassword } from './NetUserPassword';
import { launchRunasWindow, runasWindowRequest } from './RunasLaunch';

export class CmdSubShell implements ISubShell {
  readonly kind = 'cmd';
  readonly connection = 'subshell' as const;
  private device: Equipment;

  private constructor(device: Equipment) {
    this.device = device;
  }

  /**
   * Factory: create a nested CMD sub-shell.
   *
   * @returns The sub-shell and banner lines.
   */
  static create(device: Equipment): { subShell: CmdSubShell; banner: string[] } {
    return {
      subShell: new CmdSubShell(device),
      banner: [...(device as unknown as { cmdBanner(): readonly string[] }).cmdBanner()],
    };
  }

  getPrompt(): string {
    return `${(this.device as any).getCwd()}>`;
  }

  handleKey(e: KeyEvent): boolean {
    if (e.key === 'c' && e.ctrlKey) return true;
    return false;
  }

  async processLine(line: string): Promise<SubShellResult> {
    const trimmed = line.trim();

    // "exit" → leave nested cmd, return to parent shell (PowerShell)
    if (trimmed.toLowerCase() === 'exit') {
      return { output: [], exit: true, prompt: this.getPrompt() };
    }

    // "powershell" → signal to session that a nested PS is needed
    const lower = trimmed.toLowerCase();
    if (lower === 'powershell' || lower === 'powershell.exe' || lower === 'pwsh' || lower === 'pwsh.exe') {
      return {
        output: [],
        exit: false,
        prompt: this.getPrompt(),
        _enterPowerShell: true,
      } as SubShellResult & { _enterPowerShell: boolean };
    }

    const mstsc = MSTSC_COMMAND.exec(trimmed);
    const runas = runasWindowRequest(trimmed);
    if ((mstsc || runas) && this.device instanceof WindowsPC) {
      const shown: string[] = [];
      const ask = typedLinePrompt(this.device, shown);
      const launched = runas ? await launchRunasWindow(this.device, runas, ask) : await launchRemoteDesktop(this.device, mstsc?.[1] ?? '', ask);
      const childShell = launched.childShell;
      return {
        output: [...shown, ...launched.output], exit: false,
        prompt: childShell === undefined ? this.getPrompt() : childShell.getPrompt(),
        ...(childShell === undefined ? {} : { childShell }),
      };
    }

    // cls → clear screen
    if (lower === 'cls') {
      return { output: [], exit: false, prompt: this.getPrompt(), clearScreen: true };
    }

    const typed: string[] = [];
    if (this.device instanceof WindowsPC && asksNetUserPassword(trimmed)
      && !await readNetUserPassword(this.device, typedLinePrompt(this.device, typed))) {
      return { output: typed, exit: false, prompt: this.getPrompt() };
    }

    // Execute via device's CMD interpreter
    try {
      const result = await (this.device as any).executeCmdCommand(trimmed);
      const output = (result !== null && result !== undefined && result !== '')
        ? result.split('\n')
        : [];

      return {
        output: [...typed, ...output],
        exit: false,
        prompt: this.getPrompt(),
      };
    } catch (err) {
      return {
        output: [`Error: ${err}`],
        exit: false,
        prompt: this.getPrompt(),
      };
    }
  }

  dispose(): void {
    // No resources to clean up
  }
}
