import type { SServerConsole } from '@/network/crypto/openssl/SServerConsole';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import type { ISubShell, SubShellResult } from './ISubShell';

export class OpenSslSServerSubShell implements ISubShell {
  readonly kind = 'openssl-s_server';
  readonly connection = 'subshell' as const;

  constructor(private readonly console: SServerConsole) {}

  getPrompt(): string {
    return '';
  }

  handleKey(e: KeyEvent): boolean {
    return e.key === 'd' && e.ctrlKey === true;
  }

  processLine(line: string): SubShellResult {
    const { lines, ended } = this.console.type(line);
    return { output: lines.flatMap((text) => text.split('\n')), exit: ended, prompt: '' };
  }

  dispose(): void {
    this.console.dispose();
  }
}
