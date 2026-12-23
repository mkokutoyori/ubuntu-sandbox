import type {
  ITelnetServerContext,
  TelnetAdmission,
  TelnetAuthPrompt,
  TelnetSessionHandle,
  TelnetVtyShell,
} from './ITelnetServerContext';
import type { CommandInteractionPlan } from '@/shell/interaction/CommandInteraction';
import { VtyInteraction } from '@/shell/interaction/VtyInteraction';

export const LOGIN_MAX_TRIES = 3;

export interface LinuxTelnetAccount {
  readonly uid: number;
  readonly home: string;
  readonly shell: string;
}

export interface LinuxTelnetShell {
  readonly greeting: string;
  run(line: string): Promise<string>;
  planFor(line: string): CommandInteractionPlan | null;
  prompt(): string;
  ended(): boolean;
  close(): void;
}

export interface LinuxTelnetHost {
  hostname(): string;
  readFile(path: string): string | null;
  telnetActive(): boolean;
  account(user: string): LinuxTelnetAccount | null;
  authenticate(user: string, password: string, fromIp: string): boolean;
  openShell(user: string): LinuxTelnetShell;
  openSession(user: string, fromIp: string, peerPort: number): TelnetSessionHandle | null;
  closeSession(id: string, reason: string): void;
  recordLogin(user: string, fromIp: string, tty: string, uid: number): void;
  recordAuthFailure(user: string | null, fromIp: string, attempt: number, reason: string): void;
}

export class LinuxTelnetServerContext implements ITelnetServerContext {
  private attempts = 0;
  private sourceIp = '';

  constructor(private readonly host: LinuxTelnetHost) {}

  hostname(): string {
    return this.host.hostname();
  }

  negotiation(): 'netkit' {
    return 'netkit';
  }

  banner(): string | null {
    const issue = this.host.readFile('/etc/issue.net');
    return issue && issue.trim().length > 0 ? issue : null;
  }

  authPrompt(): TelnetAuthPrompt {
    return 'username-password';
  }

  credentialPrompts(): { readonly username: string; readonly password: string } {
    return { username: `${this.host.hostname()} login: `, password: 'Password: ' };
  }

  maxAuthAttempts(): number {
    return LOGIN_MAX_TRIES;
  }

  authFailureMessage(): string {
    return 'Login incorrect';
  }

  admit(sourceIp: string): TelnetAdmission {
    this.sourceIp = sourceIp;
    if (!this.host.telnetActive()) {
      return { accept: false, kind: 'transport', reason: 'telnetd inactive' };
    }
    return { accept: true };
  }

  authenticate(username: string | null, password: string): boolean {
    this.attempts += 1;
    if (username === null) return false;
    const ok = this.host.authenticate(username, password, this.sourceIp);
    if (!ok) {
      this.host.recordAuthFailure(username, this.sourceIp, this.attempts, 'Authentication failure');
    }
    return ok;
  }

  createShell(username: string | null): TelnetVtyShell | null {
    if (username === null) return null;
    if (!this.host.account(username)) return null;
    const host = this.host;
    const shell = host.openShell(username);
    const dialogue = new VtyInteraction({
      shell: { interactionPlanFor: (line: string) => shell.planFor(line) },
      device: host,
      run: (line: string) => shell.run(line),
      settle: (output: string) => output,
    });
    return {
      greeting: shell.greeting,
      execute: async (rawInput: string): Promise<string> => {
        const line = rawInput.trim();
        if (line.length === 0) return '';
        return dialogue.execute(line);
      },
      getPrompt: () => shell.prompt(),
      lastEndedSession: () => shell.ended(),
      lastPendingInput: () => dialogue.lastPendingInput(),
      handleInput: (value: string) => dialogue.handleInput(value),
      dispose: () => shell.close(),
    };
  }

  openSession(username: string, fromIp: string, peerPort: number): TelnetSessionHandle | null {
    const handle = this.host.openSession(username, fromIp, peerPort);
    if (handle) {
      const account = this.host.account(username);
      this.host.recordLogin(username, fromIp, handle.line, account?.uid ?? 1000);
    }
    return handle;
  }

  closeSession(id: string, reason: string): void {
    this.host.closeSession(id, reason);
  }
}
