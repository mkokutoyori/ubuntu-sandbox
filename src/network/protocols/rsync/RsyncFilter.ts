import { RERR, RsyncExit, systemError } from './RsyncErrors';
import type { FilterArgument } from './RsyncOptions';

export type FilterSide = 'sender' | 'receiver';

interface Pattern {
  readonly include: boolean;
  readonly side: FilterSide | null;
  readonly negated: boolean;
  readonly directoryOnly: boolean;
  readonly perishable: boolean;
  readonly matches: (path: string, isDirectory: boolean) => boolean;
  readonly source: string;
}

interface DirectoryMerge {
  readonly file: string;
  readonly inherits: boolean;
  readonly excludesItself: boolean;
  readonly options: LineOptions;
  readonly found: Map<string, FilterRules>;
}

interface LineOptions {
  readonly plain: 'include' | 'exclude' | null;
  readonly words: boolean;
  readonly side: FilterSide | null;
}

type Rule = Pattern | DirectoryMerge;

const LINES: LineOptions = { plain: null, words: false, side: null };

const LONG_NAMES: Readonly<Record<string, string>> = {
  clear: '!', 'dir-merge': ':', exclude: '-', hide: 'H', include: '+', merge: '.', protect: 'P', risk: 'R', show: 'S',
};

const CVS_PATTERNS = ('RCS SCCS CVS CVS.adm RCSLOG cvslog.* tags TAGS .make.state .nse_depinfo *~ #* .#* ,* _$* *$ *.old *.bak *.BAK *.orig *.rej .del-* '
  + '*.a *.olb *.o *.obj *.so *.exe *.Z *.elc *.ln core .svn/ .git/ .hg/ .bzr/').split(' ');

const refused = (message: string): RsyncExit => new RsyncExit(RERR.SYNTAX, 'exclude.c(901)', [message]);

function globSource(pattern: string): string {
  let source = '';
  for (let at = 0; at < pattern.length; at++) {
    const char = pattern[at];
    if (char === '*') {
      const stars = /^\*+/.exec(pattern.slice(at))![0].length;
      source += stars > 1 ? '.*' : '[^/]*';
      at += stars - 1;
    } else if (char === '?') source += '[^/]';
    else if (char === '\\' && at + 1 < pattern.length) source += pattern[++at].replace(/[^\w]/g, '\\$&');
    else if (char === '[') {
      const close = pattern.indexOf(']', at + 2);
      if (close < 0) { source += '\\['; continue; }
      const body = pattern.slice(at + 1, close).replace(/^!/, '^').replace(/\[:(\w+):\]/g, '\\w').replace(/\\/g, '\\\\');
      source += `(?!/)[${body}]`;
      at = close;
    } else source += char.replace(/[^\w]/g, '\\$&');
  }
  return source;
}

function matcherOf(typed: string): (path: string, isDirectory: boolean) => boolean {
  const anchored = typed.startsWith('/');
  const pattern = typed.replace(/^\//, '');
  const withContents = pattern.endsWith('/***');
  const crossesSlashes = pattern.includes('**');
  if (!pattern.includes('/') && !crossesSlashes && !anchored) {
    const whole = new RegExp(`^${globSource(pattern)}$`, 's');
    return (path) => whole.test(path.slice(path.lastIndexOf('/') + 1));
  }
  const whole = new RegExp(`${anchored ? '^' : '(?:^|/)'}${globSource(pattern)}$`, 's');
  return (path, isDirectory) => whole.test(withContents && isDirectory ? `${path}/` : path);
}

export interface FilterFiles {
  read(path: string): string | null;
  absence(path: string): string;
}

export class FilterRules {
  private rules: Rule[] = [];

  constructor(private readonly files: FilterFiles, private readonly deleteExcluded = false) {}

  addAll(filters: readonly FilterArgument[], nullSeparated: boolean): void {
    for (const { kind, text } of filters) {
      if (kind === 'filter') this.addLine(text, LINES);
      else if (kind === 'include' || kind === 'exclude') this.addLegacy(text, kind);
      else {
        const plain = kind === 'include-from' ? 'include' : 'exclude';
        const content = this.files.read(text);
        if (content === null) {
          throw this.unopened(plain, text);
        }
        for (const line of content.split(nullSeparated ? '\0' : /[\r\n]/)) if (line !== '' && !/^[;#]/.test(line)) this.addLegacy(line, plain);
      }
    }
  }

  addCvs(home: string | null, ignored: string): void {
    const user = home === null ? null : this.files.read(`${home}/.cvsignore`);
    for (const word of [...CVS_PATTERNS, ...(user ?? '').split(/\s+/), ...ignored.split(/\s+/)]) if (word !== '') this.push(word, 'exclude', {});
    this.addLine(':C', LINES);
  }

  addProtection(pattern: string): void {
    this.push(pattern, 'exclude', { side: 'receiver' });
  }

  addLegacy(text: string, plain: 'include' | 'exclude'): void {
    if (text === '!') { this.rules = []; return; }
    const prefixed = /^([+-]) (.*)$/s.exec(text);
    this.push(prefixed?.[2] ?? text, prefixed === null ? plain : prefixed[1] === '+' ? 'include' : 'exclude', {});
  }

  private addLine(text: string, options: LineOptions): void {
    if (options.plain !== null) {
      if (text === '!') this.rules = [];
      else this.push(text, options.plain, { side: options.side });
      return;
    }
    const long = /^([a-z-]+)(?=[ _,]|$)/.exec(text)?.[1];
    const kind = long !== undefined && long in LONG_NAMES ? LONG_NAMES[long] : text[0];
    if (!'+-HSPR.:!'.includes(kind)) throw refused(`Unknown filter rule: \`${text}'`);
    let rest = text.slice(long !== undefined && long in LONG_NAMES ? long.length : 1).replace(/^,/, '');
    if (kind === '!') {
      if (rest !== '') throw refused(`'!' rule has trailing characters: ${text}`);
      this.rules = [];
      return;
    }
    const modifiers = /^[^ _]*/.exec(rest)![0];
    rest = rest.slice(modifiers.length).replace(/^[ _]/, '');
    const allowed = kind === '.' || kind === ':' ? '-+Cenpwrs/' : 'HSPR'.includes(kind) ? '/!px' : '/!Cprsx';
    const wrong = [...modifiers].find((letter) => !allowed.includes(letter));
    if (wrong !== undefined) throw refused(`invalid modifier '${wrong}' at position ${text.indexOf(wrong)} in filter rule: ${text}`);
    const cvs = modifiers.includes('C');
    if (rest === '' && !cvs) throw refused(`unexpected end of filter rule: ${text}`);
    const named: FilterSide | null = 'HS'.includes(kind) ? 'sender' : 'PR'.includes(kind) ? 'receiver' : null;
    const side = named ?? (modifiers.includes('s') ? 'sender' : modifiers.includes('r') ? 'receiver' : options.side);
    if (kind === '.' || kind === ':') {
      this.addMerge(kind === ':', rest === '' ? '.cvsignore' : rest, modifiers, {
        plain: cvs || modifiers.includes('-') ? 'exclude' : modifiers.includes('+') ? 'include' : null, words: cvs || modifiers.includes('w'), side,
      });
      return;
    }
    if (cvs && rest === '') { for (const word of CVS_PATTERNS) this.push(word, 'exclude', {}); return; }
    this.push(rest, '+SR'.includes(kind) ? 'include' : 'exclude', { side, negated: modifiers.includes('!'), perishable: modifiers.includes('p') });
  }

  private unopened(kind: 'include' | 'exclude', file: string): RsyncExit {
    return new RsyncExit(RERR.FILEIO, 'exclude.c(1373)', [systemError('client', `failed to open ${kind} file ${file}`, this.files.absence(file))], 'client');
  }

  private addMerge(perDirectory: boolean, file: string, modifiers: string, options: LineOptions): void {
    if (!perDirectory) {
      const content = this.files.read(file);
      if (content === null) throw this.unopened('exclude', file);
      this.readLines(content, options);
      return;
    }
    const name = file.slice(file.lastIndexOf('/') + 1);
    if (modifiers.includes('e')) this.push(name, 'exclude', {});
    this.rules.push({ file: name, inherits: !/[nC]/.test(modifiers), excludesItself: modifiers.includes('e'), options, found: new Map() });
  }

  private readLines(content: string, options: LineOptions, directory = ''): void {
    for (const line of content.split(options.words ? /\s+/ : /[\r\n]/)) {
      if (line === '' || (!options.words && /^[;#]/.test(line))) continue;
      const at = this.rules.length;
      this.addLine(line, options);
      if (directory === '') continue;
      for (let index = at; index < this.rules.length; index++) {
        const rule = this.rules[index];
        if ('matches' in rule && rule.source.startsWith('/')) this.rules[index] = this.patternOf(`/${directory}${rule.source}`, rule.include, rule);
      }
    }
  }

  private push(source: string, plain: 'include' | 'exclude', extra: { side?: FilterSide | null; negated?: boolean; perishable?: boolean }): void {
    const side = extra.side ?? (this.deleteExcluded ? 'sender' : null);
    this.rules.push(this.patternOf(source, plain === 'include', { side, negated: extra.negated ?? false, perishable: extra.perishable ?? false }));
  }

  private patternOf(typed: string, include: boolean, base: { readonly side: FilterSide | null; readonly negated: boolean; readonly perishable: boolean; readonly directoryOnly?: boolean }): Pattern {
    const directoryOnly = typed.length > 1 && typed.endsWith('/');
    const source = directoryOnly ? typed.slice(0, -1) : typed;
    return { include, side: base.side, negated: base.negated, perishable: base.perishable, directoryOnly: directoryOnly || base.directoryOnly === true, matches: matcherOf(source), source };
  }

  verdict(path: string, isDirectory: boolean, side: FilterSide, readIn: (directory: string, file: string) => string | null): 'include' | 'exclude' | null {
    for (const rule of this.rules) {
      if ('file' in rule) {
        const merged = this.mergedVerdict(rule, path, isDirectory, side, readIn);
        if (merged !== null) return merged;
        continue;
      }
      if (rule.side !== null && rule.side !== side) continue;
      const matched = (!rule.directoryOnly || isDirectory) && rule.matches(path, isDirectory);
      if (matched !== rule.negated) return rule.include ? 'include' : 'exclude';
    }
    return null;
  }

  private mergedVerdict(rule: DirectoryMerge, path: string, isDirectory: boolean, side: FilterSide, readIn: (directory: string, file: string) => string | null): 'include' | 'exclude' | null {
    const parts = path.split('/').slice(0, -1);
    for (let depth = parts.length; depth >= 0; depth--) {
      const directory = parts.slice(0, depth).join('/');
      let rules = rule.found.get(directory);
      if (rules === undefined) {
        rules = new FilterRules(this.files, this.deleteExcluded);
        const content = readIn(directory, rule.file);
        if (content !== null) rules.readLines(content, rule.options, directory);
        rule.found.set(directory, rules);
      }
      const verdict = rules.verdict(path, isDirectory, side, readIn);
      if (verdict !== null) return verdict;
      if (!rule.inherits) return null;
    }
    return null;
  }

  get isEmpty(): boolean {
    return this.rules.length === 0;
  }

  serialized(): string[] {
    return this.rules.map((rule) => {
      if ('file' in rule) {
        const { plain, words } = rule.options;
        return `:${plain === 'exclude' ? '-' : plain === 'include' ? '+' : ''}${rule.inherits ? '' : 'n'}${words ? 'w' : ''} ${rule.file}`;
      }
      const side = rule.side === null ? '' : rule.side === 'sender' ? 's' : 'r';
      return `${rule.include ? '+' : '-'}${side}${rule.negated ? '!' : ''}${rule.perishable ? 'p' : ''} ${rule.source}${rule.directoryOnly ? '/' : ''}`;
    });
  }

  receive(lines: readonly string[]): void {
    for (const line of lines) this.addLine(line, LINES);
  }
}
