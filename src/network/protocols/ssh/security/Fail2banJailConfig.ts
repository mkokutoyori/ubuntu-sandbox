import { fail2banSeconds } from './Fail2banTime';
import { isFail2banSshdMode, type Fail2banSshdMode } from './Fail2banSshdFilter';

export interface Fail2banConfigSource {
  readFile(path: string): string | null;
  listDirectory(path: string): readonly string[] | null;
}

export interface Fail2banJailSettings {
  readonly name: string;
  readonly maxretry: number;
  readonly findtimeSeconds: number;
  readonly bantimeSeconds: number;
  readonly ignoreip: readonly string[];
  readonly ignoreself: boolean;
  readonly port: string;
  readonly logpath: readonly string[];
  readonly mode: Fail2banSshdMode;
}

export type Fail2banJailReading =
  | { readonly kind: 'enabled'; readonly jail: Fail2banJailSettings }
  | { readonly kind: 'disabled' }
  | { readonly kind: 'invalid'; readonly reason: string };

type Sections = Map<string, Map<string, string>>;

const CONFIG_DIRECTORY = '/etc/fail2ban';
const DEFAULT_SECTION = 'DEFAULT';
const TRUE_WORDS = new Set(['1', 'yes', 'true', 'on']);
const FALSE_WORDS = new Set(['0', 'no', 'false', 'off']);
const INTERPOLATION_DEPTH = 10;

function directoryOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'));
}

function parseIni(text: string): Sections {
  const sections: Sections = new Map();
  let current: Map<string, string> | null = null;
  let lastKey: string | null = null;
  for (const raw of text.split('\n')) {
    if (/^\s*[#;]/.test(raw) || raw.trim() === '') {
      if (raw.trim() === '') lastKey = null;
      continue;
    }
    const line = raw.replace(/\s;.*$/, '');
    if (/^\s/.test(line) && current !== null && lastKey !== null) {
      current.set(lastKey, `${current.get(lastKey) ?? ''}\n${line.trim()}`);
      continue;
    }
    const header = /^\[([^\]]+)\]/.exec(line);
    if (header !== null) {
      current = sections.get(header[1]) ?? new Map();
      sections.set(header[1], current);
      lastKey = null;
      continue;
    }
    const pair = /^([^=:]+?)\s*[=:]\s*(.*)$/.exec(line);
    if (pair === null || current === null) continue;
    lastKey = pair[1].trim().toLowerCase();
    current.set(lastKey, pair[2].trim());
  }
  return sections;
}

function merge(into: Sections, from: Sections): void {
  for (const [name, options] of from) {
    if (name === 'INCLUDES') continue;
    const target = into.get(name) ?? new Map<string, string>();
    for (const [key, value] of options) target.set(key, value);
    into.set(name, target);
  }
}

function readWithIncludes(source: Fail2banConfigSource, path: string, into: Sections, seen: Set<string>): void {
  if (seen.has(path)) return;
  seen.add(path);
  const text = source.readFile(path);
  if (text === null) return;
  const parsed = parseIni(text);
  const includes = parsed.get('INCLUDES');
  const neighbours = (key: string): string[] => (includes?.get(key) ?? '')
    .split(/\s+/).filter((name) => name !== '').map((name) => (name.startsWith('/') ? name : `${directoryOf(path)}/${name}`));
  for (const before of neighbours('before')) readWithIncludes(source, before, into, seen);
  merge(into, parsed);
  for (const after of neighbours('after')) readWithIncludes(source, after, into, seen);
}

function configFiles(source: Fail2banConfigSource, basename: string): string[] {
  const inDirectory = (suffix: string): string[] => [...(source.listDirectory(`${basename}.d`) ?? [])]
    .filter((name) => name.endsWith(suffix)).sort().map((name) => `${basename}.d/${name}`);
  return [`${basename}.conf`, ...inDirectory('.conf'), `${basename}.local`, ...inDirectory('.local')];
}

function lookup(sections: Sections, section: string, key: string): string | undefined {
  return sections.get(section)?.get(key) ?? sections.get(DEFAULT_SECTION)?.get(key);
}

function interpolate(sections: Sections, section: string, value: string, depth = 0): string {
  if (depth > INTERPOLATION_DEPTH) return value;
  return value.replace(/%%|%\(([^)]+)\)s/g, (whole, name: string | undefined) => {
    if (name === undefined) return '%';
    if (name === '__name__') return section;
    const [otherSection, otherKey] = name.includes('/') ? name.split('/', 2) : [section, name];
    const found = lookup(sections, otherSection, otherKey.toLowerCase());
    return found === undefined ? whole : interpolate(sections, otherSection, found, depth + 1);
  });
}

function booleanOption(raw: string | undefined, fallback: boolean): boolean {
  const word = raw?.trim().toLowerCase();
  if (word !== undefined && TRUE_WORDS.has(word)) return true;
  if (word !== undefined && FALSE_WORDS.has(word)) return false;
  return fallback;
}

export function readFail2banJail(source: Fail2banConfigSource, name = 'sshd'): Fail2banJailReading {
  const sections: Sections = new Map();
  for (const file of configFiles(source, `${CONFIG_DIRECTORY}/jail`)) readWithIncludes(source, file, sections, new Set());
  if (!sections.has(name)) return { kind: 'disabled' };
  const option = (key: string): string | undefined => {
    const raw = lookup(sections, name, key);
    return raw === undefined ? undefined : interpolate(sections, name, raw);
  };
  if (!booleanOption(option('enabled'), false)) return { kind: 'disabled' };
  const bantime = fail2banSeconds(option('bantime') ?? '600');
  const findtime = fail2banSeconds(option('findtime') ?? '600');
  if (bantime === null) return { kind: 'invalid', reason: `bantime = ${option('bantime') ?? ''}` };
  if (findtime === null) return { kind: 'invalid', reason: `findtime = ${option('findtime') ?? ''}` };
  const maxretryText = option('maxretry')?.trim() ?? '5';
  const maxretry = /^\d+$/.test(maxretryText) ? Number(maxretryText) : 5;
  const mode = option('mode')?.trim() ?? 'normal';
  return {
    kind: 'enabled',
    jail: {
      name,
      maxretry,
      findtimeSeconds: findtime,
      bantimeSeconds: bantime,
      ignoreip: (option('ignoreip') ?? '').split(/[\s,]+/).filter((entry) => entry !== ''),
      ignoreself: booleanOption(option('ignoreself'), true),
      port: option('port')?.trim() || 'ssh',
      logpath: (option('logpath') ?? '').split('\n').map((entry) => entry.trim().split(/\s+/)[0] ?? '').filter((entry) => entry !== ''),
      mode: isFail2banSshdMode(mode) ? mode : 'normal',
    },
  };
}
