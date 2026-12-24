import { parseSec } from '../systemd/SystemdTime';
import { hasMagic, fnmatch } from '../fs/Glob';

export type AgeField = 'a' | 'b' | 'c' | 'm';

export interface TmpfilesItem {
  readonly type: string;
  readonly path: string;
  readonly argument: string | null;
  readonly uid: number | null;
  readonly gid: number | null;
  readonly mode: number;
  readonly modeSet: boolean;
  readonly maskPermissions: boolean;
  ageUsec: number | null;
  readonly ageByFile: ReadonlySet<AgeField>;
  readonly ageByDirectory: ReadonlySet<AgeField>;
  readonly keepFirstLevel: boolean;
  readonly forced: boolean;
  readonly mayFail: boolean;
  done: number;
}

export interface TmpfilesConfigHost {
  readFile(path: string): string | null;
  uidOf(name: string): number | null;
  gidOf(name: string): number | null;
  specifiers(text: string): string;
  readonly boot: boolean;
  readonly includePrefixes: readonly string[];
  readonly excludePrefixes: readonly string[];
  report(line: string): void;
}

const DEFAULT_AGE_BY_FILE: ReadonlySet<AgeField> = new Set(['a', 'b', 'c', 'm']);
const DEFAULT_AGE_BY_DIRECTORY: ReadonlySet<AgeField> = new Set(['a', 'b', 'm']);
const OWNING_TYPES = 'fFdDevqQpLcbCwxXrR';
const GLOB_TYPES = 'wexXrRmzZtTaAhH';
const DIRECTORY_TYPES = 'dDvqQ';
const KNOWN_TYPES = 'fFwdDevqQpLcbCtTaAhHxXrRzZm';
const WITHOUT_ARGUMENT = 'dDevqQpxXrRzZm';
const NEEDS_ARGUMENT: Readonly<Record<string, string>> = {
  w: 'Write file requires argument.', c: 'Device file requires argument.', b: 'Device file requires argument.',
  t: 'Set extended attribute requires argument.', T: 'Set extended attribute requires argument.',
  a: 'Set ACLs requires argument.', A: 'Set ACLs requires argument.',
  h: 'Set file attribute requires argument.', H: 'Set file attribute requires argument.',
};
const BLANK_FIELDS = new Set(['', '-']);
const ESCAPES: Readonly<Record<string, string>> = { a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', '"': '"', "'": "'", s: ' ' };

export const isWithin = (path: string, prefix: string): boolean => prefix === '/' || path === prefix.replace(/\/+$/, '') || path.startsWith(`${prefix.replace(/\/+$/, '')}/`);
export const isOwning = (type: string): boolean => OWNING_TYPES.includes(type);

function matchesPath(pattern: string, path: string): boolean {
  const patterns = pattern.split('/');
  const names = path.split('/');
  return patterns.length === names.length && patterns.every((part, index) => fnmatch(part, names[index], { period: true }));
}

function takeWord(text: string): { word: string; rest: string } | null {
  let at = text.search(/\S/);
  if (at < 0) return { word: '', rest: '' };
  let word = '';
  let quote: string | null = null;
  for (; at < text.length; at++) {
    const character = text[at];
    if (character === '\\' && at + 1 < text.length) { word += text[++at]; continue; }
    if (quote !== null) {
      if (character === quote) quote = null;
      else word += character;
    } else if (character === '"' || character === "'") quote = character;
    else if (/\s/.test(character)) break;
    else word += character;
  }
  return quote === null ? { word, rest: text.slice(at).trimStart() } : null;
}

function unescaped(text: string): string {
  return text.replace(/\\(?:x([0-9a-fA-F]{2})|([0-7]{3})|([abfnrtvs\\"']))/g, (_whole, hex?: string, octal?: string, letter?: string) =>
    (hex !== undefined ? String.fromCharCode(parseInt(hex, 16)) : octal !== undefined ? String.fromCharCode(parseInt(octal, 8)) : ESCAPES[letter ?? '']));
}

interface ParsedAge {
  readonly usec: number;
  readonly byFile: ReadonlySet<AgeField>;
  readonly byDirectory: ReadonlySet<AgeField>;
  readonly keepFirstLevel: boolean;
}

function parseAge(text: string): ParsedAge | { readonly failure: string } {
  const keepFirstLevel = text.startsWith('~');
  const value = keepFirstLevel ? text.slice(1) : text;
  const colon = value.indexOf(':');
  let byFile = DEFAULT_AGE_BY_FILE;
  let byDirectory = DEFAULT_AGE_BY_DIRECTORY;
  if (colon >= 0) {
    const fields = value.slice(0, colon).replace(/\s/g, '');
    if (!/^[abcmABCM]+$/.test(fields)) return { failure: `Invalid age-by '${value.slice(0, colon)}'.` };
    const files = [...fields].filter((letter) => letter === letter.toLowerCase()) as AgeField[];
    const directories = [...fields].filter((letter) => letter !== letter.toLowerCase()).map((letter) => letter.toLowerCase()) as AgeField[];
    if (files.length > 0) byFile = new Set(files);
    if (directories.length > 0) byDirectory = new Set(directories);
  }
  const span = parseSec(value.slice(colon + 1));
  return span.ok ? { usec: span.usec, byFile, byDirectory, keepFirstLevel } : { failure: `Invalid age '${value.slice(colon + 1)}'.` };
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((value) => b.has(value));

function compatible(a: TmpfilesItem, b: TmpfilesItem): boolean {
  if (!isOwning(a.type) || !isOwning(b.type)) return true;
  return a.argument === b.argument && a.uid === b.uid && a.gid === b.gid && a.modeSet === b.modeSet && a.mode === b.mode && a.ageUsec === b.ageUsec
    && sameSet(a.ageByFile, b.ageByFile) && sameSet(a.ageByDirectory, b.ageByDirectory) && a.maskPermissions === b.maskPermissions && a.keepFirstLevel === b.keepFirstLevel;
}

export class TmpfilesConfig {
  readonly items = new Map<string, TmpfilesItem[]>();
  readonly globs = new Map<string, TmpfilesItem[]>();
  invalid = false;

  constructor(private readonly host: TmpfilesConfigHost) {}

  read(path: string, text: string): void {
    text.split('\n').forEach((raw, index) => {
      const line = raw.trim();
      if (line !== '' && !line.startsWith('#')) this.readLine(path, index + 1, line);
    });
    this.inheritAges();
  }

  ignores(path: string): boolean {
    return this.items.has(path) || [...this.globs.keys()].some((pattern) => matchesPath(pattern, path));
  }

  private refuse(file: string, line: number, message: string): void {
    this.invalid = true;
    this.host.report(`${file}:${line}: ${message}`);
  }

  private readLine(file: string, line: number, text: string): void {
    const fields: string[] = [];
    let rest = text;
    while (fields.length < 6 && rest !== '') {
      const taken = takeWord(rest);
      if (taken === null) return this.refuse(file, line, 'Failed to parse line: Invalid argument');
      fields.push(taken.word);
      rest = taken.rest;
    }
    if (fields.length < 2) return this.refuse(file, line, 'Syntax error.');
    const [action, typedPath, mode = '', user = '', group = '', age = ''] = fields;
    const type = action[0] ?? '';
    const modifiers = action.slice(1);
    if (!/^[!+\-=]*$/.test(modifiers) || new Set(modifiers).size !== modifiers.length) return this.refuse(file, line, `Unknown modifiers in command '${action}'`);
    if (modifiers.includes('!') && !this.host.boot) return undefined;
    const path = this.currentRunPath(file, line, this.host.specifiers(typedPath));
    if (!KNOWN_TYPES.includes(type)) return this.refuse(file, line, `Unknown command type '${type}'.`);
    const argument = this.argumentOf(file, line, type, path, BLANK_FIELDS.has(rest) ? null : rest);
    if (argument === undefined) return undefined;
    if (!path.startsWith('/')) return this.refuse(file, line, `Path '${path}' not absolute.`);
    const simplified = path.replace(/\/+/g, '/').replace(/\/\.(?=\/|$)/g, '').replace(/(.)\/$/, '$1');
    if (!this.included(simplified)) return undefined;
    const uid = BLANK_FIELDS.has(user) ? null : this.host.uidOf(user);
    if (uid === null && !BLANK_FIELDS.has(user)) return this.refuse(file, line, `Failed to resolve user '${user}': No such process`);
    const gid = BLANK_FIELDS.has(group) ? null : this.host.gidOf(group);
    if (gid === null && !BLANK_FIELDS.has(group)) return this.refuse(file, line, `Failed to resolve group '${group}'.`);
    const maskPermissions = mode.startsWith('~');
    const octal = maskPermissions ? mode.slice(1) : mode;
    const modeSet = !BLANK_FIELDS.has(mode);
    if (modeSet && !/^[0-7]{1,5}$/.test(octal)) return this.refuse(file, line, `Invalid mode '${mode}'.`);
    const typedAge = BLANK_FIELDS.has(age) ? null : parseAge(age);
    if (typedAge !== null && 'failure' in typedAge) return this.refuse(file, line, typedAge.failure);
    const parsedAge = typedAge as ParsedAge | null;
    this.add(file, line, {
      type, path: simplified, argument, uid, gid, modeSet, maskPermissions,
      mode: modeSet ? parseInt(octal, 8) & 0o7777 : DIRECTORY_TYPES.includes(type) ? 0o755 : 0o644,
      ageUsec: parsedAge?.usec ?? null, ageByFile: parsedAge?.byFile ?? DEFAULT_AGE_BY_FILE, ageByDirectory: parsedAge?.byDirectory ?? DEFAULT_AGE_BY_DIRECTORY,
      keepFirstLevel: parsedAge?.keepFirstLevel ?? false, forced: modifiers.includes('+'), mayFail: modifiers.includes('-'), done: 0,
    });
    return undefined;
  }

  private add(file: string, line: number, item: TmpfilesItem): void {
    const table = GLOB_TYPES.includes(item.type) ? this.globs : this.items;
    const existing = table.get(item.path) ?? [];
    if (existing.some((known) => !compatible(known, item)) && !item.forced) {
      this.host.report(`${file}:${line}: Duplicate line for path "${item.path}", ignoring.`);
      return;
    }
    const rank = (type: string): number => (isOwning(type) ? 0 : 256) + type.charCodeAt(0);
    table.set(item.path, [...existing, item].sort((a, b) => rank(a.type) - rank(b.type)));
  }

  private argumentOf(file: string, line: number, type: string, path: string, typed: string | null): string | null | undefined {
    if (typed === null) {
      if (type in NEEDS_ARGUMENT) { this.refuse(file, line, NEEDS_ARGUMENT[type]); return undefined; }
      return type === 'L' || type === 'C' ? `/usr/share/factory${path}` : null;
    }
    if (WITHOUT_ARGUMENT.includes(type)) {
      this.host.report(`${file}:${line}: ${type} lines don't take argument fields, ignoring.`);
      return null;
    }
    if (type === 'C' && !typed.startsWith('/')) { this.refuse(file, line, `Source path '${typed}' is not absolute.`); return undefined; }
    if ((type === 'c' || type === 'b') && !/^\d+:\d+$/.test(typed)) { this.refuse(file, line, `Can't parse device file major/minor '${typed}'.`); return undefined; }
    return 'CLfFw'.includes(type) ? this.host.specifiers(unescaped(typed)) : typed;
  }

  private currentRunPath(file: string, line: number, path: string): string {
    if (!/^\/var\/run\/+[^/]/.test(path)) return path;
    const current = path.replace(/^\/var\/run\/+/, '/run/');
    this.host.report(`${file}:${line}: Line references path below legacy directory /var/run/, updating ${path} → ${current}; please update the tmpfiles.d/ drop-in file accordingly.`);
    return current;
  }

  private included(path: string): boolean {
    if (this.host.excludePrefixes.some((prefix) => isWithin(path, prefix))) return false;
    return this.host.includePrefixes.length === 0 || this.host.includePrefixes.some((prefix) => isWithin(path, prefix));
  }

  private inheritAges(): void {
    const directories = [...this.items.values()].flat().filter((item) => DIRECTORY_TYPES.includes(item.type));
    for (const glob of [...this.globs.values()].flat().filter((item) => item.type === 'X')) {
      const owner = directories.filter((item) => isWithin(glob.path, item.path)).sort((a, b) => b.path.length - a.path.length)[0];
      if (owner !== undefined && owner.ageUsec !== null) glob.ageUsec = owner.ageUsec;
    }
  }
}

export const isGlob = (path: string): boolean => hasMagic(path);
