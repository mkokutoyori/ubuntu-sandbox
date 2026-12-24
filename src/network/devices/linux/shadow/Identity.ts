import { IAM_PATHS } from '../iam/fs/IamPaths';
import type { PasswdRecord } from './AccountRecords';
import { AccountSession, E_USAGE, longOptions, runTool, type ShadowToolHost, type ShadowToolResult, type ToolInput } from './AccountSession';

const E_NOPERM = 1;
const GECOS_LIMIT = 80;
const EXTRAUSERS = '\u0003';
const EDIT_NOTICE = 'Enter the new value, or press ENTER for the default';

export const CHFN_USAGE = `${[
  'Usage: chfn [options] [LOGIN]', '', 'Options:',
  "  -f, --full-name FULL_NAME     change user's full name",
  "  -h, --home-phone HOME_PHONE   change user's home phone number",
  "  -o, --other OTHER_INFO        change user's other GECOS information",
  "  -r, --room ROOM_NUMBER        change user's room number",
  '  -R, --root CHROOT_DIR         directory to chroot into',
  '  -u, --help                    display this help message and exit',
  "  -w, --work-phone WORK_PHONE   change user's office phone number",
  '      --extrausers              Use the extra users database', '',
].join('\n')}\n`;

export const CHSH_USAGE = `${[
  'Usage: chsh [options] [LOGIN]', '', 'Options:',
  '  -h, --help                    display this help message and exit',
  '  -R, --root CHROOT_DIR         directory to chroot into',
  '  -s, --shell SHELL             new login shell for the user account', '',
].join('\n')}\n`;

const CHFN_LONG = longOptions([
  ['full-name', 'f', true], ['home-phone', 'h', true], ['other', 'o', true], ['room', 'r', true], ['root', 'R', true], ['help', 'u', false],
  ['work-phone', 'w', true], ['extrausers', EXTRAUSERS, false],
]);
const CHSH_LONG = longOptions([['help', 'h', false], ['root', 'R', true], ['shell', 's', true]]);

function holds(text: string, illegal: RegExp): 'illegal' | 'unprintable' | 'valid' {
  if (illegal.test(text)) return 'illegal';
  return /^[\x20-\x7e]*$/.test(text) ? 'valid' : 'unprintable';
}

const FIELD_SEPARATORS = /[:,=\n]/;

function accountOf(session: AccountSession, named: string | undefined): PasswdRecord {
  if (named !== undefined) return session.passwd.locate(named) ?? session.fail(E_NOPERM, `user '${named}' does not exist`);
  const { uid, name } = session.host.caller();
  const own = session.passwd.records.find((record) => record.uid === uid && record.name === name) ?? session.passwd.records.find((record) => record.uid === uid);
  if (own !== undefined) return own;
  session.log(`Cannot determine the user name of the caller (UID ${uid})`, 'warning');
  return session.fail(E_NOPERM, 'Cannot determine your user name.');
}

function changeAccount(session: AccountSession, user: PasswdRecord, change: Partial<PasswdRecord>, changedFields: string[]): void {
  session.open('passwd', E_NOPERM, true);
  if (session.passwd.locate(user.name) === undefined) session.fail(E_NOPERM, `user '${user.name}' does not exist in ${session.shown(IAM_PATHS.passwd)}`);
  const next = { ...user, ...change };
  session.passwd.update(next);
  if (change.gecos !== undefined) {
    session.announce({ topic: 'linux.iam.user.gecos-changed', payload: { deviceId: session.host.deviceId, username: user.name, uid: user.uid, gecos: next.gecos } });
  } else {
    session.announce({ topic: 'linux.iam.user.modified', payload: { deviceId: session.host.deviceId, username: user.name, uid: user.uid, changedFields } });
  }
  session.commit();
}

interface Gecos { full: string; room: string; work: string; home: string; other: string }

const GECOS_LETTERS = { f: 'full', r: 'room', w: 'work', h: 'home', o: 'other' } as const;
type GecosLetter = keyof typeof GECOS_LETTERS;

function splitGecos(gecos: string): Gecos {
  const extra: string[] = [];
  let rest: string[] | null = gecos.split(',');
  const next = (): string => {
    while (rest !== null) {
      const [first, ...following] = rest;
      rest = following.length === 0 ? null : following;
      if (!first.includes('=')) return first;
      extra.push(first);
    }
    return '';
  };
  const [full, room, work, home] = [next(), next(), next(), next()];
  return { full, room, work, home, other: [...extra, ...(rest === null ? [] : [(rest as string[]).join(',')])].join(',') };
}

function mayChange(session: AccountSession, letter: GecosLetter): boolean {
  if (session.host.caller().uid === 0) return true;
  if (letter === 'o') return false;
  const configured = session.setting('CHFN_RESTRICT') ?? '';
  const allowed = configured === 'yes' ? 'rwh' : configured === 'no' ? 'frwh' : configured;
  return allowed.includes(letter);
}

function askGecos(session: AccountSession, current: Gecos): Gecos {
  session.print(EDIT_NOTICE);
  const field = (letter: GecosLetter, label: string): string => {
    if (mayChange(session, letter)) return session.editField(label, current[GECOS_LETTERS[letter]]);
    session.print(`\t${label}: ${current.full}`);
    return current[GECOS_LETTERS[letter]];
  };
  const next = { ...current, full: field('f', 'Full Name') };
  next.room = field('r', 'Room Number');
  next.work = field('w', 'Work Phone');
  next.home = field('h', 'Home Phone');
  if (session.host.caller().uid === 0) next.other = field('o', 'Other');
  return next;
}

function checkGecos(session: AccountSession, { full, room, work, home, other }: Gecos): void {
  const named = (text: string, foreign: string, invalid: string): void => {
    const verdict = holds(text, FIELD_SEPARATORS);
    if (verdict === 'unprintable') session.complain(`${foreign}: '${text}'`);
    if (verdict === 'illegal') session.fail(E_NOPERM, `${invalid}: '${text}'`);
  };
  named(full, 'name with non-ASCII characters', 'invalid name');
  named(room, 'room number with non-ASCII characters', 'invalid room number');
  if (holds(work, FIELD_SEPARATORS) !== 'valid') session.fail(E_NOPERM, `invalid work phone: '${work}'`);
  if (holds(home, FIELD_SEPARATORS) !== 'valid') session.fail(E_NOPERM, `invalid home phone: '${home}'`);
  const verdict = holds(other, /[:\n]/);
  if (verdict === 'unprintable') session.complain(`'${other}' contains non-ASCII characters`);
  if (verdict === 'illegal') session.fail(E_NOPERM, `'${other}' contains illegal characters`);
  if (new TextEncoder().encode([full, room, work, home, other].join('')).length > GECOS_LIMIT) session.fail(E_NOPERM, 'fields too long');
}

function chfn(session: AccountSession, args: readonly string[]): void {
  const usage = (status: number): never => session.usage(status, CHFN_USAGE);
  const { seen, operands } = session.options(args, 'f:h:o:r:R:uw:', CHFN_LONG, usage);
  session.applyRoots(seen);
  const wanted: Partial<Gecos> = {};
  for (const { letter, argument } of seen) {
    if (letter === 'u') usage(0);
    if (letter === EXTRAUSERS) session.useExtraUsers();
    if (!(letter in GECOS_LETTERS)) continue;
    if (!mayChange(session, letter as GecosLetter)) session.fail(E_NOPERM, 'Permission denied.');
    wanted[GECOS_LETTERS[letter as GecosLetter]] = argument;
  }
  session.settleOptions();
  const user = accountOf(session, operands[0]);
  const caller = session.host.caller();
  if (caller.uid !== 0 && user.uid !== caller.uid) session.fail(E_NOPERM, 'Permission denied.');
  session.authenticate('chfn', E_NOPERM);
  let next: Gecos = { ...splitGecos(user.gecos), ...wanted };
  if (Object.keys(wanted).length === 0) {
    session.print(`Changing the user information for ${user.name}`);
    next = askGecos(session, next);
  }
  checkGecos(session, next);
  const { full, room, work, home, other } = next;
  changeAccount(session, user, { gecos: `${full},${room},${work},${home}${other === '' ? '' : `,${other}`}` }, ['gecos']);
  session.log(`changed user '${user.name}' information`);
}

function chsh(session: AccountSession, args: readonly string[]): void {
  const usage = (status: number): never => session.usage(status, CHSH_USAGE);
  const { seen, operands } = session.options(args, 'hR:s:', CHSH_LONG, usage);
  session.applyRoots(seen);
  let shell: string | null = null;
  for (const { letter, argument } of seen) {
    if (letter === 'h') usage(0);
    if (letter === 's') shell = argument;
  }
  session.settleOptions();
  if (operands.length > 1) usage(E_USAGE);
  const user = accountOf(session, operands[0]);
  const caller = session.host.caller();
  const { vfs } = session.host;
  const listed = (path: string): boolean =>
    (vfs.readFile(session.real('/etc/shells')) ?? '').split('\n').some((line) => !line.startsWith('#') && line === path);
  if (caller.uid !== 0 && (user.uid !== caller.uid || !listed(user.shell))) {
    session.log(`can't change shell for '${user.name}'`, 'warning');
    session.warn(`You may not change the shell for '${user.name}'.`);
    session.fail(E_NOPERM);
  }
  session.authenticate('chsh', E_NOPERM);
  if (shell === null) {
    session.print(`Changing the login shell for ${user.name}`);
    session.print(EDIT_NOTICE);
    shell = session.editField('Login Shell', user.shell);
  }
  if (holds(shell, FIELD_SEPARATORS) !== 'valid') session.fail(E_NOPERM, `Invalid entry: ${shell}`);
  const inode = shell === '' ? null : vfs.resolveInode(vfs.normalizePath(session.real(shell), session.host.workingDirectory()));
  const runnable = inode !== null && (inode.permissions & 0o111) !== 0;
  if (caller.uid !== 0 && (!listed(shell) || !runnable)) session.fail(E_NOPERM, `${shell} is an invalid shell`);
  if (inode === null) session.complain(`Warning: ${shell} does not exist`);
  else if (!runnable) session.complain(`Warning: ${shell} is not executable`);
  changeAccount(session, user, { shell }, ['shell']);
  session.log(`changed user '${user.name}' shell to '${shell}'`);
}

export const runChfn = (host: ShadowToolHost, args: readonly string[], input?: ToolInput): ShadowToolResult =>
  runTool('chfn', host, (session) => chfn(session, args), input);
export const runChsh = (host: ShadowToolHost, args: readonly string[], input?: ToolInput): ShadowToolResult =>
  runTool('chsh', host, (session) => chsh(session, args), input);
