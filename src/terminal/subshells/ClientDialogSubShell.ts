import type { ISubShell, SubShellResult } from './ISubShell';

export interface ClientPrompt {
  readonly kind: 'password' | 'text';
  readonly promptText: string;
}

export interface ClientReply {
  readonly lines: string[];
  readonly prompt: ClientPrompt | null;
  readonly exitCode: number;
  readonly errorsFrom?: number;
}

export interface PromptingClient {
  start(): ClientReply;
  answer(line: string): ClientReply;
}

export class ClientDialogSubShell implements ISubShell {
  readonly kind = 'client-dialog';
  readonly connection = 'subshell' as const;

  constructor(private readonly client: PromptingClient, private prompt: ClientPrompt) {}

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

  private show(reply: ClientReply): SubShellResult {
    if (reply.prompt === null) return { output: reply.lines, exit: true, exitCode: reply.exitCode, prompt: '' };
    this.prompt = reply.prompt;
    return { output: reply.lines, exit: false, prompt: reply.prompt.promptText, pendingInput: reply.prompt };
  }
}
