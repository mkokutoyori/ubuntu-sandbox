import type { QueuedError } from './OpenSslErrorQueue';
import { withErrors } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';
import { loaded, readInputText, refused, type Loaded } from './OpenSslIo';

type Entry = readonly [string, string];

export interface ConfigFile {
  readonly sections: ReadonlyMap<string, readonly Entry[]>;
}

export interface ConfigSurroundings {
  environmentVariable?(name: string): string | null;
  include?(path: string): string | null;
}

const DEFAULT_SECTION = 'default';
const ENVIRONMENT_SECTION = 'ENV';
const NAME_CHARACTERS = /^(?:[A-Za-z0-9_!.%&*+,/;?@^~|-]|\\.)*/;
const ESCAPES: Readonly<Record<string, string>> = { r: '\r', n: '\n', b: '\b', t: '\t' };

class ConfigSyntaxError extends Error {
  constructor(readonly code: number, readonly routine: string, reason: string, readonly sourceLine: number, readonly detail = '') { super(reason); }
}

function withoutComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const character = line[i];
    if (character === '\\') i++;
    else if (quote !== null) { if (character === quote) quote = null; }
    else if (character === '"' || character === "'" || character === '`') quote = character;
    else if (character === '#') return line.slice(0, i);
  }
  return line;
}

class ConfigParser {
  readonly sections = new Map<string, Entry[]>([[DEFAULT_SECTION, []]]);
  private current = DEFAULT_SECTION;
  private dollarInNames = false;
  private includeDirectory: string | null = null;
  line = 0;

  constructor(private readonly surroundings: ConfigSurroundings) {}

  parse(text: string): void {
    let pending = '';
    const lines = text.replace(/^\uFEFF/, '').split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    for (const raw of lines) {
      this.line++;
      const line = pending + raw.replace(/\r+$/, '');
      if (/(^|[^\\])\\$/.test(line)) { pending = line.slice(0, -1); continue; }
      pending = '';
      this.accept(withoutComment(line).trim());
    }
  }

  private accept(line: string): void {
    if (line === '') return;
    if (line.startsWith('[')) { this.enterSection(line.slice(1)); return; }
    const directive = /^\.(pragma|include)(?:\s*=\s*|\s+)(.*)$/.exec(line);
    if (directive !== null) {
      if (directive[1] === 'pragma') this.pragma(directive[2].trim());
      else this.include(this.expanded(this.current, directive[2].trim()));
      return;
    }
    let name = NAME_CHARACTERS.exec(line)![0];
    let rest = line.slice(name.length);
    let section = this.current;
    if (rest.startsWith('::')) {
      section = name;
      name = NAME_CHARACTERS.exec(rest.slice(2))![0];
      rest = rest.slice(2 + name.length);
    }
    rest = rest.trimStart();
    if (!rest.startsWith('=')) throw new ConfigSyntaxError(101, 'def_load_bio', 'missing equal sign', 513, `HERE-->${rest}`);
    this.store(section, name, this.expanded(section, rest.slice(1).trim()));
  }

  private enterSection(text: string): void {
    const close = /^\s*((?:[A-Za-z0-9_!.%&*+,/;?@^~|-]|\\.|\s)*?)\s*\]/.exec(text);
    if (close === null) throw new ConfigSyntaxError(100, 'def_load_bio', 'missing close square bracket', 366);
    this.current = this.expanded(null, close[1]);
    if (!this.sections.has(this.current)) this.sections.set(this.current, []);
  }

  private store(section: string, name: string, value: string): void {
    const kept = (this.sections.get(section) ?? []).filter(([known]) => known !== name);
    this.sections.set(section, [...kept, [name, value]]);
  }

  private pragma(text: string): void {
    const match = /^([^:]+):\s*(.+)$/.exec(text);
    if (match === null) throw new ConfigSyntaxError(122, 'def_load_bio', 'invalid pragma', 405);
    const name = match[1].trim();
    if (name === 'dollarid') this.dollarInNames = /^(on|true)$/.test(match[2]);
    else if (name === 'includedir') this.includeDirectory = match[2];
  }

  private include(written: string): void {
    const directory = this.surroundings.environmentVariable?.('OPENSSL_CONF_INCLUDE') ?? this.includeDirectory;
    const path = directory === null || written.startsWith('/') ? written : `${directory.replace(/\/$/, '')}/${written}`;
    const text = this.surroundings.include?.(path) ?? null;
    if (text === null) return;
    const outer = this.line;
    this.parse(text);
    this.line = outer;
  }

  private lookup(section: string | null, name: string): string | undefined {
    const inside = (key: string): string | undefined => this.sections.get(key)?.find(([known]) => known === name)?.[1];
    if (section === null) return inside(DEFAULT_SECTION);
    const own = inside(section);
    if (own !== undefined) return own;
    const fromEnvironment = section === ENVIRONMENT_SECTION ? this.surroundings.environmentVariable?.(name) ?? undefined : undefined;
    return fromEnvironment ?? inside(DEFAULT_SECTION);
  }

  private expanded(section: string | null, text: string): string {
    let value = '';
    let at = 0;
    while (at < text.length) {
      const character = text[at];
      if (character === '"' || character === "'" || character === '`') {
        at++;
        while (at < text.length && text[at] !== character) {
          if (text[at] === '\\') at++;
          value += text[at++] ?? '';
        }
        at++;
      } else if (character === '\\') {
        const escaped = text[at + 1];
        if (escaped !== undefined) value += ESCAPES[escaped] ?? escaped;
        at += 2;
      } else if (character === '$' && (!this.dollarInNames || /^[{(]/.test(text.slice(at + 1)))) {
        const { variable, next } = this.variable(section, text, at + 1);
        value += variable;
        at = next;
      } else {
        value += character;
        at++;
      }
    }
    return value;
  }

  private variable(section: string | null, text: string, start: number): { readonly variable: string; readonly next: number } {
    const opening = text[start];
    const closing = opening === '{' ? '}' : opening === '(' ? ')' : null;
    const from = closing === null ? start : start + 1;
    const match = /^(\w*)(?:::(\w*))?/.exec(text.slice(from))!;
    let next = from + match[0].length;
    if (closing !== null) {
      if (text[next] !== closing) throw new ConfigSyntaxError(102, 'str_copy', 'no close brace', 731);
      next++;
    }
    const variable = match[2] === undefined ? this.lookup(section, match[1]) : this.lookup(match[1], match[2]);
    if (variable === undefined) throw new ConfigSyntaxError(104, 'str_copy', 'variable has no value', 751);
    return { variable, next };
  }
}

export function parseOpensslConfig(text: string, surroundings: ConfigSurroundings = {}): ConfigFile {
  const parser = new ConfigParser(surroundings);
  try { parser.parse(text); } catch (error) {
    if (!(error instanceof ConfigSyntaxError)) throw error;
  }
  return { sections: parser.sections };
}

export function readConfiguration(host: OpenSslHost, prog: string, path: string): Loaded<ConfigFile> {
  const text = readInputText(host, path);
  if (text.ok === false) return text;
  const parser = new ConfigParser({
    environmentVariable: (name) => host.environmentVariable?.(name) ?? null,
    include: (included) => host.readFile(included),
  });
  try {
    parser.parse(text.value);
    return loaded({ sections: parser.sections });
  } catch (error) {
    if (!(error instanceof ConfigSyntaxError)) throw error;
    const queued: QueuedError = {
      code: 0x07000000 + error.code, library: 'configuration file routines', routine: error.routine, reason: error.message,
      file: '../crypto/conf/conf_def.c', line: error.sourceLine, data: `${error.detail}line ${parser.line}`,
    };
    return refused(withErrors(host, `${prog}: Error on line ${parser.line} of config file "${path}"`, [queued]));
  }
}

export const missingConfigValue = (section: string, name: string): QueuedError => ({
  code: 0x0700006c, library: 'configuration file routines', routine: 'NCONF_get_string', reason: 'no value', file: '../crypto/conf/conf_lib.c', line: 315,
  data: `group=${section} name=${name}`,
});

export function configString(config: ConfigFile, section: string, name: string): string | undefined {
  const inSection = (key: string): string | undefined => config.sections.get(key)?.find(([entry]) => entry === name)?.[1];
  return inSection(section) ?? inSection(DEFAULT_SECTION);
}
