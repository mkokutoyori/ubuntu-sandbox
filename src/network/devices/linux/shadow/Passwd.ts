import { strtolWhole } from '@/network/core/CRuntime';
import type { PasswdRecord, ShadowRecord } from './AccountRecords';
import { AccountSession, DAY_MS, E_USAGE, longOptions, runTool, type ShadowToolHost, type ShadowToolResult } from './AccountSession';

const PROGRAM = 'passwd';
const E_NOPERM = 1;
const E_FAILURE = 3;
const E_MISSING = 4;
const E_PWDBUSY = 5;
const E_BAD_ARG = 6;

export const PASSWD_USAGE = `${[
  `Usage: ${PROGRAM} [options] [LOGIN]`, '', 'Options:',
  '  -a, --all                     report password status on all accounts',
  '  -d, --delete                  delete the password for the named account',
  '  -e, --expire                  force expire the password for the named account',
  '  -h, --help                    display this help message and exit',
  '  -k, --keep-tokens             change password only if expired',
  '  -i, --inactive INACTIVE       set password inactive after expiration',
  '                                to INACTIVE',
  '  -l, --lock                    lock the password of the named account',
  '  -n, --mindays MIN_DAYS        set minimum number of days before password',
  '                                change to MIN_DAYS',
  '  -q, --quiet                   quiet mode',
  '  -r, --repository REPOSITORY   change password in REPOSITORY repository',
  '  -R, --root CHROOT_DIR         directory to chroot into',
  '  -S, --status                  report password status on the named account',
  '  -u, --unlock                  unlock the password of the named account',
  '  -w, --warndays WARN_DAYS      set expiration warning days to WARN_DAYS',
  '  -x, --maxdays MAX_DAYS        set maximum number of days before password',
  '                                change to MAX_DAYS', '',
].join('\n')}\n`;

const LONG = longOptions([
  ['all', 'a', false], ['delete', 'd', false], ['expire', 'e', false], ['help', 'h', false], ['inactive', 'i', true], ['keep-tokens', 'k', false],
  ['lock', 'l', false], ['mindays', 'n', true], ['quiet', 'q', false], ['repository', 'r', true], ['root', 'R', true], ['status', 'S', false],
  ['unlock', 'u', false], ['warndays', 'w', true], ['maxdays', 'x', true],
]);

const CHANGING = ['d', 'e', 'i', 'l', 'n', 'u', 'w', 'x'];
const DAY_FIELDS = { i: 'inactive', n: 'min', w: 'warn', x: 'max' } as const;

export interface PasswordDialogueRequest { readonly user: string; readonly quiet: boolean; readonly onlyIfExpired: boolean }

function status(secret: string): string {
  if (/^[*!]/.test(secret)) return 'L';
  return secret === '' ? 'NP' : 'P';
}

function printStatus(session: AccountSession, user: PasswdRecord): void {
  const shadow = session.present('shadow') ? session.shadow.locate(user.name) : undefined;
  if (shadow === undefined) {
    session.print(`${user.name} ${status(user.passwd)}`);
    return;
  }
  const [year, month, day] = new Date(shadow.lastChange * DAY_MS).toISOString().slice(0, 10).split('-');
  session.print(`${user.name} ${status(shadow.passwd)} ${month}/${day}/${year} ${shadow.min} ${shadow.max} ${shadow.warn} ${shadow.inactive}`);
}

function newSecret(session: AccountSession, has: (letter: string) => boolean, current: string): string {
  let secret = has('d') ? '' : current;
  if (has('u') && secret.startsWith('!')) {
    if (secret === '!') {
      session.fail(E_FAILURE, 'unlocking the password would result in a passwordless account.\nYou should set a password with usermod -p to unlock the password of this account.');
    }
    secret = secret.slice(1);
  }
  return has('l') && !secret.startsWith('!') ? `!${secret}` : secret;
}

function main(session: AccountSession, args: readonly string[], change: (request: PasswordDialogueRequest) => void): void {
  const usage = (code: number): never => session.usage(code, PASSWD_USAGE);
  const { seen, operands } = session.options(args, 'adehi:kln:qr:R:Suw:x:', LONG, usage, E_BAD_ARG);
  session.applyRoots(seen);
  const days: Partial<Record<(typeof DAY_FIELDS)[keyof typeof DAY_FIELDS], number>> = {};
  for (const { letter, argument } of seen) {
    if (letter === 'h') usage(0);
    if (letter === 'r' && argument !== 'files') session.fail(E_BAD_ARG, `repository ${argument} not supported`);
    if (letter in DAY_FIELDS) {
      const value = strtolWhole(argument, 0);
      if (value === null || value < -1) {
        session.complain(`invalid numeric argument '${argument}'`);
        usage(E_BAD_ARG);
      }
      days[DAY_FIELDS[letter as keyof typeof DAY_FIELDS]] = value as number;
    }
  }
  session.settleOptions();
  const has = (letter: string): boolean => seen.some((option) => option.letter === letter);
  const changing = CHANGING.some(has);
  const caller = session.host.caller();
  const amRoot = caller.uid === 0;
  if (operands.length > 1) usage(E_USAGE);
  if (has('a')) {
    if (changing || !has('S') || operands.length > 0) usage(E_USAGE);
    if (!amRoot) session.fail(E_NOPERM, 'Permission denied.');
    for (const user of session.passwd.records) printStatus(session, user);
    return;
  }
  if ((changing && operands.length === 0) || (has('S') && has('k')) || (changing && (has('S') || has('k')))) usage(E_USAGE);
  if (changing && !amRoot) session.fail(E_NOPERM, 'Permission denied.');
  const name = operands[0] ?? caller.name;
  const user = session.passwd.locate(name);
  if (user === undefined) session.fail(E_NOPERM, `user '${name}' does not exist`);
  if (!amRoot && user.uid !== caller.uid) {
    session.log(`passwd: can't view or modify password information for ${name}`, 'warning');
    session.fail(E_NOPERM, `You may not view or modify password information for ${name}.`);
  }
  if (has('S')) {
    printStatus(session, user);
    return;
  }
  if (!changing) {
    change({ user: name, quiet: has('q'), onlyIfExpired: has('k') });
    return;
  }
  const shadow = session.present('shadow') ? session.shadow.locate(name) : undefined;
  if (shadow === undefined) session.open('passwd', E_PWDBUSY, false, E_MISSING);
  else session.open('shadow', E_PWDBUSY, false, E_FAILURE);
  if (shadow === undefined) session.passwd.update({ ...user, passwd: newSecret(session, has, user.passwd) });
  else {
    const next: ShadowRecord = { ...shadow, ...days, passwd: newSecret(session, has, shadow.passwd) };
    if (has('e')) next.lastChange = 0;
    session.shadow.update(next);
    const changedFields = [...Object.keys(days), ...(has('e') ? ['lastChange'] : [])];
    if (changedFields.length > 0) {
      session.announce({
        topic: 'linux.iam.user.aging-changed',
        payload: {
          deviceId: session.host.deviceId, username: name, uid: user.uid, changedFields, lastChange: next.lastChange, minDays: next.min, maxDays: next.max,
          warnDays: next.warn, inactiveDays: next.inactive, expireDate: next.expire,
        },
      });
    }
  }
  if (has('l') || has('u')) {
    session.announce({ topic: 'linux.iam.user.lock-state-changed', payload: { deviceId: session.host.deviceId, username: name, uid: user.uid, locked: has('l') } });
  }
  if (has('d') || has('e')) {
    session.announce({ topic: 'linux.iam.user.password-changed', payload: { deviceId: session.host.deviceId, username: name, uid: user.uid, disabled: has('e') } });
  }
  session.commit();
  session.log(`password for '${name}' changed by '${caller.name}'`);
  if (!has('q')) session.print(`${PROGRAM}: password expiry information changed.`);
}

export function runPasswd(host: ShadowToolHost, args: readonly string[], change: (request: PasswordDialogueRequest) => ShadowToolResult): ShadowToolResult {
  let changed: ShadowToolResult | null = null;
  const result = runTool(PROGRAM, host, (session) => main(session, args, (request) => { changed = change(request); }));
  return changed ?? result;
}
