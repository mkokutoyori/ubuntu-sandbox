export interface WinRmShellReply {
  readonly output: string;
  readonly prompt: string;
  readonly ended: boolean;
}

export interface WinRmShellCompletion {
  readonly candidates: readonly string[];
  readonly start: number | null;
}

export type WinRmInvocationReply = Record<string, unknown>;

export interface WinRmShellHost {
  invoke(invocation: Record<string, unknown>): WinRmInvocationReply | Promise<WinRmInvocationReply>;
  prompt(): string;
  run(line: string): Promise<WinRmShellReply>;
  complete(line: string): WinRmShellCompletion;
  close(): void;
}
