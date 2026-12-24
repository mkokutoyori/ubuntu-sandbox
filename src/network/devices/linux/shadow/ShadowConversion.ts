import { IAM_PATHS } from '../iam/fs/IamPaths';
import { SHADOW_PASSWD_STRING, type ShadowRecord } from './AccountRecords';
import { AccountSession, E_USAGE, longOptions, runTool, type ShadowToolHost, type ShadowToolResult } from './AccountSession';

const E_PWDBUSY = 5;
const E_FAILURE = 3;
const E_MISSING = 4;
const E_NOT_OPENED = 1;
const LONG = longOptions([['help', 'h', false], ['root', 'R', true]]);

export type ConversionProgram = 'pwconv' | 'pwunconv' | 'grpconv' | 'grpunconv';

export const conversionUsage = (program: ConversionProgram): string => `${[
  `Usage: ${program} [options]`, '', 'Options:',
  '  -h, --help                    display this help message and exit',
  '  -R, --root CHROOT_DIR         directory to chroot into', '',
].join('\n')}\n`;

export function agingDefaults(session: AccountSession): Omit<ShadowRecord, 'name' | 'passwd'> {
  return {
    lastChange: session.today() || -1, min: session.number('PASS_MIN_DAYS', -1), max: session.number('PASS_MAX_DAYS', -1),
    warn: session.number('PASS_WARN_AGE', -1), inactive: -1, expire: -1, flag: '',
  };
}

function hidePasswords(session: AccountSession): void {
  session.open('passwd', E_PWDBUSY, false, E_MISSING);
  session.open('shadow', E_PWDBUSY, false, E_FAILURE);
  for (const orphan of session.shadow.records.filter(({ name }) => session.passwd.locate(name) === undefined)) session.shadow.remove(orphan);
  for (const user of session.passwd.records) {
    const known = session.shadow.locate(user.name);
    if (known !== undefined && user.passwd === SHADOW_PASSWD_STRING) continue;
    session.shadow.update({ ...agingDefaults(session), ...known, name: user.name, passwd: user.passwd, lastChange: session.today() || -1 });
    session.passwd.update({ ...user, passwd: SHADOW_PASSWD_STRING });
  }
  session.commit();
  const backup = session.real(`${IAM_PATHS.passwd}-`);
  if (session.host.vfs.exists(backup)) session.host.vfs.chmod(backup, 0o600);
}

function revealPasswords(session: AccountSession): void {
  if (!session.present('shadow')) return;
  session.open('passwd', E_PWDBUSY, false, E_NOT_OPENED);
  session.open('shadow', E_PWDBUSY, false, E_NOT_OPENED);
  for (const user of session.passwd.records) {
    const known = session.shadow.locate(user.name);
    if (known !== undefined) session.passwd.update({ ...user, passwd: user.passwd === SHADOW_PASSWD_STRING ? known.passwd : user.passwd });
  }
  session.commit();
  session.delete('shadow');
}

function hideGroupPasswords(session: AccountSession): void {
  session.open('group', E_PWDBUSY, false, E_NOT_OPENED);
  session.open('gshadow', E_PWDBUSY, false, E_NOT_OPENED);
  for (const orphan of session.gshadow.records.filter(({ name }) => session.group.locate(name) === undefined)) session.gshadow.remove(orphan);
  for (const group of session.group.records) {
    const known = session.gshadow.locate(group.name);
    const passwd = known === undefined || group.passwd !== SHADOW_PASSWD_STRING ? group.passwd : known.passwd;
    session.gshadow.update({ name: group.name, passwd, admins: known?.admins ?? [], members: [...group.members] });
    session.group.update({ ...group, passwd: SHADOW_PASSWD_STRING });
  }
  session.commit();
}

function revealGroupPasswords(session: AccountSession): void {
  if (!session.present('gshadow')) return;
  session.open('group', E_PWDBUSY, false, E_NOT_OPENED);
  session.open('gshadow', E_PWDBUSY, false, E_NOT_OPENED);
  for (const group of session.group.records) {
    const known = session.gshadow.locate(group.name);
    if (known !== undefined && group.passwd === SHADOW_PASSWD_STRING) session.group.update({ ...group, passwd: known.passwd });
  }
  session.commit();
  session.delete('gshadow');
}

const CONVERSIONS: Readonly<Record<ConversionProgram, (session: AccountSession) => void>> = {
  pwconv: hidePasswords, pwunconv: revealPasswords, grpconv: hideGroupPasswords, grpunconv: revealGroupPasswords,
};

export function runConversion(program: ConversionProgram, host: ShadowToolHost, args: readonly string[]): ShadowToolResult {
  return runTool(program, host, (session) => {
    const usage = (status: number): never => session.usage(status, conversionUsage(program));
    const { seen, operands } = session.options(args, 'hR:', LONG, usage);
    session.applyRoots(seen);
    if (seen.some(({ letter }) => letter === 'h')) usage(0);
    session.settleOptions();
    if (operands.length > 0) usage(E_USAGE);
    CONVERSIONS[program](session);
  });
}

