import { KUP_ERRORS, oracleError } from '../OracleConfig';
import { cartridgeFailure } from './CartridgeFailure';

export interface AccessToken {
  readonly kind: 'word' | 'number' | 'string' | 'symbol' | 'exit';
  readonly text: string;
  readonly quote: string;
  readonly line: number;
  readonly column: number;
}

const TOKEN = /\s+|0[xX](?=['"])|"[^"]*"|'(?:[^']|'')*'|\d+|[A-Za-z_][\w$#]*|!=|<>|\^=|./gsy;
const SYMBOL_NAMES: Readonly<Record<string, string>> = {
  ',': 'comma', ':': 'colon', '=': 'equal', '!=': 'notequal', '<>': 'notequal', '^=': 'notequal', '-': 'minussign', '+': 'plussign', '*': 'asterisk',
  '.': 'dot', '0x': 'hexprefix', '0X': 'hexprefix',
};
const EXIT: AccessToken = { kind: 'exit', text: 'exit', quote: '', line: 0, column: 0 };

function tokenize(source: string): AccessToken[] {
  const tokens: AccessToken[] = [];
  let line = 1;
  let lineStart = 0;
  for (const match of source.matchAll(TOKEN)) {
    const text = match[0];
    const place = { line, column: match.index - lineStart + 1 };
    if (/^['"]/.test(text) && text.length > 1) tokens.push({ kind: 'string', text: text.slice(1, -1).replace(/''/g, "'"), quote: text[0], ...place });
    else if (/\S/.test(text)) tokens.push({ kind: /^\d+$/.test(text) ? 'number' : /^[A-Za-z_]/.test(text) ? 'word' : 'symbol', text, quote: '', ...place });
    const breaks = text.split('\n').length - 1;
    if (breaks > 0) {
      line += breaks;
      lineStart = match.index + text.lastIndexOf('\n') + 1;
    }
  }
  return tokens;
}

export class AccessTokens {
  private index = 0;
  private readonly tokens: readonly AccessToken[];

  constructor(source: string, private readonly keywords: ReadonlySet<string>) {
    this.tokens = tokenize(source);
  }

  get current(): AccessToken { return this.tokens[this.index] ?? EXIT; }
  get next(): AccessToken { return this.tokens[this.index + 1] ?? EXIT; }
  get finished(): boolean { return this.current.kind === 'exit'; }

  advance(): AccessToken {
    const token = this.current;
    this.index += 1;
    return token;
  }

  is(word: string): boolean {
    return this.current.kind === 'word' && this.current.text.toLowerCase() === word;
  }

  get atKeyword(): boolean { return this.current.kind === 'word' && this.keywords.has(this.current.text.toLowerCase()); }

  eat(word: string): boolean {
    if (!this.is(word)) return false;
    this.index += 1;
    return true;
  }

  eatSymbol(...symbols: readonly string[]): boolean {
    if (this.current.kind !== 'symbol' || !symbols.includes(this.current.text)) return false;
    this.index += 1;
    return true;
  }

  requireWords(...words: readonly string[]): void {
    for (const word of words) if (!this.eat(word)) this.expected([word]);
  }

  requireSymbol(symbol: string): void {
    if (!this.eatSymbol(symbol)) this.expected([SYMBOL_NAMES[symbol] ?? symbol]);
  }

  number(...alternatives: readonly string[]): number {
    if (this.current.kind !== 'number') this.expected([...alternatives, 'number']);
    return Number(this.advance().text);
  }

  expected(names: readonly string[]): never {
    const { current } = this;
    const found = current.kind === 'word' ? (this.atKeyword ? current.text.toLowerCase() : 'identifier')
      : current.kind === 'string' ? (current.quote === '"' ? 'double-quoted-string' : 'single-quoted-string')
        : current.kind === 'symbol' ? SYMBOL_NAMES[current.text] ?? current.text : current.kind;
    throw cartridgeFailure(
      'ODCIEXTTABLEOPEN', KUP_ERRORS.PARSING, oracleError(KUP_ERRORS.SYNTAX, found, names.join(', ')),
      ...(found === 'identifier' ? [oracleError(KUP_ERRORS.BAD_IDENTIFIER, current.text)] : []),
      oracleError(KUP_ERRORS.POSITION, String(current.line), String(current.column)),
    );
  }
}
