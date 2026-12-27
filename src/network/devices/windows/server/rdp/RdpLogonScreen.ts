import { logonFailureCode } from '../../LogonFailureCode';
import { WIN32_MESSAGES } from '../../Win32Messages';
import type { WindowsLogonFailureCause } from '../../events';
import type { RdpCredentials } from './CredSsp';
import type { RdpDesktop, RdpDesktopScreen } from './RdpMessages';

export class RdpLogonScreen implements RdpDesktop {
  private userName: string | null;

  constructor(
    private readonly offered: Partial<RdpCredentials>,
    private readonly signIn: (credentials: RdpCredentials) => WindowsLogonFailureCause | RdpDesktop,
  ) {
    this.userName = offered.username ?? null;
  }

  async open(): Promise<RdpDesktopScreen> {
    return this.userName !== null && this.offered.password !== undefined ? this.attempt(this.offered.password) : this.ask();
  }

  type(line: string): Promise<RdpDesktopScreen> {
    return this.answer(line);
  }

  async answer(value: string): Promise<RdpDesktopScreen> {
    if (this.userName !== null) return this.attempt(value);
    if (value.trim() !== '') this.userName = value.trim();
    return this.ask();
  }

  private async attempt(password: string): Promise<RdpDesktopScreen> {
    const outcome = this.signIn({ username: this.userName!, password });
    if (typeof outcome !== 'string') return outcome.open();
    this.userName = null;
    return this.ask(WIN32_MESSAGES.get(logonFailureCode(outcome)));
  }

  private ask(message = ''): RdpDesktopScreen {
    const pending = this.userName === null
      ? { kind: 'text' as const, promptText: 'User name: ' }
      : { kind: 'password' as const, promptText: 'Password: ' };
    return { output: message, prompt: '', cleared: false, pending, closed: false };
  }
}
