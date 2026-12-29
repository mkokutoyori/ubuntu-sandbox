import { remembering } from '@/network/core/Remembered';
import { collationOf, type Collation } from './locale/LocaleEnvironment';
import { strerror } from '@/network/core/Errno';
/**
 * File operation commands: touch, ls, cat, cp, mv, rm, mkdir, rmdir, ln, echo, pwd, cd, tee
 */

import { formatLsTime, parseLsTimeStyle, parseTouchDate, parseTouchStamp, type LsTimeStyle } from './time/FileTimes';
import { simulationNowMs } from '@/network/core/SystemClock';

import { VirtualFileSystem, INode } from './VirtualFileSystem';
import { LinuxUserManager } from './LinuxUserManager';
import { argumentFailure } from './coreutils/BackupControl';
import { gnuOptionSet } from './GnuOptionGuard';
import { fnmatch } from './fs/Glob';
import { versionCompare } from './LinuxTextCommands';
import { lsColumns, lsCommas, lsEscapeNonPrinting, lsExtension, lsHideControl, lsHumanSize, lsQuoteC, lsQuoteShell, type LsFormat, type LsShellStyle } from './LsLayout';
import { parseBlockSize, scaledSize, type BlockScale } from './coreutils/BlockSize';
import { Streams, quoteLocale, quoteShell, usesCurlyQuotes, type CoreutilsRun } from './coreutils/CoreutilsKit';
import { shortOptions } from './commands/Getopt';
import { LsPainter, type LsColorEnvironment } from './coreutils/LsColors';
import { parseChmodMode } from './ChmodMode';
import { interpretEscapes } from './LinuxShellParser';
import type { PathActor, VfsPath } from './VfsPath';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export function actorOf(ctx: ShellContext): PathActor {
  const groups = ctx.userMgr.processGroups() ?? [];
  return {
    uid: ctx.uid,
    gid: ctx.gid,
    gids: groups.map((g) => g.gid),
    user: ctx.userMgr.currentUser,
    groupNames: groups.map((g) => g.name),
  };
}

export interface ShellContext {
  vfs: VirtualFileSystem;
  userMgr: LinuxUserManager;
  cwd: string;
  umask: number;
  uid: number;
  gid: number;
  color?: boolean;
  /** True when this command's stdout is not a terminal — piped into a
   *  later command or redirected to a file (`>`/`>>`). Mirrors real
   *  coreutils' `isatty(STDOUT_FILENO)` check. */
  isPiped?: boolean;
  openRefusal?: (absPath: string, append?: boolean) => string | null;
  zone?: string;
  nowMs?: () => number;
  deviceOf?: (absPath: string) => number;
  hostname?: () => string;
  environment?: () => Readonly<Record<string, string>>;
}

export function cmdTouch(ctx: ShellContext, args: string[]): string {
  const errors: string[] = [];
  const nowMs = ctx.nowMs?.() ?? simulationNowMs();
  let setAccess = false;
  let setModify = false;
  let noCreate = false;
  let noDereference = false;
  const actor = actorOf(ctx);
  let stampMs: number | null = null;
  let dateSpec: string | null = null;
  let stampSpec: string | null = null;
  let referenceName: string | null = null;
  const targets: string[] = [];
  const bad = (message: string): string => `touch: ${message}`;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') { targets.push(...args.slice(i + 1)); break; }
    if (arg.startsWith('--')) {
      const [name, inline] = arg.slice(2).split(/=(.*)/s, 2);
      if (name === 'no-create') noCreate = true;
      else if (name === 'no-dereference') noDereference = true;
      else if (name === 'date') {
        const spec = inline ?? args[++i] ?? '';
        dateSpec = spec;
      } else if (name === 'reference') {
        const ref = inline ?? args[++i] ?? '';
        referenceName = ref;
      } else if (name === 'time') {
        const which = inline ?? args[++i] ?? '';
        if (/^(atime|access|use)$/.test(which)) setAccess = true;
        else if (/^(mtime|modify)$/.test(which)) setModify = true;
        else return `${argumentFailure('touch', 'invalid', which, '--time', ['atime, access, use', 'mtime, modify'])}\nTry 'touch --help' for more information.`;
      }
      continue;
    }
    if (arg.length > 1 && arg.startsWith('-')) {
      for (let k = 1; k < arg.length; k++) {
        const flag = arg[k];
        if (flag === 'a') setAccess = true;
        else if (flag === 'm') setModify = true;
        else if (flag === 'c') noCreate = true;
        else if (flag === 'h') noDereference = true;
        else if (flag === 'd' || flag === 't' || flag === 'r') {
          const operand = arg.slice(k + 1) || args[++i] || '';
          if (flag === 'd') {
            dateSpec = operand;
          } else if (flag === 't') {
            stampSpec = operand;
          } else {
            referenceName = operand;
          }
          break;
        }
      }
      continue;
    }
    targets.push(arg);
  }

  const reference = referenceName === null ? null : ctx.vfs.path(referenceName, ctx.cwd, actor);
  const referenceNode = noDereference ? reference?.lstatNode() : reference?.inode();
  if (reference !== null && !referenceNode) return bad(`failed to get attributes of ${quoteShell(referenceName ?? '')}: ${reference.absence()}`);
  const referenceMs = referenceNode?.mtime ?? null;
  if (stampSpec !== null && (dateSpec !== null || referenceMs !== null)) {
    return "touch: cannot specify times from more than one source\nTry 'touch --help' for more information.";
  }
  if (stampSpec !== null) {
    const parsed = parseTouchStamp(stampSpec, ctx.zone, nowMs);
    if (parsed === null) return bad(`invalid date format ${quoteLocale(stampSpec)}`);
    stampMs = parsed;
  } else if (dateSpec !== null) {
    const parsed = parseTouchDate(dateSpec, ctx.zone, referenceMs ?? nowMs);
    if (parsed === null) return bad(`invalid date format ${quoteLocale(dateSpec)}`);
    stampMs = parsed;
  } else if (referenceMs !== null) {
    stampMs = referenceMs;
  }
  if (targets.length === 0) return 'touch: missing file operand\nTry \'touch --help\' for more information.';
  const both = !setAccess && !setModify;
  for (const arg of targets) {
    const target = ctx.vfs.path(arg, ctx.cwd, actor);
    const path = target.value;
    const existed = (noDereference ? target.lstatNode() : target.inode()) !== null;
    if (!existed) {
      const uncreated = noCreate || noDereference ? strerror('EISDIR') : target.creationRefusal();
      const unseen = target.absence();
      if (noCreate && unseen === strerror('ENOENT')) continue;
      if (uncreated !== null) {
        errors.push(uncreated === strerror('EISDIR') ? `touch: setting times of '${arg}': ${unseen}` : `touch: cannot touch '${arg}': ${uncreated}`);
        continue;
      }
    }
    const flagged = existed ? ctx.vfs.maySetattr(path, stampMs === null ? 'touch' : 'attributes') : ctx.vfs.mayCreate(path);
    if (flagged === 'EROFS') {
      errors.push(`touch: cannot touch '${arg}': ${strerror(flagged)}`);
      continue;
    }
    if (flagged !== null) {
      errors.push(`touch: setting times of '${arg}': ${existed ? strerror(flagged) : target.absence()}`);
      continue;
    }
    if (existed ? !noDereference && !target.canWrite() && (ctx.vfs.mediator !== null || !target.ownedByActor()) : target.parent().exists() && !target.acceptsCreation()) {
      errors.push(`touch: cannot touch '${arg}': Permission denied`);
      continue;
    }
    const owner = (noDereference ? target.lstatNode() : target.inode())?.uid;
    if (existed && stampMs !== null && ctx.uid !== 0 && owner !== ctx.uid) {
      errors.push(`touch: setting times of '${arg}': ${strerror('EPERM')}`);
      continue;
    }
    if (!existed) {
      ctx.vfs.touch(path, ctx.uid, ctx.gid, ctx.umask, actor.gids ?? []);
      if (!ctx.vfs.exists(path)) {
        errors.push(ctx.vfs.freeInodes() === 0
          ? `touch: cannot touch '${arg}': No space left on device`
          : `touch: cannot touch '${arg}': ${target.absence()}`);
        continue;
      }
    }
    const at = stampMs ?? nowMs;
    ctx.vfs.setTimes(path, {
      atime: both || setAccess ? at : undefined,
      mtime: both || setModify ? at : undefined,
    }, ctx.uid, ctx.gid, !noDereference);
  }
  return errors.join('\n');
}

const DIRECTORY_BYTES = 4096;
const DEFAULT_LINE_WIDTH = 80;

type LsSort = 'name' | 'size' | 'time' | 'extension' | 'version' | 'width' | 'none';
type LsIndicator = 'none' | 'slash' | 'file-type' | 'classify';
type LsQuoting = 'literal' | 'c' | 'c-maybe' | 'escape' | 'locale' | 'clocale' | LsShellStyle;
type LsAll = 'none' | 'almost' | 'all';

interface LsTiming {
  field: 'mtime' | 'atime' | 'ctime';
  style: LsTimeStyle | null;
  reverse: boolean;
}

interface LsOpts {
  collate: Collation;
  timing: LsTiming;
  format: LsFormat;
  all: LsAll;
  showInode: boolean;
  showSize: boolean;
  human: 1024 | 1000 | null;
  scale: BlockScale | null;
  indicator: LsIndicator;
  quoting: LsQuoting;
  hideControl: boolean;
  useColor: boolean;
  painter: LsPainter | null;
  sort: LsSort;
  groupDirectoriesFirst: boolean;
  recursive: boolean;
  ignore: string[];
  hide: string[];
  ignoreBackups: boolean;
  width: number;
  tabSize: number;
  zero: boolean;
  dired: boolean;
  hyperlink: boolean;
  context: boolean;
  hideOwner: boolean;
  hideGroup: boolean;
  numeric: boolean;
  author: boolean;
  dereference: 'none' | 'arguments' | 'all';
}

interface LsEntry {
  name: string;
  inode: INode;
  absPath: string;
}

export const lsSize = (inode: INode): number => (inode.type === 'directory' ? DIRECTORY_BYTES : inode.size);

export const lsBlocksKiB = (inode: INode): number => {
  if (inode.type === 'directory') return 4;
  if (inode.type === 'symlink' || inode.type === 'chardev' || inode.type === 'blockdev') return 0;
  return Math.ceil(inode.size / 4096) * 4;
};

const LS_ARGUMENT_CHOICES: Readonly<Record<string, readonly string[]>> = {
  hyperlink: ["'always', 'yes', 'force'", "'never', 'no', 'none'", "'auto', 'tty', 'if-tty'"],
  color: ["'always', 'yes', 'force'", "'never', 'no', 'none'", "'auto', 'tty', 'if-tty'"],
  classify: ["'always', 'yes', 'force'", "'never', 'no', 'none'", "'auto', 'tty', 'if-tty'"],
  sort: ["'none'", "'time'", "'size'", "'extension'", "'version'", "'width'"],
  format: ["'verbose', 'long'", "'commas'", "'horizontal', 'across'", "'vertical'", "'single-column'"],
  time: ["'atime', 'access', 'use'", "'ctime', 'status'", "'mtime', 'modification'", "'birth', 'creation'"],
  'indicator-style': ["'none'", "'slash'", "'file-type'", "'classify'"],
  'quoting-style': ["'literal'", "'shell'", "'shell-always'", "'shell-escape'", "'shell-escape-always'", "'c'", "'c-maybe'", "'escape'", "'locale'", "'clocale'"],
};

function lsInvalidArgument(option: string, value: string, requestedKind: 'invalid' | 'ambiguous' = 'invalid'): string {
  const kind = value === '' ? 'ambiguous' : requestedKind;
  const choices = LS_ARGUMENT_CHOICES[option];
  const lines = [`ls: ${kind} argument ${quoteLocale(value)} for ${quoteLocale(`--${option}`)}`];
  if (choices !== undefined) lines.push('Valid arguments are:', ...choices.map((choice) => `  - ${choice.replace(/'([^']*)'/g, (_whole, word: string) => quoteLocale(word))}`), "Try 'ls --help' for more information.");
  return lines.join('\n');
}

const LS_QUOTING_STYLES: readonly LsQuoting[] = ['literal', 'c', 'c-maybe', 'escape', 'locale', 'clocale', 'shell', 'shell-always', 'shell-escape', 'shell-escape-always'];

function lsQuotingStyle(given: string): LsQuoting | { readonly refusal: 'ambiguous' | 'invalid' } {
  const prefixed = LS_QUOTING_STYLES.filter((name) => name.startsWith(given));
  const exact = LS_QUOTING_STYLES.find((name) => name === given);
  if (exact !== undefined) return exact;
  return given !== '' && prefixed.length === 1 ? prefixed[0] : { refusal: prefixed.length > 1 ? 'ambiguous' : 'invalid' };
}

function lsDefaultQuoting(ctx: ShellContext): { readonly quoting: LsQuoting; readonly diagnostics: readonly string[] } {
  const standard: LsQuoting = ctx.color === true ? 'shell-escape' : 'literal';
  const asked = ctx.environment?.().QUOTING_STYLE;
  if (asked === undefined) return { quoting: standard, diagnostics: [] };
  const style = lsQuotingStyle(asked);
  if (typeof style !== 'object') return { quoting: style, diagnostics: [] };
  return { quoting: standard, diagnostics: [`ls: ignoring invalid value of environment variable QUOTING_STYLE: ${quoteLocale(asked)}`] };
}

function parseLsArguments(ctx: ShellContext, args: readonly string[]): { opts: LsOpts; paths: string[]; dirOnly: boolean } | string {
  const set = gnuOptionSet('ls');
  const opts: LsOpts = {
    collate: collationOf(ctx.environment?.() ?? {}),
    timing: { field: 'mtime', style: null, reverse: false },
    format: ctx.isPiped === true ? 'single' : 'columns',
    all: 'none', showInode: false, showSize: false, human: null, scale: null, indicator: 'none', quoting: lsDefaultQuoting(ctx).quoting,
    hideControl: false, useColor: false, painter: null, sort: 'name', groupDirectoriesFirst: false,
    recursive: false, ignore: [], hide: [], ignoreBackups: false, width: DEFAULT_LINE_WIDTH, zero: false, dired: false, hyperlink: false, tabSize: 8,
    context: false, hideOwner: false, hideGroup: false, numeric: false, author: false, dereference: 'none',
  };
  const paths: string[] = [];
  let dirOnly = false;
  let sortChosen = false;
  const setFormat = (word: string): boolean => {
    const formats: Record<string, LsFormat> = {
      long: 'long', verbose: 'long', 'single-column': 'single', across: 'across', horizontal: 'across',
      vertical: 'columns', commas: 'commas',
    };
    const format = formats[word];
    if (format === undefined) return false;
    opts.format = format;
    return true;
  };
  for (const item of shortOptions(args, set.optstring, set.long)) {
    if (item.kind === 'operand') { paths.push(item.value); continue; }
    if (item.kind !== 'option') continue;
    const long = item.long;
    const argument = item.argument;
    switch (long ?? item.letter) {
      case 'l': opts.format = 'long'; break;
      case 'g': opts.format = 'long'; opts.hideOwner = true; break;
      case 'o': opts.format = 'long'; opts.hideGroup = true; break;
      case 'n': opts.format = 'long'; opts.numeric = true; break;
      case 'G': opts.hideGroup = true; break;
      case 'a': opts.all = 'all'; break;
      case 'A': if (opts.all !== 'all') opts.all = 'almost'; break;
      case 'f': opts.all = 'all'; opts.sort = 'none'; sortChosen = true; opts.showSize = false; opts.useColor = false; break;
      case 'i': opts.showInode = true; break;
      case 's': opts.showSize = true; break;
      case 'S': opts.sort = 'size'; sortChosen = true; break;
      case 't': opts.sort = 'time'; sortChosen = true; break;
      case 'X': opts.sort = 'extension'; sortChosen = true; break;
      case 'v': opts.sort = 'version'; sortChosen = true; break;
      case 'U': opts.sort = 'none'; sortChosen = true; break;
      case 'R': opts.recursive = true; break;
      case 'd': dirOnly = true; break;
      case 'r': opts.timing.reverse = true; break;
      case 'c': opts.timing.field = 'ctime'; break;
      case 'u': opts.timing.field = 'atime'; break;
      case '1': if (opts.format !== 'long') opts.format = 'single'; break;
      case 'C': opts.format = 'columns'; break;
      case 'x': opts.format = 'across'; break;
      case 'm': opts.format = 'commas'; break;
      case 'p': opts.indicator = 'slash'; break;
      case 'F': opts.indicator = 'classify'; break;
      case 'h': opts.human = 1024; opts.scale = null; break;
      case 'k': opts.human = null; break;
      case 'H': opts.dereference = 'arguments'; break;
      case 'L': opts.dereference = 'all'; break;
      case 'Q': opts.quoting = 'c'; break;
      case 'N': opts.quoting = 'literal'; opts.hideControl = false; break;
      case 'b': opts.quoting = 'escape'; break;
      case 'q': opts.hideControl = true; break;
      case 'B': opts.ignoreBackups = true; break;
      case 'Z': opts.context = true; break;
      case 'D': opts.dired = true; break;
      case 'I': opts.ignore.push(argument ?? ''); break;
      case 'w': {
        if (argument === undefined || !/^\d+$/.test(argument)) return `ls: invalid line width: ${quoteLocale(argument ?? '')}`;
        opts.width = Number(argument);
        break;
      }
      case 'T': {
        if (argument === undefined || !/^\d+$/.test(argument)) return `ls: invalid tab size: '${argument ?? ''}'`;
        opts.tabSize = Number(argument);
        break;
      }
      case 'color': {
        const when = argument ?? 'always';
        if (/^(always|yes|force)$/.test(when)) opts.useColor = true;
        else if (/^(never|no|none)$/.test(when)) opts.useColor = false;
        else if (/^(auto|tty|if-tty)$/.test(when)) opts.useColor = ctx.color === true;
        else return lsInvalidArgument('color', when);
        break;
      }
      case 'dired': opts.dired = true; break;
      case 'hyperlink': {
        const when = argument ?? 'always';
        if (/^(always|yes|force)$/.test(when)) opts.hyperlink = true;
        else if (/^(never|no|none|auto|tty|if-tty)$/.test(when)) opts.hyperlink = false;
        else return lsInvalidArgument('hyperlink', when);
        break;
      }
      case 'reverse': opts.timing.reverse = true; break;
      case 'full-time': opts.format = 'long'; opts.timing.style = 'full-iso'; break;
      case 'time-style': {
        const style = parseLsTimeStyle(argument ?? '');
        if (style === null) return `ls: invalid argument ${quoteLocale(argument ?? '')} for ${quoteLocale('--time-style')}`;
        opts.timing.style = style;
        break;
      }
      case 'time': {
        const which = argument ?? '';
        if (/^(atime|access|use)$/.test(which)) opts.timing.field = 'atime';
        else if (/^(ctime|status)$/.test(which)) opts.timing.field = 'ctime';
        else if (/^(mtime|modify|modification|birth|creation)$/.test(which)) opts.timing.field = 'mtime';
        else return lsInvalidArgument('time', which);
        break;
      }
      case 'format': if (!setFormat(argument ?? '')) return lsInvalidArgument('format', argument ?? ''); break;
      case 'sort': {
        const sorts: Record<string, LsSort> = { none: 'none', size: 'size', time: 'time', version: 'version', extension: 'extension', width: 'width' };
        const sort = sorts[argument ?? ''];
        if (sort === undefined) return lsInvalidArgument('sort', argument ?? '');
        opts.sort = sort;
        sortChosen = true;
        break;
      }
      case 'indicator-style': {
        const styles: Record<string, LsIndicator> = { none: 'none', slash: 'slash', 'file-type': 'file-type', classify: 'classify' };
        const style = styles[argument ?? ''];
        if (style === undefined) return lsInvalidArgument('indicator-style', argument ?? '');
        opts.indicator = style;
        break;
      }
      case 'classify': {
        const when = argument ?? 'always';
        if (/^(always|yes|force)$/.test(when)) opts.indicator = 'classify';
        else if (/^(auto|tty|if-tty)$/.test(when)) { if (ctx.color === true) opts.indicator = 'classify'; }
        else if (!/^(never|no|none)$/.test(when)) return lsInvalidArgument('classify', when);
        break;
      }
      case 'file-type': opts.indicator = 'file-type'; break;
      case 'quote-name': opts.quoting = 'c'; break;
      case 'quoting-style': {
        const given = argument ?? '';
        const style = lsQuotingStyle(given);
        if (typeof style === 'object') return lsInvalidArgument('quoting-style', given, style.refusal);
        opts.quoting = style;
        break;
      }
      case 'literal': opts.quoting = 'literal'; break;
      case 'escape': opts.quoting = 'escape'; break;
      case 'hide-control-chars': opts.hideControl = true; break;
      case 'show-control-chars': opts.hideControl = false; break;
      case 'ignore-backups': opts.ignoreBackups = true; break;
      case 'ignore': opts.ignore.push(argument ?? ''); break;
      case 'hide': opts.hide.push(argument ?? ''); break;
      case 'all': opts.all = 'all'; break;
      case 'almost-all': if (opts.all !== 'all') opts.all = 'almost'; break;
      case 'group-directories-first': opts.groupDirectoriesFirst = true; break;
      case 'human-readable': opts.human = 1024; opts.scale = null; break;
      case 'si': opts.human = 1000; opts.scale = null; break;
      case 'kibibytes': opts.human = null; break;
      case 'block-size': {
        const scale = parseBlockSize(argument ?? '');
        if (scale === null) return `ls: invalid ${/^\d+[^\d]/.test(argument ?? '') ? 'suffix in ' : ''}--block-size argument ${quoteLocale(argument ?? '')}`;
        opts.scale = scale;
        opts.human = null;
        break;
      }
      case 'inode': opts.showInode = true; break;
      case 'size': opts.showSize = true; break;
      case 'recursive': opts.recursive = true; break;
      case 'directory': dirOnly = true; break;
      case 'numeric-uid-gid': opts.format = 'long'; opts.numeric = true; break;
      case 'no-group': opts.hideGroup = true; break;
      case 'author': opts.author = true; break;
      case 'context': opts.context = true; break;
      case 'zero': opts.zero = true; break;
      case 'dereference': opts.dereference = 'all'; break;
      case 'dereference-command-line': opts.dereference = 'arguments'; break;
      case 'tabsize': {
        if (argument === undefined || !/^\d+$/.test(argument)) return `ls: invalid tab size: '${argument ?? ''}'`;
        opts.tabSize = Number(argument);
        break;
      }
      case 'width': {
        if (argument === undefined || !/^\d+$/.test(argument)) return `ls: invalid line width: ${quoteLocale(argument ?? '')}`;
        opts.width = Number(argument);
        break;
      }
      default: break;
    }
  }
  if (opts.zero && opts.format !== 'long') opts.format = 'single';
  if (!sortChosen && opts.format !== 'long' && opts.timing.field !== 'mtime') opts.sort = 'time';
  return { opts, paths, dirOnly };
}

export interface LsStreams {
  readonly stdout: string;
  readonly stderr: string;
}

function lsColorEnvironment(ctx: ShellContext): LsColorEnvironment {
  const environment = ctx.environment?.() ?? {};
  return { lsColors: environment.LS_COLORS ?? '', term: environment.TERM ?? '', colorterm: environment.COLORTERM ?? '' };
}

export function cmdLs(ctx: ShellContext, args: string[]): LsStreams {
  const parsed = parseLsArguments(ctx, args);
  if (typeof parsed === 'string') return { stdout: '', stderr: parsed };
  const { opts, dirOnly } = parsed;
  const painting = opts.useColor ? LsPainter.from(lsColorEnvironment(ctx)) : { painter: null, diagnostics: [] };
  opts.painter = painting.painter;
  const paths = parsed.paths.length === 0 ? ['.'] : parsed.paths;

  const failures: string[] = [...lsDefaultQuoting(ctx).diagnostics, ...painting.diagnostics];
  const diagnostics: string[] = [];
  const listedFiles: LsEntry[] = [];
  const listedDirectories: Array<{ name: string; absPath: string }> = [];

  for (const rawPath of paths) {
    for (const p of expandGlob(ctx, rawPath)) {
      const absPath = ctx.vfs.normalizePath(p, ctx.cwd);
      const followsLink = opts.dereference !== 'none' || (opts.format !== 'long' && !dirOnly);
      const inode = ctx.vfs.resolveInode(absPath, followsLink)
        ?? (opts.dereference === 'none' ? ctx.vfs.resolveInode(absPath, false) : null);
      if (!inode) {
        failures.push(`ls: cannot access '${p}': ${ctx.vfs.absenceOf(absPath)}`);
      } else if (inode.type !== 'directory' || dirOnly) {
        listedFiles.push({ name: p, inode, absPath });
      } else {
        listedDirectories.push({ name: p, absPath });
      }
    }
  }

  const byName = (a: { name: string }, b: { name: string }): number => opts.collate(a.name, b.name);
  if (opts.sort !== 'none') {
    listedFiles.sort(byName);
    listedDirectories.sort(byName);
  }
  const eol = opts.zero ? '\0' : '\n';
  const out: string[] = [];
  const directoryPeers: LsEntry[] = [];
  if (opts.format === 'long') {
    for (const directory of listedDirectories) {
      const inode = ctx.vfs.resolveInode(directory.absPath, opts.dereference !== 'none') ?? ctx.vfs.resolveInode(directory.absPath, false);
      if (inode) directoryPeers.push({ name: directory.name, inode, absPath: directory.absPath });
    }
  }
  if (listedFiles.length > 0) out.push(...renderEntries(ctx, listedFiles, opts, false, directoryPeers).lines);
  const headed = paths.length > 1 && !opts.recursive;
  listedDirectories.forEach((directory, index) => {
    if (headed) out.push(`${index > 0 || listedFiles.length > 0 ? '\n' : ''}${headingCell(ctx, directory.name, directory.absPath, opts)}`);
    else if (opts.recursive && (index > 0 || listedFiles.length > 0)) out.push('');
    const listing = listDir(ctx, directory.absPath, directory.name, opts, diagnostics);
    if (listing !== null && (listing !== '' || !headed)) out.push(listing);
  });
  const listed = out.join(eol);
  const text = opts.painter === null ? listed : opts.painter.finish(listed.trimEnd());
  if (opts.dired && !opts.hyperlink && opts.format === 'long' && !opts.zero) {
    return { stdout: diredOutput(text.trimEnd(), opts), stderr: [...failures, ...diagnostics].join('\n') };
  }
  return { stdout: opts.zero ? `${text}\0` : text.trimEnd(), stderr: [...failures, ...diagnostics].join('\n') };
}

function diredOutput(text: string, opts: LsOpts): string {
  const indented = text.split('\n').map((line) => (line === '' ? line : `  ${line}`)).join('\n');
  let result = '';
  let bytes = 0;
  const names: number[] = [];
  const headings: number[] = [];
  for (const character of indented) {
    if (character === DIRED_NAME_OPEN) names.push(bytes);
    else if (character === DIRED_NAME_CLOSE) names.push(bytes);
    else if (character === DIRED_HEADING_OPEN) headings.push(bytes);
    else if (character === DIRED_HEADING_CLOSE) headings.push(bytes);
    else {
      result += character;
      bytes += Buffer.byteLength(character, 'utf8');
    }
  }
  const lines = [result, `//DIRED// ${names.join(' ')}`];
  if (headings.length > 0) lines.push(`//SUBDIRED// ${headings.join(' ')}`);
  lines.push(`//DIRED-OPTIONS// --quoting-style=${opts.quoting}`);
  return lines.join('\n');
}

function lsIgnored(name: string, opts: LsOpts): boolean {
  if (opts.all === 'none' && name.startsWith('.')) return true;
  if (opts.all === 'almost' && (name === '.' || name === '..')) return true;
  if (opts.ignoreBackups && opts.all !== 'all' && name.endsWith('~')) return true;
  if (opts.ignore.some((pattern) => fnmatch(pattern, name, { period: false }))) return true;
  if (opts.all === 'none' && opts.hide.some((pattern) => fnmatch(pattern, name, { period: false }))) return true;
  return false;
}

function lsCompare(opts: LsOpts, a: LsEntry, b: LsEntry): number {
  const byName = opts.collate(a.name, b.name);
  switch (opts.sort) {
    case 'size': return (lsSize(b.inode) - lsSize(a.inode)) || byName;
    case 'time': return (b.inode[opts.timing.field] - a.inode[opts.timing.field]) || byName;
    case 'extension': return opts.collate(lsExtension(a.name), lsExtension(b.name)) || byName;
    case 'version': return versionCompare(a.name, b.name) || byName;
    case 'width': return (a.name.length - b.name.length) || byName;
    default: return byName;
  }
}

function sortEntries(entries: LsEntry[], opts: LsOpts): LsEntry[] {
  if (opts.sort === 'none') return entries;
  const direction = opts.timing.reverse ? -1 : 1;
  return [...entries].sort((a, b) => {
    if (opts.groupDirectoriesFirst) {
      const dirA = a.inode.type === 'directory' ? 0 : 1;
      const dirB = b.inode.type === 'directory' ? 0 : 1;
      if (dirA !== dirB) return dirA - dirB;
    }
    return direction * lsCompare(opts, a, b);
  });
}

function listDir(ctx: ShellContext, absPath: string, displayPath: string, opts: LsOpts, diagnostics: string[]): string | null {
  if (ctx.vfs.exists(absPath) && !ctx.vfs.path(absPath, '/', actorOf(ctx)).canRead()) {
    diagnostics.push(`ls: cannot open directory '${displayPath}': Permission denied`);
    return null;
  }
  const entries = ctx.vfs.listDirectory(absPath);
  if (!entries) {
    diagnostics.push(`ls: cannot access '${displayPath}': ${ctx.vfs.absenceOf(absPath)}`);
    return null;
  }

  const listed: LsEntry[] = [];
  const visible = entries.filter((e) => e.name !== '.' && e.name !== '..' && !lsIgnored(e.name, opts));
  if (opts.all === 'all' && !opts.ignore.some((p) => fnmatch(p, '.', {}))) {
    const self = ctx.vfs.resolveInode(absPath, true);
    const parentPath = absPath === '/' ? '/' : absPath.replace(/\/[^/]*$/, '') || '/';
    const parent = ctx.vfs.resolveInode(parentPath, true);
    if (self) listed.push({ name: '.', inode: self, absPath });
    if (parent) listed.push({ name: '..', inode: parent, absPath: parentPath });
  }
  for (const entry of visible) {
    const childPath = absPath === '/' ? `/${entry.name}` : `${absPath}/${entry.name}`;
    const inode = opts.dereference === 'all' ? (ctx.vfs.resolveInode(childPath, true) ?? entry.inode) : entry.inode;
    listed.push({ name: entry.name, inode, absPath: childPath });
  }
  const filtered = sortEntries(listed, opts);

  const lines: string[] = [];
  if (opts.recursive) lines.push(headingCell(ctx, displayPath, absPath, opts));
  const rendered = renderEntries(ctx, filtered, opts, true);
  lines.push(...rendered.lines);

  if (opts.recursive) {
    for (const entry of filtered) {
      if (entry.name === '.' || entry.name === '..') continue;
      const real = ctx.vfs.resolveInode(entry.absPath, false);
      if (real?.type !== 'directory') continue;
      const childDisplay = displayPath.endsWith('/') ? `${displayPath}${entry.name}` : `${displayPath}/${entry.name}`;
      lines.push('');
      const nested = listDir(ctx, entry.absPath, childDisplay, opts, diagnostics);
      if (nested !== null) lines.push(nested);
    }
  }
  return lines.join(opts.zero ? '\0' : '\n');
}

function indicatorOf(inode: INode, style: LsIndicator, long = false): string {
  if (style === 'none') return '';
  if (long && inode.type === 'symlink') return '';
  if (inode.type === 'directory') return '/';
  if (style === 'slash') return '';
  switch (inode.type) {
    case 'symlink': return '@';
    case 'fifo': return '|';
    case 'socket': return '=';
    case 'file': return style === 'classify' && (inode.permissions & 0o111) ? '*' : '';
    default: return '';
  }
}

function quotedName(name: string, opts: LsOpts, alignUnquoted = false): string {
  if (opts.quoting === 'c') return lsQuoteC(name);
  if (opts.quoting === 'c-maybe') {
    const quoted = /["\x00-\x1f\x7f]/.test(name);
    if (quoted) return lsQuoteC(name);
    return alignUnquoted ? ` ${name}` : name;
  }
  if (opts.quoting === 'escape') return lsEscapeNonPrinting(name);
  if (opts.quoting === 'locale') return quoteLocale(name);
  if (opts.quoting === 'clocale') return usesCurlyQuotes() ? quoteLocale(name) : lsQuoteC(name);
  if (opts.quoting !== 'literal') {
    const shell = lsQuoteShell(name, opts.quoting);
    const shown = opts.hideControl ? lsHideControl(shell.text) : shell.text;
    return alignUnquoted && !shell.quoted ? ` ${shown}` : shown;
  }
  return opts.hideControl ? lsHideControl(name) : name;
}

const DIRED_NAME_OPEN = '\u0001';
const DIRED_NAME_CLOSE = '\u0002';
const DIRED_HEADING_OPEN = '\u0003';
const DIRED_HEADING_CLOSE = '\u0004';

function percentEncodePath(path: string): string {
  return Array.from(Buffer.from(path, 'utf8'), (byte) => {
    const character = String.fromCharCode(byte);
    return /[A-Za-z0-9_.~/-]/.test(character) ? character : `%${byte.toString(16).padStart(2, '0')}`;
  }).join('');
}

function followedLink(ctx: ShellContext, entry: LsEntry, opts: LsOpts): INode | null {
  const traced = opts.painter?.resolvesLinks(opts.format === 'long') === true || opts.indicator === 'classify' || opts.indicator === 'file-type';
  const resolved = traced ? ctx.vfs.realpath(entry.absPath, '/', false) : null;
  return resolved === null ? null : ctx.vfs.resolveInode(resolved, false);
}

function nameCell(ctx: ShellContext, entry: LsEntry, opts: LsOpts, alignUnquoted: boolean, startColumn = 0): string {
  const quoted = quotedName(entry.name, opts, alignUnquoted);
  const pad = alignUnquoted && quoted.startsWith(' ') ? ' ' : '';
  let cell = quoted.slice(pad.length);
  const painter = opts.painter;
  const linked = opts.hyperlink ? hyperlinked(ctx, entry.absPath, cell) : cell;
  if (painter !== null) {
    const target = entry.inode.type === 'symlink' ? followedLink(ctx, entry, opts) : entry.inode;
    const shown = painter.followsReferent && target !== null ? target : entry.inode;
    cell = painter.paint(linked, { name: entry.name, inode: shown, dangling: target === null }, startColumn, opts.width);
  } else cell = linked;
  if (!opts.dired || opts.hyperlink || opts.format !== 'long') return pad + cell;
  return `${pad}${DIRED_NAME_OPEN}${cell}${DIRED_NAME_CLOSE}`;
}

function hyperlinked(ctx: ShellContext, absPath: string, text: string): string {
  return `\x1b]8;;file://${ctx.hostname?.() ?? ''}${percentEncodePath(ctx.vfs.realpath(absPath, '/', false) ?? absPath)}\x07${text}\x1b]8;;\x07`;
}

function headingCell(ctx: ShellContext, name: string, absPath: string, opts: LsOpts): string {
  let text = quotedName(name, opts);
  if (opts.hyperlink) text = hyperlinked(ctx, absPath, text);
  return opts.dired && !opts.hyperlink && opts.format === 'long' ? `${DIRED_HEADING_OPEN}${text}${DIRED_HEADING_CLOSE}:` : `${text}:`;
}

function linkTargetText(ctx: ShellContext, entry: LsEntry, opts: LsOpts, startColumn: number): string {
  const name = ctx.vfs.linkTarget(entry.inode);
  let text = quotedName(name, opts);
  if (opts.hyperlink) text = hyperlinked(ctx, entry.absPath, text);
  const target = followedLink(ctx, entry, opts);
  if (opts.painter !== null) text = opts.painter.paint(text, { name, inode: target, dangling: false }, startColumn, opts.width);
  return target === null ? text : text + indicatorOf(target, opts.indicator);
}

function renderEntries(ctx: ShellContext, entries: LsEntry[], opts: LsOpts, withTotal: boolean, widthPeers: LsEntry[] = []): { lines: string[] } {
  const measured = [...entries, ...widthPeers];
  const long = opts.format === 'long';
  const sizeText = (blocksKiB: number): string => (opts.scale !== null ? scaledSize(blocksKiB * 1024, opts.scale) : opts.human === null ? String(blocksKiB) : lsHumanSize(blocksKiB * 1024, opts.human));
  const inodeWidth = opts.showInode ? Math.max(...measured.map((e) => String(e.inode.id).length), 1) : 0;
  const blocksWidth = opts.showSize ? Math.max(...measured.map((e) => sizeText(lsBlocksKiB(e.inode)).length), 1) : 0;
  const prefixOf = (e: LsEntry): string => {
    let prefix = '';
    if (opts.showInode) prefix += `${padToWidth(String(e.inode.id), inodeWidth, 'right')} `;
    if (opts.showSize) prefix += `${padToWidth(sizeText(lsBlocksKiB(e.inode)), blocksWidth, 'right')} `;
    if (opts.context && !long) prefix += '? ';
    return prefix;
  };
  const lines: string[] = [];
  const shellStyled = opts.quoting === 'c-maybe' || opts.quoting === 'shell' || opts.quoting === 'shell-always' || opts.quoting === 'shell-escape' || opts.quoting === 'shell-escape-always';
  const alignUnquoted = shellStyled && opts.format !== 'single' && opts.format !== 'commas' && entries.some((e) => (opts.quoting === 'c-maybe' ? quotedName(e.name, opts) !== e.name : lsQuoteShell(e.name, opts.quoting as LsShellStyle).quoted));

  if (long) {
    const isDevice = (e: LsEntry): boolean => e.inode.rdev !== undefined && (e.inode.type === 'chardev' || e.inode.type === 'blockdev');
    const devices = measured.filter(isDevice);
    const majorWidth = Math.max(0, ...devices.map((e) => String(e.inode.rdev!.major).length));
    const minorWidth = Math.max(0, ...devices.map((e) => String(e.inode.rdev!.minor).length));
    const plainSize = (e: LsEntry): string => (opts.scale !== null ? scaledSize(lsSize(e.inode), opts.scale) : opts.human === null ? String(lsSize(e.inode)) : lsHumanSize(lsSize(e.inode), opts.human));
    const plainWidth = Math.max(1, ...measured.filter((e) => !isDevice(e)).map((e) => plainSize(e).length));
    const deviceWidth = devices.length === 0 ? 0 : Math.max(plainWidth, majorWidth + 2 + minorWidth);
    const shownMajorWidth = deviceWidth - 2 - minorWidth;
    const sizeOf = (e: LsEntry): string => (isDevice(e)
      ? `${String(e.inode.rdev!.major).padStart(shownMajorWidth)}, ${String(e.inode.rdev!.minor).padStart(minorWidth)}`
      : plainSize(e));
    const ownerNamed = remembering((uid: number) => ctx.userMgr.uidToName(uid));
    const groupNamed = remembering((gid: number) => ctx.userMgr.gidToName(gid));
    const ownerOf = (e: LsEntry): string => (opts.numeric ? String(e.inode.uid) : ownerNamed(e.inode.uid));
    const groupOf = (e: LsEntry): string => (opts.numeric ? String(e.inode.gid) : groupNamed(e.inode.gid));
    const widths = {
      links: Math.max(1, ...measured.map((e) => String(e.inode.linkCount).length)),
      owner: Math.max(1, ...measured.map((e) => ownerOf(e).length)),
      group: Math.max(1, ...measured.map((e) => groupOf(e).length)),
      size: Math.max(1, deviceWidth, ...measured.map((e) => sizeOf(e).length)),
    };
    if (withTotal) {
      const total = entries.reduce((sum, e) => sum + lsBlocksKiB(e.inode), 0);
      lines.push(`total ${sizeText(total)}`);
    }
    const hasAcl = (e: LsEntry): boolean => e.inode.acl !== undefined || e.inode.defaultAcl !== undefined;
    const anyAcl = entries.some(hasAcl);
    const modeOf = (e: LsEntry): string => `${ctx.vfs.formatPermissions(e.inode)}${anyAcl ? (hasAcl(e) ? '+' : ' ') : ''}`;
    for (const e of entries) {
      const cells = [modeOf(e), padToWidth(String(e.inode.linkCount), widths.links, 'right')];
      if (!opts.hideOwner) cells.push(padToWidth(ownerOf(e), widths.owner));
      if (!opts.hideGroup) cells.push(padToWidth(groupOf(e), widths.group));
      if (opts.author) cells.push(padToWidth(ownerOf(e), widths.owner));
      if (opts.context) cells.push('?');
      cells.push(padToWidth(sizeOf(e), widths.size, 'right'));
      cells.push(formatLsTime(opts.timing.style, e.inode[opts.timing.field], ctx.zone, ctx.nowMs?.() ?? simulationNowMs()));
      const details = `${prefixOf(e)}${cells.join(' ')} `;
      const name = nameCell(ctx, e, opts, alignUnquoted, details.length) + indicatorOf(e.inode, opts.indicator, true);
      let line = `${opts.painter?.startLine() ?? ''}${details}${name}`;
      if (e.inode.type === 'symlink' && opts.dereference !== 'all') line += ` -> ${linkTargetText(ctx, e, opts, details.length + quotedName(e.name, opts, alignUnquoted).length + 4)}`;
      lines.push(line);
    }
    return { lines };
  }

  if (withTotal && opts.showSize) {
    lines.push(`total ${sizeText(entries.reduce((sum, e) => sum + lsBlocksKiB(e.inode), 0))}`);
  }
  const shown: string[] = [];
  const lengths: number[] = [];
  for (const e of entries) {
    const base = quotedName(e.name, opts, alignUnquoted) + indicatorOf(e.inode, opts.indicator);
    const prefix = prefixOf(e);
    shown.push((opts.painter?.startLine() ?? '') + prefix + nameCell(ctx, e, opts, alignUnquoted) + indicatorOf(e.inode, opts.indicator));
    lengths.push(prefix.length + base.length);
  }
  if (opts.format === 'single' || shown.length === 0) lines.push(...shown);
  else if (opts.format === 'commas') lines.push(...lsCommas(shown, lengths, opts.width));
  else lines.push(...lsColumns(shown, lengths, opts.width, opts.format === 'across', opts.tabSize));
  return { lines };
}

export interface CatFlags {
  readonly numberAll: boolean;
  readonly numberNonBlank: boolean;
  readonly showEnds: boolean;
  readonly showTabs: boolean;
  readonly showNonPrinting: boolean;
  readonly squeezeBlank: boolean;
}

export function parseCatFlags(args: readonly string[]): CatFlags {
  const letters = args.filter((a) => a.startsWith('-') && !a.startsWith('--') && a.length > 1).join('').replace(/-/g, '');
  const longs = new Set(args.filter((a) => a.startsWith('--')));
  const has = (letter: string, long: string): boolean => letters.includes(letter) || longs.has(long);
  const showAll = has('A', '--show-all');
  return {
    numberAll: has('n', '--number'),
    numberNonBlank: has('b', '--number-nonblank'),
    showEnds: showAll || has('E', '--show-ends') || letters.includes('e'),
    showTabs: showAll || has('T', '--show-tabs') || letters.includes('t'),
    showNonPrinting: showAll || has('v', '--show-nonprinting') || letters.includes('e') || letters.includes('t'),
    squeezeBlank: has('s', '--squeeze-blank'),
  };
}

function visible(line: string, flags: CatFlags): string {
  let out = '';
  for (const ch of line) {
    const code = ch.charCodeAt(0);
    if (ch === '\t') out += flags.showTabs ? '^I' : ch;
    else if (flags.showNonPrinting && code < 32) out += `^${String.fromCharCode(code + 64)}`;
    else if (flags.showNonPrinting && code === 127) out += '^?';
    else out += ch;
  }
  return out;
}

export function renderCat(contents: readonly string[], flags: CatFlags): string {
  if (!flags.numberAll && !flags.numberNonBlank && !flags.showEnds && !flags.showTabs && !flags.showNonPrinting && !flags.squeezeBlank) {
    return contents.join('');
  }
  let number = 0;
  let previousBlank = false;
  let out = '';
  for (const content of contents) {
    const records = content.split(/(?<=\n)/).filter((r) => r !== '');
    for (const record of records) {
      const terminated = record.endsWith('\n');
      const body = terminated ? record.slice(0, -1) : record;
      const blank = body === '';
      if (flags.squeezeBlank && blank && previousBlank) continue;
      previousBlank = blank;
      const numbered = flags.numberNonBlank ? !blank : flags.numberAll;
      if (numbered) out += `${String(++number).padStart(6, ' ')}\t`;
      out += visible(body, flags) + (flags.showEnds && terminated ? '$' : '') + (terminated ? '\n' : '');
    }
  }
  return out;
}

export function cmdEcho(ctx: ShellContext, args: string[]): string {
  let interpretEsc = false;
  let noNewline = false;
  const textParts: string[] = [];

  for (const arg of args) {
    if (arg === '-e' && textParts.length === 0) { interpretEsc = true; continue; }
    if (arg === '-n' && textParts.length === 0) { noNewline = true; continue; }
    textParts.push(arg);
  }

  let text = textParts.join(' ');
  if (interpretEsc) {
    text = interpretEscapes(text);
  }
  return text;
}

const INSTALL_DEFAULT_MODE = 0o755;

interface InstallRequest {
  readonly directories: boolean;
  readonly createLeading: boolean;
  readonly verbose: boolean;
  readonly modeText: string | null;
  readonly owner: string | null;
  readonly group: string | null;
  readonly targetDirectory: string | null;
  readonly strip: boolean;
  readonly operands: string[];
}

function parseInstallArguments(args: readonly string[]): InstallRequest {
  let directories = false;
  let createLeading = false;
  let verbose = false;
  let modeText: string | null = null;
  let owner: string | null = null;
  let group: string | null = null;
  let targetDirectory: string | null = null;
  let strip = false;
  const operands: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === '--') {
      operands.push(...args.slice(index + 1));
      break;
    }
    if (argument === '--directory') directories = true;
    else if (argument === '--verbose') verbose = true;
    else if (argument === '--strip') strip = true;
    else if (argument.startsWith('--mode=')) modeText = argument.slice('--mode='.length);
    else if (argument.startsWith('--owner=')) owner = argument.slice('--owner='.length);
    else if (argument.startsWith('--group=')) group = argument.slice('--group='.length);
    else if (argument.startsWith('--target-directory=')) targetDirectory = argument.slice('--target-directory='.length);
    else if (argument.startsWith('--')) continue;
    else if (argument.startsWith('-') && argument.length > 1) {
      for (let letter = 1; letter < argument.length; letter++) {
        const flag = argument[letter];
        if (flag === 'd') directories = true;
        else if (flag === 'D') createLeading = true;
        else if (flag === 'v') verbose = true;
        else if (flag === 's') strip = true;
        else if (flag === 'm' || flag === 'o' || flag === 'g' || flag === 't') {
          const attached = argument.slice(letter + 1);
          const value = attached !== '' ? attached : args[++index] ?? '';
          if (flag === 'm') modeText = value;
          else if (flag === 'o') owner = value;
          else if (flag === 'g') group = value;
          else targetDirectory = value;
          break;
        }
      }
    } else operands.push(argument);
  }
  return { directories, createLeading, verbose, modeText, owner, group, targetDirectory, strip, operands };
}

export function installOperands(args: readonly string[]): string[] {
  return parseInstallArguments(args).operands;
}

export function cmdInstall(ctx: ShellContext, args: string[]): string {
  const request = parseInstallArguments(args);
  let mode = INSTALL_DEFAULT_MODE;
  if (request.modeText !== null) {
    const parsed = parseChmodMode(request.modeText, 0);
    if (parsed === null) return `install: invalid mode '${request.modeText}'`;
    mode = parsed;
  }
  const uid = request.owner === null ? ctx.uid : ctx.userMgr.resolveUid(request.owner);
  const gid = request.group === null ? ctx.gid : ctx.userMgr.resolveGid(request.group);
  if (uid < 0) return `install: invalid user '${request.owner}'`;
  if (gid < 0) return `install: invalid group '${request.group}'`;
  const messages: string[] = [];
  const makeDirectories = (absolute: string, display: string, quoted: (name: string) => string): boolean => {
    const blocker = blockingComponent(ctx, ctx.vfs.path(absolute, '/', actorOf(ctx)), display);
    if (blocker !== null) {
      messages.push(blocker.last && blocker.isLink
        ? `install: cannot change permissions of ${quoteLocale(display)}: ${blocker.entry.absence()}`
        : `install: cannot create directory ${quoted(blocker.shown)}: ${blocker.reason}`);
      return false;
    }
    const missing: string[] = [];
    for (let probe = absolute; probe !== '/' && !ctx.vfs.exists(probe); probe = probe.slice(0, probe.lastIndexOf('/')) || '/') missing.unshift(probe);
    for (const component of missing) {
      const shown = displayedComponent(display, absolute, missing, component);
      if (!ctx.vfs.path(component, '/', actorOf(ctx)).acceptsCreation('mkdir')) {
        messages.push(`install: cannot create directory ${quoted(shown)}: Permission denied`);
        return false;
      }
      ctx.vfs.mkdir(component, component === absolute ? mode : INSTALL_DEFAULT_MODE, ctx.uid, ctx.gid);
      if (uid !== ctx.uid || gid !== ctx.gid) ctx.vfs.chown(component, uid, gid);
      if (request.verbose) messages.push(`install: creating directory '${shown}'`);
    }
    return true;
  };
  if (request.directories) {
    if (request.operands.length === 0) return "install: missing file operand\nTry 'install --help' for more information.";
    for (const operand of request.operands) makeDirectories(ctx.vfs.normalizePath(operand, ctx.cwd), operand, quoteLocale);
    return messages.join('\n');
  }
  const operands = [...request.operands];
  const destinationName = request.targetDirectory ?? operands.pop();
  if (destinationName === undefined || operands.length === 0) {
    return destinationName === undefined
      ? "install: missing file operand\nTry 'install --help' for more information."
      : `install: missing destination file operand after '${destinationName}'\nTry 'install --help' for more information.`;
  }
  const destination = ctx.vfs.normalizePath(destinationName, ctx.cwd);
  if (request.createLeading && request.targetDirectory !== null && ctx.vfs.getType(destination) === null) makeDirectories(destination, destinationName, quoteShell);
  const intoDirectory = ctx.vfs.getType(destination) === 'directory';
  const destinationPath = ctx.vfs.path(destinationName, ctx.cwd, actorOf(ctx));
  if (request.targetDirectory !== null && !intoDirectory) {
    return destinationPath.exists() ? `install: target '${destinationName}' is not a directory` : `install: failed to access '${destinationName}': ${destinationPath.absence()}`;
  }
  if (operands.length > 1 && !intoDirectory) return `install: target '${destinationName}': ${destinationPath.directoryRefusal()}`;
  for (const sourceName of operands) {
    const source = ctx.vfs.resolveInode(ctx.vfs.normalizePath(sourceName, ctx.cwd));
    if (source === null) {
      messages.push(`install: cannot stat '${sourceName}': ${ctx.vfs.absenceOf(ctx.vfs.normalizePath(sourceName, ctx.cwd))}`);
      continue;
    }
    if (source.type === 'directory') {
      messages.push(`install: omitting directory '${sourceName}'`);
      continue;
    }
    const base = sourceName.split('/').filter(Boolean).pop() ?? '';
    const target = intoDirectory ? `${destination.replace(/\/$/, '')}/${base}` : destination;
    const targetName = intoDirectory ? `${destinationName.replace(/\/$/, '')}/${base}` : destinationName;
    if (request.createLeading && !makeDirectories(target.slice(0, target.lastIndexOf('/')) || '/', targetName.slice(0, Math.max(0, targetName.lastIndexOf('/'))) || '.', quoteShell)) continue;
    const content = ctx.vfs.readFile(ctx.vfs.normalizePath(sourceName, ctx.cwd));
    if (content === null) {
      messages.push(`install: cannot open '${sourceName}' for reading: Permission denied`);
      continue;
    }
    const targetPath = ctx.vfs.path(target, '/', actorOf(ctx));
    if (targetPath.lstatNode() === null && targetPath.absence() !== strerror('ENOENT')) {
      messages.push(`install: cannot stat '${targetName}': ${targetPath.absence()}`);
      continue;
    }
    if (ctx.vfs.lstat(target) !== null) {
      const kept = ctx.vfs.removalRefusal(target);
      if (kept !== null) {
        messages.push(`install: cannot remove '${targetName}': ${kept}`);
        continue;
      }
      ctx.vfs.deleteFile(target);
    }
    const refused = targetName.endsWith('/') ? strerror('ENOTDIR') : ctx.openRefusal?.(target) ?? null;
    if (refused !== null || ctx.vfs.createFileAt(target, content, mode, ctx.uid, ctx.gid) === null) {
      messages.push(`install: cannot create regular file '${targetName}': ${refused ?? targetPath.absence()}`);
      continue;
    }
    ctx.vfs.chmod(target, mode);
    if (uid !== ctx.uid || gid !== ctx.gid) ctx.vfs.chown(target, uid, gid);
    if (request.verbose) messages.push(`'${sourceName}' -> '${targetName}'`);
    if (request.strip && !content.startsWith('\x7fELF')) {
      messages.push(`strip: ${targetName}: file format not recognized`, 'install: strip process terminated abnormally');
      ctx.vfs.deleteFile(target);
    }
  }
  return messages.join('\n');
}

interface BlockingComponent {
  readonly entry: VfsPath;
  readonly shown: string;
  readonly reason: string;
  readonly last: boolean;
  readonly isLink: boolean;
}

export function blockingComponent(ctx: ShellContext, path: VfsPath, typed: string): BlockingComponent | null {
  if (path.isDirectory()) return null;
  const segments = typed.replace(/\/+$/, '').split('/');
  const whole = path.entry();
  const depth = whole.value.split('/').length;
  for (let entry = whole; entry.value !== '/'; entry = entry.parent()) {
    if (!entry.lexists()) continue;
    const refusal = entry.directoryRefusal();
    if (refusal === null) return null;
    const last = entry === whole;
    const above = depth - entry.value.split('/').length;
    return {
      entry, last, isLink: entry.isSymlink() && !entry.exists(),
      shown: last ? typed : segments.slice(0, Math.max(1, segments.length - above)).join('/'),
      reason: last || refusal === strerror('ENOENT') ? strerror('EEXIST') : refusal,
    };
  }
  return null;
}

export function displayedComponent(typed: string, absolute: string, components: readonly string[], component: string): string {
  const trimmed = typed.replace(/\/+$/, '');
  const segments = trimmed.split('/');
  const dropped = components.length - 1 - components.indexOf(component);
  return segments.slice(0, Math.max(1, segments.length - dropped)).join('/') || absolute;
}

export function runPwd(ctx: ShellContext, args: readonly string[]): CoreutilsRun {
  const streams = new Streams();
  let logical = false;
  for (const item of shortOptions([...args], 'LP', [{ name: 'logical', letter: 'L', takesArgument: false }, { name: 'physical', letter: 'P', takesArgument: false }])) {
    if (item.kind === 'option') logical = item.letter === 'L';
    if (item.kind === 'operand' && streams.result().stderr === '') streams.diagnostic('pwd: ignoring non-option arguments');
  }
  streams.stdout(`${logical ? ctx.cwd : ctx.vfs.realpath(ctx.cwd) ?? ctx.cwd}\n`);
  return streams.result();
}

// ─── Glob expansion helper ─────────────────────────────────────────

export function expandGlob(ctx: ShellContext, pattern: string): string[] {
  if (!pattern.includes('*') && !pattern.includes('?') && !pattern.includes('[')) return [pattern];

  const absPattern = ctx.vfs.normalizePath(pattern, ctx.cwd);
  const expanded = ctx.vfs.globExpand(pattern, ctx.cwd);
  if (expanded.length === 0) return [pattern]; // No match, return literal

  // Return relative paths if input was relative
  if (!pattern.startsWith('/')) {
    const cwdPrefix = ctx.cwd === '/' ? '/' : ctx.cwd + '/';
    return expanded.map(p => p.startsWith(cwdPrefix) ? p.slice(cwdPrefix.length) : p);
  }

  return expanded;
}
