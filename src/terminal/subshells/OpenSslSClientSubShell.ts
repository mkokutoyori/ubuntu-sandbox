import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import type { SClientDialogue } from '@/network/crypto/openssl/SClientDialogue';
import type { ISubShell, SubShellResult } from './ISubShell';

const lines = (text: string): string[] => (text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/));

export class OpenSslSClientSubShell implements ISubShell {
  readonly kind = 'openssl-s_client';
  readonly connection = 'subshell' as const;

  constructor(private readonly dialogue: SClientDialogue, output: (line: string) => void = () => undefined) {
    dialogue.onPush((text) => { for (const line of lines(text)) output(line); });
  }

  getPrompt(): string {
    return '';
  }

  handleKey(e: KeyEvent): boolean {
    return e.key === 'd' && e.ctrlKey === true;
  }

  processLine(line: string): SubShellResult {
    const { output, notices, status } = this.dialogue.type(`${line}\n`);
    return { output: [...notices.flatMap(lines), ...lines(output)], exit: status !== null, prompt: '' };
  }

  dispose(): void {
    this.dialogue.close();
  }
}
