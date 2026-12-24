import type { CompletionSpec, CompletionSpecs } from './CompletionBuiltins';

const WORD_BREAKS = '"\'@><=;|&(:';
const COMMAND_ENDS = ';|&(\n';
export const COMPLETION_KEY = 9;

export interface TypedCompletion {
  readonly spec: CompletionSpec;
  readonly command: string;
  readonly word: string;
  readonly line: string;
  readonly words: readonly string[];
  readonly index: number;
  matches: readonly string[];
}

export interface TypedCommand {
  readonly line: string;
  readonly words: readonly string[];
  readonly word: string;
  readonly inCommandPosition: boolean;
}

interface Scan {
  readonly words: readonly string[];
  readonly spaced: boolean;
  readonly start: number;
}

function scan(line: string): Scan {
  let start = 0;
  let words: string[] = [];
  let current: string | null = null;
  let quote: string | null = null;
  const close = (): void => { if (current !== null) words.push(current); current = null; };
  for (let at = 0; at < line.length; at++) {
    const character = line[at];
    if (quote !== null) {
      current = (current ?? '') + character;
      if (character === quote) quote = null;
    } else if (character === '\\') {
      current = (current ?? '') + character + (line[++at] ?? '');
    } else if (character === '"' || character === "'") {
      quote = character;
      current = (current ?? '') + character;
    } else if (COMMAND_ENDS.includes(character)) {
      close();
      words = [];
      start = at + 1;
    } else if (/\s/.test(character)) {
      close();
    } else if (WORD_BREAKS.includes(character)) {
      const previous = current === null ? words[words.length - 1] : undefined;
      if (previous !== undefined && line[at - 1] === character) words[words.length - 1] = previous + character;
      else { close(); words.push(character); }
    } else {
      current = (current ?? '') + character;
    }
  }
  const spaced = current === null;
  close();
  return { words, spaced, start };
}

export function typedCommand(typed: string): TypedCommand {
  const { words, spaced, start } = scan(typed);
  const all = spaced ? [...words, ''] : words;
  return {
    line: typed.slice(start).trimStart(),
    words: all,
    word: all[all.length - 1] ?? '',
    inCommandPosition: all.length <= 1,
  };
}

export function specFor(typed: TypedCommand, specs: CompletionSpecs): { readonly command: string; readonly spec: CompletionSpec } | null {
  const command = typed.inCommandPosition ? '' : typed.words[0];
  const names = !typed.inCommandPosition ? [command, command.slice(command.lastIndexOf('/') + 1), '-D']
    : typed.word === '' ? ['-E'] : ['-I'];
  for (const name of names) {
    const spec = specs.get(name);
    if (spec !== undefined) return { command, spec: { ...spec, options: new Set(spec.options) } };
  }
  return null;
}
