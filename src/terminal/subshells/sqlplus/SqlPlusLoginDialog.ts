export const SQLPLUS_MAX_LOGIN_ATTEMPTS = 3;

export type LoginReply =
  | { readonly kind: 'ask-password'; readonly promptText: string }
  | { readonly kind: 'connect'; readonly args: string[] };

interface PasswordStep {
  readonly user: string;
  readonly identifier: string | null;
  readonly asSysdba: boolean;
}

export class SqlPlusLoginDialog {
  private failures = 0;
  private password: PasswordStep | null;

  constructor(initial: { readonly user: string; readonly identifier: string | null; readonly asSysdba: boolean } | null) {
    this.password = initial;
  }

  prompt(): string {
    return this.password === null ? 'Enter user-name: ' : 'Enter password: ';
  }

  askingPassword(): boolean {
    return this.password !== null;
  }

  accept(line: string): LoginReply {
    const entered = line.trim();
    if (this.password !== null) {
      const { user, identifier, asSysdba } = this.password;
      this.password = null;
      return { kind: 'connect', args: [`${user}/${entered}${identifier === null ? '' : `@${identifier}`}`, ...(asSysdba ? ['as', 'sysdba'] : [])] };
    }
    const asSysdba = /\s+as\s+sysdba$/i.test(entered);
    const logon = entered.replace(/\s+as\s+sysdba$/i, '');
    const credentials = logon.includes('@') ? logon.slice(0, logon.indexOf('@')) : logon;
    if (credentials.includes('/')) return { kind: 'connect', args: [logon, ...(asSysdba ? ['as', 'sysdba'] : [])] };
    const at = logon.indexOf('@');
    this.password = { user: at < 0 ? logon : logon.slice(0, at), identifier: at < 0 ? null : logon.slice(at + 1), asSysdba };
    return { kind: 'ask-password', promptText: 'Enter password: ' };
  }

  failed(): boolean {
    this.failures++;
    this.password = null;
    return this.failures >= SQLPLUS_MAX_LOGIN_ATTEMPTS;
  }
}
