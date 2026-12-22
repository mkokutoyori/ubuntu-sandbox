import { PamReturn } from './PamReturnCode';
import type { PamShadowRecord } from './PamLinuxHost';
import { shadowExpiry } from './modules/PamUnixModule';

export interface ChkpwdAccount {
  readonly shadow: PamShadowRecord | null;
  readonly hash: string | null;
}

export interface ChkpwdHost {
  readonly program: string;
  readonly uid: number;
  readonly stdinIsTerminal: boolean;
  readonly stdin: string;
  account(user: string): ChkpwdAccount | null;
  passwordMatches(user: string, password: string): boolean;
  today(): number;
  log(priority: 'notice' | 'err' | 'debug', message: string): void;
  sleep(seconds: number): void;
}

export interface ChkpwdRun { output: string; stderr: string; exitCode: number }

const MAXPASS = 512;

function firstPassword(input: string): string | null {
  const end = input.indexOf('\0');
  if (end < 0 || end > MAXPASS) return null;
  return input.slice(0, end);
}

function verifyHash(host: ChkpwdHost, user: string, password: string, hash: string, nullok: boolean): number {
  if (hash === '') return nullok ? PamReturn.SUCCESS : PamReturn.AUTH_ERR;
  if (hash.startsWith('!') || hash.startsWith('*')) return PamReturn.AUTH_ERR;
  return host.passwordMatches(user, password) ? PamReturn.SUCCESS : PamReturn.AUTH_ERR;
}

export function runUnixChkpwd(args: readonly string[], host: ChkpwdHost): ChkpwdRun {
  if (host.stdinIsTerminal || args.length !== 2) {
    host.log('notice', `inappropriate use of Unix helper binary [UID=${host.uid}]`);
    host.sleep(10);
    return {
      output: '',
      stderr: 'This binary is not designed for running in this way\n-- the system administrator has been informed',
      exitCode: PamReturn.SYSTEM_ERR,
    };
  }
  const [user, option] = args;
  if (option === 'chkexpiry') {
    const account = host.account(user);
    if (account === null) {
      host.log('err', `could not obtain user info (${user})`);
      return { output: '-1', stderr: '', exitCode: PamReturn.USER_UNKNOWN };
    }
    if (account.shadow === null) return { output: '-1', stderr: '', exitCode: PamReturn.SUCCESS };
    const expiry = shadowExpiry(account.shadow, host.today());
    return { output: String(expiry.daysLeft), stderr: '', exitCode: expiry.code };
  }
  if (option !== 'nullok' && option !== 'nonull') return { output: '', stderr: '', exitCode: PamReturn.SYSTEM_ERR };
  const nullok = option === 'nullok';
  let password = firstPassword(host.stdin);
  if (password === null) {
    host.log('debug', 'no password supplied');
    password = '';
  }
  const blank = password === '';
  const account = host.account(user);
  let code: number;
  if (account === null || account.hash === null) {
    host.log('notice', 'check pass; user unknown');
    code = PamReturn.USER_UNKNOWN;
  } else {
    code = verifyHash(host, user, password, account.hash, nullok);
  }
  if (code === PamReturn.SUCCESS) return { output: '', stderr: '', exitCode: PamReturn.SUCCESS };
  if (!nullok || !blank) host.log('notice', `password check failed for user (${user})`);
  return { output: '', stderr: '', exitCode: code === PamReturn.USER_UNKNOWN ? PamReturn.AUTHINFO_UNAVAIL : PamReturn.AUTH_ERR };
}
