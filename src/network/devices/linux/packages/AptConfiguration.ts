import { applyAptDefaults } from './AptDefaults';

export interface AptConfigurationSource {
  readonly path: string;
  readonly text: string;
}

interface ConfigurationItem {
  readonly tag: string;
  value: string;
  readonly children: ConfigurationItem[];
}

const TRUE_WORDS = new Set(['yes', 'true', 'with', 'on', 'enable']);
const FALSE_WORDS = new Set(['no', 'false', 'without', 'off', 'disable']);
const TYPED_NAME = /.\/[fdbi]$/;
const MAGIC_COMMENTS = ['clear', 'include', 'x-apt-configure-index'];

export class AptConfigurationError extends Error {}

const normalizedSlashes = (path: string): string => path.replace(/\/{2,}/g, '/').replace(/\/\.(?=\/)/g, '');

function quoteCountIsOdd(text: string, end: number): boolean {
  let count = 0;
  for (let index = 0; index < end; index++) if (text[index] === '"') count++;
  return count % 2 !== 0;
}

function parseQuoteWord(text: string): { word: string; rest: string } | null {
  let cursor = 0;
  while (text[cursor] === ' ') cursor++;
  if (cursor >= text.length) return null;
  const start = cursor;
  while (cursor < text.length && !/\s/.test(text[cursor])) {
    if (text[cursor] === '"' || text[cursor] === '[') {
      const close = text.indexOf(text[cursor] === '"' ? '"' : ']', cursor + 1);
      if (close < 0) return null;
      cursor = close;
    }
    cursor++;
  }
  let word = '';
  for (let index = start; index < cursor; index++) {
    if (text[index] === '%' && index + 2 < cursor && /^[0-9A-Fa-f]{2}$/.test(text.slice(index + 1, index + 3))) {
      word += String.fromCharCode(parseInt(text.slice(index + 1, index + 3), 16));
      index += 2;
    } else if (text[index] !== '"') {
      word += text[index];
    }
  }
  while (cursor < text.length && /\s/.test(text[cursor])) cursor++;
  return { word, rest: text.slice(cursor) };
}

function parseCWord(text: string): { word: string; rest: string } | null {
  let cursor = 0;
  while (text[cursor] === ' ') cursor++;
  if (cursor >= text.length) return null;
  let word = '';
  for (; cursor < text.length; cursor++) {
    if (text[cursor] === '"') {
      for (cursor++; cursor < text.length && text[cursor] !== '"'; cursor++) word += text[cursor];
      if (cursor >= text.length) return null;
      continue;
    }
    if (cursor > 0 && /\s/.test(text[cursor]) && /\s/.test(text[cursor - 1])) continue;
    if (!/\s/.test(text[cursor])) return null;
    word += ' ';
  }
  return { word, rest: '' };
}

export class AptConfiguration {
  private readonly root: ConfigurationItem = { tag: '', value: '', children: [] };

  private lookup(name: string, create: boolean): ConfigurationItem | null {
    let head = this.root;
    const parts = name.split('::');
    for (const part of parts) {
      let found: ConfigurationItem | undefined;
      if (part !== '') found = head.children.find((child) => child.tag.toLowerCase() === part.toLowerCase());
      if (found === undefined) {
        if (!create) return null;
        found = { tag: part, value: '', children: [] };
        head.children.push(found);
      }
      head = found;
    }
    return head;
  }

  set(name: string, value: string): void {
    this.lookup(name, true)!.value = value;
  }

  exists(name: string): boolean {
    return this.lookup(name, false) !== null;
  }

  private pathTo(name: string): ConfigurationItem[] {
    const path: ConfigurationItem[] = [];
    const parts = name.split('::');
    for (let depth = 1; depth <= parts.length; depth++) {
      const item = this.lookup(parts.slice(0, depth).join('::'), false);
      if (item === null) return [];
      path.unshift(item);
    }
    return path;
  }

  findFile(name: string, fallback = ''): string {
    const root = this.find('RootDir');
    const prefix = root === '' || root.endsWith('/') ? root : `${root}/`;
    const [item, ...ancestors] = this.pathTo(name);
    if (item === undefined || item.value === '') return normalizedSlashes(prefix + fallback);
    let value = item.value;
    for (const ancestor of ancestors) {
      if (ancestor.value === '') continue;
      if (value.startsWith('/')) {
        if (value.startsWith('/dev/null')) value = '/dev/null';
        break;
      }
      if (/^([~.]|\.\.)\//.test(value)) break;
      value = `${ancestor.value}${ancestor.value.endsWith('/') ? '' : '/'}${value}`;
    }
    return normalizedSlashes(prefix + value);
  }

  findDirectory(name: string, fallback = ''): string {
    const path = this.findFile(name, fallback);
    return path.endsWith('/') || path.endsWith('/dev/null') ? path : `${path}/`;
  }

  existsAny(name: string): boolean {
    return (TYPED_NAME.test(name) && this.exists(name.slice(0, -2))) || this.exists(name);
  }

  findAny(name: string): string {
    if (!TYPED_NAME.test(name)) return this.find(name);
    const key = name.slice(0, -2);
    switch (name[name.length - 1]) {
      case 'f': return this.findFile(key);
      case 'd': return this.findDirectory(key);
      case 'b': return this.findBoolean(key, false) ? 'true' : 'false';
      default: return String(this.findInteger(key, 0));
    }
  }

  entries(name?: string): Array<{ readonly name: string; readonly value: string }> {
    const top = name === undefined ? this.root : this.lookup(name, false);
    if (top === null) return [];
    const walk = (item: ConfigurationItem, prefix: string): Array<{ name: string; value: string }> =>
      [{ name: prefix, value: item.value }, ...item.children.flatMap((child) => walk(child, `${prefix}::${child.tag}`))];
    return name === undefined ? this.root.children.flatMap((child) => walk(child, child.tag)) : walk(top, this.pathTo(name).reverse().map((item) => item.tag).join('::'));
  }

  clear(name: string): void {
    const parts = name.split('::');
    const last = parts.pop()!;
    const parent = parts.length === 0 ? this.root : this.lookup(parts.join('::'), false);
    if (parent === null) return;
    const index = parent.children.findIndex((child) => child.tag.toLowerCase() === last.toLowerCase());
    if (index >= 0) parent.children.splice(index, 1);
  }

  find(name: string, fallback = ''): string {
    const item = this.lookup(name, false);
    return item === null || item.value === '' ? fallback : item.value;
  }

  findBoolean(name: string, fallback: boolean): boolean {
    const item = this.lookup(name, false);
    if (item === null || item.value === '') return fallback;
    const value = item.value.toLowerCase();
    if (value === '0' || value === '1') return value === '1';
    if (TRUE_WORDS.has(value)) return true;
    if (FALSE_WORDS.has(value)) return false;
    return fallback;
  }

  findInteger(name: string, fallback: number): number {
    const match = /^\s*(-?\d+)/.exec(this.find(name, ''));
    return match === null ? fallback : Number(match[1]);
  }

  valueList(name: string): string[] {
    const item = this.lookup(name, false);
    return item === null ? [] : item.children.map((child) => child.value);
  }

  private include(path: string, files: AptConfigurationFiles | undefined, depth: number, failed: () => never, tooDeep: () => never): void {
    if (depth > 10) tooDeep();
    if (files === undefined) failed();
    const parts = path.length > 2 && path.endsWith('/') ? configurationPartsOf(files, path.replace(/\/+$/, '')) : [path];
    for (const part of parts) {
      const text = files.readFile(part);
      if (text === null) failed();
      this.read({ path: part, text }, files, depth + 1);
    }
  }

  read(source: AptConfigurationSource, files?: AptConfigurationFiles, depth = 0): void {
    const fail = (line: number, message: string): never => {
      throw new AptConfigurationError(`Syntax error ${source.path}:${line}: ${message}`);
    };
    const stack: string[] = [];
    let parentTag = '';
    let lineBuffer = '';
    let inComment = false;
    const lines = source.text.split('\n');
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    lines.forEach((raw, index) => {
      const lineNumber = index + 1;
      let line = raw.replace(/\t/g, '        ').trim();
      if (inComment) {
        const end = line.indexOf('*/');
        if (end < 0) return;
        line = line.slice(end + 2);
        inComment = false;
      }
      for (let start = line.indexOf('//'); start >= 0; start = line.indexOf('//', start + 1)) {
        if (!quoteCountIsOdd(line, start)) { line = line.slice(0, start); break; }
      }
      for (let start = line.indexOf('#'); start >= 0; start = line.indexOf('#', start + 1)) {
        if (quoteCountIsOdd(line, start) || MAGIC_COMMENTS.some((magic) => line.startsWith(magic, start + 1))) continue;
        line = line.slice(0, start);
        break;
      }
      let fragment = '';
      let searchFrom = 0;
      for (let found = line.indexOf('/*'); found >= 0; found = line.indexOf('/*', searchFrom)) {
        if (quoteCountIsOdd(line, found)) { searchFrom = found + 2; continue; }
        fragment += line.slice(0, found);
        const end = line.indexOf('*/', found + 2);
        if (end < 0) { line = ''; inComment = true; break; }
        line = line.slice(end + 2);
        searchFrom = 0;
      }
      fragment += line;
      if (fragment === '') return;
      let inQuote = false;
      let start = 0;
      for (let cursor = 0; cursor < fragment.length; cursor++) {
        const character = fragment[cursor];
        if (character === '"') inQuote = !inQuote;
        if (inQuote || (character !== '{' && character !== ';' && character !== '}')) continue;
        const piece = fragment.slice(start, cursor).trim();
        if (lineBuffer !== '' && piece !== '') lineBuffer += ' ';
        lineBuffer += piece;
        start = cursor + 1;
        if (character === '{' && lineBuffer === '') fail(lineNumber, 'Block starts with no name.');
        if (lineBuffer === '') {
          if (character === '}') parentTag = stack.pop() ?? '';
          continue;
        }
        const tagged = parseQuoteWord(lineBuffer) ?? fail(lineNumber, 'Malformed tag');
        let tag = tagged.word;
        let rest = tagged.rest;
        let word = '';
        let noWord = false;
        const worded = parseCWord(rest) ?? parseQuoteWord(rest);
        if (worded === null) {
          if (character !== '{') { word = tag; tag = ''; } else noWord = true;
        } else {
          word = worded.word;
          rest = worded.rest;
        }
        if (rest.length !== 0) fail(lineNumber, 'Extra junk after value');
        if (character === '{') {
          stack.push(parentTag);
          parentTag = parentTag === '' ? tag : `${parentTag}::${tag}`;
          tag = '';
        }
        const item = parentTag === '' ? tag : (character !== '{' || tag !== '' ? `${parentTag}::${tag}` : parentTag);
        if (tag.startsWith('#')) {
          if (parentTag !== '') fail(lineNumber, 'Directives can only be done at the top level');
          const directive = tag.slice(1);
          if (directive === 'clear') this.clear(word);
          else if (directive === 'include') this.include(word, files, depth, () => fail(lineNumber, 'Included from here'), () => fail(lineNumber, 'Too many nested includes'));
          else if (directive !== 'x-apt-configure-index') fail(lineNumber, `Unsupported directive '${directive}'`);
        } else if (tag === '' && !noWord && word === '#clear') {
          fail(lineNumber, 'clear directive requires an option tree as argument');
        } else if (!noWord) {
          this.set(item, word);
        }
        lineBuffer = '';
        if (character === '}') parentTag = stack.pop() ?? '';
      }
      const remaining = fragment.slice(start).trim();
      if (remaining !== '' && lineBuffer !== '') lineBuffer += ' ';
      lineBuffer += remaining;
    });
    if (lineBuffer !== '') fail(lines.length, 'Extra junk at end of file');
  }
}

export const APT_CONF_PATH = '/etc/apt/apt.conf';
export const APT_CONF_D = '/etc/apt/apt.conf.d';

export interface AptConfigurationFiles {
  readFile(path: string): string | null;
  exists(path: string): boolean;
  listDirectory(path: string): ReadonlyArray<{ readonly name: string }> | null;
}

function readableConfigurationPart(name: string): boolean {
  if (name.startsWith('.') || name.endsWith('.')) return false;
  const dot = name.lastIndexOf('.');
  if (dot >= 0 && name.slice(dot + 1) !== 'conf') return false;
  return /^[A-Za-z0-9_\-:.]+$/.test(name);
}

function configurationPartsOf(vfs: AptConfigurationFiles, directory: string): string[] {
  if (!vfs.exists(directory)) return [];
  return (vfs.listDirectory(directory) ?? [])
    .map((entry) => entry.name)
    .filter(readableConfigurationPart)
    .sort()
    .map((name) => `${directory}/${name}`);
}

export function configurationParts(vfs: AptConfigurationFiles): string[] {
  return configurationPartsOf(vfs, APT_CONF_D);
}

export function readAptConfiguration(vfs: AptConfigurationFiles): AptConfiguration {
  const configuration = new AptConfiguration();
  applyAptDefaults(configuration);
  for (const path of [...configurationParts(vfs), APT_CONF_PATH]) {
    const text = vfs.readFile(path);
    if (text !== null) configuration.read({ path, text }, vfs);
  }
  return configuration;
}
