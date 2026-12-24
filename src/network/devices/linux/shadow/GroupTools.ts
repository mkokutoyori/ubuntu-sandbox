import { IAM_PATHS } from '../iam/fs/IamPaths';
import { isValidName, NAME_MAX_LENGTH, SHADOW_PASSWD_STRING, type GshadowRecord } from './AccountRecords';
import { AccountSession, E_BAD_ARG, E_USAGE, identifier, longOptions, runTool, type ShadowToolHost, type ShadowToolResult } from './AccountSession';

const E_GID_IN_USE = 4;
const E_NOTFOUND = 6;
const E_GROUP_BUSY = 8;
const E_NAME_IN_USE = 9;
const E_GRP_UPDATE = 10;
const EXTRAUSERS = '\u0003';

const usageOf = (program: string, lines: readonly string[]): string => `${[`Usage: ${program} [options] GROUP`, '', 'Options:', ...lines, ''].join('\n')}\n`;

export const GROUPADD_USAGE = usageOf('groupadd', [
  '  -f, --force                   exit successfully if the group already exists,',
  '                                and cancel -g if the GID is already used',
  '  -g, --gid GID                 use GID for the new group',
  '  -h, --help                    display this help message and exit',
  '  -K, --key KEY=VALUE           override /etc/login.defs defaults',
  '  -o, --non-unique              allow to create groups with duplicate',
  '                                (non-unique) GID',
  '  -p, --password PASSWORD       use this encrypted password for the new group',
  '  -r, --system                  create a system account',
  '  -R, --root CHROOT_DIR         directory to chroot into',
  '  -P, --prefix PREFIX_DIR       directory prefix',
  '      --extrausers              Use the extra users database',
]);

export const GROUPMOD_USAGE = usageOf('groupmod', [
  '  -g, --gid GID                 change the group ID to GID',
  '  -h, --help                    display this help message and exit',
  '  -n, --new-name NEW_GROUP      change the name to NEW_GROUP',
  '  -o, --non-unique              allow to use a duplicate (non-unique) GID',
  '  -p, --password PASSWORD       change the password to this (encrypted)',
  '                                PASSWORD',
  '  -R, --root CHROOT_DIR         directory to chroot into',
  '  -P, --prefix PREFIX_DIR       prefix directory where are located the /etc/* files',
]);

export const GROUPDEL_USAGE = usageOf('groupdel', [
  '  -h, --help                    display this help message and exit',
  '  -R, --root CHROOT_DIR         directory to chroot into',
  '  -P, --prefix PREFIX_DIR       prefix directory where are located the /etc/* files',
  '  -f, --force                   delete group even if it is the primary group of a user',
  '      --extrausers              Use the extra users database',
]);

const GROUPADD_LONG = longOptions([
  ['force', 'f', false], ['gid', 'g', true], ['help', 'h', false], ['key', 'K', true], ['non-unique', 'o', false], ['password', 'p', true],
  ['system', 'r', false], ['root', 'R', true], ['prefix', 'P', true], ['extrausers', EXTRAUSERS, false],
]);
const GROUPMOD_LONG = longOptions([
  ['gid', 'g', true], ['help', 'h', false], ['new-name', 'n', true], ['non-unique', 'o', false], ['password', 'p', true], ['root', 'R', true], ['prefix', 'P', true],
]);
const GROUPDEL_LONG = longOptions([['help', 'h', false], ['root', 'R', true], ['prefix', 'P', true], ['extrausers', EXTRAUSERS, false]]);

function groupId(session: AccountSession, text: string): number {
  return identifier(text) ?? session.fail(E_BAD_ARG, `invalid group ID '${text}'`);
}

const validGroupName = (name: string): boolean => name.length <= NAME_MAX_LENGTH && isValidName(name, false);

function openGroupFiles(session: AccountSession, shadowed: boolean): void {
  session.open('group', E_GRP_UPDATE);
  if (shadowed) session.open('gshadow', E_GRP_UPDATE);
}

function groupadd(session: AccountSession, args: readonly string[]): void {
  const usage = (status: number): never => session.usage(status, GROUPADD_USAGE);
  const { seen, operands } = session.options(args, 'fg:hK:op:rR:P:', GROUPADD_LONG, usage);
  session.applyRoots(seen);
  const flags = new Set(seen.map(({ letter }) => letter));
  let wanted: number | null = null;
  let password: string | null = null;
  for (const { letter, argument } of seen) {
    if (letter === 'g') wanted = groupId(session, argument);
    else if (letter === 'h') usage(0);
    else if (letter === 'K') session.override(argument);
    else if (letter === 'p') password = argument;
    else if (letter === EXTRAUSERS) session.useExtraUsers();
  }
  session.settleOptions();
  if (operands.length !== 1 || (flags.has('o') && wanted === null)) usage(E_USAGE);
  const [name] = operands;
  if (!validGroupName(name)) session.fail(E_BAD_ARG, `'${name}' is not a valid group name`);
  if (session.group.locate(name) !== undefined) {
    if (flags.has('f')) return;
    session.fail(E_NAME_IN_USE, `group '${name}' already exists`);
  }
  if (wanted !== null && !flags.has('o') && session.group.records.some((group) => group.gid === wanted)) {
    if (!flags.has('f')) session.fail(E_GID_IN_USE, `GID '${wanted}' already exists`);
    wanted = null;
  }
  const shadowed = session.present('gshadow');
  openGroupFiles(session, shadowed);
  const system = flags.has('r');
  const gid = wanted ?? session.newGid(system, null) ?? session.fail(E_GID_IN_USE);
  session.group.append({ name, passwd: password !== null && !shadowed ? password : SHADOW_PASSWD_STRING, gid, members: [] });
  if (shadowed) session.gshadow.append({ name, passwd: password ?? '!', admins: [], members: [] });
  session.log(`group added to ${session.shown(IAM_PATHS.group)}: name=${name}, GID=${gid}`);
  if (shadowed) session.log(`group added to ${session.shown(IAM_PATHS.gshadow)}: name=${name}`);
  session.log(`new group: name=${name}, GID=${gid}`);
  session.announce({ topic: 'linux.iam.group.created', payload: { deviceId: session.host.deviceId, groupName: name, gid, systemGroup: system, userPrivateGroup: false } });
  session.commit();
}

function groupmod(session: AccountSession, args: readonly string[]): void {
  const usage = (status: number): never => session.usage(status, GROUPMOD_USAGE);
  const { seen, operands } = session.options(args, 'g:hn:op:R:P:', GROUPMOD_LONG, usage);
  session.applyRoots(seen);
  let gid: number | null = null;
  let newName: string | null = null;
  let password: string | null = null;
  let shared = false;
  for (const { letter, argument } of seen) {
    if (letter === 'g') gid = groupId(session, argument);
    else if (letter === 'h') usage(0);
    else if (letter === 'n') newName = argument;
    else if (letter === 'o') shared = true;
    else if (letter === 'p') password = argument;
  }
  session.settleOptions();
  if ((shared && gid === null) || operands.length !== 1) usage(E_USAGE);
  const [name] = operands;
  const group = session.group.locate(name);
  if (group === undefined) session.fail(E_NOTFOUND, `group '${name}' does not exist`);
  if (gid === group.gid) gid = null;
  if (gid !== null && !shared && session.group.records.some((other) => other.gid === gid)) session.fail(E_GID_IN_USE, `GID '${gid}' already exists`);
  if (newName === name) newName = null;
  if (newName !== null) {
    if (!validGroupName(newName)) session.fail(E_BAD_ARG, `invalid group name '${newName}'`);
    if (session.group.locate(newName) !== undefined) session.fail(E_NAME_IN_USE, `group '${newName}' already exists`);
  }
  const touchesShadow = session.present('gshadow') && (password !== null || newName !== null);
  openGroupFiles(session, touchesShadow);
  if (gid !== null) session.open('passwd', E_GRP_UPDATE);

  const next = { ...group, name: newName ?? name, gid: gid ?? group.gid };
  if (password !== null && (!session.present('gshadow') || group.passwd !== SHADOW_PASSWD_STRING)) next.passwd = password;
  if (touchesShadow) {
    const known = session.gshadow.locate(name);
    const forced: GshadowRecord | undefined = password !== null && next.passwd === SHADOW_PASSWD_STRING ? { name, passwd: next.passwd, admins: [], members: [...group.members] } : undefined;
    const shadow = known ?? forced;
    if (shadow !== undefined) session.gshadow.update({ ...shadow, name: next.name, passwd: password ?? shadow.passwd }, name);
  }
  if (gid !== null) {
    for (const user of session.passwd.records.filter((record) => record.gid === group.gid)) session.passwd.update({ ...user, gid });
  }
  session.group.update(next, name);

  const renamed = newName === null ? '' : `, new name: ${newName}`;
  const secret = password === null ? '' : ', new password';
  const renumbered = gid === null ? '' : `, new gid: ${gid}`;
  session.log(`group changed in ${session.shown(IAM_PATHS.group)} (group ${name}/${group.gid}${renamed}${secret}${renumbered})`);
  if (touchesShadow) session.log(`group changed in ${session.shown(IAM_PATHS.gshadow)} (group ${name}${renamed}${secret})`);
  if (gid !== null) session.log(`group changed in ${session.shown(IAM_PATHS.passwd)} (group ${name}/${group.gid}${renamed}${renumbered})`);
  const changedFields = [...(newName === null ? [] : ['name']), ...(gid === null ? [] : ['gid']), ...(password === null ? [] : ['password'])];
  if (changedFields.length > 0) {
    session.announce({ topic: 'linux.iam.group.modified', payload: { deviceId: session.host.deviceId, groupName: next.name, gid: next.gid, changedFields } });
  }
  session.commit();
}

function groupdel(session: AccountSession, args: readonly string[]): void {
  const usage = (status: number): never => session.usage(status, GROUPDEL_USAGE);
  const { seen, operands } = session.options(args, 'hfR:P:', GROUPDEL_LONG, usage);
  session.applyRoots(seen);
  for (const { letter } of seen) {
    if (letter === 'h') usage(0);
    if (letter === EXTRAUSERS) session.useExtraUsers();
  }
  session.settleOptions();
  if (operands.length !== 1) usage(E_USAGE);
  const [name] = operands;
  const group = session.group.locate(name);
  if (group === undefined) session.fail(E_NOTFOUND, `group '${name}' does not exist`);
  const holder = session.passwd.records.find((user) => user.gid === group.gid);
  if (holder !== undefined && !seen.some(({ letter }) => letter === 'f')) {
    session.fail(E_GROUP_BUSY, `cannot remove the primary group of user '${holder.name}'`);
  }
  const shadowed = session.present('gshadow');
  openGroupFiles(session, shadowed);
  session.group.remove(group);
  const shadow = shadowed ? session.gshadow.locate(name) : undefined;
  if (shadow !== undefined) session.gshadow.remove(shadow);
  session.log(`group '${name}' removed from ${session.shown(IAM_PATHS.group)}`);
  if (shadowed) session.log(`group '${name}' removed from ${session.shown(IAM_PATHS.gshadow)}`);
  session.log(`group '${name}' removed`);
  session.announce({ topic: 'linux.iam.group.deleted', payload: { deviceId: session.host.deviceId, groupName: name, gid: group.gid, userPrivateGroup: false } });
  session.commit();
}

export const runGroupadd = (host: ShadowToolHost, args: readonly string[]): ShadowToolResult => runTool('groupadd', host, (session) => groupadd(session, args));
export const runGroupmod = (host: ShadowToolHost, args: readonly string[]): ShadowToolResult => runTool('groupmod', host, (session) => groupmod(session, args));
export const runGroupdel = (host: ShadowToolHost, args: readonly string[]): ShadowToolResult => runTool('groupdel', host, (session) => groupdel(session, args));
