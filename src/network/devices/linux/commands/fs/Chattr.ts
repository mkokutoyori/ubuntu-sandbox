import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import { Streams } from '../../coreutils/CoreutilsKit';
import { strerror, type Errno } from '@/network/core/Errno';
import type { INode } from '../../VirtualFileSystem';
import {
  EXT4_DIRSYNC_FL, chattrFlagOf, ext4FileattrSet, printFlags,
} from '../../fs/Ext4InodeFlags';

const E2FSPROGS_BANNER = '1.46.5 (30-Dec-2021)';
const FILEATTR_FILESYSTEMS = new Set(['ext2', 'ext3', 'ext4', 'btrfs', 'xfs', 'f2fs']);
const CHATTR_USAGE = 'Usage: chattr [-pRVf] [-+=aAcCdDeijPsStTuFx] [-v version] files...';
const LSATTR_USAGE = 'Usage: lsattr [-RVadlpv] [files...]';

type ErrnoOrNone = Errno | null;

const EXT4_SETVERSION_WARNING_SITE = '__ext4_ioctl:878';

class E2pFiles {
  constructor(private readonly ctx: LinuxCommandContext) {}

  absolute(name: string): string {
    return this.ctx.executor.vfs.normalizePath(name, this.ctx.executor.getCwd());
  }

  lstat(name: string): INode | null {
    return this.ctx.executor.vfs.resolveInode(this.absolute(name), false);
  }

  lookupFailure(name: string): Errno {
    return this.ctx.executor.vfs.lookupFailure(this.absolute(name));
  }

  private uid(): number {
    return this.ctx.executor.userMgr.currentUid;
  }

  private openReadOnly(name: string): { inode: INode } | { errno: Errno } {
    const vfs = this.ctx.executor.vfs;
    const path = this.absolute(name);
    const link = vfs.resolveInode(path, false);
    if (link === null) return { errno: vfs.lookupFailure(path) };
    if (link.type === 'symlink' || link.type === 'chardev' || link.type === 'blockdev') return { errno: 'EOPNOTSUPP' };
    if (this.uid() !== 0) {
      const actor = this.ctx.executor.pathActorOf(this.ctx.executor.userMgr.currentUser);
      if (actor !== null && !vfs.checkAccess(link, 'r', actor.uid, actor.gid, actor.gids)) return { errno: 'EACCES' };
    }
    return { inode: link };
  }

  private regularOrDirectory(name: string): boolean {
    const target = this.ctx.executor.vfs.resolveInode(this.absolute(name), true);
    return target === null || target.type === 'file' || target.type === 'directory';
  }

  private supportsFileattr(name: string): boolean {
    const mount = this.ctx.executor.mountTable.resolve(this.absolute(name));
    return mount === undefined || FILEATTR_FILESYSTEMS.has(mount.fstype);
  }

  private open(name: string): { inode: INode } | { errno: Errno } {
    if (!this.regularOrDirectory(name)) return { errno: 'EOPNOTSUPP' };
    const opened = this.openReadOnly(name);
    if ('errno' in opened) return opened;
    if (opened.inode.type !== 'file' && opened.inode.type !== 'directory') return { errno: 'EOPNOTSUPP' };
    return opened;
  }

  getFlags(name: string): { flags: number } | { errno: Errno } {
    const opened = this.open(name);
    if ('errno' in opened) return opened;
    if (!this.supportsFileattr(name)) return { errno: 'EOPNOTSUPP' };
    return { flags: this.ctx.executor.vfs.inodeFlags(opened.inode) };
  }

  setFlags(name: string, flags: number): ErrnoOrNone {
    const opened = this.open(name);
    if ('errno' in opened) return opened.errno;
    if (!this.supportsFileattr(name)) return 'EOPNOTSUPP';
    const vfs = this.ctx.executor.vfs;
    if (vfs.isReadOnly(this.absolute(name)) || this.ctx.executor.mountTable.isReadOnly(this.absolute(name))) return 'EROFS';
    const root = this.uid() === 0;
    const outcome = ext4FileattrSet(opened.inode.type, vfs.inodeFlags(opened.inode), flags, {
      ownerOrCapable: root || opened.inode.uid === this.uid(),
      capLinuxImmutable: root,
      capSysResource: root,
    });
    if ('errno' in outcome) return outcome.errno;
    vfs.setInodeFlags(this.absolute(name), outcome.flags);
    return null;
  }

  getVersion(name: string): { version: number } | { errno: Errno } {
    const opened = this.openReadOnly(name);
    if ('errno' in opened) return opened;
    if (!this.supportsFileattr(name)) return { errno: 'ENOTTY' };
    return { version: Math.imul(opened.inode.id, 2654435761) >>> 0 };
  }

  setVersion(name: string): ErrnoOrNone {
    const opened = this.openReadOnly(name);
    if ('errno' in opened) return opened.errno;
    if (!this.supportsFileattr(name)) return 'ENOTTY';
    if (this.uid() !== 0 && opened.inode.uid !== this.uid()) return 'EPERM';
    const device = (this.ctx.executor.mountTable.resolve(this.absolute(name))?.source ?? '').replace(/^\/dev\//, '');
    this.ctx.executor.logMgr.logKernel('kernel', `EXT4-fs warning (device ${device}): ${EXT4_SETVERSION_WARNING_SITE}: Setting inode version is not supported with metadata_csum enabled.`);
    return 'ENOTTY';
  }

  getProject(name: string): { project: number } | { errno: Errno } {
    const opened = this.openReadOnly(name);
    if ('errno' in opened) return opened;
    if (!this.supportsFileattr(name)) return { errno: 'ENOTTY' };
    return { project: 0 };
  }

  setProject(name: string, project: number): ErrnoOrNone {
    const opened = this.openReadOnly(name);
    if ('errno' in opened) return opened.errno;
    if (!this.supportsFileattr(name)) return 'ENOTTY';
    if (this.uid() !== 0 && opened.inode.uid !== this.uid()) return 'EPERM';
    return project === 0 ? null : 'EOPNOTSUPP';
  }

  entries(name: string): string[] | null {
    const listed = this.ctx.executor.vfs.listDirectory(this.absolute(name));
    if (listed === null) return null;
    const names = listed.map((entry) => entry.name);
    const dots = ['.', '..'].filter((dot) => !names.includes(dot));
    return [...dots, ...names];
  }
}

function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  if (/^0x[0-9a-f]+$/i.test(trimmed)) return parseInt(trimmed, 16);
  if (/^0[0-7]*$/.test(trimmed)) return parseInt(trimmed, 8);
  if (/^[+-]?\d+$/.test(trimmed)) return parseInt(trimmed, 10);
  return null;
}

interface E2pRun { output: string; stderr: string; interleaved: string; exitCode: number }

function finished(streams: Streams, exitCode: number): E2pRun {
  const run = streams.result();
  const chomp = (text: string) => text.replace(/\n$/, '');
  return { output: chomp(run.stdout), stderr: chomp(run.stderr), interleaved: chomp(run.interleaved), exitCode };
}

function runChattr(ctx: LinuxCommandContext, args: string[]): E2pRun {
  const files = new E2pFiles(ctx);
  const streams = new Streams();
  const usage = () => { streams.diagnostic(CHATTR_USAGE); return finished(streams, 1); };
  let add = false; let rem = false; let set = false;
  let setVersion = false; let setProject = false;
  let recursive = false; let verbose = false; let silent = false;
  let af = 0; let rf = 0; let sf = 0;
  let project = 0;
  let version = 0;
  let i = 0;
  let endArg = false;
  while (i < args.length && !endArg) {
    const arg = args[i];
    if (arg === '--') { i++; endArg = true; continue; }
    if (arg.startsWith('-')) {
      for (let k = 1; k < arg.length; k++) {
        const c = arg[k];
        if (c === 'R') { recursive = true; continue; }
        if (c === 'V') { verbose = true; continue; }
        if (c === 'f') { silent = true; continue; }
        if (c === 'p' || c === 'v') {
          i++;
          if (i >= args.length) return usage();
          const value = parseNumber(args[i]);
          if (value === null) {
            streams.diagnostic(`chattr: bad ${c === 'p' ? 'project' : 'version'} - ${args[i]}\n`);
            return usage();
          }
          if (c === 'p') { project = value; setProject = true; } else { version = value; setVersion = true; }
          continue;
        }
        const fl = chattrFlagOf(c);
        if (fl === 0) return usage();
        rf |= fl;
        rem = true;
      }
    } else if (arg.startsWith('+') || arg.startsWith('=')) {
      const adding = arg[0] === '+';
      if (adding) add = true; else set = true;
      for (const c of arg.slice(1)) {
        const fl = chattrFlagOf(c);
        if (fl === 0) return usage();
        if (adding) af |= fl; else sf |= fl;
      }
    } else {
      endArg = true;
      continue;
    }
    i++;
  }
  if (i >= args.length) return usage();
  const done = (exitCode: number) => finished(streams, exitCode);
  if (set && (add || rem)) { streams.diagnostic('= is incompatible with - and +'); return done(1); }
  if ((rf & af) !== 0) { streams.diagnostic("Can't both set and unset same flag."); return done(1); }
  if (!(add || rem || set || setVersion || setProject)) { streams.diagnostic("Must use '-v', =, - or +"); return done(1); }
  if (verbose) streams.diagnostic(`chattr ${E2FSPROGS_BANNER}`);

  const fail = (errno: Errno, what: string) => {
    if (!silent) streams.diagnostic(`chattr: ${strerror(errno)} ${what}`);
  };
  const change = (name: string): boolean => {
    const st = files.lstat(name);
    if (st === null) { fail(files.lookupFailure(name), `while trying to stat ${name}`); return false; }
    const read = files.getFlags(name);
    if ('errno' in read) { fail(read.errno, `while reading flags on ${name}`); return false; }
    let flags = read.flags;
    if (set) {
      if (verbose) streams.stdout(`Flags of ${name} set as ${printFlags(sf)}\n`);
      const errno = files.setFlags(name, sf);
      if (errno !== null) streams.diagnostic(`${name}: ${strerror(errno)}`);
    } else {
      if (rem) flags &= ~rf;
      if (add) flags |= af;
      if (verbose) streams.stdout(`Flags of ${name} set as ${printFlags(flags)}\n`);
      if (st.type !== 'directory') flags &= ~EXT4_DIRSYNC_FL;
      const errno = files.setFlags(name, flags >>> 0);
      if (errno !== null) { fail(errno, `while setting flags on ${name}`); return false; }
    }
    if (setVersion) {
      if (verbose) streams.stdout(`Version of ${name} set as ${version >>> 0}\n`);
      const errno = files.setVersion(name);
      if (errno !== null) { fail(errno, `while setting version on ${name}`); return false; }
    }
    if (setProject) {
      if (verbose) streams.stdout(`Project of ${name} set as ${project}\n`);
      const errno = files.setProject(name, project);
      if (errno !== null) { fail(errno, `while setting project on ${name}`); return false; }
    }
    if (st.type === 'directory' && recursive) {
      for (const entry of files.entries(name) ?? []) {
        if (entry === '.' || entry === '..') continue;
        change(`${name}/${entry}`);
      }
    }
    return true;
  };
  let status = 0;
  for (const name of args.slice(i)) if (!change(name)) status = 1;
  return done(status);
}

function runLsattr(ctx: LinuxCommandContext, args: string[]): E2pRun {
  const files = new E2pFiles(ctx);
  const streams = new Streams();
  let all = false; let dirs = false; let long = false; let recursive = false; let verbose = false;
  let generation = false; let projectOpt = false;
  const operands: string[] = [];
  let ended = false;
  for (const arg of args) {
    if (!ended && arg === '--') { ended = true; continue; }
    if (!ended && arg.length > 1 && arg.startsWith('-')) {
      for (const c of arg.slice(1)) {
        if (c === 'R') recursive = true;
        else if (c === 'V') verbose = true;
        else if (c === 'a') all = true;
        else if (c === 'd') dirs = true;
        else if (c === 'l') long = true;
        else if (c === 'v') generation = true;
        else if (c === 'p') projectOpt = true;
        else { streams.diagnostic(LSATTR_USAGE); return finished(streams, 1); }
      }
      continue;
    }
    operands.push(arg);
  }
  if (verbose) streams.diagnostic(`lsattr ${E2FSPROGS_BANNER}`);

  const listAttributes = (name: string): boolean => {
    const read = files.getFlags(name);
    if ('errno' in read) { streams.diagnostic(`lsattr: ${strerror(read.errno)} While reading flags on ${name}`); return false; }
    let prefix = '';
    if (projectOpt) {
      const project = files.getProject(name);
      if ('errno' in project) { streams.diagnostic(`lsattr: ${strerror(project.errno)} While reading project on ${name}`); return false; }
      prefix += `${String(project.project).padStart(5)} `;
    }
    if (generation) {
      const version = files.getVersion(name);
      if ('errno' in version) { streams.diagnostic(`lsattr: ${strerror(version.errno)} While reading version on ${name}`); return false; }
      prefix += `${String(version.version).padEnd(10)} `;
    }
    streams.stdout(long
      ? `${prefix}${name.padEnd(28)} ${printFlags(read.flags, true)}\n`
      : `${prefix}${printFlags(read.flags)} ${name}\n`);
    return true;
  };
  const listDirectory = (dir: string): void => {
    for (const entry of files.entries(dir) ?? []) {
      const path = dir.endsWith('/') ? `${dir}${entry}` : `${dir}/${entry}`;
      const st = files.lstat(path);
      if (st === null) { streams.diagnostic(`${path}: ${strerror(files.lookupFailure(path))}`); continue; }
      if (entry.startsWith('.') && !all) continue;
      listAttributes(path);
      if (st.type === 'directory' && recursive && entry !== '.' && entry !== '..') {
        streams.stdout(`\n${path}:\n`);
        listDirectory(path);
        streams.stdout('\n');
      }
    }
  };
  const lsattrArgs = (name: string): boolean => {
    const st = files.lstat(name);
    if (st === null) { streams.diagnostic(`lsattr: ${strerror(files.lookupFailure(name))} while trying to stat ${name}`); return false; }
    if (st.type === 'directory' && !dirs) { listDirectory(name); return true; }
    return listAttributes(name);
  };
  let status = 0;
  for (const name of operands.length === 0 ? ['.'] : operands) if (!lsattrArgs(name)) status = 1;
  return finished(streams, status);
}

export const chattrCommand: LinuxCommand = {
  name: 'chattr',
  needsNetworkContext: true,
  binaryPath: '/usr/bin/chattr',
  complete: makeArgCompleter({ flags: ['-R', '-V', '-f', '-v', '-p'] }),
  manSection: 1,
  usage: 'chattr [-pRVf] [-+=aAcCdDeijPsStTuFx] [-v version] files...',
  help: 'Change file attributes on a Linux file system.',
  options: [
    { flag: '-R', description: 'Recursively change attributes of directories and their contents.' },
    { flag: '-V', description: 'Be verbose with chattr\'s output and print the program version.' },
    { flag: '-f', description: 'Suppress most error messages.' },
    { flag: '-v', description: 'Set the file\'s version/generation number.' },
    { flag: '-p', description: 'Set the file\'s project number.' },
  ],

  run(ctx: LinuxCommandContext, args: string[]): string {
    const result = runChattr(ctx, args);
    return result.interleaved;
  },

  runWithStatusSync(ctx: LinuxCommandContext, args: string[]) {
    return runChattr(ctx, args);
  },
};

export const lsattrCommand: LinuxCommand = {
  name: 'lsattr',
  needsNetworkContext: true,
  binaryPath: '/usr/bin/lsattr',
  complete: makeArgCompleter({ flags: ['-R', '-V', '-a', '-d', '-l', '-p', '-v'] }),
  manSection: 1,
  usage: 'lsattr [-RVadlpv] [files...]',
  help: 'List file attributes on a Linux second extended file system.',
  options: [
    { flag: '-R', description: 'Recursively list attributes of directories and their contents.' },
    { flag: '-V', description: 'Display the program version.' },
    { flag: '-a', description: 'List all files in directories, including files that start with \'.\'.' },
    { flag: '-d', description: 'List directories like other files, rather than listing their contents.' },
    { flag: '-l', description: 'Print the options using long names instead of single character abbreviations.' },
    { flag: '-p', description: 'List the file\'s project number.' },
    { flag: '-v', description: 'List the file\'s version/generation number.' },
  ],

  run(ctx: LinuxCommandContext, args: string[]): string {
    const result = runLsattr(ctx, args);
    return result.interleaved;
  },

  runWithStatusSync(ctx: LinuxCommandContext, args: string[]) {
    return runLsattr(ctx, args);
  },
};
