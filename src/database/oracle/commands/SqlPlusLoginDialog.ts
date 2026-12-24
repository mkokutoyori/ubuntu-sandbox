import { ORACLE_ERRORS } from '../OracleConfig';

export const SQLPLUS_MAX_LOGIN_ATTEMPTS = 3;

export const CONNECT_USAGE: readonly string[] = [
  'Usage: CONN[ECT] [{logon|/|proxy} [AS {SYSDBA|SYSOPER|SYSASM|SYSBACKUP|SYSDG|SYSKM|SYSRAC}] [edition=value]]',
  'where <logon> ::= <username>[/<password>][@<connect_identifier>]',
  '      <proxy> ::= <proxyuser>[<username>][/<password>][@<connect_identifier>]',
];

export const INVALID_LOGON: readonly string[] = [ORACLE_ERRORS.SP2_0306, ...CONNECT_USAGE];

const AS_SYSDBA = /\s+as\s+sysdba$/i;
const AS_PRIVILEGE = /\s+as\s+(?:sysdba|sysoper|sysasm|sysbackup|sysdg|syskm|sysrac)$/i;

export function logonIsMalformed(logon: string): boolean {
  const credentials = logon.trim().replace(AS_PRIVILEGE, '').replace(/"[^"]*"/g, '""');
  const user = credentials.split('@')[0];
  return /\s/.test(credentials) || (user.startsWith('/') && user !== '/');
}

export type LoginReply =
  | { readonly kind: 'ask-password'; readonly promptText: string }
  | { readonly kind: 'connect'; readonly args: string[] }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'no-user' };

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
      if (/\s/.test(entered)) return { kind: 'invalid' };
      return { kind: 'connect', args: [`${user}/${entered}${identifier === null ? '' : `@${identifier}`}`, ...(asSysdba ? ['as', 'sysdba'] : [])] };
    }
    if (entered === '') return { kind: 'no-user' };
    if (logonIsMalformed(entered)) return { kind: 'invalid' };
    const asSysdba = AS_SYSDBA.test(entered);
    const logon = entered.replace(AS_SYSDBA, '');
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
