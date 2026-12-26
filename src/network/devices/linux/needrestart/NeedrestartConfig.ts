export type RestartMode = 'l' | 'i' | 'a';

export interface OverrideRule {
  readonly pattern: RegExp;
  readonly restart: boolean;
}

export interface NeedrestartConfig {
  readonly scalars: Map<string, string>;
  readonly lists: Map<string, RegExp[]>;
  readonly overrides: Map<string, OverrideRule[]>;
}

export class ConfigSyntaxError extends Error {
  constructor(readonly file: string, readonly line: number, readonly near: string) {
    super(`Error parsing ${file}: syntax error at (eval 1) line ${line}, near "${near}"\n`);
  }
}

const DEFAULT_SCALARS: Readonly<Record<string, string>> = {
  verbosity: '1', hook_d: '/etc/needrestart/hook.d', notify_d: '/etc/needrestart/notify.d', restart_d: '/etc/needrestart/restart.d',
  sendnotify: '1', restart: 'i', defno: '0', ui_mode: 'a', systemctl_combine: '0', skip_mapfiles: '-1', interpscan: '1', kernelhints: '1',
  ucodehints: '1', has_pam_systemd: '1', tolerance: '2',
};

export function defaultConfig(): NeedrestartConfig {
  return {
    scalars: new Map(Object.entries(DEFAULT_SCALARS)),
    lists: new Map(['blacklist', 'blacklist_interp', 'blacklist_rc', 'blacklist_mappings'].map((name) => [name, []])),
    overrides: new Map([['override_rc', []], ['override_cont', []]]),
  };
}

const CLOSING: Readonly<Record<string, string>> = { '(': ')', '{': '}', '[': ']', '<': '>' };

class Reader {
  at = 0;

  constructor(private readonly text: string, private readonly file: string) {}

  skip(): void { this.at += /^(?:\s+|#[^\n]*)*/.exec(this.text.slice(this.at))![0].length; }

  take(pattern: RegExp): RegExpExecArray | null {
    this.skip();
    const found = new RegExp(`^(?:${pattern.source})`).exec(this.text.slice(this.at));
    if (found !== null) this.at += found[0].length;
    return found;
  }

  need(pattern: RegExp): RegExpExecArray { return this.take(pattern) ?? this.refuse(); }

  finished(): boolean { this.skip(); return this.at >= this.text.length; }

  refuse(): never {
    this.skip();
    const line = this.text.slice(0, this.at).split('\n').length;
    throw new ConfigSyntaxError(this.file, line, this.text.slice(this.at).split('\n')[0]);
  }

  quoted(open: string): string {
    const close = CLOSING[open] ?? open;
    const start = this.at;
    for (let depth = 1; this.at < this.text.length; this.at++) {
      const ch = this.text[this.at];
      if (ch === '\\') this.at++;
      else if (ch === close && --depth === 0) return this.text.slice(start, this.at++);
      else if (ch === open && close !== open) depth++;
    }
    this.at = start;
    return this.refuse();
  }

  pattern(): RegExp | null {
    if (this.take(/qr(?=[^\w\s])/) === null) return null;
    const open = this.text[this.at++];
    const source = this.quoted(open);
    const flags = /^[a-z]*/.exec(this.text.slice(this.at))![0];
    this.at += flags.length;
    return new RegExp(source, flags.includes('i') ? 'i' : '');
  }

  scalar(): string {
    const number = this.take(/-?\d+/);
    if (number !== null) return number[0];
    const operator = this.take(/q{1,2}(?=[^\w\s])/);
    if (operator !== null) return this.quoted(this.text[this.at++]);
    const quote = this.need(/['"]/)[0];
    return this.quoted(quote);
  }

  matcher(): RegExp {
    return this.pattern() ?? new RegExp(this.scalar());
  }
}

const SNIPPETS_CONDITION = /if\s*\(\s*-d\s+q\((\/[^)]*)\)\s*\)\s*(?=\{)/;

function readStatement(reader: Reader, config: NeedrestartConfig, include: (directory: string) => void): void {
  const snippets = reader.take(SNIPPETS_CONDITION);
  if (snippets !== null) {
    reader.need(/\{/);
    reader.quoted('{');
    include(snippets[1]);
    return;
  }
  if (reader.take(/push\s*\(?\s*@\{\s*\$nrconf\{/) !== null) {
    const list = config.lists.get(reader.need(/\w+/)[0]) ?? reader.refuse();
    reader.need(/\}\s*\}/);
    while (reader.take(/,/) !== null && reader.take(/(?=\)|;)/) === null) list.push(reader.matcher());
    reader.take(/\)/);
    reader.need(/;/);
    return;
  }
  reader.need(/\$nrconf\{/);
  const name = reader.need(/(['"]?)([\w-]+)\1/)[2];
  reader.need(/\}/);
  const overrides = config.overrides.get(name);
  if (reader.take(/->\s*\{/) !== null) {
    const pattern = reader.pattern();
    const key = pattern ?? reader.need(/['"]?([\w-]+)['"]?/)[1];
    reader.need(/\}\s*=/);
    const value = reader.scalar();
    reader.need(/;/);
    if (overrides !== undefined && pattern !== null) overrides.push({ pattern, restart: value !== '0' });
    else config.scalars.set(`${name}.${String(key)}`, value);
    return;
  }
  reader.need(/=(?!=)/);
  if (reader.take(/\[/) !== null) {
    const list = config.lists.get(name) ?? reader.refuse();
    list.length = 0;
    while (reader.take(/\]/) === null) {
      list.push(reader.matcher());
      if (reader.take(/,/) === null && reader.take(/(?=\])/) === null) reader.refuse();
    }
  } else if (reader.take(/\{/) !== null) {
    if (overrides === undefined) reader.refuse();
    overrides.length = 0;
    while (reader.take(/\}/) === null) {
      const pattern = reader.matcher();
      reader.need(/=>/);
      overrides.push({ pattern, restart: reader.scalar() !== '0' });
      if (reader.take(/,/) === null && reader.take(/(?=\})/) === null) reader.refuse();
    }
  } else config.scalars.set(name, reader.pattern()?.source ?? reader.scalar());
  reader.need(/;/);
}

export interface ConfigFiles {
  read(path: string): string | null;
  snippets(directory: string): readonly string[];
}

export function readConfig(files: ConfigFiles, file: string, config: NeedrestartConfig, evaluating: (path: string) => void): void {
  const reader = new Reader(files.read(file) ?? '', file);
  while (!reader.finished()) {
    readStatement(reader, config, (directory) => {
      for (const path of files.snippets(directory)) {
        evaluating(path);
        readConfig(files, path, config, evaluating);
      }
    });
  }
}
