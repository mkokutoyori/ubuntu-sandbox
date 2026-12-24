import { isValidName, NAME_MAX_LENGTH, SHADOW_PASSWD_STRING, type FileEntry, type RecordFile } from './AccountRecords';
import { AccountSession, longOptions, runTool, type OptionSeen, type ShadowToolHost, type ShadowToolResult, type ToolInput } from './AccountSession';
import { agingDefaults } from './ShadowConversion';

const E_USAGE = 1;
const E_BADENTRY = 2;
const E_CANTOPEN = 3;
const E_CANTLOCK = 4;

const READ_ONLY_LINES = [
  '  -r, --read-only               display errors and warnings', '                                but do not change files',
  '  -R, --root CHROOT_DIR         directory to chroot into', '  -s, --sort                    sort entries by UID', '',
];

export const PWCK_USAGE = `${[
  'Usage: pwck [options] [passwd [shadow]]', '', 'Options:',
  '  -b, --badnames                allow bad names',
  '  -h, --help                    display this help message and exit',
  '  -q, --quiet                   report errors only', ...READ_ONLY_LINES,
].join('\n')}\n`;

export const GRPCK_USAGE = `${[
  'Usage: grpck [options] [group [gshadow]]', '', 'Options:',
  '  -h, --help                    display this help message and exit', ...READ_ONLY_LINES,
].join('\n')}\n`;

const PWCK_LONG = longOptions([['badnames', 'b', false], ['help', 'h', false], ['quiet', 'q', false], ['read-only', 'r', false], ['root', 'R', true], ['sort', 's', false]]);
const GRPCK_LONG = PWCK_LONG.filter(({ letter }) => letter !== 'b');

type MainKind = 'passwd' | 'group';
type SecretKind = 'shadow' | 'gshadow';

interface Run { readonly readOnly: boolean; readonly quiet: boolean; readonly badNames: boolean; readonly shadowed: boolean; errors: number; changed: boolean }

const isCompat = ({ text }: FileEntry<unknown>): boolean => /^[+-]/.test(text);

function begin(session: AccountSession, seen: readonly OptionSeen[], operands: readonly string[], usage: (status: number) => never, main: MainKind, secret: SecretKind): Run {
  session.applyRoots(seen);
  const flags = new Set(seen.map(({ letter }) => letter));
  if (flags.has('h')) usage(0);
  session.settleOptions();
  if (flags.has('s') && flags.has('r')) session.fail(E_USAGE, '-s and -r are incompatible');
  if (operands.length > 2) usage(E_USAGE);
  if (operands.length > 0) session.useFile(main, operands[0]);
  if (operands.length > 1) session.useFile(secret, operands[1]);
  const shadowed = operands.length === 2 || (operands.length === 0 && session.present(secret));
  const readOnly = flags.has('r');
  for (const kind of shadowed ? [main, secret] : [main]) {
    if (!readOnly) session.open(kind, E_CANTLOCK, false, E_CANTOPEN);
    if (session.present(kind) && (kind !== secret || session.host.caller().uid === 0)) continue;
    const shown = session.shownPath(kind);
    session.complain(`cannot open ${shown}`);
    if (!session.isGiven(kind)) session.log(`cannot open ${shown}`, 'warning');
    session.fail(E_CANTOPEN);
  }
  return { readOnly, quiet: flags.has('q'), badNames: flags.has('b'), shadowed, errors: 0, changed: flags.has('s') };
}

function finish(session: AccountSession, run: Run): void {
  if (run.changed) session.commit();
  if (run.errors === 0) return;
  session.print(`${session.program}: ${run.changed ? 'the files have been updated' : 'no changes'}`);
  session.fail(E_BADENTRY);
}

function offersDeletion(session: AccountSession, run: Run, text: string): boolean {
  run.errors += 1;
  return session.confirms(`delete line '${text}'? `, run.readOnly);
}

function sweep<T extends { name: string }>(
  session: AccountSession, run: Run, file: RecordFile<T>,
  words: { readonly invalid: string; readonly duplicate: string; readonly logged: string | null }, check: (record: T, entry: FileEntry<T>) => boolean,
): void {
  for (const entry of [...file.lines]) {
    if (isCompat(entry)) continue;
    const { record, text } = entry;
    let deletes = false;
    if (record === null) {
      session.print(words.invalid);
      deletes = offersDeletion(session, run, text);
    } else {
      for (const other of file.lines) {
        if (other === entry || other.record?.name !== record.name) continue;
        session.print(words.duplicate);
        deletes = offersDeletion(session, run, text);
        if (deletes) break;
      }
      deletes ||= check(record, entry);
    }
    if (!deletes) continue;
    if (words.logged !== null) session.log(`${words.logged} '${text}'`);
    run.changed = true;
    file.removeLine(entry);
  }
}

function pwck(session: AccountSession, args: readonly string[]): void {
  const usage = (status: number): never => session.usage(status, PWCK_USAGE);
  const { seen, operands } = session.options(args, 'behqrR:s', PWCK_LONG, usage, E_USAGE);
  const run = begin(session, seen.map((option) => (option.letter === 'e' ? { ...option, letter: 'q' } : option)), operands, usage, 'passwd', 'shadow');
  if (seen.some(({ letter }) => letter === 's')) {
    session.passwd.sortBy((a, b) => a.uid - b.uid);
    session.passwd.changed = true;
    if (run.shadowed) session.shadow.orderLike(session.passwd.records.map(({ name }) => name));
    return finish(session, run);
  }
  const { vfs } = session.host;
  const report = (text: string): void => { session.print(text); run.errors += 1; };
  const leastSystem = session.number('SYS_UID_MIN', 101);
  const mostSystem = session.number('SYS_UID_MAX', 999);
  const words = { invalid: 'invalid password file entry', duplicate: 'duplicate password entry', logged: session.isGiven('passwd') ? null : 'delete passwd line' };
  sweep(session, run, session.passwd, words, (user) => {
    if (user.name.length > NAME_MAX_LENGTH || !isValidName(user.name, run.badNames)) report(`invalid user name '${user.name}'`);
    if (!run.quiet && !session.group.records.some(({ gid }) => gid === user.gid)) report(`user '${user.name}': no group ${user.gid}`);
    const isSystem = user.uid >= leastSystem && user.uid <= mostSystem && user.dir !== '';
    if (!isSystem && !run.quiet && !vfs.exists(session.real(user.dir))) report(`user '${user.name}': directory '${user.dir}' does not exist`);
    if (!run.quiet && user.shell !== '' && !vfs.exists(session.real(user.shell))) report(`user '${user.name}': program '${user.shell}' does not exist`);
    if (!run.shadowed) return false;
    if (session.shadow.locate(user.name) === undefined) {
      const shown = session.shownPath('shadow');
      session.print(`no matching password file entry in ${shown}`);
      run.errors += 1;
      if (session.confirms(`add user '${user.name}' in ${shown}? `, run.readOnly)) {
        run.changed = true;
        session.shadow.update({ ...agingDefaults(session), name: user.name, passwd: user.passwd });
        session.passwd.update({ ...user, passwd: SHADOW_PASSWD_STRING });
      }
    } else if (!run.quiet && user.passwd !== SHADOW_PASSWD_STRING) {
      report(`user ${user.name} has an entry in ${session.shownPath('shadow')}, but its password field in ${session.shownPath('passwd')} is not set to 'x'`);
    }
    return false;
  });
  if (run.shadowed) {
    const secretWords = { invalid: 'invalid shadow password file entry', duplicate: 'duplicate shadow password entry', logged: session.isGiven('shadow') ? null : 'delete shadow line' };
    sweep(session, run, session.shadow, secretWords, (secret, { text }) => {
      if (session.passwd.locate(secret.name) === undefined) {
        session.print(`no matching password file entry in ${session.shownPath('passwd')}`);
        if (offersDeletion(session, run, text)) return true;
      }
      if (!run.quiet && secret.lastChange > session.today()) report(`user ${secret.name}: last password change in the future`);
      return false;
    });
  }
  return finish(session, run);
}

function grpck(session: AccountSession, args: readonly string[]): void {
  const usage = (status: number): never => session.usage(status, GRPCK_USAGE);
  const { seen, operands } = session.options(args, 'hqrR:s', GRPCK_LONG, usage, E_USAGE);
  const run = begin(session, seen, operands, usage, 'group', 'gshadow');
  const [groupFile, shadowFile] = [session.shownPath('group'), session.shownPath('gshadow')];
  if (seen.some(({ letter }) => letter === 's')) {
    session.group.sortBy((a, b) => a.gid - b.gid);
    session.group.changed = true;
    if (run.shadowed) session.gshadow.orderLike(session.group.records.map(({ name }) => name));
    return finish(session, run);
  }
  const knownMembers = (members: readonly string[], unknown: (name: string) => string, offer: string, logged: (name: string) => string): string[] =>
    members.filter((name) => {
      if (session.passwd.locate(name) !== undefined) return true;
      run.errors += 1;
      session.print(unknown(name));
      if (!session.confirms(`${offer} '${name}'? `, run.readOnly)) return true;
      session.log(logged(name));
      run.changed = true;
      return false;
    });
  const compare = (group: string, members: readonly string[], others: readonly string[], file: string, otherFile: string): void => {
    for (const name of members) if (!others.includes(name)) session.print(`'${name}' is a member of the '${group}' group in ${file} but not in ${otherFile}`);
  };
  sweep(session, run, session.group, { invalid: 'invalid group file entry', duplicate: 'duplicate group entry', logged: 'delete group line' }, (group) => {
    if (group.name.length > NAME_MAX_LENGTH || !isValidName(group.name, false)) {
      session.print(`invalid group name '${group.name}'`);
      run.errors += 1;
    }
    const members = knownMembers(group.members, (name) => `group ${group.name}: no user ${name}`, 'delete member', (name) => `delete member '${name}' from group '${group.name}'`);
    const next = { ...group, members };
    if (members.length !== group.members.length) session.group.update(next);
    if (!run.shadowed) return false;
    const secret = session.gshadow.locate(group.name);
    if (secret === undefined) {
      session.print(`no matching group file entry in ${shadowFile}`);
      run.errors += 1;
      if (session.confirms(`add group '${group.name}' in ${shadowFile}? `, run.readOnly)) {
        session.log(`add group '${group.name}' to '${shadowFile}'`);
        run.changed = true;
        session.gshadow.update({ name: group.name, passwd: group.passwd, admins: [], members });
        session.group.update({ ...next, passwd: SHADOW_PASSWD_STRING });
      }
      return false;
    }
    compare(group.name, members, secret.members, groupFile, shadowFile);
    if (group.passwd !== SHADOW_PASSWD_STRING) {
      session.print(`group ${group.name} has an entry in ${shadowFile}, but its password field in ${groupFile} is not set to 'x'`);
      run.errors += 1;
    }
    return false;
  });
  if (run.shadowed) {
    sweep(session, run, session.gshadow, { invalid: 'invalid shadow group file entry', duplicate: 'duplicate shadow group entry', logged: 'delete shadow line' }, (secret, { text }) => {
      const group = session.group.locate(secret.name);
      if (group === undefined) {
        session.print(`no matching group file entry in ${groupFile}`);
        if (offersDeletion(session, run, text)) return true;
      } else compare(secret.name, secret.members, group.members, shadowFile, groupFile);
      const admins = knownMembers(secret.admins, (name) => `shadow group ${secret.name}: no administrative user ${name}`, 'delete administrative member', (name) => `delete admin '${name}' from shadow group '${secret.name}'`);
      const members = knownMembers(secret.members, (name) => `shadow group ${secret.name}: no user ${name}`, 'delete member', (name) => `delete member '${name}' from shadow group '${secret.name}'`);
      if (admins.length !== secret.admins.length || members.length !== secret.members.length) session.gshadow.update({ ...secret, admins, members });
      return false;
    });
  }
  return finish(session, run);
}

export const runPwck = (host: ShadowToolHost, args: readonly string[], input?: ToolInput): ShadowToolResult =>
  runTool('pwck', host, (session) => pwck(session, args), input);
export const runGrpck = (host: ShadowToolHost, args: readonly string[], input?: ToolInput): ShadowToolResult =>
  runTool('grpck', host, (session) => grpck(session, args), input);
