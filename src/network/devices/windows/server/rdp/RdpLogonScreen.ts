import { WIN32_MESSAGES } from '../../Win32Messages';
import type { WindowsLogonFailureCause } from '../../events';
import type { RdpCredentials } from './CredSsp';
import type { RdpDesktop, RdpDesktopScreen } from './RdpMessages';

const ERROR_LOGON_FAILURE = 1326;
const FAILURE_CODES: Partial<Record<WindowsLogonFailureCause, number>> = {
  'logon-hours': 1328,
  workstation: 1329,
  'password-expired': 1330,
  disabled: 1331,
  'logon-type': 1385,
  expired: 1793,
  locked: 1909,
};

export function logonFailureCode(cause: WindowsLogonFailureCause): number {
  return FAILURE_CODES[cause] ?? ERROR_LOGON_FAILURE;
}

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
