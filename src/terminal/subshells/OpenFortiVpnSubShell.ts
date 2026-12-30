import type { VpnClientHandoff } from '@/network/devices/linux/InteractiveHandoff';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import type { ISubShell, SubShellKeyResult, SubShellResult } from './ISubShell';

const INTERRUPTED = 130;

export class OpenFortiVpnSubShell implements ISubShell {
  readonly kind = 'openfortivpn';
  readonly connection = 'subshell' as const;

  constructor(private readonly client: VpnClientHandoff) {}

  getPrompt(): string { return ''; }

  handleKey(): boolean { return false; }

  interceptKey(e: KeyEvent): SubShellKeyResult | null {
    if (e.ctrlKey && e.key === 'c') {
      this.client.interrupt();
      return { output: ['^C'], exit: false, prompt: '', clearInput: true };
    }
    return null;
  }

  processLine(): SubShellResult { return { output: [], exit: false, prompt: '' }; }

  handleInput(value: string): SubShellResult {
    this.client.answer(value);
    return this.processLine();
  }

  exitCodeWhenInputAborted(): number { return INTERRUPTED; }

  dispose(): void { this.client.interrupt(); }
}
