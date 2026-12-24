import { rmanLexemes } from '../grammar/RmanLexer';
import { sectionSizeBytes } from './BackupCommand';

export type SkippedFiles = 'READONLY' | 'OFFLINE' | 'INACCESSIBLE';

export interface NamedDatafile {
  readonly name: string;
  readonly blocks: readonly number[];
}

export type ValidationTarget =
  | { readonly kind: 'DATABASE' | 'CONTROLFILE' | 'SPFILE' | 'CORRUPTION_LIST' | 'RECOVERY_AREA' | 'RECOVERY_FILES' }
  | { readonly kind: 'TABLESPACE'; readonly names: readonly string[] }
  | { readonly kind: 'DATAFILE'; readonly files: readonly NamedDatafile[] }
  | { readonly kind: 'BACKUPSET'; readonly keys: readonly number[] }
  | { readonly kind: 'ARCHIVELOG'; readonly range: string }
  | { readonly kind: 'COPY_OF_DATABASE' }
  | { readonly kind: 'COPY_OF_TABLESPACE'; readonly names: readonly string[] }
  | { readonly kind: 'COPY_OF_DATAFILE'; readonly files: readonly NamedDatafile[] }
  | { readonly kind: 'DATAFILECOPY' | 'CONTROLFILECOPY'; readonly paths?: readonly string[]; readonly tag?: string; readonly like?: string };

export interface ValidateStatement {
  readonly target: ValidationTarget;
  readonly checkLogical: boolean;
  readonly skip: ReadonlySet<SkippedFiles>;
  readonly sectionSize?: number;
  readonly namesDevice: boolean;
  readonly plusArchivelog: boolean;
  readonly noExclude: boolean;
}

interface Word {
  readonly word: string;
  readonly text: string;
}

const SKIPPED: Readonly<Record<string, SkippedFiles>> = { readonly: 'READONLY', offline: 'OFFLINE', inaccessible: 'INACCESSIBLE' };
const ENDS_THE_RANGE: ReadonlySet<string> = new Set(['skip', 'check', 'plus', 'device', 'include', 'section', 'noexclude']);

function wordsOfStatement(statement: string): Word[] | null {
  const words: Word[] = [];
  for (const lexeme of rmanLexemes(statement)) {
    if (!('name' in lexeme)) return null;
    const quoted = /^['"]/.test(lexeme.text);
    for (const text of quoted ? [lexeme.text] : lexeme.text.split(/\s+/)) words.push({ word: quoted ? '' : text.toLowerCase(), text });
  }
  return words;
}

function unquoted(text: string): string {
  return text.replace(/^(['"])(.*)\1$/, '$2');
}

class StatementReader {
  private at = 0;

  constructor(private readonly words: readonly Word[]) {}

  get ended(): boolean { return this.at >= this.words.length; }

  peek(offset = 0): string { return this.words[this.at + offset]?.word ?? ''; }

  take(...expected: readonly string[]): boolean {
    if (!expected.every((word, offset) => this.peek(offset) === word)) return false;
    this.at += expected.length;
    return true;
  }

  value(): string | null {
    const word = this.words[this.at];
    if (word === undefined || word.text === ',') return null;
    this.at++;
    return unquoted(word.text);
  }

  integer(): number | null {
    return /^\d+$/.test(this.peek()) ? Number(this.value()) : null;
  }

  list<T>(read: () => T | null): T[] | null {
    const found: T[] = [];
    do {
      const next = read();
      if (next === null) return null;
      found.push(next);
    } while (this.take(','));
    return found;
  }

  textUntil(stops: ReadonlySet<string>): string {
    const from = this.at;
    while (!this.ended && !stops.has(this.peek())) this.at++;
    return this.words.slice(from, this.at).filter(({ text }) => text !== '=').map(({ text }) => text).join(' ');
  }
}

function blockNumbers(reader: StatementReader): number[] | null {
  const ranges = reader.list(() => {
    const first = reader.integer();
    if (first === null) return null;
    const last = reader.take('to') ? reader.integer() : first;
    return last === null ? null : Array.from({ length: Math.max(0, last - first + 1) }, (_, offset) => first + offset);
  });
  return ranges?.flat() ?? null;
}

function datafiles(reader: StatementReader): NamedDatafile[] | null {
  const files: NamedDatafile[] = [];
  do {
    const names = reader.list(() => reader.value());
    if (names === null) return null;
    const blocks = reader.take('block') ? blockNumbers(reader) : [];
    if (blocks === null) return null;
    files.push(...names.map((name, at) => ({ name, blocks: at === names.length - 1 ? blocks : [] })));
  } while (files[files.length - 1].blocks.length > 0 && reader.take('datafile'));
  return files;
}

function copies(reader: StatementReader, kind: 'DATAFILECOPY' | 'CONTROLFILECOPY'): ValidationTarget | null {
  if (reader.take('all')) return { kind };
  if (reader.take('like')) {
    const like = reader.value();
    return like === null ? null : { kind, like };
  }
  if (reader.take('from', 'tag')) {
    reader.take('=');
    const tag = reader.value();
    return tag === null ? null : { kind, tag };
  }
  const paths = reader.list(() => reader.value());
  return paths === null ? null : { kind, paths };
}

function copyOf(reader: StatementReader): ValidationTarget | null {
  if (reader.take('database')) return { kind: 'COPY_OF_DATABASE' };
  if (reader.take('tablespace')) {
    const names = reader.list(() => reader.value());
    return names === null ? null : { kind: 'COPY_OF_TABLESPACE', names };
  }
  if (!reader.take('datafile')) return null;
  const files = datafiles(reader);
  return files === null ? null : { kind: 'COPY_OF_DATAFILE', files };
}

function target(reader: StatementReader): ValidationTarget | null {
  if (reader.take('database')) return { kind: 'DATABASE' };
  if (reader.take('current', 'controlfile')) return { kind: 'CONTROLFILE' };
  if (reader.take('spfile')) return { kind: 'SPFILE' };
  if (reader.take('corruption', 'list')) return { kind: 'CORRUPTION_LIST' };
  if (reader.take('recovery', 'area') || reader.take('db_recovery_file_dest')) return { kind: 'RECOVERY_AREA' };
  if (reader.take('recovery', 'files')) return { kind: 'RECOVERY_FILES' };
  if (reader.take('copy', 'of')) return copyOf(reader);
  if (reader.take('datafilecopy')) return copies(reader, 'DATAFILECOPY');
  if (reader.take('controlfilecopy')) return copies(reader, 'CONTROLFILECOPY');
  if (reader.take('archivelog')) return { kind: 'ARCHIVELOG', range: reader.textUntil(ENDS_THE_RANGE) };
  if (reader.take('tablespace')) {
    const names = reader.list(() => reader.value());
    return names === null ? null : { kind: 'TABLESPACE', names };
  }
  if (reader.take('datafile')) {
    const files = datafiles(reader);
    return files === null ? null : { kind: 'DATAFILE', files };
  }
  if (!reader.take('backupset')) return null;
  const keys = reader.list(() => reader.integer());
  return keys === null ? null : { kind: 'BACKUPSET', keys };
}

function sectionSize(reader: StatementReader): number | null {
  const count = reader.integer();
  if (count === null) return null;
  const unit = ['k', 'm', 'g'].find(letter => reader.take(letter)) ?? '';
  return sectionSizeBytes(`SECTION SIZE ${count}${unit}`) ?? null;
}

export function parseValidateStatement(statement: string): ValidateStatement | null {
  const words = wordsOfStatement(statement);
  if (words === null) return null;
  const reader = new StatementReader(words);
  if (!reader.take('validate')) return null;
  const skip = new Set<SkippedFiles>();
  const read: { target?: ValidationTarget; checkLogical: boolean; sectionSize?: number; namesDevice: boolean; plusArchivelog: boolean; noExclude: boolean } = {
    checkLogical: false, namesDevice: false, plusArchivelog: false, noExclude: false,
  };
  while (!reader.ended) {
    if (reader.take('check', 'logical')) read.checkLogical = true;
    else if (reader.peek() === 'skip' && SKIPPED[reader.peek(1)] !== undefined) {
      reader.take('skip');
      skip.add(SKIPPED[(reader.value() ?? '').toLowerCase()]);
    } else if (reader.take('device', 'type')) {
      reader.take('=');
      if (reader.value() === null) return null;
      read.namesDevice = true;
    } else if (reader.take('section', 'size')) {
      const size = sectionSize(reader);
      if (size === null) return null;
      read.sectionSize = size;
    } else if (reader.take('plus', 'archivelog')) read.plusArchivelog = true;
    else if (reader.take('noexclude')) read.noExclude = true;
    else if (reader.take('include', 'current', 'controlfile')) continue;
    else {
      const found = read.target === undefined ? target(reader) : null;
      if (found === null) return null;
      read.target = found;
    }
  }
  return read.target === undefined ? null : { ...read, target: read.target, skip };
}
