import { accessAclOf } from '../acl/PosixAcl';
import { strerror } from '@/network/core/Errno';
import type { PathActor, VfsPath } from '../VfsPath';
import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { actorOf, type ShellContext } from '../LinuxFileCommands';
import type { INode } from '../VirtualFileSystem';
import { hardLinkRefusal, symbolicLinkRefusal } from './LinkPermission';
import { argumentFailure, backupPathFor, makeBackup, matchArgument, parseBackupControl, parseUpdateControl, type BackupControl } from './BackupControl';
import { Streams, docsResult, quoteLocale, quoteShell, quotef, usageFailure, type CoreutilsRun } from './CoreutilsKit';

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'archive', letter: 'a', takesArgument: false },
  { name: 'attributes-only', letter: '1', takesArgument: false },
  { name: 'backup', letter: 'B', takesArgument: false, optionalArgument: true },
  { name: 'copy-contents', letter: '2', takesArgument: false },
  { name: 'dereference', letter: 'L', takesArgument: false },
  { name: 'force', letter: 'f', takesArgument: false },
  { name: 'interactive', letter: 'i', takesArgument: false },
  { name: 'link', letter: 'l', takesArgument: false },
  { name: 'no-clobber', letter: 'n', takesArgument: false },
  { name: 'no-dereference', letter: 'P', takesArgument: false },
  { name: 'no-preserve', letter: '3', takesArgument: true },
  { name: 'no-target-directory', letter: 'T', takesArgument: false },
  { name: 'one-file-system', letter: 'x', takesArgument: false },
  { name: 'parents', letter: '4', takesArgument: false },
  { name: 'preserve', letter: '5', takesArgument: false, optionalArgument: true },
  { name: 'recursive', letter: 'R', takesArgument: false },
  { name: 'reflink', letter: '6', takesArgument: false, optionalArgument: true },
  { name: 'remove-destination', letter: '7', takesArgument: false },
  { name: 'sparse', letter: '8', takesArgument: true },
  { name: 'strip-trailing-slashes', letter: '9', takesArgument: false },
  { name: 'suffix', letter: 'S', takesArgument: true },
  { name: 'symbolic-link', letter: 's', takesArgument: false },
  { name: 'target-directory', letter: 't', takesArgument: true },
  { name: 'update', letter: 'u', takesArgument: false, optionalArgument: true },
  { name: 'verbose', letter: 'v', takesArgument: false },
  { name: 'context', letter: 'Z', takesArgument: false, optionalArgument: true },
  { name: 'help', letter: '0', takesArgument: false },
  { name: 'version', letter: 'W', takesArgument: false },
];

const NO_CLOBBER_WARNING = 'cp: warning: behavior of -n is non-portable and may change in future; use --update=none instead';
const OPTSTRING = 'abdfHilLnpPRrsS:t:TuvxZ';
const PRESERVE_ATTRIBUTES = ['mode', 'timestamps', 'ownership', 'links', 'context', 'xattr'] as const;
type PreserveAttribute = typeof PRESERVE_ATTRIBUTES[number];
const PRESERVE_WORDS: readonly (readonly [string, readonly PreserveAttribute[]])[] = [
  ...PRESERVE_ATTRIBUTES.map((name) => [name, [name]] as const),
  ['all', PRESERVE_ATTRIBUTES],
];
const REFLINK_WORDS: readonly (readonly [string, 'auto' | 'always' | 'never'])[] = [['auto', 'auto'], ['always', 'always'], ['never', 'never']];
const SPARSE_WORDS: readonly (readonly [string, 'never' | 'auto' | 'always'])[] = [['never', 'never'], ['auto', 'auto'], ['always', 'always']];

export interface CpRequest {
  recursive: boolean;
  preserve: Set<PreserveAttribute>;
  noClobber: boolean;
  saysNoClobber: boolean;
  stripTrailingSlashes: boolean;
  interactive: boolean;
  oneFileSystem: boolean;
  verbose: boolean;
  updateOnly: boolean;
  hardLink: boolean;
  symbolicLink: boolean;
  backup: BackupControl;
  suffix: string;
  noTargetDirectory: boolean;
  targetDirectory: string | null;
  dereference: 'always' | 'command-line' | 'never' | null;
  parents: boolean;
  removeDestination: boolean;
  force: boolean;
  attributesOnly: boolean;
  reflink: 'auto' | 'always' | 'never';
  operands: string[];
}

type Parsed = { request: CpRequest } | { early: CoreutilsRun };

function parseArguments(args: readonly string[]): Parsed {
  const request: CpRequest = {
    recursive: false, preserve: new Set(), noClobber: false, saysNoClobber: false, stripTrailingSlashes: false, interactive: false, oneFileSystem: false, verbose: false, updateOnly: false,
    hardLink: false, symbolicLink: false, backup: 'none', suffix: '~', noTargetDirectory: false, targetDirectory: null,
    dereference: null, parents: false, removeDestination: false, force: false, attributesOnly: false,
    reflink: 'never', operands: [],
  };
  const addPreserve = (word: string | undefined, remove: boolean): string | null => {
    const names = (word ?? 'mode,ownership,timestamps').split(',');
    for (const name of names) {
      const matched = matchArgument(name, PRESERVE_WORDS);
      if (matched === 'invalid' || matched === 'ambiguous') {
        return argumentFailure('cp', matched, name, remove ? '--no-preserve' : '--preserve', [...PRESERVE_ATTRIBUTES, 'all']);
      }
      for (const attribute of matched) {
        if (remove) request.preserve.delete(attribute);
        else request.preserve.add(attribute);
      }
    }
    return null;
  };
  for (const item of shortOptions(args, OPTSTRING, LONG_OPTIONS)) {
    if (item.kind === 'operand') { request.operands.push(item.value); continue; }
    if (item.kind !== 'option') return { early: usageFailure('cp', getoptDiagnostic('cp', item)) };
    let problem: string | null = null;
    switch (item.letter) {
      case '0': return { early: docsResult('cp', 'help') };
      case 'H': request.dereference = 'command-line'; break;
      case 'W': return { early: docsResult('cp', 'version') };
      case 'r': case 'R': request.recursive = true; break;
      case 'a':
        request.recursive = true;
        request.dereference ??= 'never';
        problem = addPreserve('all', false);
        break;
      case 'p': problem = addPreserve(item.argument ?? 'mode,ownership,timestamps', false); break;
      case '5': problem = addPreserve(item.argument, false); break;
      case '3': problem = addPreserve(item.argument, true); break;
      case 'n': request.noClobber = true; request.saysNoClobber = true; request.interactive = false; break;
      case 'i': request.interactive = true; request.noClobber = false; break;
      case 'f': request.force = true; break;
      case 'v': request.verbose = true; break;
      case 'u': {
        if (item.argument === undefined) { request.updateOnly = true; break; }
        const control = parseUpdateControl('cp', item.argument);
        if (control.includes('\n')) return { early: usageFailure('cp', control) };
        request.updateOnly = control === 'older';
        request.noClobber = control === 'none';
        request.interactive = false;
        break;
      }
      case 'l': request.hardLink = true; break;
      case 's': request.symbolicLink = true; break;
      case 'b': request.backup = 'existing'; break;
      case 'B': {
        const control = parseBackupControl('cp', item.argument);
        if (control.includes('\n')) return { early: usageFailure('cp', control) };
        request.backup = control as BackupControl;
        break;
      }
      case 'S': request.suffix = item.argument ?? '~'; if (request.backup === 'none') request.backup = 'existing'; break;
      case 'T': request.noTargetDirectory = true; break;
      case 'L': request.dereference = 'always'; break;
      case 'P': request.dereference = 'never'; break;
      case 'd': request.dereference = 'never'; problem = addPreserve('links', false); break;
      case 'x': request.oneFileSystem = true; break;
      case 'Z': case '2': break;
      case 't': request.targetDirectory = item.argument ?? null; break;
      case '1': request.attributesOnly = true; break;
      case '4': request.parents = true; break;
      case '7': request.removeDestination = true; break;
      case '9': request.stripTrailingSlashes = true; break;
      case '6': {
        const matched = matchArgument(item.argument ?? 'always', REFLINK_WORDS);
        if (matched === 'invalid' || matched === 'ambiguous') {
          return { early: usageFailure('cp', argumentFailure('cp', matched, item.argument ?? '', '--reflink', ['auto', 'always', 'never'])) };
        }
        request.reflink = matched;
        break;
      }
      case '8': {
        const matched = matchArgument(item.argument ?? '', SPARSE_WORDS);
        if (matched === 'invalid' || matched === 'ambiguous') {
          return { early: usageFailure('cp', argumentFailure('cp', matched, item.argument ?? '', '--sparse', ['never', 'auto', 'always'])) };
        }
        break;
      }
      default: break;
    }
    if (problem !== null) return { early: usageFailure('cp', problem) };
  }
  if (request.targetDirectory !== null && request.noTargetDirectory) {
    return { early: usageFailure('cp', 'cp: cannot combine --target-directory (-t) and --no-target-directory (-T)') };
  }
  if (request.hardLink && request.symbolicLink) request.hardLink = false;
  return { request };
}

export function cpOperands(args: readonly string[]): string[] {
  const parsed = parseArguments(args);
  return 'request' in parsed ? parsed.request.operands : [];
}

class Copier {
  private readonly answers: string[];

  constructor(private readonly ctx: ShellContext, private readonly request: CpRequest, stdin: string | undefined, readonly streams = new Streams()) {
    this.answers = (stdin ?? '').split('\n');
  }

  fail(message: string): void {
    this.streams.diagnostic(`cp: ${message}`);
    this.streams.exitCode = 1;
  }

  private confirm(targetName: string): boolean {
    this.streams.stderr(`cp: overwrite ${quoteShell(targetName)}? `);
    const answer = this.answers.shift();
    return answer !== undefined && /^[yY]/.test(answer);
  }

  private preserveMetadata(target: string, inode: INode): void {
    const { vfs, uid } = this.ctx;
    const preserve = this.request.preserve;
    if (preserve.has('ownership') && uid === 0) vfs.chown(target, inode.uid, inode.gid);
    if (preserve.has('mode')) {
      vfs.setAcl(target, 'access', accessAclOf(inode));
      vfs.chmod(target, inode.permissions & 0o7777);
      if (inode.type === 'directory') vfs.setAcl(target, 'default', inode.defaultAcl ?? []);
    }
    if (preserve.has('timestamps')) vfs.setTimes(target, { atime: inode.atime, mtime: inode.mtime });
  }

  private announce(sourceName: string, targetName: string, backup: string | null, target = ''): void {
    if (!this.request.verbose) return;
    const suffix = backup === null ? '' : ` (backup: ${quoteShell(targetName + backup.slice(target.length))})`;
    this.streams.stdout(`${quoteShell(sourceName)} -> ${quoteShell(targetName)}${suffix}\n`);
  }

  private readonly ancestors: number[] = [];
  private top: { readonly sourceName: string; readonly targetName: string; created: number | null; reached: boolean } = { sourceName: '', targetName: '', created: null, reached: false };

  copy(source: string, target: string, sourceName: string, targetName: string, depth = 0): void {
    const { ctx, request } = this;
    const link = ctx.vfs.lstat(source);
    if (link === null) { this.fail(`cannot stat ${quoteShell(sourceName)}: ${ctx.vfs.absenceOf(source)}`); return; }
    const follow = request.dereference === 'always'
      || (depth === 0 && (request.dereference === 'command-line' || sourceName.endsWith('/') || (request.dereference === null && !request.recursive)));
    const inode = link.type === 'symlink' && follow ? ctx.vfs.resolveInode(source) : link;
    if (inode === null) { this.fail(`cannot stat ${quoteShell(sourceName)}: ${ctx.vfs.absenceOf(source)}`); return; }
    if (depth === 0 && (inode.type === 'directory' ? request.recursive : request.backup === 'none')) {
      const named = inode.type === 'directory' ? `${source}\0${target}` : source;
      if (this.namedSources.has(named)) {
        this.streams.diagnostic(`cp: warning: source ${inode.type === 'directory' ? 'directory' : 'file'} ${quoteShell(sourceName)} specified more than once`);
        return;
      }
      this.namedSources.add(named);
    }
    const entry = ctx.vfs.path(target, '/', actorOf(ctx));
    const existing = entry.lstatNode() ?? entry.danglingEntry();
    const looksAtLink = inode.type !== 'file' || request.symbolicLink || request.hardLink || request.backup !== 'none' || request.removeDestination;
    const seen = looksAtLink ? existing : entry.inode();
    const unseen = seen === null ? entry.absence() : null;
    if (unseen !== null && unseen !== strerror('ENOENT') && !(request.force && unseen === strerror('ELOOP'))) {
      this.fail(`cannot stat ${quoteShell(targetName)}: ${unseen}`);
      return;
    }
    if (existing === null && unseen === strerror('ELOOP')) {
      this.fail(`cannot remove ${quoteShell(targetName)}: ${unseen}`);
      return;
    }
    const parentRefusal = (operation: 'mkdir' | 'symlink' | 'mknod'): string | null =>
      (entry.parent().inode() !== null && !entry.acceptsCreation(operation) ? 'Permission denied' : null);
    if (inode.type === 'directory') {
      if (!request.recursive) { this.fail(`-r not specified; omitting directory ${quoteShell(sourceName)}`); return; }
      const resolved = existing !== null && existing.type === 'symlink' ? ctx.vfs.resolveInode(target) ?? (targetName.endsWith('/') ? null : existing) : existing;
      if (resolved !== null && resolved.id === inode.id) {
        this.fail(`${quoteShell(sourceName)} and ${quoteShell(targetName)} are the same file`);
        return;
      }
      if (depth === 0) this.top = { sourceName, targetName, created: null, reached: false };
      if (inode.id === this.top.created) {
        this.fail(`cannot copy a directory, ${quoteShell(this.top.sourceName)}, into itself, ${quoteShell(this.top.targetName)}`);
        this.top.reached = true;
        return;
      }
      if (this.ancestors.includes(inode.id)) {
        this.fail(`cannot copy cyclic symbolic link ${quoteShell(sourceName)}`);
        return;
      }
      if (resolved !== null && resolved.type !== 'directory') {
        this.fail(`cannot overwrite non-directory ${quoteShell(targetName)} with directory ${quoteShell(sourceName)}`);
        return;
      }
      if (resolved === null) {
        const refused = parentRefusal('mkdir');
        if (refused !== null) { this.fail(`cannot create directory ${quoteShell(targetName)}: ${refused}`); return; }
        const mode = request.preserve.has('mode') ? inode.permissions & 0o7777 : inode.permissions & 0o777 & ~ctx.umask;
        if (existing !== null) { this.fail(`cannot create directory ${quoteShell(targetName)}: ${strerror('EEXIST')}`); return; }
        if (!ctx.vfs.mkdir(target, mode, ctx.uid, ctx.gid)) { this.fail(`cannot create directory ${quoteShell(targetName)}: ${entry.absence()}`); return; }
        if (this.top.created === null) this.top.created = ctx.vfs.resolveInode(target)?.id ?? null;
        this.announce(sourceName, targetName, null);
      } else if (request.verbose) this.announce(sourceName, targetName, null);
      const rootDevice = request.oneFileSystem ? ctx.deviceOf?.(source) : undefined;
      const entries = ctx.vfs.listDirectory(source);
      if (entries === null) this.fail(`cannot access ${quoteShell(sourceName)}: Permission denied`);
      this.ancestors.push(inode.id);
      for (const entry of entries ?? []) {
        if (this.top.reached) break;
        if (entry.name === '.' || entry.name === '..') continue;
        if (rootDevice !== undefined && ctx.vfs.lstat(`${source}/${entry.name}`)?.type === 'directory' && ctx.deviceOf?.(`${source}/${entry.name}`) !== rootDevice) continue;
        this.copy(`${source}/${entry.name}`, `${target}/${entry.name}`, within(sourceName, entry.name), within(targetName, entry.name), depth + 1);
      }
      this.ancestors.pop();
      this.preserveMetadata(target, inode);
      return;
    }
    if (existing !== null) {
      const linking = request.hardLink || request.symbolicLink;
      const resolved = existing.type === 'symlink' && !linking && !(inode.type === 'symlink' && !follow) ? ctx.vfs.resolveInode(target) ?? existing : existing;
      if (resolved.id === inode.id) {
        if (request.hardLink) return;
        if (target === source || (request.backup === 'none' && !request.removeDestination)) {
          this.fail(`${quoteShell(sourceName)} and ${quoteShell(targetName)} are the same file`);
          return;
        }
      }
      if (request.updateOnly && resolved.mtime >= inode.mtime) return;
      if (request.interactive) {
        if (!this.confirm(targetName)) { this.streams.exitCode = 1; return; }
      } else if (request.noClobber) return;
      if (depth === 0 && request.backup !== 'numbered' && resolved.type !== 'directory' && this.justCreated.get(target) === resolved.id) {
        this.fail(`will not overwrite just-created ${quoteShell(targetName)} with ${quoteShell(sourceName)}`);
        return;
      }
      if (resolved.type === 'directory') {
        this.fail(`cannot overwrite directory ${quoteShell(targetName)} with non-directory`);
        return;
      }
    }
    const backup = existing !== null && request.backup !== 'none' ? makeBackup(ctx.vfs, target, request.backup, request.suffix) : null;
    const neverFollows = request.dereference === 'never' || (request.dereference === null && request.recursive && !request.hardLink);
    const removesFirst = existing !== null && request.backup === 'none' && (request.removeDestination
      || (request.preserve.has('links') && existing.linkCount > 1) || (neverFollows && inode.type !== 'file'));
    if (removesFirst && !this.remove(target, targetName)) return;
    if (depth === 0 && request.backup === 'none' && existing?.type === 'symlink' && !removesFirst && this.justCreated.get(target) === existing.id) {
      this.fail(`will not copy ${quoteShell(sourceName)} through just-created symlink ${quoteShell(targetName)}`);
      return;
    }
    this.announce(sourceName, targetName, backup, target);
    const occupied = existing !== null && backup === null && !removesFirst;
    const earlier = request.preserve.has('links') && inode.linkCount > 1 ? this.copied.get(inode.id) : undefined;
    if (earlier !== undefined) {
      if (occupied && !this.remove(target, targetName)) return;
      if (!ctx.vfs.createHardLink(target, earlier.target)) this.fail(`cannot create hard link ${quoteShell(targetName)} to ${quoteShell(earlier.targetName)}: ${entry.absence()}`);
      return;
    }
    if (inode.linkCount > 1) this.copied.set(inode.id, { target, targetName });
    if (request.symbolicLink) this.linkSymbolically(entry, sourceName, targetName, occupied);
    else if (request.hardLink) this.linkHard(entry, inode.type === 'symlink' ? source : ctx.vfs.realpath(source) ?? source, sourceName, targetName, occupied);
    else if (inode.type === 'symlink') this.copyLink(entry, inode.target, targetName);
    else if (inode.type !== 'file' && request.recursive) this.recreate(inode, target, targetName, entry.parent().inode() === null ? entry.absence() : parentRefusal('mknod'));
    else this.copyRegular(inode, entry, source, sourceName, targetName, occupied ? existing : null, unseen);
    const made = ctx.vfs.lstat(target);
    if (depth === 0 && made !== null) this.justCreated.set(target, made.id);
  }

  private readonly justCreated = new Map<string, number>();
  private readonly namedSources = new Set<string>();
  private readonly copied = new Map<number, { readonly target: string; readonly targetName: string }>();

  withoutBackup(): Copier {
    return new Copier(this.ctx, { ...this.request, backup: 'none' }, undefined, this.streams);
  }

  makeParents(sourceName: string, kept: string, destination: string, destinationName: string): void {
    const { ctx } = this;
    const parts = kept.replace(/\/+$/, '').split('/').slice(0, -1);
    const lead = sourceName.slice(0, sourceName.length - kept.length);
    for (let count = 1; count <= parts.length; count++) {
      const prefix = parts.slice(0, count).join('/');
      const made = ctx.vfs.normalizePath(`${destination}/${prefix}`, '/');
      if (ctx.vfs.lstat(made) !== null) continue;
      const mode = ctx.vfs.path(`${lead}${prefix}`, ctx.cwd, actorOf(ctx)).inode()?.permissions ?? 0o777;
      if (!ctx.vfs.mkdir(made, mode & 0o777 & ~ctx.umask, ctx.uid, ctx.gid)) return;
      if (this.request.verbose) this.streams.stdout(`${lead}${prefix} -> ${destinationName}/${prefix}\n`);
    }
  }

  private remove(target: string, targetName: string): boolean {
    const kept = this.ctx.vfs.removalRefusal(target);
    if (kept !== null) { this.fail(`cannot remove ${quoteShell(targetName)}: ${kept}`); return false; }
    this.ctx.vfs.deleteFile(target);
    if (this.request.verbose) this.streams.stdout(`removed ${quoteShell(targetName)}\n`);
    return true;
  }

  private linkHard(link: VfsPath, source: string, sourceName: string, targetName: string, occupied: boolean): void {
    const { ctx, request } = this;
    const actor = actorOf(ctx);
    const kept = occupied && !request.force && !request.interactive;
    const refusal = kept ? strerror('EEXIST') : hardLinkRefusal(ctx, actor, ctx.vfs.path(source, '/', actor), link);
    if (refusal === null && occupied) ctx.vfs.deleteFile(link.value);
    if (refusal === null && ctx.vfs.createHardLink(link.value, source)) return;
    this.fail(`cannot create hard link ${quoteShell(targetName)} to ${quoteShell(sourceName)}: ${refusal ?? strerror('EXDEV')}`);
  }

  private linkSymbolically(link: VfsPath, sourceName: string, targetName: string, occupied: boolean): void {
    const { ctx } = this;
    const parent = link.parent().inode();
    if (!sourceName.startsWith('/') && parent !== null && parent.id !== ctx.vfs.path('.', ctx.cwd, actorOf(ctx)).inode()?.id) {
      this.fail(`${quotef(targetName)}: can make relative symbolic links only in current directory`);
      return;
    }
    const refusal = occupied && !this.request.force ? strerror('EEXIST') : symbolicLinkRefusal(ctx, link);
    if (refusal === null && occupied) ctx.vfs.deleteFile(link.value);
    if (refusal === null && ctx.vfs.createSymlink(link.value, sourceName, ctx.uid, ctx.gid)) return;
    this.fail(`cannot create symbolic link ${quoteShell(targetName)} to ${quoteShell(sourceName)}: ${refusal ?? strerror(ctx.vfs.writeErrno)}`);
  }

  private copyLink(link: VfsPath, pointsTo: string, targetName: string): void {
    const { ctx } = this;
    const refusal = symbolicLinkRefusal(ctx, link);
    if (refusal === null && ctx.vfs.createSymlink(link.value, pointsTo, ctx.uid, ctx.gid)) return;
    this.fail(`cannot create symbolic link ${quoteShell(targetName)}: ${refusal ?? strerror(ctx.vfs.writeErrno)}`);
  }

  private copyRegular(inode: INode, entry: VfsPath, source: string, sourceName: string, targetName: string, occupant: INode | null, unseen: string | null): void {
    const { ctx, request } = this;
    const target = entry.value;
    if (inode.type === 'socket') { this.fail(`cannot open ${quoteShell(sourceName)} for reading: ${strerror('ENXIO')}`); return; }
    const unread = ctx.vfs.path(source, '/', actorOf(ctx)).openRefusal();
    if (unread !== null) { this.fail(`cannot open ${quoteShell(sourceName)} for reading: ${unread}`); return; }
    if (occupant?.type === 'symlink' && unseen === strerror('ENOENT')) {
      this.fail(targetName.endsWith('/')
        ? `cannot create regular file ${quoteShell(targetName)}: ${strerror('ENOTDIR')}`
        : `not writing through dangling symlink ${quoteShell(targetName)}`);
      return;
    }
    if (occupant !== null && request.force && (unseen === strerror('ELOOP') || (ctx.openRefusal?.(target) ?? null) !== null) && !this.remove(target, targetName)) return;
    const namesNothing = targetName.endsWith('/') && entry.parent().inode() !== null && entry.inode() === null;
    const refusal = namesNothing ? strerror('ENOTDIR') : ctx.openRefusal?.(target) ?? null;
    if (refusal !== null && refusal !== strerror('ENOENT')) {
      this.fail(`cannot create regular file ${quoteShell(targetName)}: ${refusal}`);
      return;
    }
    if (inode.type === 'fifo') { this.fail(`cannot copy ${quoteShell(sourceName)} to ${quoteShell(targetName)}`); return; }
    if (request.reflink === 'always') {
      this.fail(`failed to clone ${quoteShell(targetName)} from ${quoteShell(sourceName)}: Operation not supported`);
      return;
    }
    const keepContent = request.attributesOnly && ctx.vfs.lstat(target) !== null;
    if (!keepContent) {
      const content = request.attributesOnly ? '' : ctx.vfs.readFile(source);
      if (content === null) { this.fail(`cannot open ${quoteShell(sourceName)} for reading: Permission denied`); return; }
      const declaredBytes = request.attributesOnly || inode.generator !== undefined || inode.size <= content.length ? undefined : inode.size;
      const created = ctx.vfs.createFileAt(target, content, inode.permissions & 0o777 & ~ctx.umask, ctx.uid, ctx.gid, [], declaredBytes);
      if (created !== null && !request.attributesOnly && (inode.overwrittenRanges ?? []).length > 0) ctx.vfs.setOverwrittenRanges(target, inode.overwrittenRanges ?? []);
      if (created === null && ctx.vfs.writeErrno === 'EFBIG') {
        this.fail(`error writing ${quoteShell(targetName)}: ${strerror('EFBIG')}`);
        return;
      }
      if (created === null && !ctx.vfs.hasRoomFor(target, content, false)) {
        ctx.vfs.createFileAt(target, '', inode.permissions & 0o777 & ~ctx.umask, ctx.uid, ctx.gid);
        this.fail(`error writing ${quoteShell(targetName)}: ${strerror('ENOSPC')}`);
        return;
      }
      if (created === null) {
        const refused = ctx.vfs.mayOpenForWrite(target, { append: false, truncate: true });
        this.fail(`cannot create regular file ${quoteShell(targetName)}: ${refused === null ? entry.absence() : strerror(refused)}`);
        return;
      }
    }
    this.preserveMetadata(target, inode);
  }

  private recreate(inode: INode, target: string, targetName: string, parentRefusal: string | null): void {
    const { ctx } = this;
    const permissions = inode.permissions & 0o777 & ~ctx.umask;
    const device = inode.type === 'chardev' || inode.type === 'blockdev';
    const refusal = parentRefusal ?? (device && ctx.uid !== 0 ? strerror('EPERM') : null);
    const made = refusal === null && (device
      ? ctx.vfs.createDevice(target, inode.type as 'chardev' | 'blockdev', inode.rdev?.major ?? 0, inode.rdev?.minor ?? 0, permissions, ctx.uid, ctx.gid)
      : inode.type === 'fifo' ? ctx.vfs.createFifo(target, permissions, ctx.uid, ctx.gid) : ctx.vfs.createSocket(target, permissions, ctx.uid, ctx.gid));
    if (!made) {
      this.fail(`cannot create ${inode.type === 'fifo' ? 'fifo' : 'special file'} ${quoteShell(targetName)}: ${refusal ?? strerror(ctx.vfs.writeErrno)}`);
      return;
    }
    this.preserveMetadata(target, inode);
  }
}

function missingParent(ctx: ShellContext, name: string, actor: PathActor): { readonly shown: string; readonly reason: string } | null {
  const slash = name.replace(/\/+$/, '').lastIndexOf('/');
  if (slash <= 0) return null;
  const parents = name.slice(0, slash).split('/');
  for (let count = 1; count <= parents.length; count++) {
    const shown = parents.slice(0, count).join('/');
    const reason = shown === '' ? null : ctx.vfs.path(shown, ctx.cwd, actor).directoryRefusal();
    if (reason !== null) return { shown, reason };
  }
  return null;
}

const within = (directory: string, name: string): string => (directory.endsWith('/') ? `${directory}${name}` : `${directory}/${name}`);

function baseOf(name: string): string {
  const trimmed = name.replace(/\/+$/, '');
  return trimmed.slice(trimmed.lastIndexOf('/') + 1) || trimmed;
}

export function runCp(ctx: ShellContext, args: readonly string[], stdin: string | undefined): CoreutilsRun {
  const parsed = parseArguments(args);
  if ('early' in parsed) return parsed.early;
  const request = parsed.request;
  const operands = [...request.operands];
  if (request.targetDirectory === null && operands.length === 0) return usageFailure('cp', 'cp: missing file operand');
  if (request.noTargetDirectory && operands.length > 2) return usageFailure('cp', `cp: extra operand ${quoteLocale(operands[2])}`);
  const destinationName = request.targetDirectory ?? operands.pop() as string;
  if (operands.length === 0) {
    return usageFailure('cp', request.targetDirectory === null
      ? `cp: missing destination file operand after ${quoteShell(destinationName)}`
      : 'cp: missing file operand');
  }
  const copier = new Copier(ctx, request, stdin);
  if (request.saysNoClobber) copier.streams.diagnostic(NO_CLOBBER_WARNING);
  const actor = actorOf(ctx);
  const destination = ctx.vfs.path(destinationName, ctx.cwd, actor);
  const destinationIsDirectory = destination.isDirectory();
  const mustBeDirectory = request.targetDirectory !== null || request.parents || operands.length > 1;
  if (request.parents && request.targetDirectory === null && operands.length === 1 && !destinationIsDirectory) {
    return usageFailure('cp', 'cp: with --parents, the destination must be a directory');
  }
  if (mustBeDirectory && !destinationIsDirectory) {
    copier.fail(`target${request.targetDirectory !== null ? ' directory' : ''} ${quoteShell(destinationName)}: ${destination.directoryRefusal()}`);
    return copier.streams.result();
  }
  const intoDirectory = !request.noTargetDirectory && destinationIsDirectory;
  for (const typed of operands) {
    const sourceName = request.stripTrailingSlashes && intoDirectory ? typed.replace(/\/+$/, '') || typed : typed;
    const source = ctx.vfs.path(sourceName, ctx.cwd, actor);
    const unseenParent = request.parents ? missingParent(ctx, sourceName, actor) : null;
    if (unseenParent !== null) { copier.fail(`failed to get attributes of ${quoteShell(unseenParent.shown)}: ${unseenParent.reason}`); continue; }
    const kept = sourceName.replace(/^\/+/, '');
    if (request.parents) copier.makeParents(sourceName, kept, destination.value, destinationName.replace(/\/+$/, ''));
    const sourceNode = source.lstatNode();
    if (sourceNode === null) { copier.fail(`cannot stat ${quoteShell(sourceName)}: ${source.absence()}`); continue; }
    if (/\/$/.test(sourceName) && sourceNode.type !== 'directory' && !(sourceNode.type === 'symlink' && source.isDirectory())) {
      copier.fail(`cannot stat ${quoteShell(sourceName)}: Not a directory`);
      continue;
    }
    const relative = request.parents ? kept : baseOf(sourceName);
    const target = intoDirectory ? destination.join(relative).entry().value : destination.value;
    const targetName = intoDirectory ? `${destinationName.replace(/\/+$/, '')}/${relative}` : destinationName;
    if (request.force && request.backup !== 'none' && source.value === target && sourceNode.type === 'file') {
      const saved = backupPathFor(ctx.vfs, target, request.backup, request.suffix) ?? target;
      copier.withoutBackup().copy(source.value, saved, sourceName, targetName + saved.slice(target.length));
      continue;
    }
    copier.copy(source.value, target, sourceName, targetName);
  }
  return copier.streams.result();
}
