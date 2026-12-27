import type { Place } from './GawkAst';
import { readEscape } from './GawkRegex';
import { nonDecimalPrefix } from './GawkValues';
import { reservedWord, type Dialect, type WordClass } from './GawkVocabulary';

export type TokenKind =
  | 'end' | 'newline' | 'name' | 'call' | 'number' | 'string' | 'filename' | 'regex' | 'typed-regex' | 'assign' | 'increment' | 'decrement' | 'relation' | 'match'
  | 'output' | 'input' | 'and' | 'or' | 'slash-equal' | 'word' | 'broken' | 'symbol';

export interface Token {
  readonly kind: TokenKind;
  readonly text: string;
  readonly number?: number;
  readonly word?: WordClass;
  readonly line: number;
}

export interface GawkSource {
  readonly name: string | null;
  readonly text: string;
}

export interface Complaints {
  message(place: Place, text: string): void;
  warning(place: Place, text: string): void;
}

export type ParameterNames = 'none' | 'header' | 'body';

const isLetter = (character: string): boolean => /[A-Za-z_]/.test(character);
const isNameCharacter = (character: string): boolean => /[A-Za-z0-9_]/.test(character);

export function unescaped(text: string, warn: (message: string) => void): string {
  let out = '';
  for (let at = 0; at < text.length; at++) {
    if (text[at] !== '\\') { out += text[at]; continue; }
    at++;
    const letter = text[at];
    if (letter === undefined) { out += '\\'; break; }
    if (letter === '\\' || letter === '"' || letter === '/') { out += letter; continue; }
    if (letter === '\n') continue;
    const escape = readEscape(text, at);
    if (escape !== null) {
      if (escape.text === 'x' && letter === 'x') warn("no hex digits in `\\x' escape sequence");
      out += escape.text;
      at += escape.length - 1;
      continue;
    }
    warn(`escape sequence \`\\${letter}' treated as plain \`${letter}'`);
    out += letter;
  }
  return out;
}

export class GawkLexer {
  private readonly text: string;
  private at = 0;
  private lexeme = 0;
  private pendingBrace = false;
  private stringRanOffTheFile = false;
  private ended = false;
  private last: TokenKind | '$' | 'other' = 'other';
  private questionMarks = 0;
  private readonly warned = new Set<string>();
  line = 1;
  errors = 0;
  inPrint = false;
  parentheses = 0;
  wantsFile = false;
  parameterNames: ParameterNames = 'none';
  isMainNamespace = true;
  isParameter: (name: string) => boolean = () => false;

  constructor(private readonly source: GawkSource, private readonly dialect: Dialect, private readonly complaints: Complaints) {
    this.text = source.text.endsWith('\n') || source.text === '' ? source.text : `${source.text}\n`;
  }

  place(line = this.line): Place {
    return { source: this.source.name, line };
  }

  error(message: string): void {
    this.errors++;
    let start = this.lexeme;
    let shown = message;
    const onNewline = this.text[this.lexeme] === '\n' || this.text === '';
    if (onNewline) {
      if (start > 0) start--;
      shown = 'unexpected newline or end of string';
    }
    while (start > 0 && this.text[start] !== '\n') start--;
    if (this.text[start] === '\n' && start !== this.lexeme) start++;
    let stop = Math.max(this.lexeme, start);
    while (stop < this.text.length && this.text[stop] !== '\n') stop++;
    if (this.text === '') {
      this.complaints.message(this.place(), '(END OF FILE)');
      shown = 'source files / command-line arguments must contain complete functions or rules';
    } else if (this.stringRanOffTheFile && !onNewline) {
      this.complaints.message(this.place(), '(END OF FILE)');
      shown = 'source files / command-line arguments must contain complete functions or rules';
    } else this.complaints.message(this.place(), this.text.slice(start, stop));
    const indent = this.text.slice(start, this.lexeme).replace(/[^\t]/g, ' ');
    this.complaints.message(this.place(), `${indent}^ ${shown}`);
  }

  errorAt(line: number, message: string): void {
    this.errors++;
    this.complaints.message(this.place(line), `error: ${message}`);
  }

  private token(kind: TokenKind, text = '', extra: Partial<Token> = {}): Token {
    this.last = kind;
    return { kind, text, line: this.line, ...extra };
  }

  private symbol(text: string): Token {
    const token = this.token('symbol', text);
    if (text === '$') this.last = '$';
    return token;
  }

  private endOfText(): Token {
    if (this.last !== 'newline') {
      this.line++;
      return this.token('newline', '\n');
    }
    if (!this.ended) this.line--;
    this.ended = true;
    return { kind: 'end', text: '', line: this.line };
  }

  readRegex(): Token {
    const start = this.at;
    let brackets = 0;
    let bracketAt = -1;
    let out = '';
    for (;;) {
      const character = this.text[this.at++];
      if (character === undefined || character === '\n') {
        this.at--;
        this.lexeme = start;
        this.error(character === undefined ? 'unterminated regexp at end of file' : 'unterminated regexp');
        return this.token('broken');
      }
      if (character === '[' && (brackets === 0 || this.text[this.at] === ':')) {
        brackets++;
        if (brackets === 1) bracketAt = out.length;
      } else if (character === ']') {
        const isFirst = brackets > 0 && (out.length === bracketAt + 1 || (out.length === bracketAt + 2 && out.endsWith('^')));
        if (!isFirst) {
          brackets--;
          if (brackets === 0) bracketAt = -1;
        }
      } else if (character === '\\') {
        this.skipReturn();
        const next = this.text[this.at++];
        if (next === '\n') this.line++;
        else out += `\\${next ?? ''}`;
        continue;
      } else if (character === '/' && brackets <= 0) return this.token('regex', out);
      out += character;
    }
  }

  private skipReturn(): void {
    if (this.text.startsWith('\r\n', this.at)) this.at++;
  }

  private skipNewlines(): void {
    for (;;) {
      const character = this.text[this.at];
      if (character === '#') while (this.at < this.text.length && this.text[this.at] !== '\n') this.at++;
      else if (character === '\n') { this.line++; this.at++; } else if (character !== undefined && /\s/.test(character)) this.at++;
      else return;
    }
  }

  private readString(): Token {
    let raw = '';
    for (;;) {
      const character = this.text[this.at];
      if (character === undefined || character === '\n') {
        this.error('unterminated string');
        this.stringRanOffTheFile = this.source.name !== null && !this.source.text.endsWith('\n') && this.text.indexOf('\n', this.at) === this.text.length - 1;
        this.error('syntax error');
        this.errors--;
        return this.token('broken');
      }
      this.at++;
      if (character === '"') break;
      if (character !== '\\') { raw += character; continue; }
      this.skipReturn();
      const next = this.text[this.at++];
      if (next === '\n') { this.line++; continue; }
      raw += !this.wantsFile || next !== '"' ? `\\${next ?? ''}` : next;
    }
    if (this.wantsFile) return this.token('filename', raw);
    return this.token('string', unescaped(raw, (message) => this.warnOnce(message)));
  }

  private warnOnce(message: string): void {
    if (this.warned.has(message)) return;
    this.warned.add(message);
    this.complaints.warning(this.place(), message);
  }

  private readNumber(): Token {
    const rest = this.text.slice(this.at - 1);
    const pattern = this.dialect.traditional ? /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/ : /^(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/;
    const text = pattern.exec(rest)?.[0] ?? rest[0];
    this.at += text.length - 1;
    const whole = this.dialect.traditional ? null : nonDecimalPrefix(text);
    return this.token('number', text, { number: whole !== null && whole.length === text.length ? whole.value : Number(text) });
  }

  private readWord(): Token {
    const start = this.at - 1;
    while (this.at < this.text.length && (isNameCharacter(this.text[this.at]) || (!this.dialect.traditional && this.text.startsWith('::', this.at) && this.at > start))) {
      this.at += this.text[this.at] === ':' ? 2 : 1;
    }
    const name = this.text.slice(start, this.at);
    const local = name.startsWith('awk::') ? name.slice(5) : name;
    if (local.includes('::')) this.checkQualified(local);
    const found = reservedWord(local, this.dialect);
    if (found !== null && !this.staysName(local, local !== name, found)) {
      if (found.class === 'include' || found.class === 'load' || found.class === 'namespace') this.wantsFile = true;
      return this.token('word', local, { word: found.class });
    }
    return this.token(this.text[this.at] === '(' ? 'call' : 'name', name);
  }

  private checkQualified(name: string): void {
    const [space, member] = [name.slice(0, name.indexOf('::')), name.slice(name.indexOf('::') + 2)];
    const isStandard = (word: string): boolean => reservedWord(word, this.dialect)?.gnu === false;
    if (!isLetter(member[0] ?? '')) this.errorAt(this.line, `qualified identifier \`${name}' is badly formed`);
    else if (member.includes(':')) this.errorAt(this.line, `identifier \`${name}': namespace separator can only appear once in a qualified name`);
    else if (isStandard(space)) this.errorAt(this.line, `using reserved identifier \`${space}' as a namespace is not allowed`);
    else if (isStandard(member)) this.errorAt(this.line, `using reserved identifier \`${member}' as second component of a qualified name is not allowed`);
  }

  private staysName(name: string, isQualified: boolean, found: NonNullable<ReturnType<typeof reservedWord>>): boolean {
    if (['include', 'load', 'namespace'].includes(found.class)) return !this.afterAt;
    if (!found.gnu) return false;
    if (!this.isMainNamespace && !isQualified && found.class === 'builtin') return true;
    return this.parameterNames === 'header' || (this.parameterNames === 'body' && this.isParameter(name));
  }

  private afterAt = false;

  next(): Token {
    const token = this.scan();
    this.afterAt = token.kind === 'symbol' && token.text === '@';
    return token;
  }

  private scan(): Token {
    if (this.pendingBrace) {
      this.pendingBrace = false;
      this.at++;
      return this.symbol('}');
    }
    if (this.at >= this.text.length) return this.endOfText();
    while (/[ \t\r]/.test(this.text[this.at] ?? '')) this.at++;
    if (this.at >= this.text.length) return this.endOfText();
    this.lexeme = this.at;
    const character = this.text[this.at++];
    const follows = (text: string): boolean => {
      if (!this.text.startsWith(text, this.at)) return false;
      this.at += text.length;
      return true;
    };
    switch (character) {
      case '\n': this.line++; return this.token('newline', '\n');
      case '#':
        while (this.text[this.at] !== '\n' && this.at < this.text.length) this.at++;
        this.at++;
        this.line++;
        return this.token('newline', '\n');
      case '@':
        if (this.text[this.at] !== '/') return this.symbol('@');
        this.at++;
        { const regex = this.readRegex(); return regex.kind === 'regex' ? this.token('typed-regex', regex.text) : regex; }
      case '\\':
        follows('\r');
        if (!follows('\n')) {
          this.error('backslash not last character on line');
          return this.token('broken');
        }
        this.line++;
        return this.scan();
      case '?': case ':':
        if (character === '?') this.questionMarks++;
        if (this.questionMarks > 0) {
          if (!this.dialect.posix) this.skipNewlines();
          if (character === ':') this.questionMarks--;
        }
        return this.symbol(character);
      case ')': this.parentheses--; return this.symbol(character);
      case '(': this.parentheses++; return this.symbol(character);
      case '$': case '{': case ';': case ',': case '[': case ']': return this.symbol(character);
      case '*':
        if (follows('=')) return this.token('assign', '*=');
        if (this.dialect.posix || !follows('*')) return this.symbol('*');
        return follows('=') ? this.token('assign', '^=') : this.symbol('^');
      case '/': return this.text[this.at] === '=' ? this.token('slash-equal', '/') : this.symbol('/');
      case '%': return follows('=') ? this.token('assign', '%=') : this.symbol('%');
      case '^': return follows('=') ? this.token('assign', '^=') : this.symbol('^');
      case '+': return follows('=') ? this.token('assign', '+=') : follows('+') ? this.token('increment', '++') : this.symbol('+');
      case '-': return follows('=') ? this.token('assign', '-=') : follows('-') ? this.token('decrement', '--') : this.symbol('-');
      case '!': return follows('=') ? this.token('relation', '!=') : follows('~') ? this.token('match', '!~') : this.symbol('!');
      case '<': return follows('=') ? this.token('relation', '<=') : this.symbol('<');
      case '=': return follows('=') ? this.token('relation', '==') : this.token('assign', '=');
      case '>':
        if (follows('=')) return this.token('relation', '>=');
        if (follows('>')) return this.token('output', '>>');
        return this.inPrint && this.parentheses === 0 ? this.token('output', '>') : this.symbol('>');
      case '~': return this.token('match', '~');
      case '}':
        this.at--;
        this.pendingBrace = true;
        return this.token('newline', '}');
      case '"': return this.readString();
      case '&':
        if (!follows('&')) return this.symbol('&');
        this.skipNewlines();
        return this.token('and', '&&');
      case '|':
        if (follows('|')) {
          this.skipNewlines();
          return this.token('or', '||');
        }
        return this.token(this.inPrint && this.parentheses === 0 ? 'output' : 'input', !this.dialect.traditional && follows('&') ? '|&' : '|');
      case '.':
        if (!/\d/.test(this.text[this.at] ?? '')) return this.symbol('.');
        return this.readNumber();
      default:
    }
    if (/\d/.test(character)) return this.readNumber();
    if (!isLetter(character)) {
      this.error(`invalid char '${character}' in expression`);
      return this.token('broken');
    }
    if (!this.dialect.traditional && character === '_' && this.last !== '$' && this.text[this.at] === '"') {
      this.at++;
      return this.readString();
    }
    return this.readWord();
  }
}
