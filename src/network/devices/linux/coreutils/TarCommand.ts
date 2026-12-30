import { strerror } from '@/network/core/Errno';
import { fileTextByteLength } from '@/crypto/encoding';
import { simulationNowMs } from '@/network/core/SystemClock';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { compilePosix } from '../regex/PosixRegex';
import { fnmatch } from '../fs/Glob';
import {
  TAR_MAGIC, basename, packGzip, packMembers, unpackGzip, unpackMembers,
  type ArchiveCtx, type ArchiveMember, type CmdResult,
} from './ArchiveCommands';
import { UNRESTRICTED_ACCESS } from './ArchiveAccess';
import { COREUTILS_DOCS } from './CoreutilsDocs';

const TRY = "Try 'tar --help' or 'tar --usage' for more information.";
const FAILED = 'tar: Exiting with failure status due to previous errors';
const FATAL = 'tar: Error is not recoverable: exiting now';

type Operation = 'c' | 'x' | 't' | 'r' | 'u' | 'd' | 'A' | 'delete';

interface Operand {
  readonly name: string;
  readonly excludes: readonly string[];
  readonly directory: string | null;
  readonly recursion: boolean;
}

interface TarOptions {
  operations: Operation[];
  archive: string | null;
  directory: string | null;
  verbose: number;
  compress: boolean;
  compressor: string | null;
  toStdout: boolean;
  dereference: boolean;
  absolute: boolean;
  keep: 'replace' | 'keep' | 'skip' | 'overwrite';
  touch: boolean;
  samePermissions: boolean | null;
  numericOwner: boolean;
  ownerName: string | null;
  groupName: string | null;
  strip: number;
  transforms: Array<{ expression: RegExp; replacement: string; global: boolean }>;
  wildcards: boolean;
  anchored: boolean;
  matchSlash: boolean;
  oneTopLevel: string | boolean | null;
  readRecursion: boolean;
  explicitNoWildcards: boolean;
  filesFrom: string[];
  excludeFrom: string[];
  operands: Operand[];
}

class TarUsage extends Error {
  constructor(readonly output: string, readonly exitCode: number) { super(output); }
}

const usage = (message: string, code = 64): never => {
  throw new TarUsage(`${message}\n${TRY}`, code);
};

const OPERATION_LETTERS: Readonly<Record<string, Operation>> = { c: 'c', x: 'x', t: 't', r: 'r', u: 'u', d: 'd', A: 'A' };
const SHORT_WITH_ARGUMENT = new Set(['f', 'C', 'T', 'X']);
const SHORT_FLAGS = new Set(['v', 'z', 'j', 'J', 'a', 'O', 'h', 'P', 'k', 'm', 'p', 's', 'U', 'w', 'W', 'l', 'n', 'S', 'g']);

const LONG_OPTIONS: ReadonlyArray<readonly [string, boolean]> = [
  ['create', false], ['extract', false], ['get', false], ['list', false], ['append', false], ['update', false], ['diff', false], ['compare', false], ['catenate', false], ['concatenate', false], ['delete', false],
  ['file', true], ['directory', true], ['verbose', false], ['gzip', false], ['gunzip', false], ['ungzip', false], ['bzip2', false], ['xz', false], ['auto-compress', false],
  ['to-stdout', false], ['dereference', false], ['absolute-names', false], ['keep-old-files', false], ['skip-old-files', false], ['overwrite', false], ['touch', false],
  ['preserve-permissions', false], ['same-permissions', false], ['no-same-permissions', false], ['numeric-owner', false], ['owner', true], ['group', true],
  ['strip-components', true], ['transform', true], ['xform', true], ['no-recursion', false], ['recursion', false], ['wildcards', false], ['no-wildcards', false],
  ['wildcards-match-slash', false], ['no-wildcards-match-slash', false], ['anchored', false], ['no-anchored', false], ['exclude', true], ['exclude-from', true], ['files-from', true],
  ['one-top-level', true], ['totals', false], ['version', false], ['help', false], ['usage', false], ['same-owner', false], ['no-same-owner', false], ['unlink-first', false],
];

function resolveLong(name: string): { name: string; takes: boolean } {
  const exact = LONG_OPTIONS.find(([candidate]) => candidate === name);
  if (exact !== undefined) return { name: exact[0], takes: exact[1] };
  const matches = LONG_OPTIONS.filter(([candidate]) => candidate.startsWith(name));
  const distinct = new Set(matches.map(([candidate]) => candidate.replace(/^(get)$/, 'extract')));
  if (matches.length === 0) return usage(`tar: unrecognized option '--${name}'`);
  if (distinct.size > 1 && matches.length > 1) {
    return usage(`tar: option '--${name}' is ambiguous; possibilities:${matches.map(([candidate]) => ` '--${candidate}'`).join('')}`);
  }
  return { name: matches[0][0], takes: matches[0][1] };
}

function parseTransform(expression: string): TarOptions['transforms'][number] {
  const delimiter = expression[1];
  if (expression[0] !== 's' || delimiter === undefined) return usage(`tar: Invalid transform expression`, 2);
  const parts: string[] = [];
  let current = '';
  let at = 2;
  for (; at < expression.length; at++) {
    if (expression[at] === '\\' && at + 1 < expression.length) { current += expression[at] + expression[at + 1]; at++; continue; }
    if (expression[at] === delimiter) { parts.push(current); current = ''; if (parts.length === 2) { at++; break; } continue; }
    current += expression[at];
  }
  if (parts.length < 2) return usage('tar: Invalid transform expression', 2);
  const flags = expression.slice(at);
  const body = parts[0];
  return { expression: compilePosix(body, { extended: false, ignoreCase: flags.includes('i') }), replacement: parts[1], global: flags.includes('g') };
}

function parseArguments(args: readonly string[]): TarOptions {
  const o: TarOptions = {
    operations: [], archive: null, directory: null, verbose: 0, compress: false, compressor: null, toStdout: false, dereference: false, absolute: false, keep: 'replace', touch: false,
    samePermissions: null, numericOwner: false, ownerName: null, groupName: null, strip: 0, transforms: [], wildcards: false, anchored: true, matchSlash: true,
    oneTopLevel: null, readRecursion: true, explicitNoWildcards: false, filesFrom: [], excludeFrom: [], operands: [],
  };
  let excludes: string[] = [];
  let directory: string | null = null;
  let recursion = true;
  const apply = (name: string, value: string | null): void => {
    switch (name) {
      case 'create': o.operations.push('c'); break;
      case 'extract': case 'get': o.operations.push('x'); break;
      case 'list': o.operations.push('t'); break;
      case 'append': o.operations.push('r'); break;
      case 'update': o.operations.push('u'); break;
      case 'diff': case 'compare': o.operations.push('d'); break;
      case 'catenate': case 'concatenate': o.operations.push('A'); break;
      case 'delete': o.operations.push('delete'); break;
      case 'file': o.archive = value; break;
      case 'directory': o.directory = value; directory = value; break;
      case 'verbose': o.verbose++; break;
      case 'gzip': case 'gunzip': case 'ungzip': case 'bzip2': case 'xz': case 'auto-compress':
        o.compress = true;
        o.compressor = name;
        break;
      case 'to-stdout': o.toStdout = true; break;
      case 'dereference': o.dereference = true; break;
      case 'absolute-names': o.absolute = true; break;
      case 'keep-old-files': o.keep = 'keep'; break;
      case 'skip-old-files': o.keep = 'skip'; break;
      case 'overwrite': o.keep = 'overwrite'; break;
      case 'touch': o.touch = true; break;
      case 'preserve-permissions': case 'same-permissions': o.samePermissions = true; break;
      case 'no-same-permissions': o.samePermissions = false; break;
      case 'numeric-owner': o.numericOwner = true; break;
      case 'owner': o.ownerName = value; break;
      case 'group': o.groupName = value; break;
      case 'strip-components': {
        if (value === null || !/^\d+$/.test(value)) usage(`tar: ${value ?? ''}: Invalid number of elements`, 2);
        o.strip = Number(value);
        break;
      }
      case 'transform': case 'xform': o.transforms.push(parseTransform(value ?? '')); break;
      case 'no-recursion': recursion = false; o.readRecursion = false; break;
      case 'recursion': recursion = true; o.readRecursion = true; break;
      case 'wildcards': o.wildcards = true; break;
      case 'no-wildcards': o.wildcards = false; o.explicitNoWildcards = true; break;
      case 'wildcards-match-slash': o.matchSlash = true; break;
      case 'no-wildcards-match-slash': o.matchSlash = false; break;
      case 'anchored': o.anchored = true; break;
      case 'no-anchored': o.anchored = false; break;
      case 'exclude': excludes = [...excludes, value ?? '']; break;
      case 'exclude-from': o.excludeFrom.push(value ?? ''); break;
      case 'files-from': o.filesFrom.push(value ?? ''); break;
      case 'one-top-level': o.oneTopLevel = value === null ? true : value; break;
      case 'version': throw new TarUsage(COREUTILS_DOCS.tar.version, 0);
      case 'help': throw new TarUsage(COREUTILS_DOCS.tar.help, 0);
      default: break;
    }
  };
  const pushOperand = (name: string): void => {
    o.operands.push({ name, excludes, directory, recursion });
  };
  const bundle = (letters: string, rest: readonly string[], at: number, oldStyle: boolean): number => {
    let consumed = 0;
    for (let position = 0; position < letters.length; position++) {
      const letter = letters[position];
      if (OPERATION_LETTERS[letter] !== undefined) { o.operations.push(OPERATION_LETTERS[letter]); continue; }
      if (SHORT_WITH_ARGUMENT.has(letter)) {
        const attached = oldStyle ? '' : letters.slice(position + 1);
        const value = attached !== '' ? attached : rest[at + 1 + consumed];
        if (attached !== '') position = letters.length;
        if (value === undefined) {
          if (oldStyle) usage(`tar: Old option '${letter}' requires an argument.`, 2);
          usage(`tar: option requires an argument -- '${letter}'`, 64);
        }
        if (attached === '') consumed++;
        apply(letter === 'f' ? 'file' : letter === 'C' ? 'directory' : letter === 'T' ? 'files-from' : 'exclude-from', value);
        continue;
      }
      if (SHORT_FLAGS.has(letter)) {
        const long: Record<string, string> = { v: 'verbose', z: 'gzip', j: 'bzip2', J: 'xz', a: 'auto-compress', O: 'to-stdout', h: 'dereference', P: 'absolute-names', k: 'keep-old-files', m: 'touch', p: 'preserve-permissions' };
        if (long[letter] !== undefined) apply(long[letter], null);
        continue;
      }
      usage(`tar: invalid option -- '${letter}'`, 64);
    }
    return consumed;
  };
  let optionsEnded = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (optionsEnded) { pushOperand(arg); continue; }
    if (arg === '--') { optionsEnded = true; continue; }
    if (arg.startsWith('--')) {
      const equals = arg.indexOf('=');
      const given = equals === -1 ? arg.slice(2) : arg.slice(2, equals);
      const { name, takes } = resolveLong(given);
      if (name === 'one-top-level') { apply(name, equals === -1 ? null : arg.slice(equals + 1)); continue; }
      if (takes) {
        let value: string | null = equals === -1 ? null : arg.slice(equals + 1);
        if (value === null) {
          value = args[i + 1] ?? null;
          if (value === null) usage(`tar: option '--${name}' requires an argument`, 64);
          i++;
        }
        apply(name, value);
      } else {
        if (equals !== -1) usage(`tar: option '--${name}' doesn't allow an argument`, 64);
        apply(name, null);
      }
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) {
      i += bundle(arg.slice(1), args, i, false);
      continue;
    }
    if (i === 0 && /^[A-Za-z]+$/.test(arg) && /[cxtruAd]/.test(arg)) {
      i += bundle(arg, args, i, true);
      continue;
    }
    pushOperand(arg);
  }
  return o;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

function listingDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function modeString(mode: number, type: ArchiveMember['type']): string {
  const bit = (m: number, r: number, w: number, x: number, special = 0, letter = ''): string =>
    `${m & r ? 'r' : '-'}${m & w ? 'w' : '-'}${(m & special) === 0 ? (m & x ? 'x' : '-') : m & x ? letter : letter.toUpperCase()}`;
  const kind = type === 'dir' ? 'd' : type === 'symlink' ? 'l' : '-';
  return kind + bit(mode, 0o400, 0o200, 0o100, 0o4000, 's') + bit(mode, 0o040, 0o020, 0o010, 0o2000, 's') + bit(mode, 0o004, 0o002, 0o001, 0o1000, 't');
}

function memberLine(ctx: ArchiveCtx, member: ArchiveMember, o: TarOptions): string {
  const owner = o.ownerName ?? (o.numericOwner ? String(member.uid) : ctx.userName?.(member.uid) ?? String(member.uid));
  const group = o.groupName ?? (o.numericOwner ? String(member.gid) : ctx.groupName?.(member.gid) ?? String(member.gid));
  const identity = `${owner}/${group}`;
  const size = member.type === 'file' ? String(fileTextByteLength(member.content ?? '')) : '0';
  const width = Math.max(19, identity.length + 1 + size.length);
  const arrow = member.type === 'symlink' ? ` -> ${member.link ?? ''}` : '';
  return `${modeString(member.mode, member.type)} ${identity}${padToWidth(size, width - identity.length, 'right')} ${listingDate(member.mtime)} ${member.path}${arrow}`;
}

function excluded(path: string, patterns: readonly string[], o: TarOptions): boolean {
  const plain = path.replace(/\/+$/, '');
  const parts = plain.split('/');
  return patterns.some((pattern) => {
    const trimmed = pattern.replace(/\/+$/, '');
    for (let start = 0; start < parts.length; start++) {
      if (fnmatch(trimmed, parts.slice(start).join('/'))) return true;
    }
    return o.anchored && fnmatch(trimmed, plain);
  });
}

function selects(name: string, patterns: readonly string[], o: TarOptions): number[] {
  const plain = name.replace(/\/+$/, '');
  const hits: number[] = [];
  patterns.forEach((pattern, index) => {
    const wanted = pattern.replace(/\/+$/, '');
    let matched: boolean;
    if (o.wildcards) {
      const candidates = o.anchored ? [plain] : plain.split('/').map((_, start, parts) => parts.slice(start).join('/'));
      matched = candidates.some((candidate) => (o.matchSlash ? fnmatch(wanted, candidate) : fnmatch(wanted, candidate) && !/\//.test(candidate.slice(0, 0))) || (o.readRecursion && candidate.startsWith(`${wanted}/`)));
      if (!o.matchSlash) matched = candidates.some((candidate) => new RegExp(`^${wanted.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')}$`).test(candidate));
    } else matched = plain === wanted || (o.readRecursion && plain.startsWith(`${wanted}/`));
    if (matched) hits.push(index);
  });
  return hits;
}

function transformName(name: string, o: TarOptions): string {
  let result = name;
  for (const transform of o.transforms) {
    const expression = new RegExp(transform.expression.source, transform.expression.flags.replace('g', '') + (transform.global ? 'g' : ''));
    result = result.replace(expression, (...groups) => transform.replacement.replace(/\\([0-9])|&/g, (_m, digit: string | undefined) => (digit === undefined ? groups[0] : String(groups[Number(digit)] ?? ''))));
  }
  return result;
}

function relativeMember(name: string, lines: string[]): string {
  const climbs = [...name.matchAll(/(?:^|\/)\.\.(?=\/|$)/g)].at(-1);
  const kept = name.slice(climbs === undefined ? 0 : climbs.index + climbs[0].length).replace(/^\/+/, '');
  if (kept.length === name.length) return name;
  const warning = `tar: Removing leading \`${name.slice(0, name.length - kept.length)}' from member names`;
  if (!lines.includes(warning)) lines.push(warning);
  return kept === '' ? '.' : kept;
}

function walk(ctx: ArchiveCtx, o: TarOptions, baseDir: string, operand: Operand, members: ArchiveMember[], lines: string[], failures: { count: number }): void {
  const dir = operand.directory === null ? baseDir : ctx.fs.normalizePath(operand.directory, ctx.cwd);
  const abs = ctx.fs.normalizePath(operand.name.replace(/(?<=[^/])\/+$/, ''), dir);
  let stored = o.absolute ? operand.name : relativeMember(operand.name, lines);
  stored = stored.replace(/\/+$/, '') || basename(abs);
  if (excluded(stored, operand.excludes, o)) return;
  const access = ctx.access ?? UNRESTRICTED_ACCESS;
  const node = ctx.fs.resolveInode(abs, o.dereference);
  const unseen = node === null ? ctx.fs.absenceOf(abs) : access.stat(abs);
  if (node === null || unseen !== null) {
    lines.push(`tar: ${operand.name}: Cannot stat: ${unseen}`);
    failures.count++;
    return;
  }
  const visit = (nodePath: string, name: string, inode: NonNullable<typeof node>, top: boolean): void => {
    if (!top && excluded(name, operand.excludes, o)) return;
    const base = { mode: inode.permissions & 0o7777, uid: inode.uid, gid: inode.gid, mtime: inode.mtime };
    const shown = transformName(name, o);
    if (inode.type === 'symlink' && !o.dereference) {
      members.push({ ...base, path: shown, type: 'symlink', link: ctx.fs.linkTarget(inode) });
      if (o.verbose > 0) lines.push(shown);
      return;
    }
    const unreadable = inode.type === 'directory' && !operand.recursion ? null : access.read(nodePath);
    if (unreadable !== null) {
      lines.push(`tar: ${nodePath === abs ? operand.name : `${operand.name.replace(/\/$/, '')}${nodePath.slice(abs.length)}`}: Cannot open: ${unreadable}`);
      failures.count++;
      return;
    }
    if (inode.type === 'directory') {
      members.push({ ...base, path: `${shown}/`, type: 'dir' });
      if (o.verbose > 0) lines.push(`${shown}/`);
      if (!operand.recursion) return;
      for (const child of ctx.fs.listDirectory(nodePath) ?? []) {
        if (child.name === '.' || child.name === '..') continue;
        const childPath = `${nodePath}/${child.name}`;
        const childInode = ctx.fs.resolveInode(childPath, o.dereference) ?? child.inode;
        visit(childPath, `${name}/${child.name}`, childInode, false);
      }
      return;
    }
    members.push({ ...base, path: shown, type: 'file', content: ctx.fs.readFile(nodePath) ?? '' });
    if (o.verbose > 0) lines.push(shown);
  };
  visit(abs, stored, node, true);
}

function packArchive(members: ArchiveMember[], o: TarOptions, name: string): string {
  const payload = packMembers(TAR_MAGIC, members);
  if (!o.compress) return payload;
  return packGzip({ name: name === '-' ? '' : basename(name).replace(/\.(gz|tgz)$/, (suffix) => (suffix === '.tgz' ? '.tar' : '')), mtime: simulationNowMs(), payload });
}

const EMPTY_STREAM_COMPLAINT: Readonly<Record<string, string>> = {
  gzip: '\ngzip: stdin: unexpected end of file\n',
  xz: 'xz: (stdin): File format not recognized\n',
  bzip2: [
    '', 'bzip2: Compressed file ends unexpectedly;', '\tperhaps it is corrupted?  *Possible* reason follows.', 'bzip2: Inappropriate ioctl for device',
    '\tInput file = (stdin), output file = (stdout)', '', 'It is possible that the compressed file(s) have become corrupted.',
    'You can use the -tvv option to test integrity of such files.', '', "You can use the `bzip2recover' program to attempt to recover", 'data from undamaged sections of corrupted files.', '', '',
  ].join('\n'),
};

function cannotOpenArchive(o: TarOptions, reason: string, throughGrandchild = false): CmdResult {
  const decompressor = ['gunzip', 'ungzip'].includes(o.compressor ?? '') ? 'gzip' : o.compressor ?? '';
  const complaint = throughGrandchild ? EMPTY_STREAM_COMPLAINT[decompressor] ?? '' : '';
  const output = o.compress
    ? `tar (child): ${o.archive}: Cannot open: ${reason}\ntar (child): Error is not recoverable: exiting now\n${complaint}tar: Child returned status 2\n${FATAL}`
    : `tar: ${o.archive}: Cannot open: ${reason}\n${FATAL}`;
  return { output, exitCode: 2 };
}

function archiveRefusal(ctx: ArchiveCtx, o: TarOptions, purpose: 'read' | 'write'): CmdResult | null {
  const path = ctx.fs.normalizePath(o.archive ?? '-', ctx.cwd);
  const access = ctx.access ?? UNRESTRICTED_ACCESS;
  const reading = purpose === 'read';
  const unseen = reading ? (ctx.fs.resolveInode(path) === null ? ctx.fs.absenceOf(path) : access.stat(path)) : null;
  const reason = reading ? unseen ?? access.read(path) : access.write(ctx.fs.path(o.archive ?? '-', ctx.cwd).named);
  return reason === null ? null : cannotOpenArchive(o, reason, unseen !== null && unseen !== strerror('ENOENT'));
}

function openArchive(ctx: ArchiveCtx, o: TarOptions): { members: ArchiveMember[] } | CmdResult {
  let raw: string | null;
  const refused = o.archive === null || o.archive === '-' ? null : archiveRefusal(ctx, o, 'read');
  if (refused !== null) return refused;
  if (o.archive === null || o.archive === '-') raw = ctx.stdin ?? '';
  else raw = ctx.fs.readFile(ctx.fs.normalizePath(o.archive, ctx.cwd));
  if (raw === null) return cannotOpenArchive(o, 'No such file or directory');
  const inner = unpackGzip(raw)?.payload ?? raw;
  const members = unpackMembers(TAR_MAGIC, inner);
  if (members === null) return { output: `tar: This does not look like a tar archive\n${FAILED}`, exitCode: 2 };
  return { members };
}

function operandsPatterns(o: TarOptions, ctx: ArchiveCtx): string[] {
  const names = o.operands.map((operand) => operand.name);
  for (const file of o.filesFrom) {
    const text = file === '-' ? ctx.stdin ?? '' : ctx.fs.readFile(ctx.fs.normalizePath(file, ctx.cwd)) ?? '';
    names.push(...text.split('\n').filter((line) => line !== ''));
  }
  return names;
}

function notFound(patterns: string[], hit: boolean[], lines: string[], o: TarOptions): number {
  let missing = 0;
  if (!o.wildcards && !o.explicitNoWildcards && patterns.some((pattern, index) => !hit[index] && /[*?[]/.test(pattern))) {
    lines.push('tar: Pattern matching characters used in file names');
    lines.push('tar: Use --wildcards to enable pattern matching, or --no-wildcards to suppress this warning');
  }
  patterns.forEach((pattern, index) => {
    if (!hit[index]) { lines.push(`tar: ${pattern}: Not found in archive`); missing++; }
  });
  return missing;
}

function extract(ctx: ArchiveCtx, o: TarOptions, members: ArchiveMember[], baseDir: string, lines: string[], out: string[]): number {
  let errors = 0;
  const patterns = operandsPatterns(o, ctx);
  const hit = patterns.map(() => false);
  const root = ctx.uid === 0;
  const permissions = o.samePermissions ?? root;
  let top: string | null = null;
  if (typeof o.oneTopLevel === 'string') top = o.oneTopLevel;
  else if (o.oneTopLevel === true) top = basename(o.archive ?? 'archive').replace(/\.(tar|tgz|tar\.gz|tar\.xz|tar\.bz2|txz|tbz2?)$/, '');
  if (top !== null) ctx.fs.mkdirp(ctx.fs.normalizePath(top, baseDir), 0o777 & ~ctx.umask, ctx.uid, ctx.gid);
  const access = ctx.access ?? UNRESTRICTED_ACCESS;
  const directories: { name: string; target: string; member: ArchiveMember }[] = [];
  const fail = (line: string): void => { lines.push(line); errors++; };
  const makeDirectory = (name: string, target: string): boolean => {
    let path = target;
    const missing: string[] = [];
    for (; ctx.fs.resolveInode(path) === null; path = path.slice(0, path.lastIndexOf('/')) || '/') missing.unshift(path);
    for (const component of missing) {
      const refused = access.create(component);
      if (refused !== null) {
        const above = target.split('/').length - component.split('/').length;
        fail(`tar: ${name.split('/').slice(0, name.split('/').length - above).join('/')}: Cannot mkdir: ${refused}`);
        return false;
      }
      ctx.fs.mkdirp(component, 0o777 & ~ctx.umask, ctx.uid, ctx.gid);
    }
    return true;
  };
  const cannotCreate = (name: string, member: ArchiveMember, reason: string): string =>
    member.type === 'symlink' ? `tar: ${name}: Cannot create symlink to '${member.link ?? ''}': ${reason}` : `tar: ${name}: Cannot open: ${reason}`;
  for (const member of members) {
    if (patterns.length > 0) {
      const hits = selects(member.path, patterns, o);
      if (hits.length === 0) continue;
      hits.forEach((index) => { hit[index] = true; });
    }
    let name = member.path.replace(/\/+$/, '');
    if (!o.absolute) name = relativeMember(name, lines);
    if (o.strip > 0) {
      const parts = name.split('/');
      if (parts.length <= o.strip) continue;
      name = parts.slice(o.strip).join('/');
    }
    name = transformName(name, o);
    if (name === '') continue;
    if (top !== null) name = `${top}/${name}`;
    if (o.verbose > 0 && !o.toStdout) out.push(member.type === 'dir' ? `${name}/` : name);
    if (o.toStdout) {
      if (member.type === 'file') out.push(member.content ?? '');
      continue;
    }
    const target = ctx.fs.normalizePath(name, baseDir);
    const existing = ctx.fs.resolveInode(target, false);
    if (member.type === 'dir') {
      if (existing === null && !makeDirectory(name, target)) continue;
    } else {
      if (existing !== null && existing.type !== 'directory') {
        if (o.keep === 'keep') { fail(cannotCreate(name, member, 'File exists')); continue; }
        if (o.keep === 'skip') continue;
        if (o.keep !== 'overwrite') {
          if (access.remove(target) !== null) { fail(cannotCreate(name, member, 'File exists')); continue; }
          ctx.fs.deleteFile(target);
        }
      }
      const parent = target.slice(0, target.lastIndexOf('/')) || '/';
      if (ctx.fs.resolveInode(parent) === null && name.includes('/')) makeDirectory(name.slice(0, name.lastIndexOf('/')), parent);
      const refused = access.write(target);
      if (refused !== null) { fail(cannotCreate(name, member, refused)); continue; }
      if (member.type === 'symlink') ctx.fs.createSymlink(target, member.link ?? '', ctx.uid, ctx.gid);
      else {
        ctx.fs.writeFile(target, member.content ?? '', ctx.uid, ctx.gid, ctx.umask);
        ctx.fs.chmod(target, permissions ? member.mode : member.mode & ~ctx.umask);
      }
    }
    if (member.type === 'symlink') continue;
    if (member.type === 'dir') { directories.push({ name, target, member }); continue; }
    if (root) ctx.fs.chown(target, member.uid, member.gid);
    if (!o.touch) ctx.fs.setTimes(target, { mtime: member.mtime });
  }
  for (const { name, target, member } of directories) {
    const refused = access.changeAttributes(target);
    if (refused !== null) {
      if (!o.touch) fail(`tar: ${name}: Cannot utime: ${refused}`);
      if (root) fail(`tar: ${name}: Cannot change ownership to uid ${member.uid}, gid ${member.gid}: ${refused}`);
      const wanted = permissions ? member.mode : member.mode & ~ctx.umask;
      if (((ctx.fs.resolveInode(target)?.permissions ?? wanted) & 0o7777) !== wanted) {
        fail(`tar: ${name}: Cannot change mode to ${modeString(wanted, 'file').slice(1)}: ${refused}`);
      }
      continue;
    }
    ctx.fs.chmod(target, permissions ? member.mode : member.mode & ~ctx.umask);
    if (root) ctx.fs.chown(target, member.uid, member.gid);
    if (!o.touch) ctx.fs.setTimes(target, { mtime: member.mtime });
  }
  errors += notFound(patterns, hit, lines, o);
  return errors;
}

function compare(ctx: ArchiveCtx, o: TarOptions, members: ArchiveMember[], baseDir: string, out: string[]): number {
  const patterns = operandsPatterns(o, ctx);
  let differences = 0;
  for (const member of members) {
    if (patterns.length > 0 && selects(member.path, patterns, o).length === 0) continue;
    const name = member.path.replace(/\/+$/, '');
    const target = ctx.fs.normalizePath(name, baseDir);
    const node = ctx.fs.resolveInode(target, false);
    if (o.verbose > 0) out.push(member.path);
    if (node === null) { out.push(`tar: ${name}: Warning: Cannot stat: ${ctx.fs.absenceOf(target)}`); differences++; continue; }
    const problems: string[] = [];
    if (member.type === 'file') {
      if (node.type !== 'file') problems.push('File type differs');
      else {
        const content = ctx.fs.readFile(target) ?? '';
        if (content.length !== (member.content ?? '').length) problems.push('Size differs');
      }
    }
    if ((node.permissions & 0o7777) !== member.mode) problems.push('Mode differs');
    if (node.uid !== member.uid) problems.push('Uid differs');
    if (node.gid !== member.gid) problems.push('Gid differs');
    if (member.type === 'file' && node.type === 'file') {
      if (Math.floor(node.mtime / 1000) !== Math.floor(member.mtime / 1000)) problems.push('Mod time differs');
      const content = ctx.fs.readFile(target) ?? '';
      if (!problems.includes('Size differs') && content !== (member.content ?? '')) problems.push('Contents differ');
    }
    for (const problem of problems) out.push(`${name}: ${problem}`);
    if (problems.length > 0) differences++;
  }
  return differences;
}

export function tarWritesBytes(args: readonly string[]): boolean {
  try {
    const { operations, archive, toStdout } = parseArguments(args);
    return toStdout || (operations.includes('c') && (archive === null || archive === '-'));
  } catch (error) {
    if (error instanceof TarUsage) return false;
    throw error;
  }
}

export function cmdTar(ctx: ArchiveCtx, args: string[]): CmdResult {
  let o: TarOptions;
  try {
    o = parseArguments(args);
  } catch (error) {
    if (error instanceof TarUsage) return { output: error.output, exitCode: error.exitCode };
    throw error;
  }
  for (const file of o.excludeFrom) {
    const text = ctx.fs.readFile(ctx.fs.normalizePath(file, ctx.cwd));
    if (text === null) return { output: `tar: ${file}: ${ctx.fs.absenceOf(ctx.fs.normalizePath(file, ctx.cwd))}\n${FATAL}`, exitCode: 2 };
    const patterns = text.split('\n').filter((line) => line !== '');
    o.operands = o.operands.map((operand) => ({ ...operand, excludes: [...operand.excludes, ...patterns] }));
  }
  for (const file of o.filesFrom) {
    if (file !== '-' && ctx.fs.readFile(ctx.fs.normalizePath(file, ctx.cwd)) === null) {
      return { output: `tar: ${file}: Cannot stat: ${ctx.fs.absenceOf(ctx.fs.normalizePath(file, ctx.cwd))}\n${FATAL}`, exitCode: 2 };
    }
  }
  const unique = [...new Set(o.operations)];
  if (unique.length === 0) {
    return { output: `tar: You must specify one of the '-Acdtrux', '--delete' or '--test-label' options\n${TRY}`, exitCode: 2 };
  }
  if (unique.length > 1) {
    return { output: `tar: You may not specify more than one '-Acdtrux', '--delete' or '--test-label' option\n${TRY}`, exitCode: 2 };
  }
  const operation = unique[0];
  const baseDir = o.directory === null ? ctx.cwd : ctx.fs.normalizePath(o.directory, ctx.cwd);
  const elsewhere = o.directory === null ? null : ctx.fs.path(o.directory, ctx.cwd).directoryRefusal();
  if (elsewhere !== null) {
    const unread = operation === 'x' ? openArchive(ctx, o) : null;
    if (unread !== null && 'output' in unread) return unread;
    return { output: `tar: ${o.directory}: Cannot open: ${elsewhere}\n${FATAL}`, exitCode: 2 };
  }
  const lines: string[] = [];
  const out: string[] = [];
  const archiveName = o.archive ?? '-';
  if (operation === 'c') {
    const names = operandsPatterns(o, ctx);
    if (names.length === 0 && o.filesFrom.length === 0) return { output: `tar: Cowardly refusing to create an empty archive\n${TRY}`, exitCode: 2 };
    const refused = archiveName === '-' ? null : archiveRefusal(ctx, o, 'write');
    if (refused !== null) return refused;
    const members: ArchiveMember[] = [];
    const failures = { count: 0 };
    const listed: Operand[] = names.slice(o.operands.length).map((name) => ({ name, excludes: [], directory: null, recursion: true }));
    const operands = [...o.operands, ...listed];
    for (const operand of operands) walk(ctx, o, ctx.cwd, operand, members, lines, failures);
    const payload = packArchive(members, o, archiveName);
    if (archiveName === '-') {
      if (failures.count > 0) lines.push(FAILED);
      return { output: payload, exitCode: failures.count > 0 ? 2 : 0, ...(lines.length > 0 ? { stderr: lines.join('\n') } : {}) };
    }
    ctx.fs.writeFile(ctx.fs.normalizePath(archiveName, ctx.cwd), payload, ctx.uid, ctx.gid, ctx.umask);
    if (failures.count > 0) lines.push(FAILED);
    return { output: lines.join('\n'), exitCode: failures.count > 0 ? 2 : 0 };
  }
  const opened = openArchive(ctx, o);
  if ('exitCode' in opened) return opened;
  const { members } = opened;
  if (operation === 't') {
    const patterns = operandsPatterns(o, ctx);
    const hit = patterns.map(() => false);
    for (const member of members) {
      if (patterns.length > 0) {
        const hits = selects(member.path, patterns, o);
        if (hits.length === 0) continue;
        hits.forEach((index) => { hit[index] = true; });
      }
      out.push(o.verbose > 0 ? memberLine(ctx, member, o) : member.path);
    }
    const missing = notFound(patterns, hit, lines, o);
    if (missing > 0) lines.push(FAILED);
    return { output: [...out, ...lines].join('\n'), exitCode: missing > 0 ? 2 : 0 };
  }
  if (operation === 'x') {
    const errors = extract(ctx, o, members, baseDir, lines, out);
    if (errors > 0) lines.push(FAILED);
    return { output: out.join(o.toStdout ? '' : '\n'), exitCode: errors > 0 ? 2 : 0, ...(lines.length > 0 ? { stderr: lines.join('\n') } : {}) };
  }
  if (operation === 'd') {
    const differences = compare(ctx, o, members, baseDir, out);
    return { output: out.join('\n'), exitCode: differences > 0 ? 1 : 0 };
  }
  if (archiveName === '-' || o.compress) {
    return { output: `tar: Cannot update compressed archives\n${FATAL}`, exitCode: 2 };
  }
  const refusedUpdate = archiveRefusal(ctx, o, 'write');
  if (refusedUpdate !== null) return refusedUpdate;
  if (operation === 'delete') {
    const patterns = operandsPatterns(o, ctx);
    if (patterns.length === 0) return { output: `tar: You must specify at least one member to delete\n${TRY}`, exitCode: 2 };
    const hit = patterns.map(() => false);
    const kept = members.filter((member) => {
      const hits = selects(member.path, patterns, o);
      hits.forEach((index) => { hit[index] = true; });
      return hits.length === 0;
    });
    const missing = notFound(patterns, hit, lines, o);
    ctx.fs.writeFile(ctx.fs.normalizePath(archiveName, ctx.cwd), packArchive(kept, o, archiveName), ctx.uid, ctx.gid, ctx.umask);
    if (missing > 0) lines.push(FAILED);
    return { output: lines.join('\n'), exitCode: missing > 0 ? 2 : 0 };
  }
  const added: ArchiveMember[] = [];
  const failures = { count: 0 };
  for (const operand of o.operands) walk(ctx, o, ctx.cwd, operand, added, lines, failures);
  const fresh = operation === 'u'
    ? added.filter((candidate) => {
      const previous = [...members].reverse().find((member) => member.path === candidate.path);
      return previous === undefined || candidate.mtime > previous.mtime;
    })
    : added;
  ctx.fs.writeFile(ctx.fs.normalizePath(archiveName, ctx.cwd), packArchive([...members, ...fresh], o, archiveName), ctx.uid, ctx.gid, ctx.umask);
  if (failures.count > 0) lines.push(FAILED);
  return { output: lines.join('\n'), exitCode: failures.count > 0 ? 2 : 0 };
}
