import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { DGMGRL_PROMPT, type DgmgrlClient } from '@/terminal/commands/DgmgrlCommands';
import { followObserver, stopObserver } from '@/terminal/commands/dgmgrl/FailoverObserver';
import type { ISubShell, SubShellResult } from './ISubShell';

export class DgmgrlSubShell implements ISubShell {
  readonly kind = 'dgmgrl';
  readonly connection = 'subshell' as const;
  private observing: string | null = null;

  constructor(private readonly client: DgmgrlClient, private readonly deviceId: string) {}

  getPrompt(): string {
    return DGMGRL_PROMPT;
  }

  handleKey(e: KeyEvent): boolean {
    return e.key === 'd' && e.ctrlKey;
  }

  processLine(line: string, onProgress?: (text: string) => void): SubShellResult | Promise<SubShellResult> {
    const reply = this.client.run(line);
    if (reply.observing === undefined) return { output: reply.lines, exit: reply.exit === true, prompt: reply.exit === true ? '' : DGMGRL_PROMPT };
    return this.observe(reply.observing, reply.lines, onProgress);
  }

  private observe(observer: string, opening: readonly string[], onProgress?: (text: string) => void): Promise<SubShellResult> {
    this.observing = observer;
    const late: string[] = onProgress === undefined ? [...opening] : [];
    const show = onProgress ?? ((line: string): void => { late.push(line); });
    if (onProgress !== undefined) opening.forEach((line) => onProgress(line));
    return new Promise((resolve) => {
      followObserver(this.deviceId, observer, show, () => {
        this.observing = null;
        resolve({ output: late, exit: false, prompt: DGMGRL_PROMPT });
      });
    });
  }

  interruptForeground(): boolean {
    if (this.observing === null) return false;
    stopObserver(this.deviceId, this.observing);
    return true;
  }

  dispose(): void {
    this.interruptForeground();
  }
}
