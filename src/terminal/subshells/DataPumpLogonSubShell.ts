import type { DataPumpClient, DataPumpPrompt, DataPumpReply } from '@/terminal/commands/dataPump';
import type { ISubShell, SubShellResult } from './ISubShell';

export class DataPumpLogonSubShell implements ISubShell {
  readonly kind = 'datapump';
  readonly connection = 'subshell' as const;

  constructor(private readonly client: DataPumpClient, private prompt: DataPumpPrompt) {}

  getPrompt(): string {
    return this.prompt.promptText;
  }

  handleKey(): boolean {
    return false;
  }

  processLine(line: string): SubShellResult {
    return this.show(this.client.answer(line));
  }

  handleInput(value: string): SubShellResult {
    return this.processLine(value);
  }

  dispose(): void {
    void 0;
  }

  private show(reply: DataPumpReply): SubShellResult {
    if (reply.prompt === null) return { output: reply.lines, exit: true, exitCode: reply.exitCode, prompt: '' };
    this.prompt = reply.prompt;
    return { output: reply.lines, exit: false, prompt: reply.prompt.promptText, pendingInput: reply.prompt };
  }
}
