import { strtolWhole } from '@/network/core/CRuntime';
import { IAM_PATHS } from '../iam/fs/IamPaths';
import { SHADOW_PASSWD_STRING, type ShadowRecord } from './AccountRecords';
import { AccountSession, DAY_MS, dateText, E_USAGE, longOptions, runTool, type ShadowToolHost, type ShadowToolResult, type ToolInput } from './AccountSession';

const PROGRAM = 'chage';
const E_NOPERM = 1;
const E_SHADOW_NOTFOUND = 15;
const NEVER_EXPIRES_FROM = 10000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const CHAGE_USAGE = `${[
  `Usage: ${PROGRAM} [options] LOGIN`, '', 'Options:',
  '  -d, --lastday LAST_DAY        set date of last password change to LAST_DAY',
  '  -E, --expiredate EXPIRE_DATE  set account expiration date to EXPIRE_DATE',
  '  -h, --help                    display this help message and exit',
  '  -i, --iso8601                 use YYYY-MM-DD when printing dates',
  '  -I, --inactive INACTIVE       set password inactive after expiration',
  '                                to INACTIVE',
  '  -l, --list                    show account aging information',
  '  -m, --mindays MIN_DAYS        set minimum number of days before password',
  '                                change to MIN_DAYS',
  '  -M, --maxdays MAX_DAYS        set maximum number of days before password',
  '                                change to MAX_DAYS',
  '  -R, --root CHROOT_DIR         directory to chroot into',
  '  -W, --warndays WARN_DAYS      set expiration warning days to WARN_DAYS', '',
].join('\n')}\n`;

const LONG = longOptions([
  ['lastday', 'd', true], ['expiredate', 'E', true], ['help', 'h', false], ['inactive', 'I', true], ['list', 'l', false], ['mindays', 'm', true],
  ['maxdays', 'M', true], ['root', 'R', true], ['warndays', 'W', true], ['iso8601', 'i', false],
]);

const PUBLISHED = { lastChange: 'lastChange', min: 'minDays', max: 'maxDays', warn: 'warnDays', inactive: 'inactiveDays', expire: 'expireDate' } as const;

type Aging = Pick<ShadowRecord, 'lastChange' | 'min' | 'max' | 'warn' | 'inactive' | 'expire'>;

const NUMBERS = { I: 'inactive', m: 'min', M: 'max', W: 'warn' } as const;
const DATES = { d: 'lastChange', E: 'expire' } as const;

function report(session: AccountSession, aging: Aging, iso: boolean): void {
  const { lastChange, min, max, warn, inactive, expire } = aging;
  const shown = (day: number): string => {
    const text = new Date(day * DAY_MS).toISOString().slice(0, 10);
    return iso ? text : `${MONTHS[Number(text.slice(5, 7)) - 1]} ${text.slice(8)}, ${text.slice(0, 4)}`;
  };
  const mustChange = 'password must be changed';
  const never = lastChange < 0 || max >= NEVER_EXPIRES_FROM || max < 0;
  session.print(`Last password change\t\t\t\t\t: ${lastChange < 0 ? 'never' : lastChange === 0 ? mustChange : shown(lastChange)}`);
  session.print(`Password expires\t\t\t\t\t: ${lastChange === 0 ? mustChange : never ? 'never' : shown(lastChange + max)}`);
  session.print(`Password inactive\t\t\t\t\t: ${lastChange === 0 ? mustChange : never || inactive < 0 ? 'never' : shown(lastChange + max + inactive)}`);
  session.print(`Account expires\t\t\t\t\t\t: ${expire < 0 ? 'never' : shown(expire)}`);
  session.print(`Minimum number of days between password change\t\t: ${min}`);
  session.print(`Maximum number of days between password change\t\t: ${max}`);
  session.print(`Number of days of warning before password expires\t: ${warn}`);
}

function askFields(session: AccountSession, aging: Aging): Aging | null {
  session.print('Enter the new value, or press ENTER for the default\n');
  const number = (label: string, current: number): number | null => {
    const value = strtolWhole(session.editField(label, String(current)), 0);
    return value === null || value < -1 ? null : value;
  };
  const date = (label: string, current: number): number | null => {
    const text = session.editField(label, current === -1 ? '-1' : dateText(current));
    if (text === '-1') return -1;
    const value = session.dayNumber(text);
    return value === null || value <= -1 ? null : value;
  };
  const next = { ...aging };
  const steps: [keyof Aging, () => number | null][] = [
    ['min', () => number('Minimum Password Age', aging.min)], ['max', () => number('Maximum Password Age', aging.max)],
    ['lastChange', () => date('Last Password Change (YYYY-MM-DD)', aging.lastChange)], ['warn', () => number('Password Expiration Warning', aging.warn)],
    ['inactive', () => number('Password Inactive', aging.inactive)], ['expire', () => date('Account Expiration Date (YYYY-MM-DD)', aging.expire)],
  ];
  for (const [key, step] of steps) {
    const value = step();
    if (value === null) return null;
    next[key] = value;
  }
  return next;
}

function main(session: AccountSession, args: readonly string[]): void {
  const usage = (status: number): never => session.usage(status, CHAGE_USAGE);
  const { seen, operands } = session.options(args, 'd:E:hiI:lm:M:R:W:', LONG, usage);
  session.applyRoots(seen);
  const wanted: Partial<Aging> = {};
  for (const { letter, argument } of seen) {
    if (letter === 'h') usage(0);
    const dated = DATES[letter as keyof typeof DATES];
    const numbered = NUMBERS[letter as keyof typeof NUMBERS];
    if (dated === undefined && numbered === undefined) continue;
    const value = dated === undefined ? strtolWhole(argument, 0) : session.dayNumber(argument);
    if (value === null || value < -1) {
      session.complain(dated === undefined ? `invalid numeric argument '${argument}'` : `invalid date '${argument}'`);
      usage(E_USAGE);
    }
    wanted[dated ?? numbered] = value as number;
  }
  session.settleOptions();
  if (operands.length !== 1) usage(E_USAGE);
  const lists = seen.some(({ letter }) => letter === 'l');
  const changes = Object.keys(wanted).length > 0;
  if (lists && changes) {
    session.complain('do not include "l" with other flags');
    usage(E_USAGE);
  }
  const caller = session.host.caller();
  if (caller.uid !== 0 && !lists) session.fail(E_NOPERM, 'Permission denied.');
  if (!session.present('shadow')) session.fail(E_SHADOW_NOTFOUND, 'the shadow password file is not present');
  if (!lists) {
    session.open('passwd', E_NOPERM);
    session.open('shadow', E_NOPERM);
  }
  const [name] = operands;
  const user = session.passwd.locate(name);
  if (user === undefined) session.fail(E_NOPERM, `user '${name}' does not exist in ${session.shown(IAM_PATHS.passwd)}`);
  const shadow = session.shadow.locate(name);
  const current: Aging = shadow ?? { lastChange: -1, min: -1, max: -1, warn: -1, inactive: -1, expire: -1 };
  if (lists) {
    if (caller.uid !== 0 && caller.uid !== user.uid) session.fail(E_NOPERM, 'Permission denied.');
    report(session, current, seen.some(({ letter }) => letter === 'i'));
    return;
  }
  let next: Aging = { ...current, ...wanted };
  if (!changes) {
    session.print(`Changing the aging information for ${name}`);
    next = askFields(session, current) ?? session.fail(E_NOPERM, 'error changing fields');
  }
  if (shadow === undefined) session.passwd.update({ ...user, passwd: SHADOW_PASSWD_STRING });
  const { lastChange, min, max, warn, inactive, expire } = next;
  session.shadow.update({ ...(shadow ?? { name, passwd: user.passwd, flag: '' }), lastChange, min, max, warn, inactive, expire });
  const changedFields = (Object.keys(PUBLISHED) as (keyof Aging)[]).filter((key) => next[key] !== current[key]);
  session.announce({
    topic: 'linux.iam.user.aging-changed',
    payload: {
      deviceId: session.host.deviceId, username: name, uid: user.uid, changedFields: (changes ? Object.keys(wanted) as (keyof Aging)[] : changedFields).map((field) => PUBLISHED[field]),
      lastChange, minDays: min, maxDays: max, warnDays: warn, inactiveDays: inactive, expireDate: expire,
    },
  });
  session.commit();
  session.log(`changed password expiry for ${name}`);
}

export function runChage(host: ShadowToolHost, args: readonly string[], input?: ToolInput): ShadowToolResult {
  return runTool(PROGRAM, host, (session) => main(session, args), input);
}
