import { internalGetopt } from '@/bash/runtime/InternalGetopt';
import { helpOptionAnswer, usageFailure } from '@/bash/runtime/HelpBuiltin';
import { legalNumber } from '@/bash/runtime/ExitStatus';
import type { CommandHistory, HistoryEntry, HistoryHost } from './CommandHistory';

export interface HistoryBuiltinHost extends HistoryHost {
  readonly history: CommandHistory;
  formatTime(pattern: string, epochMs: number): string;
  temporaryFile(template: string, content: string): string | null;
  readonly editor: string;
}

export interface HistoryBuiltinResult {
  readonly output: string;
  readonly stderr?: string;
  readonly exitCode: number;
  readonly rerun?: string;
}

const LISTED_BY_DEFAULT = 16;
const SUCCESS: HistoryBuiltinResult = { output: '', exitCode: 0 };

function refused(command: 'history' | 'fc', message: string, exitCode = 1): HistoryBuiltinResult {
  return { output: '', stderr: `bash: ${command}: ${message}\n`, exitCode };
}

function outOfRange(value: string): HistoryBuiltinResult {
  return refused('history', `${value}: history position out of range`);
}

function stampOf(entry: HistoryEntry, format: string | undefined, host: HistoryBuiltinHost): string {
  return format === undefined || format === '' ? '' : host.formatTime(format, Number(entry.stamp.slice(1)) * 1000);
}

function display(operands: readonly string[], host: HistoryBuiltinHost): HistoryBuiltinResult {
  const { history } = host;
  let start = 0;
  if (operands.length > 0) {
    const limit = legalNumber(operands[0]);
    if (limit === null) return refused('history', `${operands[0]}: numeric argument required`);
    if (operands.length > 1) return refused('history', 'too many arguments');
    const count = Math.abs(Number(limit));
    start = count < history.length ? history.length - count : 0;
  }
  const format = host.variable('HISTTIMEFORMAT');
  const output = history.entries.slice(start)
    .map((entry, index) => `${String(start + index + history.base).padStart(5)}  ${stampOf(entry, format, host)}${entry.line}\n`).join('');
  return { output, exitCode: 0 };
}

function positionOf(text: string, history: CommandHistory, single: boolean): number | null {
  const value = legalNumber(text);
  if (value === null) return null;
  const number = Number(value);
  const index = text.startsWith('-') && number < 0 ? history.length + number
    : number > 0 || single ? number - history.base : number;
  return index < 0 || index >= history.length ? null : index;
}

function deleted(argument: string, history: CommandHistory): HistoryBuiltinResult {
  const dash = argument.indexOf('-', argument.startsWith('-') ? 1 : 0);
  if (dash < 0) {
    const at = positionOf(argument, history, true);
    return at === null ? outOfRange(argument) : { ...SUCCESS, exitCode: history.delete(at) ? 0 : 1 };
  }
  const [from, to] = [argument.slice(0, dash), argument.slice(dash + 1)];
  if (legalNumber(from) === null || legalNumber(to) === null) return outOfRange(argument);
  const first = positionOf(from, history, false);
  if (first === null) return outOfRange(from);
  const last = positionOf(to, history, false);
  if (last === null) return outOfRange(to);
  return { ...SUCCESS, exitCode: history.delete(first, last) ? 0 : 1 };
}

function printExpansions(operands: readonly string[], host: HistoryBuiltinHost): HistoryBuiltinResult {
  if (!host.history.forgetOwnLine()) return { ...SUCCESS, exitCode: 1 };
  let output = '';
  let stderr = '';
  for (const operand of operands) {
    const outcome = host.history.expand(operand);
    if (outcome.kind === 'error') stderr += `bash: history: ${operand}: history expansion failed\n`;
    else output += `${outcome.line}\n`;
  }
  return { output, stderr, exitCode: stderr === '' ? 0 : 1 };
}

export function runHistory(words: readonly string[], host: HistoryBuiltinHost): HistoryBuiltinResult {
  const { history } = host;
  history.applySizes(host);
  const parsed = internalGetopt(words, 'acd:npsrw');
  if (parsed.kind === 'help') return helpOptionAnswer('history');
  if (parsed.kind === 'error') return usageFailure('history', parsed.message);
  const letters = new Set(parsed.options.map((option) => option.letter));
  const { operands } = parsed;
  const files = ['a', 'n', 'r', 'w'].filter((letter) => letters.has(letter));
  if (files.length > 1) return refused('history', 'cannot use more than one of -anrw');
  if (letters.has('c')) {
    history.clear();
    if (operands.length === 0) return SUCCESS;
  }
  if (letters.has('s')) {
    if (operands.length > 0) history.push(operands.join(' '), host);
    return SUCCESS;
  }
  if (letters.has('p')) return operands.length > 0 ? printExpansions(operands, host) : SUCCESS;
  if (letters.has('d')) return deleted(parsed.options.filter((option) => option.letter === 'd').at(-1)!.argument ?? '', history);
  if (files.length === 0) return letters.has('c') ? SUCCESS : display(operands, host);
  const path = operands[0] ?? host.variable('HISTFILE');
  if (path === undefined || path === '') return SUCCESS;
  if (files[0] === 'a') {
    const refusal = history.appendTo(path, host);
    return refusal === null ? SUCCESS : refusal === '' ? { ...SUCCESS, exitCode: 1 } : refused('history', refusal);
  }
  const done = files[0] === 'w' ? history.writeTo(path, host) : history.readFile(path, host, files[0] === 'n');
  return { ...SUCCESS, exitCode: done ? 0 : 1 };
}

type Located = number | 'invalid' | 'missing';

class FixCommand {
  constructor(private readonly host: HistoryBuiltinHost) {}

  private get lines(): string[] { return this.host.history.lines(); }

  get latest(): number {
    return Math.max(0, this.lines.length - (this.host.remembers ? 1 : 0) - (this.host.history.lastLineAdded ? 1 : 0));
  }

  locate(specification: string | undefined, listing: boolean, first: boolean): Located {
    const { lines } = this;
    const latest = this.latest;
    if (specification === undefined) return latest;
    const digits = /^(-?)(\d+)/.exec(specification);
    if (digits !== null) {
      const count = Number(digits[2]);
      if (digits[1] === '-' && count > 0) return Math.max(0, latest + 1 - count);
      if (count === 0) return digits[1] === '' ? latest : listing ? lines.length - 1 : 'invalid';
      const index = count - this.host.history.base;
      return index < 0 || index >= latest ? (first && index < 0) || (first && index >= latest) ? 0 : latest : index;
    }
    for (let index = latest; index >= 0; index--) if (lines[index]?.startsWith(specification)) return index;
    return 'missing';
  }
}

function edited(lines: string[], reversed: boolean, editor: string | null, host: HistoryBuiltinHost): HistoryBuiltinResult {
  host.history.forgetOwnLine();
  const file = host.temporaryFile('bash-fc.XXXXXX', (reversed ? lines.reverse() : lines).map((line) => `${line}\n`).join(''));
  if (file === null) return refused('fc', 'cannot open temp file');
  const program = editor ?? host.variable('FCEDIT') ?? host.variable('EDITOR') ?? host.editor;
  return { ...SUCCESS, rerun: `${program} ${file} && eval 'set -v; . ${file}; set +v'; rm -f ${file}` };
}

export function runFixCommand(words: readonly string[], host: HistoryBuiltinHost): HistoryBuiltinResult {
  const numeric = words.findIndex((word) => /^-?\d+$/.test(word));
  const optionWords = numeric < 0 ? words : words.slice(0, numeric);
  const parsed = internalGetopt(optionWords, ':e:lnrs');
  if (parsed.kind === 'help') return helpOptionAnswer('fc');
  if (parsed.kind === 'error') return usageFailure('fc', parsed.message);
  const letters = new Set(parsed.options.map((option) => option.letter));
  const editor = parsed.options.filter((option) => option.letter === 'e').at(-1)?.argument ?? null;
  const operands = numeric < 0 ? parsed.operands : [...parsed.operands, ...words.slice(numeric)];
  const { history } = host;
  const fix = new FixCommand(host);
  if (letters.has('s') || editor === '-') {
    const rest = [...operands];
    const replacements: Array<readonly [string, string]> = [];
    while (rest[0]?.includes('=')) {
      const word = rest.shift()!;
      replacements.push([word.slice(0, word.indexOf('=')), word.slice(word.indexOf('=') + 1)]);
    }
    const at = fix.locate(rest[0], false, false);
    const found = typeof at === 'number' ? history.entries[at]?.line : undefined;
    if (found === undefined) return refused('fc', 'no command found');
    const command = replacements.reduce((line, [from, to]) => (from === '' ? line : line.split(from).join(to)), found);
    history.replaceLast(command, host);
    return { output: '', stderr: `${command}\n`, exitCode: 0, rerun: command };
  }
  const listing = letters.has('l');
  const latest = fix.latest;
  const typedFirst = operands.length > 0 ? fix.locate(operands[0], listing, true) : listing ? Math.max(0, latest - LISTED_BY_DEFAULT + 1) : latest;
  const typedLast = operands.length > 1 ? fix.locate(operands[1], listing, false)
    : operands.length === 1 && (!listing || typedFirst === history.length - 1) ? typedFirst : latest;
  if (typedFirst === 'invalid' || typedLast === 'invalid') return refused('fc', 'history specification out of range');
  if (typedFirst === 'missing' || typedLast === 'missing') return refused('fc', 'no command found');
  const reversed = letters.has('r') || typedLast < typedFirst;
  const [first, last] = typedFirst <= typedLast ? [typedFirst, typedLast] : [typedLast, typedFirst];
  if (!listing) return edited(history.lines().slice(first, last + 1), reversed, editor, host);
  const listed = history.entries.slice(first, last + 1)
    .map((entry, index) => `${letters.has('n') ? '' : first + index + history.base}\t ${entry.line}\n`);
  return { output: (reversed ? listed.reverse() : listed).join(''), exitCode: 0 };
}
