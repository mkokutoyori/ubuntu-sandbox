/**
 * BashParser — Recursive descent parser for bash scripts.
 *
 * Consumes Token[] from BashLexer and produces a Program AST.
 * Grammar rules follow parser.out (PLY-generated LALR tables), but
 * implemented as a hand-written recursive descent parser for clarity.
 *
 * Grammar hierarchy:
 *   Program → CommandList → AndOrList → Pipeline → Command → ...
 */

import type { ShellProgram } from '@/bash/runtime/ShellInvocation';
import { TokenType, BASH_KEYWORDS, type Token, type SourcePosition } from '@/bash/lexer/Token';

/** Unary `[[ … ]]` operators (subset of POSIX `test` plus bash extras). */
const DB_UNARY_OPS = new Set([
  '-a','-b','-c','-d','-e','-f','-g','-h','-k','-L','-N','-O','-G',
  '-p','-r','-s','-S','-t','-u','-w','-x',
  '-n','-z','-v','-R',
]);

/** Binary `[[ … ]]` operators. `==` and `=` perform glob match; `=~` regex. */
const DB_BINARY_OPS = new Set([
  '=','==','!=','=~','<','>',
  '-eq','-ne','-lt','-le','-gt','-ge',
  '-nt','-ot','-ef',
]);

/** Commands whose argv may contain `name=(…)` declaration-style assignments. */
const DECLARATION_COMMANDS = new Set([
  'declare', 'typeset', 'local', 'readonly', 'export',
]);

function redirectStandardErrorIntoPipe(command: Command): void {
  command.redirections.push(makeRedirection('>&', makeLiteralWord('1'), 2));
}

function isDeclarationCommand(w: Word): boolean {
  if (w.type !== 'LiteralWord') return false;
  return DECLARATION_COMMANDS.has(w.value);
}
import { ParserError } from './ParserError';
import type {
  Program, CommandList, AndOrList, AndOrPart, Pipeline, Command, TimedAs,
  SimpleCommand, IfClause, ElifClause, ForClause, WhileClause, UntilClause,
  CaseClause, CaseItem, CaseTerminator, FunctionDef, BraceGroup, Subshell,
  DoubleBracket, DBExpr, ArithmeticCommand, CStyleForClause,
  Word, Assignment, Redirection, RedirectionOp,
} from './ASTNode';
import {
  makeProgram, makeCommandList, makeAndOrList, makePipeline,
  makeSimpleCommand, makeLiteralWord, makeAssignment, makeRedirection,
} from './ASTNode';

/**
 * Open compound-command context. The parser pushes one of these onto
 * `contextStack` while parsing the body of an `if`/`for`/`while`/`until`/
 * `case` so that reserved-word recognition (and therefore the
 * "compound-end" check) is context-sensitive — `done` only ends a
 * loop body, `fi` only ends an `if`, `esac` only ends a `case`, and
 * outside any of them all of these are just plain words.
 */
type ParseContext = 'if' | 'loop' | 'case';

const STRAY_RESERVED_WORDS: ReadonlySet<string> = new Set(['then', 'elif', 'else', 'fi', 'do', 'done', 'esac']);

const CLOSING_KEYWORDS: ReadonlySet<string> = new Set(['fi', 'done', 'esac', 'then', 'do']);

const OPERAND_REQUIRING_TOKENS: ReadonlySet<TokenType> = new Set([TokenType.LESS, TokenType.GREAT, TokenType.DGREAT, TokenType.LESSAND, TokenType.GREATAND, TokenType.FD_GREAT, TokenType.FD_DGREAT, TokenType.REDIR_OP, TokenType.HEREDOC, TokenType.HERESTRING]);
const OPERAND_REQUIRING_WORDS: ReadonlySet<string> = new Set(['for', 'case', 'select', 'function']);

export class BashParser {
  constructor(private readonly dialect: ShellProgram = 'bash') {}

  private tokens: Token[] = [];
  private pos: number = 0;
  /** Stack of open compound contexts; the top governs which reserved words terminate. */
  private contextStack: ParseContext[] = [];
  private closerStack: string[] = [];

  /**
   * Parse a token stream into a Program AST.
   */
  parse(tokens: Token[]): Program {
    this.tokens = tokens;
    this.pos = 0;

    this.skipNewlines();
    const body = this.parseCommandList();
    this.skipNewlines();

    if (!this.isAtEnd()) throw this.unexpected(this.peek());

    return makeProgram(body, tokens[0]?.position);
  }

  parseRecovering(tokens: Token[], limitLine = Infinity): { program: Program; error: ParserError | null; resumeLine: number } {
    this.tokens = tokens;
    this.pos = 0;
    this.contextStack = [];
    this.closerStack = [];
    const commands: AndOrList[] = [];
    const endLines: number[] = [];
    const inputEnds: Array<number | undefined> = [];
    let error: ParserError | null = null;
    let startLine = 1;
    try {
      this.skipNewlines();
      while (!this.isAtEnd()) {
        startLine = this.peek().position.line;
        commands.push(this.parseAndOrList());
        this.markBackgroundIfAmp(commands);
        endLines.push(this.tokens[Math.max(0, this.pos - 1)].position.line);
        const lineEnd = this.check(TokenType.SEMI) || this.check(TokenType.AMP) ? this.pos + 1 : this.pos;
        inputEnds.push(this.tokens[lineEnd]?.type === TokenType.NEWLINE ? (this.tokens[lineEnd + 1]?.position.line ?? Infinity) - 1 : undefined);
        if (!this.matchSeparator()) {
          if (!this.isAtEnd()) throw this.unexpected(this.peek());
          break;
        }
        if (this.check(TokenType.SEMI) || this.check(TokenType.AMP)) throw this.unexpected(this.peek());
      }
    } catch (e) {
      if (!(e instanceof ParserError)) throw e;
      error = e;
    }
    const parseFailedAt = error === null ? Infinity
      : error.detail.token?.type === TokenType.EOF && error.detail.insideHeader !== true ? startLine : error.position.line;
    const failedAt = Math.min(parseFailedAt, limitLine);
    let groupEnd = Infinity;
    for (let index = commands.length - 1; index >= 0; index--) {
      groupEnd = inputEnds[index] ?? groupEnd;
      commands[index].inputEnd = groupEnd;
    }
    const complete = commands.filter((_, index) => endLines[index] < failedAt);
    const position = tokens[0]?.position;
    const resumeLine = complete.length === 0 ? (position?.line ?? 1) : endLines[complete.length - 1] + 1;
    return { program: makeProgram(makeCommandList(complete, position), position), error, resumeLine };
  }

  private unexpected(token: Token, expecting?: string): ParserError {
    const index = this.tokens.indexOf(token);
    const functionHeader = token.type === TokenType.LPAREN && index > 0 && (this.tokens[index - 1].type === TokenType.WORD || this.tokens[index - 1].type === TokenType.LBRACKET);
    const following = this.tokens[index + 1];
    const previous = index > 0 ? this.tokens[index - 1] : undefined;
    const operandMissing = token.type === TokenType.EOF && previous !== undefined
      && (OPERAND_REQUIRING_TOKENS.has(previous.type) || (previous.type === TokenType.WORD && OPERAND_REQUIRING_WORDS.has(previous.value)));
    const atEnd: Token = operandMissing ? { ...token, type: TokenType.NEWLINE, value: 'newline' } : token;
    const reported = functionHeader && following !== undefined && (following.type === TokenType.NEWLINE || following.type === TokenType.EOF) ? following : atEnd;
    const wordAfterHeader = functionHeader && following !== undefined && (following.type === TokenType.WORD || following.type === TokenType.RBRACKET);
    const closing = expecting ?? (wordAfterHeader || (functionHeader && reported.type === TokenType.EOF) ? ')' : (reported.type === TokenType.EOF ? this.closerStack[this.closerStack.length - 1] : undefined));
    return new ParserError(`Unexpected token '${reported.value}'`, reported.position, {
      token: reported, ...(closing === undefined ? {} : { expecting: closing }), ...(wordAfterHeader ? { asWord: true } : {}), ...(functionHeader ? { insideHeader: true } : {}),
    });
  }

  private parseCompoundList(): CommandList {
    const list = this.parseCommandList();
    if (list.commands.length === 0) throw this.unexpected(this.peek());
    return list;
  }

  // ─── Command List (Grammar Rules 3-6, 63-66) ──────────────────

  private parseCommandList(): CommandList {
    const pos = this.peek().position;
    const commands: AndOrList[] = [];

    this.skipNewlines();
    if (this.isAtEnd() || this.isCompoundEnd()) {
      return makeCommandList(commands, pos);
    }

    commands.push(this.parseAndOrList());
    this.markBackgroundIfAmp(commands);

    while (this.matchSeparator()) {
      this.skipNewlines();
      if (this.isAtEnd() || this.isCompoundEnd()) break;
      if (this.check(TokenType.SEMI) || this.check(TokenType.AMP)) throw this.unexpected(this.peek());
      commands.push(this.parseAndOrList());
      this.markBackgroundIfAmp(commands);
    }

    return makeCommandList(commands, pos);
  }

  private markBackgroundIfAmp(commands: AndOrList[]): void {
    if (this.check(TokenType.AMP)) {
      commands[commands.length - 1].background = true;
    }
    if (this.check(TokenType.NEWLINE)) commands[commands.length - 1].newlineAfter = true;
  }

  // ─── And/Or List (Grammar Rules 7-9) ──────────────────────────

  private parseAndOrList(): AndOrList {
    const pos = this.peek().position;
    const firstPipeline = this.parsePipeline();
    const rest: AndOrPart[] = [];

    while (this.check(TokenType.AND_IF) || this.check(TokenType.OR_IF)) {
      const op = this.advance().value as '&&' | '||';
      this.skipNewlines();
      rest.push({ operator: op, pipeline: this.parsePipeline() });
    }

    return makeAndOrList(firstPipeline, rest, pos);
  }

  // ─── Pipeline (Grammar Rules 10-11) ───────────────────────────

  private parsePipeline(): Pipeline {
    const pos = this.peek().position;
    let negated = false;
    let timed: TimedAs | undefined;
    for (;;) {
      if (this.checkWord('!') && this.canStartCommand(this.peekAt(1))) {
        negated = !negated;
        this.advance();
      } else if (this.dialect === 'bash' && this.checkWord('time')) {
        timed = this.parseTimeSpecification() ?? timed ?? 'shell';
      } else {
        break;
      }
    }
    if (timed !== undefined && this.atListTerminator()) return { ...makePipeline([makeSimpleCommand([])], pos), timed };
    const commands: Command[] = [this.parseCommand()];

    while (this.check(TokenType.PIPE)) {
      if (this.advance().value === '|&') redirectStandardErrorIntoPipe(commands[commands.length - 1]);
      this.skipNewlines();
      commands.push(this.parseCommand());
    }

    const pipeline = makePipeline(commands, pos);
    if (negated) pipeline.negated = true;
    if (timed !== undefined) pipeline.timed = timed;
    return pipeline;
  }

  private atListTerminator(): boolean {
    return !this.canStartCommand(this.peek()) || this.check(TokenType.RPAREN) || this.check(TokenType.RBRACE);
  }

  private parseTimeSpecification(): TimedAs | undefined {
    this.advance();
    let posix = false;
    for (const option of ['-p', '--']) {
      if (!this.checkWord(option)) continue;
      posix = true;
      this.advance();
    }
    return posix ? 'posix' : undefined;
  }

  private canStartCommand(tok: Token | undefined): boolean {
    if (!tok) return false;
    return tok.type !== TokenType.NEWLINE
      && tok.type !== TokenType.EOF
      && tok.type !== TokenType.SEMI
      && tok.type !== TokenType.AMP
      && tok.type !== TokenType.PIPE
      && tok.type !== TokenType.AND_IF
      && tok.type !== TokenType.OR_IF;
  }

  // ─── Command (Grammar Rules 12-15) ────────────────────────────

  private parseCommand(): Command {
    // Function definition: WORD () { ... }
    if (this.isFunctionDef()) return this.parseFunctionDef();
    // Compound commands
    if (this.checkWord('if')) return this.parseIfClause();
    if (this.checkWord('for') || (this.dialect === 'bash' && this.checkWord('select'))) return this.parseForClause();
    if (this.checkWord('while')) return this.parseWhileClause();
    if (this.checkWord('until')) return this.parseUntilClause();
    if (this.checkWord('case')) return this.parseCaseClause();
    if (this.dialect === 'bash' && this.checkWord('function')) return this.parseFunctionDef();
    if (this.check(TokenType.LBRACE)) return this.parseBraceGroup();
    if (this.check(TokenType.DLBRACKET)) return this.parseDoubleBracket();
    if (this.check(TokenType.ARITH_CMD)) return this.parseArithmeticCommand();
    if (this.check(TokenType.LPAREN)) return this.parseSubshell();

    if (this.check(TokenType.WORD) && STRAY_RESERVED_WORDS.has(this.peek().value)) throw this.unexpected(this.peek());

    return this.parseSimpleCommand();
  }

  /** Look at the token N positions ahead of the cursor. */
  private peekAt(offset: number): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  // ─── Simple Command (Grammar Rules 16-29) ─────────────────────

  private parseSimpleCommand(): SimpleCommand {
    const pos = this.peek().position;
    const assignments: Assignment[] = [];
    const words: Word[] = [];
    const redirections: Redirection[] = [];

    // Parse leading assignments and redirections (cmd_prefix)
    while (!this.isAtEnd()) {
      if (this.check(TokenType.ASSIGNMENT_WORD) && words.length === 0) {
        assignments.push(this.parseAssignment());
      } else if (this.isRedirectionStart()) {
        redirections.push(this.parseRedirection());
      } else {
        break;
      }
    }

    // Parse command word and suffix (cmd_word + cmd_suffix). After the
    // command name is bound, `declare` / `local` / `readonly` / `export`
    // / `typeset` accept `name=(…)` array-literal arguments in place of
    // ordinary words — match that by routing ASSIGNMENT_WORDs through
    // parseAssignment when the head word is one of those declaration
    // commands.
    while (!this.isAtEnd()) {
      if (words.length > 0 && this.isRedirectionStart()) {
        redirections.push(this.parseRedirection());
        continue;
      }
      if (words.length > 0 && (this.check(TokenType.LBRACE) || this.check(TokenType.RBRACE))) {
        words.push(this.parseWord());
        continue;
      }
      if (!this.isWordToken() || (words.length === 0 && this.isCompoundEnd())) break;
      if (this.check(TokenType.ASSIGNMENT_WORD)
          && words.length > 0
          && isDeclarationCommand(words[0])) {
        assignments.push({ ...this.parseAssignment(), operand: true });
        continue;
      }
      words.push(this.parseWord());
    }

    if (words.length === 0 && assignments.length === 0 && redirections.length === 0) throw this.unexpected(this.peek());

    return makeSimpleCommand(words, assignments, redirections, pos);
  }

  // ─── If Clause (Grammar Rules 40-45) ──────────────────────────

  private parseIfClause(): IfClause {
    const pos = this.peek().position;
    this.expectWord('if');
    this.skipNewlines();
    return this.withContext('if', () => {
      const condition = this.withCloser('then', () => this.parseCompoundList());
      this.skipNewlines();
      this.expectWord('then');
      this.skipNewlines();

      const thenBody = this.withCloser('fi', () => this.parseCompoundList());
      this.skipNewlines();

      const elifClauses: ElifClause[] = [];
      while (this.checkWord('elif')) {
        this.advance();
        this.skipNewlines();
        const elifCondition = this.withCloser('then', () => this.parseCompoundList());
        this.skipNewlines();
        this.expectWord('then');
        this.skipNewlines();
        const elifBody = this.withCloser('fi', () => this.parseCompoundList());
        this.skipNewlines();
        elifClauses.push({ condition: elifCondition, body: elifBody });
      }

      let elseBody: CommandList | null = null;
      if (this.checkWord('else')) {
        this.advance();
        this.skipNewlines();
        elseBody = this.withCloser('fi', () => this.parseCompoundList());
        this.skipNewlines();
      }

      this.expectWord('fi');

      const redirections = this.parseTrailingRedirections();
      return { type: 'IfClause', condition, thenBody, elifClauses, elseBody, redirections, position: pos };
    });
  }

  // ─── For Clause (Grammar Rules 46-47) ─────────────────────────

  private parseForClause(): ForClause | CStyleForClause {
    const pos = this.peek().position;
    const select = this.checkWord('select');
    this.expectWord(select ? 'select' : 'for');
    this.skipNewlines();

    // `for ((init; cond; update))` C-style form.
    if (this.check(TokenType.ARITH_CMD)) return this.parseCStyleForClause(pos);

    const varTok = this.advance();
    if (this.dialect === 'dash' && (varTok.type !== TokenType.WORD || !/^[A-Za-z_]\w*$/.test(varTok.value))) {
      throw new ParserError('Bad for loop variable', varTok.position, { token: varTok, dash: 'Bad for loop variable' });
    }
    if (varTok.type !== TokenType.WORD) {
      throw this.unexpected(varTok);
    }
    const variable = varTok.value;
    this.skipNewlines();

    let words: Word[] | null = null;
    if (this.checkWord('in')) {
      this.advance();
      words = [];
      while (!this.isAtEnd() && (this.isWordToken() || this.check(TokenType.LBRACE) || this.check(TokenType.RBRACE)) && !this.checkWord('do') && !this.check(TokenType.SEMI) && !this.check(TokenType.NEWLINE)) {
        words.push(this.parseWord());
      }
    }

    this.matchSeparator();
    this.skipNewlines();
    return this.withContext('loop', () => {
      this.expectWord('do');
      this.skipNewlines();
      const body = this.withCloser('done', () => this.parseCompoundList());
      this.skipNewlines();
      this.expectWord('done');
      const redirections = this.parseTrailingRedirections();
      return { type: 'ForClause', variable, words, body, redirections, select: select || undefined, position: pos };
    });
  }

  // ─── While Clause (Grammar Rule 48) ───────────────────────────

  private parseWhileClause(): WhileClause {
    const pos = this.peek().position;
    this.expectWord('while');
    this.skipNewlines();
    return this.withContext('loop', () => {
      const condition = this.withCloser('do', () => this.parseCompoundList());
      this.skipNewlines();
      this.expectWord('do');
      this.skipNewlines();
      const body = this.withCloser('done', () => this.parseCompoundList());
      this.skipNewlines();
      this.expectWord('done');
      const redirections = this.parseTrailingRedirections();
      return { type: 'WhileClause', condition, body, redirections, position: pos };
    });
  }

  // ─── Until Clause (Grammar Rule 49) ───────────────────────────

  private parseUntilClause(): UntilClause {
    const pos = this.peek().position;
    this.expectWord('until');
    this.skipNewlines();
    return this.withContext('loop', () => {
      const condition = this.withCloser('do', () => this.parseCompoundList());
      this.skipNewlines();
      this.expectWord('do');
      this.skipNewlines();
      const body = this.withCloser('done', () => this.parseCompoundList());
      this.skipNewlines();
      this.expectWord('done');
      const redirections = this.parseTrailingRedirections();
      return { type: 'UntilClause', condition, body, redirections, position: pos };
    });
  }

  // ─── Case Clause (Grammar Rules 50-58) ────────────────────────

  private parseCaseClause(): CaseClause {
    const pos = this.peek().position;
    this.expectWord('case');
    const word = this.parseWord();
    this.skipNewlines();
    this.expectWord('in');
    this.skipNewlines();
    return this.withContext('case', () => {
      const items: CaseItem[] = [];
      while (!this.isAtEnd() && !this.checkWord('esac')) {
        items.push(this.parseCaseItem());
        this.skipNewlines();
      }
      if (this.isAtEnd()) throw this.unexpected(this.peek(), ')');
      this.expectWord('esac');
      const redirections = this.parseTrailingRedirections();
      return { type: 'CaseClause', word, items, redirections, position: pos };
    });
  }

  private parseCaseItem(): CaseItem {
    // Optional leading (
    if (this.check(TokenType.LPAREN)) this.advance();

    const patterns: Word[] = [this.parseWord()];
    while (this.check(TokenType.PIPE)) {
      this.advance();
      patterns.push(this.parseWord());
    }

    this.expect(TokenType.RPAREN);
    this.skipNewlines();
    if (this.isAtEnd()) throw this.unexpected(this.peek(), ';;');

    let body: CommandList | null = null;
    if (!this.isCaseTerminator() && !this.checkWord('esac')) {
      body = this.withCloser(';;', () => this.parseCommandList());
      if (this.isAtEnd() || (this.dialect === 'dash' && this.check(TokenType.RPAREN))) throw this.unexpected(this.peek(), ';;');
    }

    let terminator: CaseTerminator = ';;';
    if (this.isCaseTerminator()) {
      terminator = this.advance().value as CaseTerminator;
    }
    this.skipNewlines();

    return { patterns, body, terminator };
  }

  private isCaseTerminator(): boolean {
    return this.check(TokenType.DSEMI)
      || this.check(TokenType.SEMI_AMP)
      || this.check(TokenType.DSEMI_AMP);
  }

  // ─── Function Definition (Grammar Rules 59-62) ────────────────

  private parseFunctionDef(): FunctionDef {
    const pos = this.peek().position;
    let name: string;

    if (this.checkWord('function')) {
      this.advance();
      this.skipNewlines();
      name = this.advance().value;
      // Optional ()
      if (this.check(TokenType.LPAREN)) {
        this.advance();
        this.expect(TokenType.RPAREN);
      }
    } else {
      // name() form
      name = this.advance().value;
      this.expect(TokenType.LPAREN);
      this.expect(TokenType.RPAREN);
    }

    this.skipNewlines();
    const body = this.parseCommand();

    const redirections = this.parseTrailingRedirections();
    return { type: 'FunctionDef', name, body, redirections, position: pos };
  }

  // ─── Brace Group & Subshell (Grammar Rules 37-38) ─────────────

  private parseBraceGroup(): BraceGroup {
    const pos = this.peek().position;
    this.expect(TokenType.LBRACE);
    this.skipNewlines();
    const body = this.withCloser('}', () => this.parseCompoundList());
    this.skipNewlines();
    this.expect(TokenType.RBRACE);
    const redirections = this.parseTrailingRedirections();
    return { type: 'BraceGroup', body, redirections, position: pos };
  }

  private parseSubshell(): Subshell {
    const pos = this.peek().position;
    this.expect(TokenType.LPAREN);
    this.skipNewlines();
    const body = this.withCloser(')', () => this.parseCompoundList());
    this.skipNewlines();
    this.expect(TokenType.RPAREN);
    const redirections = this.parseTrailingRedirections();
    return { type: 'Subshell', body, redirections, position: pos };
  }

  // ─── [[ … ]] Extended Test ────────────────────────────────────

  /**
   * Parse the body between `[[` and `]]` into a `DBExpr` tree. We let
   * bash's "no word splitting / no glob" semantics fall out for free
   * because the interpreter walks the tree directly — `expandWord` runs
   * once per primary operand and the result feeds the comparator
   * without re-passing through `expandWords`.
   *
   * `&&` / `||` here are boolean operators, NOT command separators —
   * the lexer hands us AND_IF/OR_IF tokens but inside this scope we
   * give them their boolean meaning.
   */
  private parseDoubleBracket(): DoubleBracket {
    const pos = this.peek().position;
    this.expect(TokenType.DLBRACKET);
    const expr = this.parseDBExpr();
    this.expect(TokenType.DRBRACKET);
    return { type: 'DoubleBracket', expr, redirections: this.parseTrailingRedirections(), position: pos };
  }

  private parseDBExpr(): DBExpr {
    let left = this.parseDBAnd();
    while (this.check(TokenType.OR_IF)) {
      this.advance();
      const right = this.parseDBAnd();
      left = { kind: 'or', left, right };
    }
    return left;
  }

  private parseDBAnd(): DBExpr {
    let left = this.parseDBNot();
    while (this.check(TokenType.AND_IF)) {
      this.advance();
      const right = this.parseDBNot();
      left = { kind: 'and', left, right };
    }
    return left;
  }

  private parseDBNot(): DBExpr {
    if (this.peek().type === TokenType.WORD && this.peek().value === '!') {
      this.advance();
      return { kind: 'not', expr: this.parseDBNot() };
    }
    return this.parseDBPrimary();
  }

  private parseDBPrimary(): DBExpr {
    if (this.check(TokenType.LPAREN)) {
      this.advance();
      const inner = this.parseDBExpr();
      this.expect(TokenType.RPAREN);
      return { ...inner, parenthesized: true };
    }
    // Lookahead for `WORD OP WORD` (binary) or `OP WORD` (unary).
    const first = this.peek();
    const second = this.peekAt(1);
    // Unary form: `-e file`, `-z str`, …
    if (first.type === TokenType.WORD && /^-[a-zA-Z]$/.test(first.value)
        && DB_UNARY_OPS.has(first.value)) {
      this.advance();
      if (this.check(TokenType.DRBRACKET)) throw new ParserError('missing operand', this.peek().position, { token: this.peek(), conditional: 'unary' });
      const arg = this.parseWord();
      return { kind: 'unary', op: first.value, arg };
    }
    // Binary form: peek ahead for an operator token.
    if (this.check(TokenType.DRBRACKET)) throw this.unexpected(this.peek());
    const lhs = this.parseWord();
    const opTok = this.peek();
    if (opTok && DB_BINARY_OPS.has(opTok.value)) {
      this.advance();
      if (this.check(TokenType.DRBRACKET)) throw new ParserError('missing operand', this.peek().position, { token: this.peek(), conditional: 'binary' });
      const rhs = opTok.value === '=~' ? this.parseRegexOperand() : this.parseWord();
      return { kind: 'binary', op: opTok.value, lhs, rhs };
    }
    // Lone operand — truthy iff the expanded string is non-empty.
    return { kind: 'lit', word: lhs };
  }

  private static readonly REGEX_STOP_TOKENS = new Set([
    TokenType.DRBRACKET, TokenType.AND_IF, TokenType.OR_IF,
    TokenType.NEWLINE, TokenType.EOF,
  ]);

  private parseRegexOperand(): Word {
    const pos = this.peek().position;
    const parts: Word[] = [];
    let first = true;
    while (!this.isAtEnd()) {
      const tok = this.peek();
      if (BashParser.REGEX_STOP_TOKENS.has(tok.type)) break;
      if (!first && !tok.adjacent) break;
      first = false;
      if (this.isWordToken()) {
        parts.push(this.parseWordAtom());
      } else {
        parts.push(makeLiteralWord(tok.value, tok.position));
        this.advance();
      }
    }
    if (parts.length === 0) {
      throw new ParserError('Expected a pattern after =~', pos);
    }
    if (parts.length === 1) return parts[0];
    return { type: 'CompoundWord', parts, position: pos };
  }

  // ─── (( arithmetic command )) ────────────────────────────────

  /**
   * Parse `((expr))`. We consume two adjacent `(` tokens, then read
   * everything up to the matching `))`, joined into a single string
   * that the existing arithmetic evaluator can evaluate at run time.
   */
  private parseArithmeticCommand(): ArithmeticCommand {
    const token = this.advance();
    return { type: 'ArithmeticCommand', expression: token.value.trim(), raw: token.value, redirections: this.parseTrailingRedirections(), position: token.position };
  }

  // ─── for ((init; cond; update)) ──────────────────────────────

  private parseCStyleForClause(pos: SourcePosition | undefined): CStyleForClause {
    const segments: string[] = [''];
    let depth = 0;
    for (const character of this.advance().value) {
      if (character === '(') depth++;
      else if (character === ')') depth--;
      if (character === ';' && depth === 0 && segments.length < 3) segments.push('');
      else segments[segments.length - 1] += character;
    }
    const [init, cond, update] = [...segments, '', ''].slice(0, 3).map(s => s.trimStart() || '1');
    this.matchSeparator();
    this.skipNewlines();
    return this.withContext('loop', () => {
      this.expectWord('do');
      this.skipNewlines();
      const body = this.withCloser('done', () => this.parseCompoundList());
      this.skipNewlines();
      this.expectWord('done');
      return { type: 'CStyleForClause', init, cond, update, body, redirections: this.parseTrailingRedirections(), position: pos };
    });
  }

  // ─── Word Parsing ─────────────────────────────────────────────

  /**
   * Parse a word, fusing any immediately-adjacent atoms into a single
   * {@link CompoundWord}. This is how `name='a b'`, `pre"$x"post` and
   * `foo'bar'` become one shell word rather than several.
   */
  private parseWord(): Word {
    const first = this.parseWordAtom();
    if (this.isAtEnd() || !this.peek().adjacent || !this.isWordToken() || this.isCompoundEnd()) {
      return first;
    }
    const parts: Word[] = [first];
    while (!this.isAtEnd() && this.peek().adjacent && this.isWordToken() && !this.isCompoundEnd()) {
      parts.push(this.parseWordAtom());
    }
    return { type: 'CompoundWord', parts, position: first.position };
  }

  /** Parse exactly one word token into its Word AST node. */
  private parseWordAtom(): Word {
    const tok = this.advance();
    const pos = tok.position;

    switch (tok.type) {
      case TokenType.WORD:
        return makeLiteralWord(tok.value, pos);
      case TokenType.SINGLE_QUOTED:
        return { type: 'SingleQuotedWord', value: tok.value, position: pos };
      case TokenType.DOUBLE_QUOTED:
        return { type: 'DoubleQuotedWord', parts: [{ type: 'text', value: tok.value }], position: pos };
      case TokenType.VAR_SIMPLE:
        return { type: 'VariableRef', name: tok.value, braced: false, position: pos };
      case TokenType.VAR_BRACED:
        return this.parseBracedVar(tok.value, pos);
      case TokenType.VAR_SPECIAL:
        return { type: 'VariableRef', name: tok.value, braced: false, position: pos };
      case TokenType.CMD_SUB:
        return { type: 'CommandSubstitution', command: tok.value, backtick: false, position: pos };
      case TokenType.CMD_SUB_BACKTICK:
        return { type: 'CommandSubstitution', command: tok.value, backtick: true, position: pos };
      case TokenType.ARITH_SUB:
        return { type: 'ArithmeticSubstitution', expression: tok.value, position: pos };
      case TokenType.PROC_SUB_IN:
        return { type: 'ProcessSubstitution', direction: 'in', command: tok.value, position: pos };
      case TokenType.PROC_SUB_OUT:
        return { type: 'ProcessSubstitution', direction: 'out', command: tok.value, position: pos };
      case TokenType.NUMBER:
        return makeLiteralWord(tok.value, pos);
      case TokenType.ASSIGNMENT_WORD:
        // Treated as word in suffix position
        return makeLiteralWord(tok.value, pos);
      case TokenType.LBRACKET:
      case TokenType.RBRACKET:
      case TokenType.LBRACE:
      case TokenType.RBRACE:
      case TokenType.DLBRACKET:
      case TokenType.DRBRACKET:
        return makeLiteralWord(tok.value, pos);
      default:
        throw this.unexpected(tok);
    }
  }

  private parseBracedVar(content: string, pos: SourcePosition | undefined): Word {
    const transform = content.match(/^(\w+)(@[a-zA-Z]+)$/);
    if (transform) {
      return {
        type: 'VariableRef', name: transform[1], braced: true,
        modifier: transform[2], position: pos,
      };
    }
    // ${VAR}, ${VAR:-default}, ${VAR:+alt}, ${VAR:=val}, ${#VAR}
    const modifierMatch = content.match(/^(\w+)(:-|:=|:\+|:|\+|-|=)(.*)$/);
    if (modifierMatch) {
      return {
        type: 'VariableRef', name: modifierMatch[1], braced: true,
        modifier: modifierMatch[2] + modifierMatch[3], position: pos,
      };
    }
    if (content.startsWith('#')) {
      return {
        type: 'VariableRef', name: content.slice(1), braced: true,
        length: true, position: pos,
      };
    }
    const opMatch = content.match(/^([A-Za-z_][A-Za-z_0-9]*|[0-9]+)([#%/^,].*)$/s);
    if (opMatch) {
      return {
        type: 'VariableRef', name: opMatch[1], braced: true,
        modifier: opMatch[2], position: pos,
      };
    }
    // `${arr[expr]}` and trailing-modifier chains (`[0]:-def`, `[@]:1:2`):
    // carry the whole subscript-plus-tail as the modifier so the runtime's
    // expandArrayAccess serves the unquoted path exactly like the quoted one.
    const arrayMatch = content.match(/^([A-Za-z_][A-Za-z_0-9]*)(\[.+)$/s);
    if (arrayMatch) {
      return {
        type: 'VariableRef', name: arrayMatch[1], braced: true,
        modifier: arrayMatch[2], position: pos,
      };
    }
    return { type: 'VariableRef', name: content, braced: true, position: pos };
  }

  // ─── Assignment Parsing ───────────────────────────────────────

  private parseAssignment(): Assignment {
    const tok = this.advance();
    const pos = tok.position;
    // The lexer marks `name+=…` and `name[k]=…` as ASSIGNMENT_WORD too.
    const eqIdx = tok.value.indexOf('=');
    const append = eqIdx > 0 && tok.value[eqIdx - 1] === '+';
    const lhs = tok.value.substring(0, append ? eqIdx - 1 : eqIdx);
    const rawValue = tok.value.substring(eqIdx + 1);

    // Split `name` from optional `[subscript]`.
    const head = lhs.match(/^([A-Za-z_][A-Za-z_0-9]*)(?:\[(.+)\])?$/s);
    const name = head ? head[1] : lhs;
    const subscript = head?.[2];

    // ── Array literal: `name=(elem1 elem2 …)` ────────────────────
    // Triggered when the RHS is empty (the lexer broke at `(`) and the
    // very next token is `(` with no intervening whitespace.
    if (this.dialect === 'bash' && rawValue === '' && this.check(TokenType.LPAREN) && this.peek().adjacent) {
      this.advance();                                       // consume `(`
      this.skipNewlines();
      const elements: Word[] = [];
      while (!this.isAtEnd() && !this.check(TokenType.RPAREN)) {
        if (this.isWordToken()) elements.push(this.parseWord());
        else this.advance();                                // skip stray whitespace / newlines
        this.skipNewlines();
      }
      if (this.isAtEnd()) throw new ParserError('unterminated array literal', pos, { closer: ')' });
      this.expect(TokenType.RPAREN);
      return { type: 'Assignment', name, value: null, arrayElements: elements, append, subscript, position: pos };
    }

    // Collect any adjacent (no-whitespace) tokens that continue the value.
    // This makes `ROOT=/srv/$1`, `OUT=$(date)foo`, `LIST="a b"$XS` parse
    // as a single compound assignment value rather than splitting after
    // the literal prefix.
    const parts: Word[] = [];
    if (rawValue) parts.push(makeLiteralWord(rawValue, pos));
    while (!this.isAtEnd() && this.peek().adjacent && this.isWordToken() && !this.isCompoundEnd()) {
      parts.push(this.parseWordAtom());
    }
    let value: Word | null = null;
    if (parts.length === 1) value = parts[0];
    else if (parts.length > 1) value = { type: 'CompoundWord', parts, position: pos };
    return { type: 'Assignment', name, value, append, subscript, position: pos };
  }

  // ─── Redirection Parsing ──────────────────────────────────────

  private parseRedirection(): Redirection {
    const tok = this.advance();
    const pos = tok.position;
    let fd: number | undefined;
    let op: RedirectionOp;

    switch (tok.type) {
      case TokenType.GREAT: op = '>'; break;
      case TokenType.DGREAT: op = '>>'; break;
      case TokenType.LESS: op = '<'; break;
      case TokenType.HEREDOC:
      case TokenType.HERESTRING: {
        const [, descriptor, operator] = /^(\d*)(<<<?)$/.exec(tok.value)!;
        fd = descriptor === '' ? undefined : parseInt(descriptor);
        op = operator as RedirectionOp;
        break;
      }
      case TokenType.LESSAND: op = '<&'; break;
      case TokenType.GREATAND: {
        const [, descriptor, source] = /^(\d*)>&(\d+-?|-)?$/.exec(tok.value)!;
        op = '>&';
        fd = descriptor === '' ? undefined : parseInt(descriptor);
        if (source !== undefined) return makeRedirection(op, makeLiteralWord(source, pos), fd, pos);
        break;
      }
      case TokenType.REDIR_OP: {
        const operator = /^(\d*)(&>>|&>|>\||<&|<>|<)(\d+-?|-)?$/.exec(tok.value);
        if (operator === null) throw new ParserError(`Unsupported redirection '${tok.value}'`, pos);
        fd = operator[1] === '' ? undefined : parseInt(operator[1]);
        op = operator[2] as RedirectionOp;
        if (operator[3] !== undefined) return makeRedirection(op, makeLiteralWord(operator[3], pos), fd, pos);
        break;
      }
      case TokenType.FD_GREAT: {
        const match = tok.value.match(/^(\d+)>$/);
        fd = match ? parseInt(match[1]) : undefined;
        op = '>';
        break;
      }
      case TokenType.FD_DGREAT: {
        const match = tok.value.match(/^(\d+)>>$/);
        fd = match ? parseInt(match[1]) : undefined;
        op = '>>';
        break;
      }
      default:
        throw new ParserError(`Expected redirection operator, got '${tok.value}'`, pos);
    }

    if (this.dialect === 'dash' && (op === '>&' || op === '<&') && this.check(TokenType.WORD) && !/^(?:\d+-?|-)$/.test(this.peek().value)) {
      throw new ParserError('Bad fd number', pos, { token: tok, dash: 'Bad fd number' });
    }

    if (!this.isWordToken()) throw this.unexpected(this.peek());
    const hereDocument = op === '<<' ? this.peek().hereDocument : undefined;
    const target = this.parseWord();
    const redirection = {
      ...makeRedirection(op, target, fd, pos),
      ...(tok.descriptorVariable === undefined ? {} : { descriptorVariable: tok.descriptorVariable }),
    };
    return hereDocument === undefined ? redirection : { ...redirection, hereDocument };
  }

  private parseTrailingRedirections(): Redirection[] {
    const redirections: Redirection[] = [];
    while (this.isRedirectionStart()) {
      redirections.push(this.parseRedirection());
    }
    return redirections;
  }

  // ─── Helpers ───────────────────────────────────────────────────

  private peek(): Token { return this.tokens[this.pos] || this.tokens[this.tokens.length - 1]; }

  private advance(): Token {
    const tok = this.tokens[this.pos];
    this.pos++;
    return tok;
  }

  private check(type: TokenType): boolean {
    return !this.isAtEnd() && this.peek().type === type;
  }

  private checkWord(word: string): boolean {
    return this.check(TokenType.WORD) && this.peek().value === word;
  }

  private expect(type: TokenType): Token {
    if (!this.check(type)) {
      const tok = this.peek();
      throw this.unexpected(tok, type === TokenType.RPAREN ? ')' : type === TokenType.RBRACE ? '}' : undefined);
    }
    return this.advance();
  }

  private expectWord(word: string): Token {
    if (!this.checkWord(word)) {
      const tok = this.peek();
      throw this.unexpected(tok, CLOSING_KEYWORDS.has(word) ? word : undefined);
    }
    return this.advance();
  }

  private isAtEnd(): boolean {
    return this.pos >= this.tokens.length || this.peek().type === TokenType.EOF;
  }

  private skipNewlines(): void {
    while (this.check(TokenType.NEWLINE)) this.advance();
  }

  private matchSeparator(): boolean {
    if (this.check(TokenType.SEMI) || this.check(TokenType.AMP) || this.check(TokenType.NEWLINE)) {
      this.advance();
      this.skipNewlines();
      return true;
    }
    return false;
  }

  /** Check if current token starts a redirection. */
  private isRedirectionStart(): boolean {
    if (this.isAtEnd()) return false;
    const t = this.peek().type;
    return t === TokenType.GREAT || t === TokenType.DGREAT || t === TokenType.LESS
      || t === TokenType.HEREDOC || t === TokenType.HERESTRING || t === TokenType.LESSAND
      || t === TokenType.GREATAND || t === TokenType.FD_GREAT || t === TokenType.FD_DGREAT
      || t === TokenType.REDIR_OP;
  }

  /** Check if current token could be part of a word. */
  private isWordToken(): boolean {
    if (this.isAtEnd()) return false;
    const t = this.peek().type;
    return t === TokenType.WORD || t === TokenType.SINGLE_QUOTED || t === TokenType.DOUBLE_QUOTED
      || t === TokenType.VAR_SIMPLE || t === TokenType.VAR_BRACED || t === TokenType.VAR_SPECIAL
      || t === TokenType.CMD_SUB || t === TokenType.CMD_SUB_BACKTICK || t === TokenType.ARITH_SUB
      || t === TokenType.PROC_SUB_IN || t === TokenType.PROC_SUB_OUT
      || t === TokenType.NUMBER || t === TokenType.ASSIGNMENT_WORD
      || t === TokenType.LBRACKET || t === TokenType.RBRACKET
      || t === TokenType.DLBRACKET || t === TokenType.DRBRACKET;
  }

  /**
   * Is the current token a compound-command terminator? Reserved-word
   * recognition is gated on `contextStack`: `done` ends a loop only
   * when one is open, `fi` ends an `if` only inside one, etc. This is
   * why bare `echo done` parses cleanly at the top level instead of
   * tripping over `done` as a stray keyword.
   *
   * `RBRACE`, `RPAREN`, and `DSEMI` are unambiguous operator tokens,
   * so they always terminate regardless of context.
   */
  private isCompoundEnd(): boolean {
    if (this.isAtEnd()) return false;
    const tok = this.peek();
    if (tok.type === TokenType.RBRACE || tok.type === TokenType.RPAREN || tok.type === TokenType.DSEMI
        || tok.type === TokenType.SEMI_AMP || tok.type === TokenType.DSEMI_AMP) {
      return true;
    }
    if (tok.type !== TokenType.WORD) return false;
    const v = tok.value;
    const top = this.contextStack[this.contextStack.length - 1];
    if (!top) return false;                  // no open compound → no reserved-word ends
    if (top === 'if')   return v === 'then' || v === 'elif' || v === 'else' || v === 'fi';
    if (top === 'loop') return v === 'do' || v === 'done';
    if (top === 'case') return v === 'esac';
    return false;
  }

  /** Run `fn` with `ctx` pushed on the context stack. */
  private withCloser<T>(closer: string, fn: () => T): T {
    this.closerStack.push(closer);
    try { return fn(); }
    finally { this.closerStack.pop(); }
  }

  private withContext<T>(ctx: ParseContext, fn: () => T): T {
    this.contextStack.push(ctx);
    try { return fn(); }
    finally { this.contextStack.pop(); }
  }

  /** Detect function definition: WORD ( ) */
  private isFunctionDef(): boolean {
    if (!this.check(TokenType.WORD)) return false;
    if (BASH_KEYWORDS.has(this.peek().value)) return false;
    // Look ahead for ()
    const saved = this.pos;
    this.pos++;
    const isFunc = this.check(TokenType.LPAREN) &&
      this.pos + 1 < this.tokens.length && this.tokens[this.pos + 1].type === TokenType.RPAREN;
    this.pos = saved;
    return isFunc;
  }
}
