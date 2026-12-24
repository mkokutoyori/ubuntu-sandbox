import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { listenerCommandWords, LSNRCTL_PROMPT, type ListenerControlUtility } from '@/terminal/commands/ListenerControlUtility';
import type { ISubShell, SubShellResult } from './ISubShell';

export class ListenerControlSubShell implements ISubShell {
  readonly kind = 'lsnrctl';
  readonly connection = 'subshell' as const;

  constructor(private readonly utility: ListenerControlUtility, private readonly afterCommand: () => void) {}

  getPrompt(): string {
    return LSNRCTL_PROMPT;
  }

  handleKey(e: KeyEvent): boolean {
    return e.key === 'd' && e.ctrlKey;
  }

  processLine(line: string): SubShellResult {
    const reply = this.utility.run(listenerCommandWords(line));
    this.afterCommand();
    const exit = reply.exit === true;
    return { output: reply.lines.length === 0 ? [] : this.utility.shown(reply.lines).replace(/\n$/, '').split('\n'), exit, prompt: exit ? '' : LSNRCTL_PROMPT };
  }

  dispose(): void {
    void 0;
  }
}
