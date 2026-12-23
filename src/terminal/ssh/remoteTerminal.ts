import type { ExecChannelOptions } from '@/network/protocols/ssh/channels/ISshChannel';

const TERMINAL_TYPE = 'xterm-256color';
const DEFAULT_COLUMNS = 80;
const DEFAULT_ROWS = 24;

export function connectionClosedLine(host: string): string {
  return `Connection to ${host} closed.`;
}

export interface RemoteTerminalUser {
  readonly size?: { readonly cols: number; readonly rows: number };
  show(line: string): void;
  ask(prompt: string, secret: boolean): string | null | Promise<string | null>;
}

export function remoteTerminalOptions(user: RemoteTerminalUser): Pick<ExecChannelOptions, 'pty' | 'answer'> {
  return {
    pty: { term: TERMINAL_TYPE, columns: user.size?.cols ?? DEFAULT_COLUMNS, rows: user.size?.rows ?? DEFAULT_ROWS },
    answer: (shown) => {
      const lines = shown.split('\n');
      const prompt = lines.pop() ?? '';
      for (const line of lines) user.show(line);
      return user.ask(prompt, /pass(word|phrase)|PIN/i.test(prompt));
    },
  };
}
