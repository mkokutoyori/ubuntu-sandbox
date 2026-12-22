import { globToRegexSource } from '@/network/devices/linux/fs/Glob';
import { legalNumber } from '@/bash/runtime/ExitStatus';
import { ExpansionMemory, expandHistory, type HistoryExpansionOptions, type HistoryExpansionOutcome } from './HistoryExpansion';

export interface HistoryEntry {
  readonly line: string;
  readonly stamp: string;
}

export interface HistoryFiles {
  exists(path: string): boolean;
  read(path: string): string | null;
  write(path: string, content: string, append: boolean): string | null;
}

export interface HistoryHost {
  readonly files: HistoryFiles;
  variable(name: string): string | undefined;
  nowMs(): number;
  readonly remembers: boolean;
  readonly appendsAtExit: boolean;
}

const DEFAULT_SIZE = '500';
const TIMESTAMP = /^#\d/;

function numberIn(text: string | undefined): number | null {
  const value = text === undefined || text === '' ? null : legalNumber(text);
  return value === null ? null : Number(value);
}

function matches(pattern: string, line: string): boolean {
  return new RegExp(`^(?:${globToRegexSource(pattern, true)})$`, 's').test(line);
}

export class CommandHistory {
  private list: HistoryEntry[] = [];
  private firstNumber = 1;
  private linesOfThisShell = 0;
  private linesInFile = 0;
  private limit: number | null = null;
  private appliedSize: string | undefined = undefined;
  private appliedFileSize: string | undefined = undefined;
  private lineAdded = false;
  private linePushed = false;
  private readonly expansion = new ExpansionMemory();

  get entries(): readonly HistoryEntry[] { return this.list; }
  get base(): number { return this.firstNumber; }
  get length(): number { return this.list.length; }
  get lastLineAdded(): boolean { return this.lineAdded; }

  lines(): string[] {
    return this.list.map((entry) => entry.line);
  }

  expand(line: string, options: HistoryExpansionOptions = {}): HistoryExpansionOutcome {
    return expandHistory(line, { base: this.firstNumber, lines: this.lines() }, this.expansion, options);
  }

  applySizes(host: HistoryHost): void {
    const size = host.variable('HISTSIZE');
    if (size !== this.appliedSize) {
      this.appliedSize = size;
      const limit = numberIn(size);
      if (size === undefined || size === '' || (limit !== null && limit < 0)) this.limit = null;
      else if (limit !== null) this.stifle(limit);
    }
    const fileSize = host.variable('HISTFILESIZE');
    if (fileSize === this.appliedFileSize) return;
    this.appliedFileSize = fileSize;
    this.truncateFile(host);
  }

  remember(line: string, host: HistoryHost): boolean {
    this.lineAdded = false;
    if (!host.remembers || line === '') return false;
    this.applySizes(host);
    return this.addUnlessIgnored(line, host);
  }

  push(line: string, host: HistoryHost): void {
    if (host.remembers && !this.linePushed && this.lineAdded && !this.deleteLast()) return;
    this.addUnlessIgnored(line, host);
    this.linePushed = true;
  }

  replaceLast(line: string, host: HistoryHost): void {
    const last = this.list.at(-1);
    if (last === undefined || line === '' || !host.remembers) return;
    this.list[this.list.length - 1] = { line: line.replace(/\n$/, ''), stamp: last.stamp };
  }

  forgetOwnLine(): boolean {
    return this.linePushed || !this.lineAdded || this.deleteLast();
  }

  clear(): void {
    this.list = [];
    this.linesOfThisShell = 0;
  }

  delete(first: number, last = first): boolean {
    if (last < first || first < 0 || last >= this.list.length) return false;
    const removed = this.list.splice(first, last - first + 1);
    this.linesOfThisShell -= removed.length;
    return true;
  }

  private deleteLast(): boolean {
    return this.delete(this.list.length - 1);
  }

  private addUnlessIgnored(line: string, host: HistoryHost): boolean {
    const control = new Set((host.variable('HISTCONTROL') ?? '').split(':'));
    const both = control.has('ignoreboth');
    const last = this.list.at(-1)?.line;
    if ((both || control.has('ignorespace')) && line.startsWith(' ')) return false;
    if ((both || control.has('ignoredups')) && last === line) return false;
    const patterns = (host.variable('HISTIGNORE') ?? '').split(/(?<!\\):/).filter((pattern) => pattern !== '');
    if (patterns.some((pattern) => matches(pattern.replace(/\\&|&/g, (found) => (found === '&' ? last ?? '&' : '&')), line))) return false;
    if (control.has('erasedups')) {
      const kept = this.list.filter((entry) => entry.line !== line);
      this.list = kept;
    }
    if (this.limit === 0) return true;
    this.add(line, `#${Math.floor(host.nowMs() / 1000)}`);
    this.lineAdded = true;
    this.linePushed = false;
    this.linesOfThisShell++;
    return true;
  }

  private add(line: string, stamp: string): void {
    if (this.limit === 0) return;
    if (this.limit !== null && this.list.length >= this.limit) {
      this.list.shift();
      this.firstNumber++;
    }
    this.list.push({ line, stamp });
  }

  private stifle(limit: number): void {
    const dropped = this.list.length - limit;
    if (dropped > 0) {
      this.list = this.list.slice(dropped);
      this.firstNumber = dropped;
    }
    this.limit = limit;
    this.linesOfThisShell = Math.min(this.linesOfThisShell, this.list.length);
  }

  load(host: HistoryHost, setDefault: (name: string, value: string) => void): void {
    if (host.variable('HISTSIZE') === undefined) setDefault('HISTSIZE', DEFAULT_SIZE);
    if (host.variable('HISTFILESIZE') === undefined) setDefault('HISTFILESIZE', host.variable('HISTSIZE') ?? DEFAULT_SIZE);
    this.applySizes(host);
    const file = host.variable('HISTFILE');
    if (file !== undefined && file !== '' && host.files.exists(file)) this.readFile(file, host);
  }

  readFile(path: string, host: HistoryHost, onlyNew = false): boolean {
    const content = host.files.read(path);
    if (content === null) return false;
    const before = { lines: this.linesInFile, base: this.firstNumber };
    const lines = content.split('\n').slice(0, -1).map((line) => line.replace(/\r$/, ''));
    const stamped = TIMESTAMP.test(content);
    const multiline = stamped && host.variable('HISTTIMEFORMAT') !== undefined;
    const now = `#${Math.floor(host.nowMs() / 1000)}`;
    const skipped = onlyNew ? this.linesInFile : 0;
    let stamp: string | null = null;
    let number = 0;
    for (const line of lines) {
      if (TIMESTAMP.test(line)) { stamp = line; continue; }
      const continues = stamp === null && multiline && this.list.length > 0;
      number++;
      if (number > skipped && line !== '') {
        const last = this.list.at(-1);
        if (continues && last !== undefined) this.list[this.list.length - 1] = { ...last, line: `${last.line}\n${line}` };
        else this.add(line, stamp ?? now);
      }
      stamp = null;
    }
    this.linesInFile = number;
    if (onlyNew && !host.appendsAtExit) this.linesOfThisShell += number - before.lines + this.firstNumber - before.base;
    return true;
  }

  appendTo(path: string, host: HistoryHost): string | null {
    if (this.linesOfThisShell <= 0) {
      this.linesOfThisShell = 0;
      return null;
    }
    this.linesOfThisShell = Math.min(this.linesOfThisShell, this.list.length);
    const created = !host.files.exists(path);
    const refusal = host.files.write(path, this.text(this.linesOfThisShell, host), true);
    if (refusal !== null) return created ? `${path}: cannot create: ${refusal}` : '';
    this.linesInFile += this.linesOfThisShell;
    this.linesOfThisShell = 0;
    return null;
  }

  writeTo(path: string, host: HistoryHost): boolean {
    return host.files.write(path, this.text(this.list.length, host), false) === null;
  }

  save(host: HistoryHost): void {
    if (!host.remembers || this.linesOfThisShell <= 0) return;
    this.applySizes(host);
    const file = host.variable('HISTFILE');
    if (file === undefined || file === '') return;
    if (this.linesOfThisShell <= this.list.length || host.appendsAtExit) {
      host.files.write(file, this.text(Math.min(this.linesOfThisShell, this.list.length), host), true);
      this.linesInFile += this.linesOfThisShell;
    } else {
      this.writeTo(file, host);
      this.linesInFile = this.list.length;
    }
    this.linesOfThisShell = 0;
    this.truncateFile(host);
  }

  private text(count: number, host: HistoryHost): string {
    const stamped = host.variable('HISTTIMEFORMAT') !== undefined;
    return this.list.slice(this.list.length - count).map(({ line, stamp }) => `${stamped ? `${stamp}\n` : ''}${line}\n`).join('');
  }

  private truncateFile(host: HistoryHost): void {
    const limit = numberIn(host.variable('HISTFILESIZE'));
    const file = host.variable('HISTFILE');
    if (limit === null || limit < 0 || file === undefined || file === '' || !host.files.exists(file)) return;
    const lines = (host.files.read(file) ?? '').split('\n').slice(0, -1);
    let start = lines.length;
    for (let kept = 0; start > 0 && kept < limit;) if (!TIMESTAMP.test(lines[--start])) kept++;
    while (start > 0 && start < lines.length && TIMESTAMP.test(lines[start - 1])) start--;
    this.linesInFile = Math.min(this.linesInFile, limit);
    if (start > 0) host.files.write(file, lines.slice(start).map((line) => `${line}\n`).join(''), false);
  }
}
