import { ExitSignal, ToolOutput, type ToolResult } from '../../audit/tools/AuditToolHost';
import type { LinuxUserManager } from '../../LinuxUserManager';
import type { VirtualFileSystem } from '../../VirtualFileSystem';
import { adduserSystemRanges, readAdduserConf } from '../fs/AdduserConf';
import { IAM_PATHS } from '../fs/IamPaths';
import { DELUSER_USAGE } from './DeluserUsage';

export type DeluserProgram = 'deluser' | 'delgroup';

export interface DeluserHost {
  readonly accounts: LinuxUserManager;
  readonly vfs: VirtualFileSystem;
  readonly callerUid: number;
  mounts(): ReadonlyArray<{ readonly target: string; readonly fstype: string }>;
  runProgram(path: string, args: readonly string[]): { readonly output: string; readonly status: number };
}

const FLAGS = ['quiet', 'debug', 'version', 'help', 'group', 'system', 'only-if-empty', 'remove-home', 'remove-all-files', 'backup', 'force'];
const VALUED = ['conf', 'backup-to'];
const SHORT: Readonly<Record<string, string>> = { q: 'quiet', v: 'version', h: 'help' };
const CONFIGURABLE = ['system', 'only-if-empty', 'remove-home', 'remove-all-files', 'backup', 'backup-to'];

const PROTECTED_PATHS = '^/$ ^/lost+found/.* ^/media/.* ^/mnt/.* ^/etc/.* ^/bin/.* ^/boot/.* ^/dev/.* ^/lib/.* ^/proc/.* ^/root/.* '
  + '^/sbin/.* ^/tmp/.* ^/sys/.* ^/srv/.* ^/opt/.* ^/initrd/.* ^/usr/.* ^/var/.*';
const EXCLUDED_FILESYSTEMS = '(proc|sysfs|usbfs|devpts|tmpfs)';

const VERSION = `deluser version 3.118ubuntu5

Removes users and groups from the system.
Copyright (C) 2000 Roland Bauerschmidt <roland@copyleft.de>

deluser is based on adduser by Guy Maor <maor@debian.org>, Ian Murdock
<imurdock@gnu.ai.mit.edu> and Ted Hajek <tedhajek@boombox.micro.umn.edu>

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or (at
your option) any later version.

This program is distributed in the hope that it will be useful, but
WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU
General Public License, /usr/share/common-licenses/GPL, for more details.
`;

interface Parsed { readonly given: ReadonlyMap<string, string>; readonly names: readonly string[]; readonly unknown: readonly string[] }

function parseOptions(argv: readonly string[]): Parsed {
  const given = new Map<string, string>();
  const names: string[] = [];
  const unknown: string[] = [];
  const known = [...FLAGS, ...VALUED];
  for (let index = 0; index < argv.length; index++) {
    const word = argv[index];
    if (word === '--') { names.push(...argv.slice(index + 1)); break; }
    if (!/^--?[^-]/.test(word)) { names.push(word); continue; }
    const [typed, attached] = word.replace(/^--?/, '').split(/=(.*)/s);
    const matches = known.filter((name) => name.startsWith(typed));
    const option = SHORT[typed] ?? (known.includes(typed) ? typed : matches.length === 1 ? matches[0] : undefined);
    if (option === undefined) unknown.push(typed);
    else given.set(option, VALUED.includes(option) ? attached ?? argv[++index] ?? '' : '1');
  }
  return { given, names, unknown };
}

class Deluser {
  readonly out = new ToolOutput();
  private config = new Map<string, string>();
  private verbose = true;

  constructor(private readonly program: DeluserProgram, private readonly host: DeluserHost) {}

  run(argv: readonly string[]): void {
    const { given, names, unknown } = parseOptions(argv);
    if (given.has('version')) { this.out.printf(VERSION); return; }
    if (given.has('help')) { this.out.printf(DELUSER_USAGE); return; }
    if (unknown.length > 0) {
      this.out.eprintf(unknown.map((option) => `Unknown option: ${option}\n`).join(''));
      this.out.printf(DELUSER_USAGE);
      throw new ExitSignal(1);
    }
    this.verbose = !given.has('quiet');
    if (this.host.callerUid !== 0) this.fail(1, 'Only root may remove a user or group from the system.');
    const removesGroup = this.program === 'delgroup' || given.has('group');
    if (names.length === 0) this.out.printf(`Enter a ${removesGroup ? 'group' : 'user'} name to remove: `);
    if (names.length === 0 || names[0] === '' || names.length > 2) this.fail(1, 'Only one or two names allowed.');
    this.readConfiguration(given);
    if (names.length === 2) this.removeFromGroup(names[0], names[1]);
    else if (removesGroup) this.removeGroup(names[0]);
    else this.removeUser(names[0], given);
  }

  private readConfiguration(given: ReadonlyMap<string, string>): void {
    const chosen = given.get('conf');
    for (const path of chosen === undefined ? [IAM_PATHS.adduserConf, IAM_PATHS.deluserConf] : [chosen]) {
      const text = this.host.vfs.readFile(path);
      if (text === null && this.verbose) this.out.eprintf(`${this.name}: \`${path}' does not exist. Using defaults.\n`);
      for (const [key, value] of readAdduserConf(text)) this.config.set(key, value);
    }
    for (const option of CONFIGURABLE) {
      const value = given.get(option);
      if (value !== undefined && value !== '') this.config.set(option.replace(/-/g, '_'), value);
    }
  }

  private get name(): string {
    return `/usr/sbin/${this.program}`;
  }

  private setting(key: string): boolean {
    return !['', '0', undefined].includes(this.config.get(key));
  }

  private fail(code: number, message: string): never {
    this.out.eprintf(`${this.name}: ${message}\n`);
    throw new ExitSignal(code);
  }

  private stop(code: number, message: string): never {
    this.say(message);
    throw new ExitSignal(code);
  }

  private say(message: string): void {
    if (this.verbose) this.out.printf(`${message}\n`);
  }

  private call(path: string, args: readonly string[]): void {
    const { output, status } = this.host.runProgram(path, args);
    this.out.printf(output);
    if (status !== 0) this.fail(1, `\`${[path, ...args].join(' ')}' returned error code ${status}. Exiting.`);
  }

  private livingMembers(group: string): string[] {
    const { accounts } = this.host;
    return (accounts.getGroup(group)?.members ?? []).filter((member) => accounts.getUser(member) !== undefined);
  }

  private removeUser(name: string, given: ReadonlyMap<string, string>): void {
    const { accounts, vfs, runProgram } = this.host;
    const user = accounts.getUser(name);
    if (this.setting('system')) {
      const range = adduserSystemRanges(vfs.readFile(IAM_PATHS.adduserConf));
      if (user === undefined) this.stop(0, `The user \`${name}' does not exist, but --system was given. Exiting.`);
      if (user.uid < range.firstSystemUid || user.uid > range.lastSystemUid) this.stop(1, `The user \`${name}' is not a system user. Exiting.`);
    }
    if (user === undefined) this.fail(2, `The user \`${name}' does not exist.`);
    if (user.uid === 0 && !given.has('force')) {
      this.out.printf('WARNING: You are just about to delete the root account (uid 0)\n'
        + 'Usually this is never required as it may render the whole system unusable\n'
        + 'If you really want this, call deluser with parameter --force\n'
        + 'Stopping now without having performed any action\n');
      throw new ExitSignal(9);
    }
    if (given.has('backup-to')) this.config.set('backup', '1');
    if (this.setting('remove_home') || this.setting('remove_all_files')) this.removeFiles(name, user.uid, user.home);
    if (runProgram('/usr/bin/crontab', ['-l', name]).status === 0) {
      this.call('/usr/bin/crontab', ['-r', name]);
      this.say('Removing crontab ...');
    }
    this.say(`Removing user \`${name}' ...`);
    const main = user.gid === 0 ? '' : accounts.getGroupByGid(user.gid)?.name ?? '';
    if (this.livingMembers(main).length === 0) this.say(`Warning: group \`${main}' has no more members.`);
    this.call('/usr/sbin/userdel', [name]);
    const local = '/usr/local/sbin/deluser.local';
    if (((vfs.resolveInode(local)?.permissions ?? 0) & 0o111) !== 0) this.call(local, [name, String(user.uid), String(user.gid), user.home]);
    this.say('Done.');
  }

  private removeFiles(name: string, uid: number, home: string): void {
    const { vfs } = this.host;
    this.say('Looking for files to backup/remove ...');
    const excluded = new RegExp(this.config.get('exclude_fstypes') ?? EXCLUDED_FILESYSTEMS);
    const mountpoints = new Set(this.host.mounts().filter(({ fstype }) => !excluded.test(fstype)).map(({ target }) => target));
    const protectedPaths = (this.config.get('no_del_paths') ?? PROTECTED_PATHS).split(/\s+/).filter(Boolean);
    const files: string[] = [];
    const directories: string[] = [];
    const wholeSystem = this.setting('remove_all_files');
    const collect = (path: string): void => {
      const inode = vfs.lstat(path);
      if (inode === null) return;
      if (wholeSystem) {
        if (path.startsWith('/proc/') && inode.uid === uid) return;
        if (inode.type === 'chardev' || inode.type === 'blockdev') this.out.eprintf(`${this.name}: Cannot handle special file ${path}\n`);
      } else {
        if (mountpoints.has(path)) return this.say(`Not backing up/removing \`${path}', it is a mount point.`);
        const matched = protectedPaths.find((pattern) => new RegExp(pattern).test(path));
        if (matched !== undefined) return this.say(`Not backing up/removing \`${path}', it matches ${matched}.`);
      }
      if (!wholeSystem || inode.uid === uid) (inode.type === 'directory' ? directories : files).push(path);
      if (inode.type !== 'directory') return;
      for (const child of inode.children.keys()) if (child !== '.' && child !== '..') collect(`${path === '/' ? '' : path}/${child}`);
    };
    if (wholeSystem) collect('/');
    else {
      if (vfs.resolveInode(home)?.type === 'directory') collect(home);
      const mailbox = `/var/mail/${name}`;
      if (vfs.exists(mailbox)) files.push(mailbox);
    }
    if (this.setting('backup')) this.backUp(name, files);
    if (files.length + directories.length === 0) return;
    this.say('Removing files ...');
    for (const file of files) vfs.deleteFile(file);
    for (const directory of [...directories].sort().reverse()) vfs.rmdir(directory);
  }

  private backUp(name: string, files: readonly string[]): void {
    const { vfs } = this.host;
    const target = this.config.get('backup_to') ?? '.';
    this.say(`Backing up files to be removed to ${target} ...`);
    const list = `/tmp/deluser.${name.slice(0, 5).padEnd(5, 'X')}`;
    vfs.writeFile(list, files.join('\n'), 0, 0, 0o077);
    this.out.printf(`backup_name = ${target}/${name}.tar\n`);
    const archive = `${target}/${name}.tar.bz2`;
    this.call('/usr/bin/tar', ['--bzip2', '-cf', archive, '--files-from', list]);
    this.host.runProgram('/usr/bin/chmod', ['0600', archive]);
    vfs.deleteFile(list);
  }

  private removeGroup(name: string): void {
    const { accounts, vfs } = this.host;
    const group = accounts.getGroup(name);
    if (group === undefined) this.stop(3, `The group \`${name}' does not exist.`);
    if (this.setting('system')) {
      const range = adduserSystemRanges(vfs.readFile(IAM_PATHS.adduserConf));
      if (group.gid < range.firstSystemGid || group.gid > range.lastSystemGid) this.stop(3, `The group \`${name}' is not a system group. Exiting.`);
    }
    if (this.setting('only_if_empty') && group.members.length > 0) this.fail(5, `The group \`${name}' is not empty!`);
    const owner = accounts.getAllUsers().find((user) => user.gid === group.gid);
    if (owner !== undefined) this.fail(7, `\`${owner.username}' still has \`${name}' as their primary group!`);
    this.say(`Removing group \`${name}' ...`);
    this.call('/usr/sbin/groupdel', [name]);
    this.say('Done.');
  }

  private removeFromGroup(name: string, groupName: string): void {
    const { accounts } = this.host;
    const user = accounts.getUser(name);
    if (user === undefined) this.fail(2, `The user \`${name}' does not exist.`);
    if (accounts.getGroup(groupName) === undefined) this.fail(3, `The group \`${groupName}' does not exist.`);
    if (user.gid !== 0 && accounts.getGroupByGid(user.gid)?.name === groupName) this.fail(7, 'You may not remove the user from their primary group.');
    const members = this.livingMembers(groupName);
    if (!members.includes(name)) this.fail(6, `The user \`${name}' is not a member of group \`${groupName}'.`);
    this.say(`Removing user \`${name}' from group \`${groupName}' ...`);
    this.call('/usr/bin/gpasswd', ['-M', members.filter((member) => member !== name).join(','), groupName]);
    this.say('Done.');
  }
}

export function runDeluser(program: DeluserProgram, host: DeluserHost, argv: readonly string[]): ToolResult {
  const tool = new Deluser(program, host);
  let exitCode = 0;
  try {
    tool.run(argv);
  } catch (signal) {
    if (!(signal instanceof ExitSignal)) throw signal;
    exitCode = signal.code;
  }
  const { stdout, stderr, interleaved } = tool.out;
  return { stdout, stderr, interleaved, exitCode };
}
