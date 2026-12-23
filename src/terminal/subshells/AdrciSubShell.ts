import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { adrciCommands, type AdrciInterpreter } from '@/database/oracle/alert/AdrciInterpreter';
import { ADRCI_PROMPT } from '@/terminal/commands/adrci';
import type { ISubShell, SubShellResult } from './ISubShell';

export class AdrciSubShell implements ISubShell {
  readonly kind = 'adrci';
  readonly connection = 'subshell' as const;

  constructor(private readonly interpreter: AdrciInterpreter) {}

  getPrompt(): string {
    return ADRCI_PROMPT;
  }

  handleKey(e: KeyEvent): boolean {
    return e.key === 'd' && e.ctrlKey;
  }

  processLine(line: string): SubShellResult {
    const output: string[] = [];
    for (const command of adrciCommands(line)) {
      const reply = this.interpreter.run(command);
      output.push(...reply.lines);
      if (reply.exit) return { output, exit: true, prompt: '' };
    }
    return { output, exit: false, prompt: ADRCI_PROMPT };
  }

  dispose(): void {
    void 0;
  }
}
