export interface HistorySource {
  readonly base: number;
  readonly lines: readonly string[];
}

export class ExpansionMemory {
  search: string | null = null;
  matchedWord: string | null = null;
  left: string | null = null;
  right = '';
}

export type HistoryExpansionOutcome =
  | { readonly kind: 'unchanged'; readonly line: string }
  | { readonly kind: 'expanded'; readonly line: string }
  | { readonly kind: 'print'; readonly line: string }
  | { readonly kind: 'error'; readonly message: string };

export interface HistoryExpansionOptions {
  readonly extendedGlob?: boolean;
}

const WORD_DELIMITERS = ' \t\n;&()|<>';
const QUOTES = '"\'`';
const EVENT_DELIMITERS = '^$*%-';
const SEARCH_DELIMITERS = ';&()|<>';
const NEVER_EXPANDED = ' \t\n\r=';

class ExpansionFailure extends Error {}

function isDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9';
}

function isBlank(char: string | undefined): boolean {
  return char === ' ' || char === '\t';
}

function within(char: string | undefined, set: string): boolean {
  return char !== undefined && char !== '' && set.includes(char);
}

function closingSingleQuote(text: string, from: number, backslashEscapes: boolean): number {
  let at = from;
  while (at < text.length && text[at] !== "'") at += backslashEscapes && text[at] === '\\' && at + 1 < text.length ? 2 : 1;
  return at;
}

function redirectionEnd(text: string, start: number): number | { readonly word: number } {
  const char = text[start];
  const peek = text[start + 1];
  if (peek === char) return start + (peek === '<' && (text[start + 2] === '-' || text[start + 2] === '<') ? 3 : 2);
  if (peek === '&' && (char === '>' || char === '<')) {
    let at = start + 2;
    while (isDigit(text[at])) at++;
    return text[at] === '-' ? at + 1 : at;
  }
  if ((peek === '>' && char === '&') || (peek === '|' && char === '>')) return start + 2;
  if (peek === '(' && (char === '>' || char === '<')) return { word: start + 2 };
  return start + 1;
}

function wordEnd(text: string, start: number): number {
  let at = start;
  let delimiter = '';
  let nesting = 0;
  if (within(text[at], '()\n')) return at + 1;
  const digits = at;
  while (isDigit(text[at])) at++;
  if (at === text.length) return at;
  if (at === digits || text[at] === '<' || text[at] === '>') {
    if (within(text[at], '<>;&|')) {
      const end = redirectionEnd(text, at);
      if (typeof end === 'number') return end;
      at = end.word;
      delimiter = ')';
      nesting = 1;
    }
  }
  if (delimiter === '' && within(text[at], QUOTES)) delimiter = text[at++];
  for (; at < text.length; at++) {
    const char = text[at];
    if (char === '\\' && text[at + 1] === '\n') { at++; continue; }
    if (char === '\\' && delimiter !== "'") { at++; continue; }
    if (nesting > 0 && char === '(') { nesting++; continue; }
    if (nesting > 0 && char === delimiter) {
      nesting--;
      if (nesting === 0) delimiter = '';
      continue;
    }
    if (delimiter !== '' && char === delimiter) { delimiter = ''; continue; }
    if (nesting === 0 && delimiter === '' && within(char, '<>$!@?+*') && text[at + 1] === '(') {
      at++;
      delimiter = ')';
      nesting = 1;
      continue;
    }
    if (delimiter === '' && within(char, WORD_DELIMITERS)) break;
    if (delimiter === '' && within(char, QUOTES)) delimiter = char;
  }
  return Math.min(at, text.length);
}

function wordSpans(text: string): Array<{ readonly start: number; readonly end: number }> {
  const spans: Array<{ start: number; end: number }> = [];
  let at = 0;
  while (at < text.length) {
    while (isBlank(text[at]) || text[at] === '\n') at++;
    if (at >= text.length || text[at] === '#') break;
    const start = at;
    at = wordEnd(text, start);
    if (at === start) {
      at++;
      while (within(text[at], WORD_DELIMITERS)) at++;
    }
    spans.push({ start, end: at });
  }
  return spans;
}

export function historyWords(text: string): string[] {
  return wordSpans(text).map(({ start, end }) => text.slice(start, end));
}

function extractWords(text: string, first: number | '$', last: number | '$'): string | null {
  const words = historyWords(text);
  if (words.length === 0) return null;
  const from = first === '$' ? words.length - 1 : first;
  const to = last === '$' ? words.length - 1 : last < 0 ? words.length + last - 1 : last;
  if (from >= words.length || to >= words.length || from < 0 || to < -1 || from > to + 1) return null;
  return words.slice(from, to + 1).join(' ');
}

function nextExpansion(text: string, from: number): number {
  let substitutions = 0;
  let backquoted = false;
  let doubleQuoted = false;
  let outerDoubleQuoted = false;
  let at = from;
  while (at < text.length) {
    const char = text[at];
    if (char === '\\') { at += 2; continue; }
    if (char === '`') {
      if (!backquoted) outerDoubleQuoted = doubleQuoted;
      doubleQuoted = backquoted ? outerDoubleQuoted : false;
      backquoted = !backquoted;
      at++;
    } else if (doubleQuoted && char === '!' && text[at + 1] === '"') {
      at++;
    } else if (char === '!') {
      break;
    } else if (doubleQuoted && char === "'") {
      at++;
    } else if (char === "'") {
      at = closingSingleQuote(text, at + 1, false) + 1;
    } else if (char === '"') {
      doubleQuoted = !doubleQuoted;
      at++;
    } else if (within(char, '$<>') && text[at + 1] === '(' && text[at + 2] !== '(') {
      at += 2;
      substitutions++;
      outerDoubleQuoted = doubleQuoted;
      doubleQuoted = false;
    } else if (substitutions > 0 && char === ')') {
      substitutions--;
      doubleQuoted = outerDoubleQuoted;
      at++;
    } else {
      at++;
    }
  }
  return Math.min(at, text.length);
}

function shellMeaning(text: string, at: number, options: HistoryExpansionOptions): boolean {
  const before = text[at - 1];
  if (at > 0 && before === '[' && text.includes(']', at + 1)) return true;
  if (at > 1 && before === '{' && text[at - 2] === '$' && text.includes('}', at + 1)) return true;
  if (at > 1 && before === '$') return true;
  if (options.extendedGlob === true && at > 1 && text[at + 1] === '(' && text.includes(')', at + 2)) return true;
  let found = nextExpansion(text, 0);
  if (found <= 0) return false;
  while (found < at) found = nextExpansion(text, found + 1);
  return found > at;
}

class LineExpansion {
  private at = 0;

  constructor(
    private readonly text: string,
    private readonly source: HistorySource,
    private readonly memory: ExpansionMemory,
    private readonly options: HistoryExpansionOptions,
  ) {}

  run(): HistoryExpansionOutcome {
    let result = '';
    let doubleQuoted = false;
    let changed = false;
    let printOnly = false;
    const { text } = this;
    for (; this.at < text.length; this.at++) {
      const char = text[this.at];
      if (char === '\\') {
        result += char;
        if (this.at + 1 < text.length) result += text[++this.at];
      } else if (char === '"') {
        doubleQuoted = !doubleQuoted;
        result += char;
      } else if (char === "'" && !doubleQuoted) {
        const end = closingSingleQuote(text, this.at + 1, this.at > 0 && text[this.at - 1] === '$');
        result += text.slice(this.at, end + 1);
        this.at = end;
      } else if (char === '#' && !doubleQuoted && (this.at === 0 || within(text[this.at - 1], WORD_DELIMITERS))) {
        result += text.slice(this.at);
        this.at = text.length;
      } else if (char !== '!') {
        result += char;
      } else {
        const next = text[this.at + 1];
        if (next === undefined || within(next, NEVER_EXPANDED) || (doubleQuoted && next === '"')
          || shellMeaning(`${result}!${next}`, result.length, this.options)) {
          result += char;
          continue;
        }
        const specifier = this.specifier(doubleQuoted ? '"' : '', result);
        result += specifier.text;
        changed = true;
        printOnly ||= specifier.printOnly;
        this.at--;
      }
    }
    return { kind: printOnly ? 'print' : changed ? 'expanded' : 'unchanged', line: result };
  }

  private fail(start: number, end: number, reason: string): never {
    throw new ExpansionFailure(`${this.text.slice(start, end)}: ${reason}`);
  }

  private specifier(quote: string, soFar: string): { readonly text: string; readonly printOnly: boolean } {
    const start = this.at;
    const event = this.event(quote, soFar);
    if (event === null) this.fail(start, this.at, 'event not found');
    const words = this.at;
    const selected = this.words(event);
    if (selected === null) this.fail(words, this.at, 'bad word specifier');
    return this.modified(selected);
  }

  private event(quote: string, soFar: string): string | null {
    const { text } = this;
    const next = text[this.at + 1];
    if (within(next, ':$*%^')) { this.at++; return this.source.lines.at(-1) ?? null; }
    if (next === '#') { this.at += 2; return soFar; }
    if (next === '!') { this.at += 2; return this.source.lines.at(-1) ?? null; }
    this.at++;
    const number = /^-?\d+/.exec(text.slice(this.at));
    if (number !== null) {
      this.at += number[0].length;
      const value = Number(number[0]);
      const index = number[0].startsWith('-') ? this.source.lines.length + value : value - this.source.base;
      return this.source.lines[index] ?? null;
    }
    const anywhere = text[this.at] === '?';
    if (anywhere) this.at++;
    const from = this.at;
    while (this.at < text.length && !this.endsSearch(text[this.at], this.at > from, anywhere, quote)) this.at++;
    const wanted = text.slice(from, this.at);
    if (anywhere && text[this.at] === '?') this.at++;
    return this.search(wanted, anywhere);
  }

  private endsSearch(char: string, started: boolean, anywhere: boolean, quote: string): boolean {
    if (char === '\n') return true;
    if (anywhere) return char === '?';
    return isBlank(char) || char === ':' || (started && char === '-') || (char !== '-' && EVENT_DELIMITERS.includes(char))
      || SEARCH_DELIMITERS.includes(char) || char === quote;
  }

  private search(typed: string, anywhere: boolean): string | null {
    const wanted = typed === '' && anywhere ? this.memory.search : typed;
    if (wanted === null || wanted === '') return null;
    for (let index = this.source.lines.length - 1; index >= 0; index--) {
      const line = this.source.lines[index];
      const at = anywhere ? line.lastIndexOf(wanted) : line.startsWith(wanted) ? 0 : -1;
      if (at < 0) continue;
      if (anywhere) {
        this.memory.search = wanted;
        const span = wordSpans(line).find(({ start, end }) => at >= start && at < end);
        this.memory.matchedWord = span === undefined ? null : line.slice(span.start, span.end);
      }
      return line;
    }
    return null;
  }

  private words(event: string): string | null {
    const { text } = this;
    let at = this.at;
    const announced = text[at] === ':';
    if (announced) at++;
    const char = text[at];
    if (char === '%') { this.at = at + 1; return this.memory.matchedWord ?? ''; }
    if (char === '*') { this.at = at + 1; return extractWords(event, 1, '$') ?? ''; }
    if (char === '$') { this.at = at + 1; return extractWords(event, '$', '$') ?? event; }
    const number = (): number => {
      const digits = /^\d+/.exec(text.slice(at))![0];
      at += digits.length;
      return Number(digits);
    };
    let first = 0;
    if (char === '^') { first = 1; at++; }
    else if (isDigit(char) && announced) first = number();
    else if (char !== '-') return event;
    let last: number | '$' = first;
    if (text[at] === '^' || text[at] === '*') {
      last = text[at] === '^' ? 1 : '$';
      at++;
    } else if (text[at] === '-') {
      at++;
      if (isDigit(text[at])) last = number();
      else if (text[at] === '$') { last = '$'; at++; }
      else if (text[at] === '^') { last = 1; at++; }
      else last = -1;
    }
    this.at = at;
    return last === '$' || last < 0 || last >= first ? extractWords(event, first, last) : null;
  }

  private modified(selected: string): { readonly text: string; readonly printOnly: boolean } {
    const { text } = this;
    const start = this.at;
    let value = selected;
    let quoting: 'q' | 'x' | null = null;
    let printOnly = false;
    while (text[this.at] === ':') {
      let letter = text[this.at + 1];
      let everywhere = false;
      let byWords = false;
      if (letter === 'g' || letter === 'a') { everywhere = true; letter = text[++this.at + 1]; }
      else if (letter === 'G') { byWords = true; letter = text[++this.at + 1]; }
      if (letter === 's' || letter === '&') {
        if (letter === 's' && this.at + 2 >= text.length) { this.at += 2; continue; }
        if (letter === 's') this.readSubstitution(); else this.at += 2;
        value = this.substituted(value, start, everywhere, byWords);
        continue;
      }
      const slash = value.lastIndexOf('/');
      const dot = value.lastIndexOf('.');
      switch (letter) {
        case 'q': case 'x': quoting = letter; break;
        case 'p': printOnly = true; break;
        case 't': value = value.slice(slash + 1); break;
        case 'h': if (slash >= 0) value = value.slice(0, slash); break;
        case 'r': if (dot >= 0) value = value.slice(0, dot); break;
        case 'e': if (dot >= 0) value = value.slice(dot); break;
        default: this.fail(this.at + 1, this.at + 2, 'unrecognized history modifier');
      }
      this.at += 2;
    }
    if (quoting !== null) {
      const escaped = value.replace(/'/g, "'\\''");
      value = `'${quoting === 'x' ? escaped.replace(/[ \t\n]/g, "'$&'") : escaped}'`;
    }
    return { text: value, printOnly };
  }

  private readSubstitution(): void {
    const delimiter = this.text[this.at + 2];
    this.at += 3;
    const left = this.pattern(delimiter);
    if (left !== '') this.memory.left = left;
    else this.memory.left ??= this.memory.search;
    const replacement = this.memory.left ?? '';
    this.memory.right = this.pattern(delimiter).replace(/\\&|&/g, (found) => (found === '&' ? replacement : '&'));
  }

  private pattern(delimiter: string): string {
    let pattern = '';
    while (this.at < this.text.length && this.text[this.at] !== delimiter) {
      if (this.text[this.at] === '\\' && this.text[this.at + 1] === delimiter) this.at++;
      pattern += this.text[this.at++];
    }
    if (this.at < this.text.length) this.at++;
    return pattern;
  }

  private substituted(value: string, start: number, everywhere: boolean, byWords: boolean): string {
    const { left, right } = this.memory;
    if (left === null || left === '') this.fail(start, this.at, 'no previous substitution');
    if (!value.includes(left)) this.fail(start, this.at, 'substitution failed');
    if (everywhere) return value.split(left).join(right);
    if (!byWords) return value.replace(left, () => right);
    let result = '';
    let done = 0;
    for (const { start: from, end } of wordSpans(value)) {
      result += value.slice(done, from) + value.slice(from, end).replace(left, () => right);
      done = end;
    }
    return result + value.slice(done);
  }
}

export function expandHistory(
  line: string, source: HistorySource, memory: ExpansionMemory, options: HistoryExpansionOptions = {},
): HistoryExpansionOutcome {
  const text = line.startsWith('^') ? `!!:s${line}` : line;
  if (!text.includes('!')) return { kind: 'unchanged', line };
  try {
    return new LineExpansion(text, source, memory, options).run();
  } catch (failure) {
    if (failure instanceof ExpansionFailure) return { kind: 'error', message: failure.message };
    throw failure;
  }
}
