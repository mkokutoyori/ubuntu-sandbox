/**
 * BashLexer — Single-pass tokenizer for bash scripts.
 *
 * Scans input character-by-character, producing a flat Token[] array.
 * Handles:
 *   - Single/double quoted strings
 *   - Variable references ($VAR, ${VAR}, $?, $$, etc.)
 *   - Command substitution $(cmd) and `cmd`
 *   - Arithmetic substitution $((expr))
 *   - Operators (|, &&, ||, ;, ;;, &)
 *   - Redirections (>, >>, <, 2>, 2>>, >&, <&, <<<, <<)
 *   - Grouping ( ), { }, [ ], [[ ]]
 *   - Assignment detection (WORD=value)
 *   - Comments (# to end of line)
 *   - Newlines (significant in bash)
 */

import type { ShellProgram } from '@/bash/runtime/ShellInvocation';
import { TokenType, BASH_KEYWORDS, SPECIAL_PARAMETER_NAMES, type Token, type SourcePosition } from './Token';
import { decodeBackslashEscapes } from '@/bash/runtime/EscapeSequences';
import { LexerError } from './LexerError';

export type ExtglobPolicy = 'always' | 'declared';

function extglobToggles(input: string): Array<{ offset: number; enable: boolean }> {
  const toggles: Array<{ offset: number; enable: boolean }> = [];
  for (const match of input.matchAll(/\bshopt\s+-([su])\s+([^\n;&|]*)/g)) {
    if (!/\bextglob\b/.test(match[2])) continue;
    const newline = input.indexOf('\n', match.index);
    toggles.push({ offset: newline < 0 ? input.length : newline, enable: match[1] === 's' });
  }
  return toggles;
}

export interface LexerWarning {
  readonly line: number;
  readonly reportedLine: number;
  readonly text: string;
}
import { closingBrace, closingParenthesis } from './Spans';

export class BashLexer {
  private input: string = '';
  private pos: number = 0;
  private line: number = 1;
  private column: number = 1;

  /**
   * Extra tokens produced by a scanner that emits more than one token
   * (the heredoc operator also emits its body token). Drained by
   * tokenize() before scanning further input.
   */
  private queued: Token[] = [];

  /**
   * Heredocs whose operator has been lexed but whose body hasn't been
   * collected yet — bash gathers the bodies, in order, starting on the
   * line AFTER the one holding the `<<` operators.
   */
  private pendingHeredocs: Array<{
    delimiter: string;
    stripTabs: boolean;
    bodyToken: Token;
    line: number;
  }> = [];

  private warnings: LexerWarning[] = [];
  private extglobPolicy: ExtglobPolicy = 'always';
  private insideDoubleBracket = false;
  private extglobEvents: ReadonlyArray<{ readonly offset: number; readonly enable: boolean }> = [];

  private extglobEnabled(): boolean {
    if (this.dialect === 'dash') return false;
    if (this.extglobPolicy === 'always' || this.insideDoubleBracket) return true;
    let enabled = false;
    for (const event of this.extglobEvents) if (event.offset <= this.pos) enabled = event.enable;
    return enabled;
  }

  /**
   * Tokenize the full input string.
   * @param input   Bash source code.
   * @param strip   If true, filter out comments (default: true).
   */
  tokenize(input: string, strip: boolean = true, firstLine = 1): Token[] {
    return this.scan(input, strip, false, firstLine, 'always').tokens;
  }

  constructor(private readonly dialect: ShellProgram = 'bash') {}

  tokenizeRecovering(input: string, strip: boolean = true, firstLine = 1, extglob: ExtglobPolicy = 'always'): { tokens: Token[]; error: LexerError | null; warnings: readonly LexerWarning[] } {
    return this.scan(input, strip, true, firstLine, extglob);
  }

  private scan(input: string, strip: boolean, recover: boolean, firstLine: number, extglob: ExtglobPolicy): { tokens: Token[]; error: LexerError | null; warnings: readonly LexerWarning[] } {
    this.input = input;
    this.extglobPolicy = extglob;
    this.insideDoubleBracket = false;
    this.extglobEvents = extglob === 'declared' ? extglobToggles(input) : [];
    this.pos = 0;
    this.line = firstLine;
    this.column = 1;
    this.queued = [];
    this.pendingHeredocs = [];
    this.warnings = [];

    const tokens: Token[] = [];
    let error: LexerError | null = null;

    try {
      while (!this.isAtEnd() || this.queued.length > 0) {
        if (this.queued.length > 0) {
          tokens.push(this.queued.shift()!);
          continue;
        }
        const posBeforeSkip = this.pos;
        this.skipSpacesAndTabs();
        if (this.isAtEnd()) break;
        const noWhitespaceBefore = this.pos === posBeforeSkip;

        const tok = this.scanToken();
        if (tok) {
          if (strip && tok.type === TokenType.WORD && tok.value.startsWith('#')) continue;
          // Mark tokens that butt directly against the previous one so the
          // parser can fuse `name='a b'` / `pre"$x"` into one word.
          if (noWhitespaceBefore && tokens.length > 0) tok.adjacent = true;
          tokens.push(tok);
        }
      }

      // A heredoc left open at EOF (no delimiter line, or no trailing
      // newline at all) takes the rest of the input as its body — bash
      // warns but accepts; keeping it lenient matches the interactive use.
      if (this.pendingHeredocs.length > 0) this.collectHeredocBodies();
    } catch (e) {
      if (!recover || !(e instanceof LexerError)) throw e;
      error = e;
    }

    tokens.push(this.makeToken(TokenType.EOF, ''));
    return { tokens, error, warnings: this.warnings };
  }

  // ─── Main Scanner ──────────────────────────────────────────────

  private scanToken(): Token | null {
    const ch = this.peek();

    // Comment
    if (ch === '#') return this.scanComment();

    // Newline
    if (ch === '\n') return this.scanNewline();

    // Single-quoted string
    if (ch === "'") return this.scanSingleQuoted();

    // Double-quoted string
    if (ch === '"') return this.scanDoubleQuoted();

    // Backtick command substitution
    if (ch === '`') return this.scanBacktickSub();

    // Dollar: variable, command sub, arithmetic sub
    if (ch === '$') return this.scanDollar();

    // Operators and redirections
    if (ch === '|') return this.scanPipe();
    if (ch === '&') return this.scanAmpersand();
    if (ch === ';') return this.scanSemicolon();
    if (ch === '(') return this.scanOpenParen();
    if (ch === ')') return this.advance1(TokenType.RPAREN);
    // { is only a brace group delimiter when followed by whitespace/newline/EOF
    // Otherwise it's part of a word (e.g., {1..3}, {echo)
    if (ch === '{') {
      const next = this.peekAt(1);
      if (next === undefined || next === ' ' || next === '\t' || next === '\n') {
        return this.advance1(TokenType.LBRACE);
      }
      const named = this.dialect === 'dash' ? null : /^\{([A-Za-z_]\w*)\}(?=>|<(?!\())/.exec(this.input.slice(this.pos, this.pos + 256));
      if (named !== null) {
        const start = this.position();
        for (let index = 0; index < named[0].length; index++) this.advance();
        return { ...(this.peek() === '<' ? this.scanLess(start) : this.scanGreat()), descriptorVariable: named[1] };
      }
      // Fall through to word scanner
      return this.scanWord();
    }
    if (ch === '}') return this.advance1(TokenType.RBRACE);

    // Brackets [ ] [[ ]]
    if (ch === '[') return this.scanLeftBracket();
    if (ch === ']') return this.scanRightBracket();

    // Redirections
    if (ch === '>') return this.scanGreat();
    if (ch === '<') return this.scanLess();

    // Digit — could be FD redirect (2>) or part of a word
    if (this.isDigit(ch) && this.isFdRedirect()) return this.scanFdRedirect();

    // Word (identifier, command, argument, glob, path)
    return this.scanWord();
  }

  // ─── String Scanners ───────────────────────────────────────────

  private scanSingleQuoted(): Token {
    const start = this.position();
    this.advance(); // skip opening '
    let value = '';
    while (!this.isAtEnd() && this.peek() !== "'") {
      value += this.peek();
      this.advance();
    }
    if (this.isAtEnd()) throw new LexerError("Unterminated single-quoted string", start);
    this.advance(); // skip closing '
    return { type: TokenType.SINGLE_QUOTED, value, position: start };
  }

  private scanDoubleQuoted(): Token {
    const start = this.position();
    this.advance(); // skip opening "
    let value = '';
    while (!this.isAtEnd() && this.peek() !== '"') {
      if (this.peek() === '\\') {
        this.advance();
        if (!this.isAtEnd()) {
          value += '\\' + this.peek();
          this.advance();
        }
      } else if (this.peek() === '$' && this.peekAt(1) === '(') {
        // `$(...)` embedded in a double-quoted string opens its own
        // quoting context — a `"` inside it must not be mistaken for
        // the outer string's terminator (e.g. `"$(cmd "$x")"`).
        value += this.consumeBalancedParenSpan();
      } else if (this.peek() === '$' && this.peekAt(1) === '{') {
        const close = closingBrace(this.input, this.pos + 1);
        const stop = close < 0 ? this.pos : close;
        while (this.pos <= stop) {
          value += this.peek();
          this.advance();
        }
      } else if (this.peek() === '`') {
        // Same for a backtick command substitution embedded inside.
        value += this.consumeBalancedBacktickSpan();
      } else {
        value += this.peek();
        this.advance();
      }
    }
    if (this.isAtEnd()) throw new LexerError("Unterminated double-quoted string", start);
    this.advance(); // skip closing "
    return { type: TokenType.DOUBLE_QUOTED, value, position: start };
  }

  /** Consume `$(...)`, honouring nested parens and quotes so an embedded
   *  `"`/`'` is never mistaken for the enclosing double-quote's terminator. */
  private consumeBalancedParenSpan(): string {
    const close = closingParenthesis(this.input, this.pos + 1);
    const end = close < 0 ? this.input.length : close + 1;
    let out = '';
    while (this.pos < end) {
      out += this.peek();
      this.advance();
    }
    return out;
  }

  /** Consume a `` `...` `` span verbatim (including backticks). */
  private consumeBalancedBacktickSpan(): string {
    let out = '`';
    this.advance();
    while (!this.isAtEnd() && this.peek() !== '`') {
      out += this.peek();
      this.advance();
    }
    if (!this.isAtEnd()) { out += this.peek(); this.advance(); }
    return out;
  }

  private scanBacktickSub(): Token {
    const start = this.position();
    this.advance(); // skip `
    let value = '';
    while (!this.isAtEnd() && this.peek() !== '`') {
      if (this.peek() === '\\' && this.peekAt(1) !== undefined) {
        value += this.peek();
        this.advance();
      }
      value += this.peek();
      this.advance();
    }
    if (this.isAtEnd()) throw new LexerError("Unterminated backtick substitution", start);
    this.advance(); // skip closing `
    return { type: TokenType.CMD_SUB_BACKTICK, value, position: start };
  }

  // ─── Dollar Scanners ──────────────────────────────────────────

  private scanDollar(): Token {
    const start = this.position();
    this.advance(); // skip $

    if (this.isAtEnd()) return { type: TokenType.WORD, value: '$', position: start };

    const next = this.peek();

    // $((expr)) — arithmetic substitution
    if (next === '(' && this.peekAt(1) === '(') { // pos is at '(', peekAt(1) checks pos+1
      return this.scanArithSub(start);
    }

    // $'…' — ANSI-C quoting. Standard escape sequences are decoded
    // (\n, \t, \r, \\, \', \", \xNN, \0NN, \uNNNN); $-expansion does
    // NOT happen inside, mirroring real bash.
    if (this.dialect === 'dash' && (next === "'" || next === '"')) return { type: TokenType.WORD, value: '$', position: start };

    if (next === "'") {
      this.advance();
      let raw = '';
      while (!this.isAtEnd() && this.peek() !== "'") {
        if (this.peek() === '\\' && this.peekAt(1) !== undefined) {
          raw += this.peek();
          this.advance();
        }
        raw += this.peek();
        this.advance();
      }
      if (!this.isAtEnd()) this.advance();
      return { type: TokenType.SINGLE_QUOTED, value: decodeBackslashEscapes(raw, 'ansi-c').text, position: start };
    }

    if (next === '"') return { ...this.scanDoubleQuoted(), position: start, translatable: true };

    // $(cmd) — command substitution
    if (next === '(') {
      return this.scanCmdSub(start);
    }

    // ${VAR...} — braced variable
    if (next === '{') {
      return this.scanVarBraced(start);
    }

    if (SPECIAL_PARAMETER_NAMES.includes(next) || this.isDigit(next)) {
      this.advance();
      return { type: TokenType.VAR_SPECIAL, value: next, position: start };
    }

    // $WORD — simple variable
    if (this.isNameStart(next)) {
      let name = '';
      while (!this.isAtEnd() && this.isNameChar(this.peek())) {
        name += this.peek();
        this.advance();
      }
      return { type: TokenType.VAR_SIMPLE, value: name, position: start };
    }

    // Bare $
    return { type: TokenType.WORD, value: '$', position: start };
  }

  private scanOpenParen(): Token {
    if (this.dialect === 'bash' && this.peekAt(1) === '(') {
      const expression = this.arithmeticCommandBody();
      if (expression !== null) {
        const start = this.position();
        for (let consumed = 0; consumed < expression.length + 4; consumed++) this.advance();
        return { type: TokenType.ARITH_CMD, value: expression, position: start };
      }
    }
    return this.advance1(TokenType.LPAREN);
  }

  private arithmeticCommandBody(): string | null {
    let depth = 0;
    for (let index = this.pos + 2; index < this.input.length; index++) {
      const character = this.input[index];
      if (character === '(') depth++;
      else if (character === ')') {
        if (depth > 0) depth--;
        else return this.input[index + 1] === ')' ? this.input.slice(this.pos + 2, index) : null;
      }
    }
    return null;
  }

  private scanArithSub(start: SourcePosition): Token {
    this.advance();
    this.advance();
    let parentheses = 0;
    let expr = '';
    while (!this.isAtEnd()) {
      const character = this.peek();
      if (character === '(') parentheses++;
      else if (character === ')') {
        if (parentheses === 0 && this.peekAt(1) === ')') {
          this.advance();
          this.advance();
          return { type: TokenType.ARITH_SUB, value: expr, position: start };
        }
        parentheses--;
      }
      expr += character;
      this.advance();
    }
    throw new LexerError("Unterminated arithmetic substitution", start);
  }

  private scanCmdSub(start: SourcePosition): Token {
    return this.scanParenthesized(start, TokenType.CMD_SUB, 'Unterminated command substitution');
  }

  private scanParenthesized(start: SourcePosition, type: TokenType, unterminated: string): Token {
    const close = closingParenthesis(this.input, this.pos);
    if (close < 0) throw new LexerError(unterminated, start);
    this.advance();
    let value = '';
    while (this.pos < close) {
      value += this.peek();
      this.advance();
    }
    this.advance();
    return { type, value, position: start };
  }

  private scanVarBraced(start: SourcePosition): Token {
    const close = closingBrace(this.input, this.pos);
    if (close < 0) throw new LexerError("Unterminated variable expansion ${...}", start);
    this.advance(); // skip {
    let content = '';
    while (this.pos < close) {
      content += this.peek();
      this.advance();
    }
    if (this.isAtEnd()) throw new LexerError("Unterminated variable expansion ${...}", start);
    this.advance(); // skip }
    return { type: TokenType.VAR_BRACED, value: content, position: start };
  }

  // ─── Operator Scanners ─────────────────────────────────────────

  private scanPipe(): Token {
    const start = this.position();
    this.advance();
    if (!this.isAtEnd() && this.peek() === '|') {
      this.advance();
      return { type: TokenType.OR_IF, value: '||', position: start };
    }
    if (this.dialect === 'bash' && !this.isAtEnd() && this.peek() === '&') {
      this.advance();
      return { type: TokenType.PIPE, value: '|&', position: start };
    }
    return { type: TokenType.PIPE, value: '|', position: start };
  }

  private scanAmpersand(): Token {
    const start = this.position();
    this.advance();
    if (!this.isAtEnd() && this.peek() === '&') {
      this.advance();
      return { type: TokenType.AND_IF, value: '&&', position: start };
    }
    if (this.dialect === 'bash' && !this.isAtEnd() && this.peek() === '>') {
      this.advance();
      if (!this.isAtEnd() && this.peek() === '>') {
        this.advance();
        return { type: TokenType.REDIR_OP, value: '&>>', position: start };
      }
      return { type: TokenType.REDIR_OP, value: '&>', position: start };
    }
    return { type: TokenType.AMP, value: '&', position: start };
  }

  private scanSemicolon(): Token {
    const start = this.position();
    this.advance();
    if (!this.isAtEnd() && this.peek() === ';') {
      this.advance();
      if (this.dialect === 'bash' && !this.isAtEnd() && this.peek() === '&') {
        this.advance();
        return { type: TokenType.DSEMI_AMP, value: ';;&', position: start };
      }
      return { type: TokenType.DSEMI, value: ';;', position: start };
    }
    if (this.dialect === 'bash' && !this.isAtEnd() && this.peek() === '&') {
      this.advance();
      return { type: TokenType.SEMI_AMP, value: ';&', position: start };
    }
    return { type: TokenType.SEMI, value: ';', position: start };
  }

  private scanLeftBracket(): Token {
    const start = this.position();
    this.advance();
    if (this.dialect === 'bash' && !this.isAtEnd() && this.peek() === '[') {
      this.advance();
      this.insideDoubleBracket = true;
      return { type: TokenType.DLBRACKET, value: '[[', position: start };
    }
    return { type: TokenType.LBRACKET, value: '[', position: start };
  }

  private scanRightBracket(): Token {
    const start = this.position();
    this.advance();
    if (this.dialect === 'bash' && !this.isAtEnd() && this.peek() === ']') {
      this.advance();
      this.insideDoubleBracket = false;
      return { type: TokenType.DRBRACKET, value: ']]', position: start };
    }
    return { type: TokenType.RBRACKET, value: ']', position: start };
  }

  // ─── Redirection Scanners ──────────────────────────────────────

  private scanGreat(): Token {
    const start = this.position();
    this.advance();
    if (this.dialect === 'bash' && !this.isAtEnd() && this.peek() === '(') {
      return this.scanParenthesized(start, TokenType.PROC_SUB_OUT, 'Unterminated process substitution');
    }
    if (!this.isAtEnd() && this.peek() === '>') {
      this.advance();
      return { type: TokenType.DGREAT, value: '>>', position: start };
    }
    if (!this.isAtEnd() && this.peek() === '&') {
      this.advance();
      return { type: TokenType.GREATAND, value: '>&', position: start };
    }
    if (!this.isAtEnd() && this.peek() === '|') {
      this.advance();
      return { type: TokenType.REDIR_OP, value: '>|', position: start };
    }
    return { type: TokenType.GREAT, value: '>', position: start };
  }

  private scanLess(start: SourcePosition = this.position(), descriptor = ''): Token {
    this.advance();
    if (this.dialect === 'bash' && !this.isAtEnd() && this.peek() === '(') {
      return this.scanParenthesized(start, TokenType.PROC_SUB_IN, 'Unterminated process substitution');
    }
    if (!this.isAtEnd() && this.peek() === '<') {
      this.advance();
      if (this.dialect === 'bash' && !this.isAtEnd() && this.peek() === '<') {
        this.advance();
        return { type: TokenType.HERESTRING, value: `${descriptor}<<<`, position: start };
      }
      // Heredoc — the delimiter word is consumed here (it is lexer
      // syntax, not a shell word), and the body is captured natively
      // once the current line ends. A quoted delimiter suppresses
      // expansion: the body token becomes SINGLE_QUOTED; an unquoted
      // one becomes DOUBLE_QUOTED, whose text goes through the normal
      // inline `$var`/`$(cmd)`/`\$` expansion — exactly bash's rules.
      let stripTabs = false;
      if (!this.isAtEnd() && this.peek() === '-') {
        stripTabs = true;
        this.advance();
      }
      while (!this.isAtEnd() && (this.peek() === ' ' || this.peek() === '\t')) this.advance();
      const delim = this.scanHeredocDelimiter();
      if (delim !== null) {
        const bodyToken: Token = {
          type: delim.quoted ? TokenType.SINGLE_QUOTED : TokenType.DOUBLE_QUOTED,
          value: '',
          position: this.position(),
        };
        this.queued.push(bodyToken);
        this.pendingHeredocs.push({ delimiter: delim.value, stripTabs, bodyToken, line: start.line });
      }
      return { type: TokenType.HEREDOC, value: `${descriptor}<<`, position: start };
    }
    if (!this.isAtEnd() && this.peek() === '&') {
      this.advance();
      return { type: TokenType.LESSAND, value: '<&', position: start };
    }
    if (!this.isAtEnd() && this.peek() === '>') {
      this.advance();
      return { type: TokenType.REDIR_OP, value: '<>', position: start };
    }
    return { type: TokenType.LESS, value: '<', position: start };
  }

  /** Check if current position is a file-descriptor redirect (e.g. 2>, 2>>, 3<, 3<&0) */
  private isFdRedirect(): boolean {
    let look = this.pos;
    while (look < this.input.length && this.isDigit(this.input[look])) look++;
    if (look === this.pos || look >= this.input.length) return false;
    if (this.input[look] === '>') return true;
    return this.input[look] === '<' && this.input[look + 1] !== '(';
  }

  private scanFdRedirect(): Token {
    const start = this.position();
    let fd = '';
    while (!this.isAtEnd() && this.isDigit(this.peek())) {
      fd += this.peek();
      this.advance();
    }
    if (this.peek() === '<' && this.peekAt(1) === '<') return this.scanLess(start, fd);
    const direction = this.peek();
    this.advance();
    if (direction === '<') {
      if (!this.isAtEnd() && this.peek() === '&') {
        this.advance();
        return { type: TokenType.REDIR_OP, value: `${fd}<&${this.descriptorTarget()}`, position: start };
      }
      if (!this.isAtEnd() && this.peek() === '>') {
        this.advance();
        return { type: TokenType.REDIR_OP, value: `${fd}<>`, position: start };
      }
      return { type: TokenType.REDIR_OP, value: `${fd}<`, position: start };
    }
    if (!this.isAtEnd() && this.peek() === '>') {
      this.advance();
      return { type: TokenType.FD_DGREAT, value: `${fd}>>`, position: start };
    }
    if (!this.isAtEnd() && this.peek() === '&') {
      this.advance();
      return { type: TokenType.GREATAND, value: `${fd}>&${this.descriptorTarget()}`, position: start };
    }
    if (!this.isAtEnd() && this.peek() === '|') {
      this.advance();
      return { type: TokenType.REDIR_OP, value: `${fd}>|`, position: start };
    }
    return { type: TokenType.FD_GREAT, value: `${fd}>`, position: start };
  }

  private descriptorTarget(): string {
    let target = '';
    while (!this.isAtEnd() && !target.endsWith('-') && (this.isDigit(this.peek()) || this.peek() === '-')) {
      target += this.peek();
      this.advance();
    }
    return target;
  }

  // ─── Word Scanner ─────────────────────────────────────────────

  private extendedPatternEnd(): number {
    let depth = 0;
    for (let index = this.pos; index < this.input.length; index++) {
      const character = this.input[index];
      if (character === '\\') { index++; continue; }
      if (this.isWhitespace(character) && depth === 0) return -1;
      if (character === '(') depth++;
      else if (character === ')' && --depth === 0) return index;
    }
    return -1;
  }

  private subscriptedAssignmentHead(): string | null {
    const name = /^[A-Za-z_][A-Za-z_0-9]*\[/.exec(this.input.slice(this.pos));
    if (name === null) return null;
    let depth = 0;
    for (let index = this.pos + name[0].length - 1; index < this.input.length; index++) {
      const character = this.input[index];
      if (character === "'" || character === '"') {
        const close = this.input.indexOf(character, index + 1);
        if (close < 0) return null;
        index = close;
        continue;
      }
      if (character === '\\') { index++; continue; }
      if (character === '[') depth++;
      else if (character === ']' && --depth === 0) {
        const after = this.input.slice(index + 1, index + 3);
        const operator = after.startsWith('+=') ? '+=' : after.startsWith('=') ? '=' : null;
        return operator === null ? null : this.input.slice(this.pos, index + 1) + operator;
      } else if (this.isWhitespace(character)) return null;
    }
    return null;
  }

  private scanWord(): Token {
    const start = this.position();
    let value = '';
    const head = this.dialect === 'dash' ? null : this.subscriptedAssignmentHead();
    if (head !== null) {
      for (let consumed = 0; consumed < head.length; consumed++) this.advance();
      value = head;
    }

    while (!this.isAtEnd()) {
      const ch = this.peek();

      // Stop at whitespace, operators, and special chars
      if (this.isWhitespace(ch)) break;
      if (ch === '(' && value !== '' && '@?*+!'.includes(value[value.length - 1]) && this.extglobEnabled()) {
        const close = this.extendedPatternEnd();
        if (close < 0) throw new LexerError("Unterminated extended pattern", this.position(), this.input);
        while (this.pos <= close) {
          value += this.peek();
          this.advance();
        }
        continue;
      }
      // Stop at ( ) but allow it inside word if preceded by alphanumeric (for func())
      if (ch === '(' || ch === ')') break;
      // } at start of word is a brace group ender
      if (ch === '}' && !value) break;
      // [ and ] at start of word are test brackets; mid-word they're glob chars
      if ((ch === '[' || ch === ']') && !value) break;
      // Other operator starts. `#` is excluded: a word-initial `#` is
      // already consumed as a comment by scanToken, so any `#` reaching
      // scanWord is mid-word and thus a literal character — bash only
      // begins a comment at a word boundary (`echo a#b` prints `a#b`).
      if (this.isOperatorStart(ch) && ch !== '[' && ch !== ']' && ch !== '{' && ch !== '}' && ch !== '#') break;

      // Escape — keep both bytes in the raw value so downstream
      // glob/quote-removal can tell escaped meta-chars (`\*`, `\?`,
      // `\[`) apart from naturally unquoted ones. Quote removal at
      // expansion time strips the backslash before the value reaches
      // the dispatched command.
      if (ch === '\\' && !this.isAtEnd()) {
        this.advance();
        if (!this.isAtEnd()) {
          value += '\\' + this.peek();
          this.advance();
        }
        continue;
      }

      value += ch;
      this.advance();
    }

    if (!value) {
      // Unexpected character — skip and retry
      const ch = this.peek();
      this.advance();
      return { type: TokenType.WORD, value: ch, position: start };
    }

    // Detect assignment. Three accepted forms:
    //   VAR=value
    //   VAR+=value
    //   VAR[subscript]=value        (indexed or associative element)
    //   VAR[subscript]+=value
    const eqIdx = value.indexOf('=');
    if (eqIdx > 0) {
      const nameEnd = value[eqIdx - 1] === '+' ? eqIdx - 1 : eqIdx;
      const lhs = value.substring(0, nameEnd);
      const m = lhs.match(/^([A-Za-z_][A-Za-z_0-9]*)(?:\[(.+)\])?$/s);
      if (m && (this.dialect === 'bash' || nameEnd === eqIdx && m[2] === undefined)) {
        return { type: TokenType.ASSIGNMENT_WORD, value, position: start };
      }
    }

    return { type: TokenType.WORD, value, position: start };
  }

  // ─── Other Scanners ───────────────────────────────────────────

  private scanComment(): Token | null {
    const start = this.position();
    let value = '';
    while (!this.isAtEnd() && this.peek() !== '\n') {
      value += this.peek();
      this.advance();
    }
    // Return null to indicate filtered-out token (handled by caller)
    return { type: TokenType.WORD, value, position: start };
  }

  private scanNewline(): Token {
    const start = this.position();
    this.advance();
    // Pending heredoc bodies start on the line after their operators —
    // consume them here so subsequent tokens resume past the bodies.
    if (this.pendingHeredocs.length > 0) this.collectHeredocBodies();
    return { type: TokenType.NEWLINE, value: '\n', position: start };
  }

  /**
   * Delimiter word right after `<<` / `<<-`: a quoted ('EOF' / "EOF") or
   * bare word. Returns null when the operator has no delimiter (a syntax
   * error the parser reports when its redirection target is missing).
   */
  private scanHeredocDelimiter(): { value: string; quoted: boolean } | null {
    if (this.isAtEnd()) return null;
    const ch = this.peek();
    if (ch === "'" || ch === '"') {
      const quote = ch;
      this.advance();
      let value = '';
      while (!this.isAtEnd() && this.peek() !== quote) {
        value += this.peek();
        this.advance();
      }
      if (!this.isAtEnd()) this.advance(); // closing quote
      return value.length > 0 ? { value, quoted: true } : null;
    }
    let value = '';
    let quoted = false;
    while (!this.isAtEnd() && !' \t\n|&;<>()'.includes(this.peek())) {
      // A backslash-escaped delimiter (\EOF) also disables expansion.
      if (this.peek() === '\\') {
        quoted = true;
        this.advance();
        if (this.isAtEnd()) break;
      }
      value += this.peek();
      this.advance();
    }
    return value.length > 0 ? { value, quoted } : null;
  }

  /**
   * Consume the heredoc bodies queued on the line that just ended, in
   * order, filling each operator's body token. The delimiter line itself
   * is swallowed. `<<-` strips leading tabs from body and delimiter
   * lines, per bash.
   */
  private collectHeredocBodies(): void {
    const pending = this.pendingHeredocs;
    this.pendingHeredocs = [];
    let exhausted: number | null = null;
    for (const h of pending) {
      const openedOn = exhausted ?? h.line;
      const start = this.pos;
      const bodyLines: string[] = [];
      let closed = false;
      while (!this.isAtEnd()) {
        let lineEnd = this.input.indexOf('\n', this.pos);
        if (lineEnd === -1) lineEnd = this.input.length;
        const rawLine = this.input.slice(this.pos, lineEnd);
        const line = h.stripTabs ? rawLine.replace(/^\t+/, '') : rawLine;
        // Advance past the line (and its newline, if present).
        while (this.pos < lineEnd) this.advance();
        if (!this.isAtEnd()) this.advance();
        if (line.trim() === h.delimiter) { closed = true; break; }
        bodyLines.push(line);
      }
      if (!closed) {
        const reportedLine = this.line - (this.input.endsWith('\n') ? 1 : 0);
        exhausted = reportedLine;
        this.warnings.push({ line: h.line, reportedLine, text: `warning: here-document at line ${openedOn} delimited by end-of-file (wanted \`${h.delimiter}')` });
      }
      h.bodyToken.value = bodyLines.join('\n');
      h.bodyToken.hereDocument = {
        delimiter: h.delimiter,
        quoted: h.bodyToken.type === TokenType.SINGLE_QUOTED,
        stripTabs: h.stripTabs,
        body: bodyLines.map((line) => `${line}\n`).join(''),
        start,
        end: this.pos,
      };
    }
  }

  // ─── Helpers ───────────────────────────────────────────────────

  private isAtEnd(): boolean { return this.pos >= this.input.length; }
  private peek(): string { return this.input[this.pos]; }
  private peekAt(offset: number): string | undefined { return this.input[this.pos + offset]; }

  private position(): SourcePosition {
    return { offset: this.pos, line: this.line, column: this.column };
  }

  private advance(): void {
    if (this.input[this.pos] === '\n') {
      this.line++;
      this.column = 1;
    } else {
      this.column++;
    }
    this.pos++;
  }

  private advance1(type: TokenType): Token {
    const start = this.position();
    const value = this.peek();
    this.advance();
    return { type, value, position: start };
  }

  private makeToken(type: TokenType, value: string): Token {
    return { type, value, position: this.position() };
  }

  /** `\<newline>` outside a word is a line continuation: both characters
   *  vanish, unlike a bare `\n` which is a significant statement
   *  separator — this is what lets `cmd1 && \` + newline + `cmd2` read
   *  as one logical line, a common real-world script formatting idiom. */
  private skipSpacesAndTabs(): void {
    while (!this.isAtEnd()) {
      const ch = this.peek();
      if (ch === ' ' || ch === '\t') { this.advance(); continue; }
      if (ch === '\\' && this.peekAt(1) === '\n') { this.advance(); this.advance(); continue; }
      break;
    }
  }

  private isWhitespace(ch: string): boolean { return ch === ' ' || ch === '\t' || ch === '\n'; }
  private isDigit(ch: string): boolean { return ch >= '0' && ch <= '9'; }
  private isNameStart(ch: string): boolean { return /[A-Za-z_]/.test(ch); }
  private isNameChar(ch: string): boolean { return /[A-Za-z_0-9]/.test(ch); }

  private isValidName(s: string): boolean {
    return /^[A-Za-z_][A-Za-z_0-9]*$/.test(s);
  }

  private isOperatorStart(ch: string): boolean {
    return '|&;<>#\n`$"\'[]'.includes(ch);
  }
}
