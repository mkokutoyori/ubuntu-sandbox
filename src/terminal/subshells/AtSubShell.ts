import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import type { ISubShell, SubShellKeyResult, SubShellResult } from '@/terminal/subshells/ISubShell';
import { AT_PROMPT, type AtTyping } from '@/network/devices/linux/at/AtCommand';

export class AtSubShell implements ISubShell {
  readonly kind = 'at';
  readonly connection = 'subshell' as const;

  private typed = '';
  private flushed = '';

  constructor(private readonly typing: AtTyping) {}

  getPrompt(): string { return AT_PROMPT; }

  handleKey(): boolean { return false; }

  interceptKey(e: KeyEvent, pending: string): SubShellKeyResult | null {
    if (!e.ctrlKey) return null;
    if (e.key === 'c') return { output: [`${AT_PROMPT}${pending}^C`], exit: true, exitCode: 130, prompt: '', clearInput: true };
    if (e.key !== 'd') return null;
    if (pending !== this.flushed) {
      this.flushed = pending;
      return { output: [], exit: false, prompt: AT_PROMPT, clearInput: false };
    }
    const result = this.typing.finish(this.typed + pending);
    const shown = `${AT_PROMPT}${pending}${result.stderr}${result.output}`.replace(/\n$/, '');
    return { output: shown.split('\n'), exit: true, exitCode: result.exitCode, prompt: '', clearInput: true };
  }

  processLine(line: string): SubShellResult {
    this.typed += `${line}\n`;
    this.flushed = '';
    return { output: [], exit: false, prompt: AT_PROMPT };
  }

  dispose(): void {
    this.typed = '';
  }
}
