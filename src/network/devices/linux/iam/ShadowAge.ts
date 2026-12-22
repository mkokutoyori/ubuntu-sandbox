export interface ShadowAgeRecord {
  readonly lastChange: number;
  readonly min: number;
  readonly max: number;
  readonly warn: number;
  readonly inactive: number;
  readonly expire: number;
}

const INFINITE_MAX_DAYS = 10000;

export function isExpired(passwdField: string, shadow: ShadowAgeRecord | null, today: number): 0 | 1 | 2 | 3 {
  if (shadow === null) return 0;
  if (shadow.expire > 0 && today >= shadow.expire) return 3;
  if (shadow.lastChange === 0 && passwdField === 'x') return 1;
  if (shadow.lastChange > 0 && shadow.max >= 0 && shadow.inactive >= 0 && today >= shadow.lastChange + shadow.max + shadow.inactive) return 2;
  if (shadow.lastChange === -1 || shadow.max === -1 || shadow.max >= INFINITE_MAX_DAYS) return 0;
  return today >= shadow.lastChange + shadow.max ? 1 : 0;
}

export function ageCheck(shadow: ShadowAgeRecord | null, today: number): string | null {
  if (shadow === null || shadow.lastChange === -1 || shadow.max === -1 || shadow.warn === -1) return null;
  if (shadow.lastChange === 0) return 'You must change your password.';
  const remain = shadow.lastChange + shadow.max - today;
  if (remain > shadow.warn) return null;
  if (remain > 1) return `Your password will expire in ${remain} days.`;
  if (remain === 1) return 'Your password will expire tomorrow.';
  if (remain === 0) return 'Your password will expire today.';
  return null;
}

const EXPIRY_USAGE = [
  'Usage: expiry [options]',
  '',
  'Options:',
  "  -c, --check                   check the user's password expiration",
  "  -f, --force                   force password change if the user's password",
  '                                is expired',
  '  -h, --help                    display this help message and exit',
  '',
  '',
].join('\n');

const EXPIRED_MESSAGES: Readonly<Record<1 | 2 | 3, string>> = {
  1: 'Your password has expired.',
  2: 'Your password is inactive.',
  3: 'Your login has expired.',
};

export interface ExpiryHost {
  account(): { name: string; passwdField: string; shadow: ShadowAgeRecord | null } | null;
  today(): number;
  changePassword(user: string): { output: string; exitCode: number };
}

export interface ExpiryRun { output: string; stderr: string; exitCode: number }

export function runExpiry(args: readonly string[], host: ExpiryHost): ExpiryRun {
  const usage = (status: number, before = ''): ExpiryRun => (status === 0
    ? { output: EXPIRY_USAGE.replace(/\n$/, ''), stderr: '', exitCode: 0 }
    : { output: '', stderr: `${before}${EXPIRY_USAGE}`.replace(/\n$/, ''), exitCode: status });
  let check = false;
  let force = false;
  let index = 0;
  for (; index < args.length; index++) {
    const word = args[index];
    if (word === '--') { index++; break; }
    if (word === '--check') { check = true; continue; }
    if (word === '--force') { force = true; continue; }
    if (word === '--help') return usage(0);
    if (word.startsWith('--')) return usage(2, `expiry: unrecognized option '${word}'\n`);
    if (!word.startsWith('-') || word === '-') break;
    for (const letter of word.slice(1)) {
      if (letter === 'c') check = true;
      else if (letter === 'f') force = true;
      else if (letter === 'h') return usage(0);
      else return usage(2, `expiry: invalid option -- '${letter}'\n`);
    }
  }
  if (!check && !force) return usage(2);
  if (check && force) return usage(2, 'expiry: options -c and -f conflict\n');
  if (index < args.length) return usage(2, `expiry: unexpected argument: ${args[index]}\n`);
  const account = host.account();
  if (account === null) return { output: '', stderr: 'expiry: Cannot determine your user name.', exitCode: 10 };
  const today = host.today();
  const status = isExpired(account.passwdField, account.shadow, today);
  if (check) return { output: ageCheck(account.shadow, today) ?? '', stderr: '', exitCode: status };
  if (account.shadow === null || status === 0) return { output: '', stderr: '', exitCode: 0 };
  const shadow = account.shadow;
  if (status > 1 || shadow.max < shadow.min) {
    return { output: `${EXPIRED_MESSAGES[status]}  Contact the system administrator.`, stderr: '', exitCode: 1 };
  }
  const changed = host.changePassword(account.name);
  const output = [`${EXPIRED_MESSAGES[status]}  Choose a new password.`, changed.output].filter((part) => part !== '').join('\n');
  return { output, stderr: '', exitCode: changed.exitCode === 0 ? 0 : 1 };
}
