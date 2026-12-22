import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { fnmatch } from '../../fs/Glob';
import { strerror } from '@/network/core/Errno';
import {
  DPKG_ADMINDIR, parseStatOverrideMode, readStatOverrides, statOverrideLine, writeStatOverrides, type StatOverride,
} from '../../packages/StatOverrideDatabase';

const PROGRAM = 'dpkg-statoverride';
const PRINT_FOR_HELP = 'Use --help for help about overriding file stat information.';
const DPKG_RELEASE = '1.21.1ubuntu2';
const FORCE_NAMES = new Set([
  'all', 'security-mac', 'downgrade', 'configure-any', 'hold', 'not-root', 'bad-path', 'bad-verify', 'bad-version',
  'statoverride-add', 'statoverride-remove', 'overwrite', 'overwrite-diverted', 'overwrite-dir', 'unsafe-io',
  'script-chrootless', 'confnew', 'confold', 'confdef', 'confmiss', 'confask', 'architecture', 'breaks', 'conflicts',
  'depends', 'depends-version', 'remove-reinstreq', 'remove-protected', 'remove-essential',
]);

const USAGE = [
  `Usage: ${PROGRAM} [<option> ...] <command>`,
  '',
  'Commands:',
  '  --add <owner> <group> <mode> <path>',
  '                           add a new <path> entry into the database.',
  '  --remove <path>          remove <path> from the database.',
  '  --list [<glob-pattern>]  list current overrides in the database.',
  '',
  'Options:',
  '  --admindir <directory>   set the directory with the statoverride file.',
  '  --instdir <directory>    set the root directory, but not the admin dir.',
  '  --root <directory>       set the directory of the root filesystem.',
  '  --update                 immediately update <path> permissions.',
  '  --force                  deprecated alias for --force-all.',
  '  --force-<thing>[,...]    override problems (see --force-help).',
  '  --no-force-<thing>[,...] stop when problems encountered.',
  '  --refuse-<thing>[,...]   ditto.',
  '  --quiet                  quiet operation, minimal output.',
  '  --help                   show this help message.',
  '  --version                show the version.',
  '',
].join('\n');

const VERSION = [
  `Debian ${PROGRAM} version ${DPKG_RELEASE}.`,
  'This is free software; see the GNU General Public License version 2 or',
  'later for copying conditions. There is NO warranty.',
].join('\n');

type Action = 'add' | 'remove' | 'list';

interface Run { output: string; stderr: string; interleaved: string; exitCode: number }

class DpkgFailure {
  constructor(readonly message: string) {}
}

class Session {
  private readonly out: string[] = [];
  private readonly err: string[] = [];
  private readonly both: string[] = [];

  admindir = DPKG_ADMINDIR;
  instdir = '';

  constructor(private readonly ctx: LinuxCommandContext) {}

  get database(): string { return `${this.admindir}/statoverride`; }

  canCreateIn(directory: string): boolean {
    return this.vfs.path(directory, '/', this.ctx.executor.currentPathActor()).canWrite();
  }

  print(line: string): void { this.out.push(line); this.both.push(line); }

  warning(message: string): void {
    const line = `${PROGRAM}: warning: ${message}`;
    this.err.push(line);
    this.both.push(line);
  }

  done(exitCode: number): Run {
    return { output: this.out.join('\n'), stderr: this.err.join('\n'), interleaved: this.both.join('\n'), exitCode };
  }

  failed(failure: DpkgFailure): Run {
    const line = `${PROGRAM}: error: ${failure.message}`;
    this.err.push(line);
    this.both.push(line);
    return this.done(2);
  }

  get vfs() { return this.ctx.executor.vfs; }
  get users() { return this.ctx.executor.userMgr; }
}

function badUsage(message: string): DpkgFailure {
  return new DpkgFailure(`${message}\n\n${PRINT_FOR_HELP}`);
}

function trimSlashes(path: string): string {
  let trimmed = path;
  for (;;) {
    if (trimmed.length > 1 && trimmed.endsWith('/')) { trimmed = trimmed.slice(0, -1); continue; }
    if (trimmed.length > 2 && trimmed.endsWith('/.')) { trimmed = trimmed.slice(0, -2); continue; }
    return trimmed;
  }
}

function parsedId(text: string, kind: 'uid' | 'gid'): number | null {
  if (!text.startsWith('#')) return null;
  if (!/^#\d+$/.test(text)) throw new DpkgFailure(`invalid statoverride ${kind} ${text}`);
  return Number(text.slice(1));
}

function ownerName(session: Session, owner: string): string {
  const uid = parsedId(owner, 'uid');
  if (uid === null) {
    const user = session.users.getUser(owner);
    return user === undefined ? owner : session.users.uidToName(user.uid);
  }
  const user = session.users.getUserByUid(uid);
  return user === undefined ? owner : user.username;
}

function groupName(session: Session, group: string): string {
  const gid = parsedId(group, 'gid');
  if (gid === null) {
    const entry = session.users.getGroup(group);
    return entry === undefined ? group : session.users.gidToName(entry.gid);
  }
  const entry = session.users.getGroupByGid(gid);
  return entry === undefined ? group : entry.name;
}

function printed(session: Session, entry: StatOverride): string {
  return statOverrideLine({ ...entry, owner: ownerName(session, entry.owner), group: groupName(session, entry.group) });
}

function loaded(session: Session): StatOverride[] {
  const read = readStatOverrides(session.vfs, session.database);
  if ('corruption' in read) throw new DpkgFailure(read.corruption);
  return read.overrides;
}

function store(session: Session, overrides: readonly StatOverride[]): void {
  if (session.vfs.resolveInode(session.admindir)?.type !== 'directory') {
    throw new DpkgFailure(`unable to create new file '${session.database}-new': ${strerror('ENOENT')}`);
  }
  if (!session.canCreateIn(session.admindir)) {
    throw new DpkgFailure(`unable to create new file '${session.database}-new': ${strerror('EACCES')}`);
  }
  const named = overrides.map((entry) => ({ ...entry, owner: ownerName(session, entry.owner), group: groupName(session, entry.group) }));
  writeStatOverrides(session.vfs, named, session.database);
}

function list(session: Session, patterns: readonly string[]): number {
  const globs = patterns.length === 0 ? ['*'] : patterns.map(trimSlashes);
  let status = 1;
  for (const entry of loaded(session)) {
    if (!globs.some((glob) => fnmatch(glob, entry.path))) continue;
    session.print(printed(session, entry));
    status = 0;
  }
  return status;
}

function add(session: Session, operands: readonly string[], update: boolean, verbose: boolean, forced: boolean): number {
  const [owner, group, mode, path] = operands;
  if (owner === undefined || group === undefined || mode === undefined || path === undefined || operands.length > 4) {
    throw badUsage('--add needs four arguments');
  }
  if (path.includes('\n')) throw badUsage('path may not contain newlines');
  const filename = trimSlashes(path);
  if (verbose && filename !== path) session.warning('stripping trailing /');
  const overrides = loaded(session);
  const known = overrides.findIndex((entry) => entry.path === filename);
  if (known >= 0) {
    if (!forced) throw new DpkgFailure(`an override for '${filename}' already exists; aborting`);
    session.warning(`an override for '${filename}' already exists, but --force specified so will be ignored`);
  }
  const uid = parsedId(owner, 'uid') ?? session.users.getUser(owner)?.uid;
  if (uid === undefined) throw new DpkgFailure(`user '${owner}' does not exist`);
  const gid = parsedId(group, 'gid') ?? session.users.getGroup(group)?.gid;
  if (gid === undefined) throw new DpkgFailure(`group '${group}' does not exist`);
  const parsedMode = parseStatOverrideMode(mode);
  if (parsedMode === null) throw new DpkgFailure(`invalid statoverride mode ${mode}`);
  const entry: StatOverride = { owner, group, mode: parsedMode, path: filename };
  if (update) {
    const real = `${session.instdir}${filename}`;
    if (session.vfs.resolveInode(real) !== null) {
      session.vfs.chown(real, uid, gid);
      session.vfs.chmod(real, parsedMode);
    } else if (verbose) {
      session.warning(`--update given but ${real} does not exist`);
    }
  }
  const next = known >= 0 ? overrides.map((existing, index) => (index === known ? entry : existing)) : [...overrides, entry];
  store(session, next);
  return 0;
}

function remove(session: Session, operands: readonly string[], update: boolean, verbose: boolean, forced: boolean): number {
  if (operands.length !== 1) throw badUsage('--remove needs a single argument');
  const filename = trimSlashes(operands[0]);
  if (verbose && filename !== operands[0]) session.warning('stripping trailing /');
  const overrides = loaded(session);
  if (!overrides.some((entry) => entry.path === filename)) {
    if (verbose) session.warning('no override present');
    return forced ? 0 : 2;
  }
  if (update && verbose) session.warning('--update is useless for --remove');
  store(session, overrides.filter((entry) => entry.path !== filename));
  return 0;
}

function runStatoverride(ctx: LinuxCommandContext, args: string[]): Run {
  const session = new Session(ctx);
  let action: Action | null = null;
  let update = false;
  let verbose = true;
  const forces = new Set<string>();
  try {
    let index = 0;
    const setAction = (next: Action): void => {
      if (action !== null) throw badUsage(`conflicting actions -\b (--${next}) and -\b (--${action})`);
      action = next;
    };
    const applyForce = (value: string, set: boolean): void => {
      for (const name of value.split(',')) {
        if (!FORCE_NAMES.has(name)) throw badUsage(`unknown force/refuse option '${name.slice(0, 250)}'`);
        if (set) forces.add(name); else forces.delete(name);
      }
    };
    while (index < args.length && args[index].startsWith('-') && args[index] !== '-') {
      const word = args[index++];
      if (word === '--') break;
      if (!word.startsWith('--')) throw badUsage(`unknown option -${word[1]}`);
      const option = word.slice(2);
      const valueOf = (name: string): string => {
        if (option.startsWith(`${name}=`)) return option.slice(name.length + 1);
        const value = args[index++];
        if (value === undefined) throw badUsage(`--${name} option takes a value`);
        return value;
      };
      if (option === 'add' || option === 'remove' || option === 'list') { setAction(option); continue; }
      if (option === 'update') { update = true; continue; }
      if (option === 'quiet') { verbose = false; continue; }
      if (option === 'help') return { ...session.done(0), output: USAGE, interleaved: USAGE };
      if (option === 'version') return { ...session.done(0), output: VERSION, interleaved: VERSION };
      if (option === 'force') {
        session.warning('deprecated --force option; use --force-all instead');
        forces.add('all');
        continue;
      }
      if (option.startsWith('force-')) { applyForce(option.slice('force-'.length), true); continue; }
      if (option.startsWith('no-force-')) { applyForce(option.slice('no-force-'.length), false); continue; }
      if (option.startsWith('refuse-')) { applyForce(option.slice('refuse-'.length), false); continue; }
      const name = option.split('=')[0];
      if (name === 'admindir' || name === 'instdir' || name === 'root') {
        const value = ctx.executor.vfs.normalizePath(valueOf(name), ctx.executor.getCwd());
        const root = value === '/' ? '' : trimSlashes(value);
        if (name === 'admindir') session.admindir = value;
        if (name !== 'admindir') session.instdir = root;
        if (name === 'root') session.admindir = `${root}${DPKG_ADMINDIR}`;
        continue;
      }
      throw badUsage(`unknown option --${option}`);
    }
    const operands = args.slice(index);
    const chosen = action as Action | null;
    if (chosen === null) throw badUsage('need an action option');
    const all = forces.has('all');
    switch (chosen) {
      case 'list': return session.done(list(session, operands));
      case 'add': return session.done(add(session, operands, update, verbose, all || forces.has('statoverride-add')));
      case 'remove': return session.done(remove(session, operands, update, verbose, all || forces.has('statoverride-remove')));
    }
  } catch (error) {
    if (error instanceof DpkgFailure) return session.failed(error);
    throw error;
  }
}

export const dpkgStatoverrideCommand: LinuxCommand = {
  name: 'dpkg-statoverride',
  needsNetworkContext: true,
  binaryPath: '/usr/bin/dpkg-statoverride',
  package: 'dpkg',
  manSection: 1,
  usage: 'dpkg-statoverride [<option> ...] <command>',
  help: 'Override ownership and mode of files.',
  options: [
    { flag: '--add', description: 'Add an override for <path>.' },
    { flag: '--remove', description: 'Remove the override for <path>.' },
    { flag: '--list', description: 'List all overrides, or those matching the glob patterns.' },
    { flag: '--update', description: 'Apply the override to the file immediately.' },
    { flag: '--quiet', description: 'Be less verbose.' },
  ],
  run(ctx: LinuxCommandContext, args: string[]): string {
    return runStatoverride(ctx, args).interleaved;
  },
  runWithStatusSync(ctx: LinuxCommandContext, args: string[]) {
    return runStatoverride(ctx, args);
  },
};
