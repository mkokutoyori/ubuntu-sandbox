import type { LinuxPam } from './LinuxPam';
import type { ResourceLimits } from '../limits/ResourceLimits';
import type { PamCaller } from './PamLinuxHost';
import { PamServiceSession } from './PamServiceSession';
import { PamFlag, PamReturn } from './PamReturnCode';

const SUDO_SERVICE = 'sudo';
export const SUDO_LOGIN_SERVICE = 'sudo-i';
const NO_SYSLOG_PID = 0;

export type SudoEntry =
  | {
    readonly ok: true;
    readonly begin: (runAs: string) => { readonly umask: number; readonly limits: ResourceLimits };
    readonly environment: () => readonly string[];
    readonly close: () => void;
    readonly abandon: () => void;
  }
  | { readonly ok: false; readonly stage: 'authentication' | 'account'; readonly messages: string };

export class SudoPamSessions {
  private held: { readonly session: PamServiceSession; readonly service: string } | null = null;

  constructor(
    private readonly pam: LinuxPam,
    private readonly caller: () => PamCaller,
    private readonly terminal: () => string | undefined,
    private readonly limits: () => ResourceLimits,
  ) {}

  private open(user: string, service = SUDO_SERVICE, invoker = user, loginName = this.caller().loginName): PamServiceSession {
    return new PamServiceSession(
      this.pam,
      service,
      { caller: { ...this.caller(), loginName }, identity: { tag: 'sudo', pid: NO_SYSLOG_PID }, limits: this.limits() },
      { user, ruser: invoker, tty: this.terminal() },
    );
  }

  authenticateAttempt(user: string, password: string, invoker = user, loginName = this.caller().loginName): boolean {
    if (this.held === null || this.held.session.user !== user) {
      this.held?.session.end();
      this.held = { session: this.open(user, SUDO_SERVICE, invoker, loginName), service: SUDO_SERVICE };
    }
    return this.held.session.authenticate(() => password, true) === PamReturn.SUCCESS;
  }

  isAuthenticated(user: string): boolean {
    return this.held?.session.user === user;
  }

  abandonAuthentication(): void {
    this.held?.session.end();
    this.held = null;
  }

  enter(account: string, pipedPassword: string | null, service = SUDO_SERVICE, invoker = account): SudoEntry {
    const held = this.held;
    this.held = null;
    let session = held !== null && held.session.user === account && held.service === service ? held.session : null;
    if (held !== null && session === null) held.session.end();
    if (pipedPassword !== null) {
      session?.end();
      session = this.open(account, service, invoker);
      if (session.authenticate(() => pipedPassword, true) !== PamReturn.SUCCESS) {
        const messages = session.takeLoginMessages().join('');
        session.end();
        return { ok: false, stage: 'authentication', messages };
      }
    }
    const transaction = session ?? this.open(account, service, invoker);
    if (transaction.account() !== PamReturn.SUCCESS) {
      const messages = transaction.takeLoginMessages().join('');
      transaction.end();
      return { ok: false, stage: 'account', messages };
    }
    transaction.takeLoginMessages();
    return {
      ok: true,
      begin: (runAs) => {
        transaction.transaction.handle.user = runAs;
        transaction.openSession(PamFlag.REINITIALIZE_CRED);
        return { umask: transaction.sessionUmask, limits: transaction.sessionLimits };
      },
      environment: () => transaction.transaction.handle.environmentList(),
      abandon: () => transaction.end(),
      close: () => {
        transaction.closeSession();
        transaction.end();
      },
    };
  }
}
