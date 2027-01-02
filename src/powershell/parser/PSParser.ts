/**
 * PSParser — Recursive descent parser for PowerShell 5.1.
 *
 * Consumes PSToken[] from PSLexer and produces a PSProgram AST.
 *
 * Grammar summary:
 *   Program → StatementList EOF
 *   StatementList → (Statement (NEWLINE|SEMICOLON)*)*
 *   Statement → AssignmentStatement | PipelineStatement | compound-statement
 *   Pipeline → Command (PIPE Command)*
 *   Command → cmdName parameter* argument*
 *   Expression → unary, binary, member, index, cast, range, ...
 */

import { PSTokenType, PS_OPERATOR_PARAMS, PS_AMBIGUOUS_OPERATOR_PARAMS, tokenText } from '@/powershell/lexer/PSToken';
// PSTokenType.INCREMENT and PSTokenType.DECREMENT are used below
import type { PSToken, SourcePosition } from '@/powershell/lexer/PSToken';
import { PSParserError } from './PSParserError';
import {
  makeProgram, makeStatementList, makePipeline, makePipelineStatement,
  makeCommand, makeCommandParam, makeLiteral, makeVariable,
  makeAssignment, makeUnary, makeBinary, makeRange,
  makeMember, makeIndex, makeCast, makeScriptBlock,
  makeHashtable, makeArrayExpr, makeCommaList, makeIfStatement, makeFunctionDef,
  makeRedirection,
} from './PSASTNode';
import type {
  PSProgram, PSStatementList, PSStatement, PSPipelineStatement, PSPipeline,
  PSCommand, PSCommandParameter, PSAssignmentStatement,
  PSIfStatement, PSElseifClause, PSWhileStatement, PSDoWhileStatement,
  PSDoUntilStatement, PSForStatement, PSForeachStatement,
  PSSwitchStatement, PSSwitchClause, PSTryStatement, PSCatchClause,
  PSFunctionDefinition, PSReturnStatement, PSExitStatement, PSBreakStatement,
  PSContinueStatement, PSThrowStatement, PSTrapStatement,
  PSScriptBlock, PSParamBlock, PSParamDeclaration, PSAttribute,
  PSExpression, PSLiteralExpression, PSVariableExpression,
  PSBinaryExpression, PSBinaryOperator, PSUnaryOperator,
  PSHashtableExpression, PSHashtablePair, PSArrayExpression,
  PSPipelineExpression,
  PSRedirection, PSRedirectionOp,
  PSClassDefinition, PSClassMember, PSPropertyDeclaration, PSMethodDefinition, PSConstructorInitializer,
  PSEnumDefinition, PSEnumMember,
} from './PSASTNode';

// ─── Operator precedence (higher = tighter binding) ──────────────────────────

const PRECEDENCE: Record<string, number> = {
  '-or': 1, '-xor': 1, '-and': 1,
  '-band': 2, '-bor': 2, '-bxor': 2,
  '-shl': 5, '-shr': 5,
  '-eq': 5, '-ne': 5, '-gt': 5, '-ge': 5, '-lt': 5, '-le': 5,
  '-ceq': 5, '-cne': 5, '-cgt': 5, '-cge': 5, '-clt': 5, '-cle': 5,
  '-ieq': 5, '-ine': 5, '-igt': 5, '-ige': 5, '-ilt': 5, '-ile': 5,
  '-like': 5, '-notlike': 5, '-match': 5, '-notmatch': 5,
  '-clike': 5, '-cnotlike': 5, '-cmatch': 5, '-cnotmatch': 5,
  '-ilike': 5, '-inotlike': 5, '-imatch': 5, '-inotmatch': 5,
  '-contains': 5, '-notcontains': 5, '-in': 5, '-notin': 5,
  '-ccontains': 5, '-cnotcontains': 5, '-icontains': 5, '-inotcontains': 5,
  '-cin': 5, '-cnotin': 5, '-iin': 5, '-inotin': 5,
  '-is': 5, '-isnot': 5, '-as': 5,
  '-replace': 5, '-creplace': 5, '-ireplace': 5,
  '-split': 5, '-csplit': 5, '-isplit': 5,
  '-join': 5,
  '??': 7,
  '+': 9, '-': 9,
  '*': 10, '/': 10, '%': 10,
  '-f': 12,
  '..': 13,
  ',': 14,
};

const BAREWORD_LEADERS: ReadonlySet<PSTokenType> = new Set([
  PSTokenType.MODULO, PSTokenType.MULTIPLY, PSTokenType.DIVIDE,
]);

const BAREWORD_GLUE: ReadonlySet<PSTokenType> = new Set([
  PSTokenType.MODULO, PSTokenType.MULTIPLY, PSTokenType.DIVIDE,
  PSTokenType.DOT, PSTokenType.RANGE, PSTokenType.WORD, PSTokenType.NUMBER,
  PSTokenType.MINUS, PSTokenType.PLUS, PSTokenType.INCREMENT, PSTokenType.DECREMENT,
  PSTokenType.LBRACKET, PSTokenType.RBRACKET,
]);

const VARIABLE_TEXT_GLUE: ReadonlySet<PSTokenType> = new Set([
  PSTokenType.MODULO, PSTokenType.MULTIPLY, PSTokenType.DIVIDE, PSTokenType.WORD, PSTokenType.MINUS, PSTokenType.PLUS,
  PSTokenType.VARIABLE, PSTokenType.STRING_SINGLE, PSTokenType.STRING_DOUBLE,
]);

export class PSParser {
  private tokens: PSToken[] = [];
  private pos: number = 0;
  private source: string | null = null;
  /** Set to true inside @(...) so parseCommand() does not consume commas. */
  private insideArrayLiteral = false;

  // ─── Public API ────────────────────────────────────────────────────────────

  parse(tokens: PSToken[], source?: string): PSProgram {
    this.source = source ?? null;
    this.tokens = tokens;
    this.pos = 0;
    this.skipTerminators();
    // Top-level param() block (.ps1 files): `param([string]$X = "default")` at
    // the very top of the file binds caller args before the body runs.
    let paramBlock: PSParamBlock | null = null;
    const beforeAttributes = this.pos;
    while (this.check(PSTokenType.LBRACKET)
           && this.peekAt(1)?.type === PSTokenType.WORD) {
      this.skipBracketAttribute();
      this.skipTerminators();
    }
    if (!this.checkValue(PSTokenType.WORD, 'param')) this.pos = beforeAttributes;
    if (this.checkValue(PSTokenType.WORD, 'param')) {
      paramBlock = this.parseParamBlock();
      this.skipTerminators();
    }
    const body = this.parseStatementList();
    this.skipTerminators();
    if (!this.isAtEnd()) {
      throw this.unexpectedToken();
    }
    const program = makeProgram(body, tokens[0]?.position);
    program.paramBlock = paramBlock;
    return program;
  }

  private unexpectedToken(): PSParserError {
    const token = this.peek();
    const typed = token.end === undefined ? tokenText(token) : this.source?.slice(token.position.offset, token.end) ?? tokenText(token);
    return new PSParserError(`Unexpected token '${typed}' in expression or statement.`, token.position, typed.length, 'UnexpectedToken');
  }

  // ─── Statement List ────────────────────────────────────────────────────────

  parseStatementList(until?: () => boolean): PSStatementList {
    const pos = this.peek().position;
    const statements: PSStatement[] = [];
    this.skipTerminators();
    while (!this.isAtEnd() && !(until?.() ?? false)) {
      if (this.check(PSTokenType.RPAREN) || this.check(PSTokenType.RBRACE)) throw this.unexpectedToken();
      const prevPos = this.pos;
      statements.push(this.parseStatement());
      if (this.pos === prevPos) break; // infinite-loop guard
      this.skipTerminators();
    }
    return makeStatementList(statements, pos);
  }

  private parseAttributedTypeDefinition(): PSStatement | null {
    if (!this.check(PSTokenType.LBRACKET) || this.peekAt(1)?.type !== PSTokenType.WORD) return null;
    const saved = this.pos;
    const attributes: PSAttribute[] = [];
    try {
      while (this.check(PSTokenType.LBRACKET) && this.peekAt(1)?.type === PSTokenType.WORD) {
        attributes.push(this.parseBracketAttribute());
        this.skipTerminators();
      }
    } catch {
      this.pos = saved;
      return null;
    }
    if (this.checkValue(PSTokenType.WORD, 'enum')) {
      const definition = this.parseEnumDef();
      definition.attributes = attributes;
      return definition;
    }
    if (this.checkValue(PSTokenType.WORD, 'class')) return this.parseClassDef();
    this.pos = saved;
    return null;
  }

  // ─── Statement dispatcher ──────────────────────────────────────────────────

  private parseStatement(): PSStatement {
    let statement = this.parseSimpleStatement();
    while (this.check(PSTokenType.AND_AND) || this.check(PSTokenType.OR_OR)) {
      const operator = this.advance().value as '&&' | '||';
      this.skipNewlinesOnly();
      if (this.isAtEnd() || this.isTerminator()) {
        throw new PSParserError('A pipeline chain operator must be followed by a pipeline.', this.peek().position, 1, 'EmptyPipelineChainElement');
      }
      const right = this.parseSimpleStatement();
      statement = { type: 'PipelineChain', left: statement, operator, right, position: statement.position };
    }
    return statement;
  }

  private parseSimpleStatement(): PSStatement {
    const attributedType = this.parseAttributedTypeDefinition();
    if (attributedType !== null) return attributedType;
    const tok = this.peek();

    // ── Labeled loop: :label for/while/foreach/do ──
    if (tok.type === PSTokenType.WORD && tok.value === ':') {
      const labelTok = this.peekAt(1);
      const loopTok  = this.peekAt(2);
      if (labelTok && loopTok &&
          labelTok.type === PSTokenType.WORD &&
          loopTok.type  === PSTokenType.WORD &&
          ['for', 'while', 'foreach', 'do'].includes(loopTok.value)) {
        this.advance(); // consume ':'
        const label = this.advance().value; // consume label name
        let stmt: PSStatement;
        switch (this.peek().value) {
          case 'for':     stmt = this.parseForStatement();     break;
          case 'while':   stmt = this.parseWhileStatement();   break;
          case 'foreach': stmt = this.parseForeachStatement(); break;
          default:        stmt = this.parseDoStatement();      break;
        }
        (stmt as { label?: string }).label = label;
        return stmt;
      }
    }

    // ── Keyword-driven compound statements ──
    if (tok.type === PSTokenType.WORD) {
      switch (tok.value) {
        case 'if':        return this.parseIfStatement();
        case 'while':     return this.parseWhileStatement();
        case 'do':        return this.parseDoStatement();
        case 'for':       return this.parseForStatement();
        case 'foreach':   return this.parseForeachStatement();
        case 'switch':    return this.parseSwitchStatement();
        case 'try':       return this.parseTryStatement();
        case 'function':
        case 'filter':
        case 'workflow':
        case 'configuration': return this.parseFunctionDef();
        case 'class':     return this.parseClassDef();
        case 'enum':      return this.parseEnumDef();
        case 'return':    return this.parseReturnStatement();
        case 'exit':      return this.parseExitStatement();
        case 'break':     return this.parseBreakStatement();
        case 'continue':  return this.parseContinueStatement();
        case 'throw':     return this.parseThrowStatement();
        case 'trap':      return this.parseTrapStatement();
        case 'using':     return this.parseUsingStatement();
      }
    }

    // ── Assignment: $var = / += / -= / etc. ──
    if (tok.type === PSTokenType.VARIABLE && this.isAssignmentAhead()) {
      return this.parseAssignmentStatement();
    }
    if (tok.type === PSTokenType.VARIABLE && this.destructuringAhead()) {
      return this.parseDestructuringAssignment();
    }
    const typedCount = tok.type === PSTokenType.TYPE ? this.typedAssignmentTypeCount() : 0;
    if (typedCount > 0) return this.parseTypedAssignment(typedCount);

    // ── Default: pipeline statement ──
    return this.parsePipelineStatement();
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  private peek(): PSToken { return this.tokens[this.pos] || this.tokens[this.tokens.length - 1]; }

  private peekAt(offset: number): PSToken | undefined { return this.tokens[this.pos + offset]; }

  private skipNewlinesPeek(): PSToken {
    return this.peekAfterNewlines(0) ?? this.peek();
  }

  private peekAfterNewlines(offset: number): PSToken | undefined {
    let index = this.pos;
    while (this.tokens[index]?.type === PSTokenType.NEWLINE) index++;
    return this.tokens[index + offset];
  }

  private advance(): PSToken {
    const tok = this.tokens[this.pos];
    if (!this.isAtEnd()) this.pos++;
    return tok;
  }

  private isAtEnd(): boolean {
    return this.pos >= this.tokens.length || this.peek().type === PSTokenType.EOF;
  }

  private check(type: PSTokenType): boolean {
    return !this.isAtEnd() && this.peek().type === type;
  }

  private checkValue(type: PSTokenType, value: string): boolean {
    return this.check(type) && this.peek().value === value;
  }

  private expect(type: PSTokenType, hint?: string): PSToken {
    if (!this.check(type)) {
      const tok = this.peek();
      if (this.isAtEnd() && type === PSTokenType.RBRACE) {
        throw new PSParserError("Missing closing '}' in statement block or type definition.", tok.position, 1, 'MissingEndCurlyBrace');
      }
      if (this.isAtEnd() && type === PSTokenType.RPAREN) {
        throw new PSParserError("Missing closing ')' in expression.", tok.position, 1, 'MissingEndParenthesisInExpression');
      }
      throw new PSParserError(
        `Expected ${hint ?? type}, got '${tok.value}' (${tok.type})`,
        tok.position,
      );
    }
    return this.advance();
  }

  private expectWord(word: string): PSToken {
    if (!this.checkValue(PSTokenType.WORD, word)) {
      const tok = this.peek();
      throw new PSParserError(`Expected keyword '${word}', got '${tok.value}'`, tok.position);
    }
    return this.advance();
  }

  private isTerminator(): boolean {
    return this.check(PSTokenType.NEWLINE) || this.check(PSTokenType.SEMICOLON);
  }

  private skipTerminators(): void {
    while (this.isTerminator()) this.advance();
  }

  /**
   * Skip only newline terminators — preserve semicolons so they can continue
   * to delimit compound statements (e.g. `if (...) {} ;` followed by another stmt).
   */
  private skipNewlinesOnly(): void {
    while (this.check(PSTokenType.NEWLINE)) this.advance();
  }

  private pos_(): SourcePosition { return this.peek().position; }

  /**
   * Detect VARIABLE (possibly followed by index/member chain) followed by an
   * assignment operator.  Matches: `$v =`, `$v[...] =`, `$v.prop =`, etc.
   */
  private parseParenthesizedBody(): PSExpression {
    const assignment = this.assignmentAheadInParentheses();
    const typedCount = this.typedAssignmentTypeCount();
    const inner = typedCount > 0 ? this.parseTypedAssignment(typedCount) as unknown as PSExpression
      : assignment ? this.parseAssignmentStatement() as unknown as PSExpression : this.parseAssignmentRHS();
    this.skipTerminators();
    this.expect(PSTokenType.RPAREN);
    if (inner.type === ('AssignmentStatement' as string)) {
      Object.defineProperty(inner, 'parenthesized', { value: true, enumerable: false, configurable: true });
    }
    return inner;
  }

  private assignmentAheadInParentheses(): boolean {
    if (this.check(PSTokenType.VARIABLE)) return this.isAssignmentAhead();
    return this.typedAssignmentTypeCount() > 0;
  }

  private destructuringAhead(): boolean {
    let index = 0;
    for (;;) {
      if (this.peekAt(index)?.type !== PSTokenType.VARIABLE) return false;
      index++;
      if (this.peekAt(index)?.type === PSTokenType.COMMA) { index++; continue; }
      return this.peekAt(index)?.type === PSTokenType.ASSIGN && index > 1;
    }
  }

  private parseDestructuringAssignment(): PSAssignmentStatement {
    const pos = this.pos_();
    const targets: PSVariableExpression[] = [];
    for (;;) {
      const variable = this.advance();
      targets.push(makeVariable(variable.value, variable.position));
      if (this.check(PSTokenType.COMMA)) { this.advance(); continue; }
      break;
    }
    this.expect(PSTokenType.ASSIGN);
    const value = this.parseAssignmentRHS();
    const assignment = makeAssignment(targets[0], '=', value, pos);
    assignment.destructuringTargets = targets;
    return assignment;
  }

  private typedAssignmentTypeCount(): number {
    let count = 0;
    while (this.peekAt(count)?.type === PSTokenType.TYPE) count++;
    if (count === 0 || this.peekAt(count)?.type !== PSTokenType.VARIABLE) return 0;
    const saved = this.pos;
    this.pos += count;
    const ahead = this.isAssignmentAhead();
    this.pos = saved;
    return ahead ? count : 0;
  }

  private parseTypedAssignment(count: number): PSAssignmentStatement {
    const types: string[] = [];
    for (let i = 0; i < count; i++) types.push(this.advance().value);
    const assignment = this.parseAssignmentStatement();
    assignment.typeConstraints = types;
    return assignment;
  }

  private isAssignmentAhead(): boolean {
    let i = 1;
    // Walk past postfix chain: [index], .member, ::member
    while (true) {
      const tok = this.peekAt(i);
      if (!tok) return false;
      if (tok.type === PSTokenType.LBRACKET) {
        // Skip balanced brackets
        let depth = 1;
        i++;
        while (depth > 0) {
          const t = this.peekAt(i);
          if (!t || t.type === PSTokenType.EOF) return false;
          if (t.type === PSTokenType.LBRACKET) depth++;
          else if (t.type === PSTokenType.RBRACKET) depth--;
          i++;
        }
        continue;
      }
      if (tok.type === PSTokenType.DOT) { i += 2; continue; } // .member
      if (tok.type === PSTokenType.STATIC_MEMBER) { i += 2; continue; } // ::member
      break;
    }
    const next = this.peekAt(i);
    if (!next) return false;
    return next.type === PSTokenType.ASSIGN
      || next.type === PSTokenType.PLUS_ASSIGN
      || next.type === PSTokenType.MINUS_ASSIGN
      || next.type === PSTokenType.MULTIPLY_ASSIGN
      || next.type === PSTokenType.DIVIDE_ASSIGN
      || next.type === PSTokenType.MODULO_ASSIGN
      || next.type === PSTokenType.NULL_COALESCE_ASSIGN;
  }

  /** True if current token can start an expression */
  private canStartExpression(): boolean {
    const t = this.peek().type;
    const v = this.peek().value;
    return t === PSTokenType.VARIABLE
      || t === PSTokenType.NUMBER
      || t === PSTokenType.STRING_SINGLE
      || t === PSTokenType.STRING_DOUBLE
      || t === PSTokenType.HEREDOC_SINGLE
      || t === PSTokenType.HEREDOC_DOUBLE
      || t === PSTokenType.SUBEXPR
      || t === PSTokenType.LPAREN
      || t === PSTokenType.LBRACE
      || t === PSTokenType.AT
      || t === PSTokenType.TYPE
      || t === PSTokenType.NOT
      || t === PSTokenType.SPLATTED
      // Leading unary minus / plus before a value (`-Age -5`, `+$n`):
      // PowerShell binds `-5` as the parameter value, not a new switch.
      || ((t === PSTokenType.MINUS || t === PSTokenType.PLUS)
          && (() => {
            const n = this.peekAt(1)?.type;
            return n === PSTokenType.NUMBER || n === PSTokenType.VARIABLE
              || n === PSTokenType.LPAREN;
          })())
      || (t === PSTokenType.PARAMETER && (v === 'not' || PS_OPERATOR_PARAMS.has(v)))
      || (t === PSTokenType.WORD && v !== 'else' && v !== 'elseif' && v !== 'catch'
          && v !== 'finally' && v !== 'default' && v !== 'end' && v !== 'process' && v !== 'begin');
  }

  private standsAlone(): boolean {
    const token = this.peek();
    const next = this.peekAt(1);
    return next === undefined || next.type === PSTokenType.EOF || next.type === PSTokenType.NEWLINE
      || next.type === PSTokenType.SEMICOLON || next.type === PSTokenType.PIPE
      || next.position.offset > token.position.offset + token.value.length;
  }

  private startsSymbolArgumentCommand(): boolean {
    const head = this.peek();
    const next = this.peekAt(1);
    if (head.type !== PSTokenType.WORD || next === undefined) return false;
    const separated = next.position.offset > (head.end ?? head.position.offset + head.value.length);
    return separated && (next.type === PSTokenType.DOT || next.type === PSTokenType.RANGE || BAREWORD_LEADERS.has(next.type));
  }

  private parseCommandPipelineOnRight(pos: SourcePosition): PSExpression {
    const commands = this.parsePipelineTail([this.parseCommand()]);
    const redirections = this.parseRedirections();
    return { type: 'PipelineExpression', pipeline: makePipeline(commands, pos), redirections, position: pos };
  }

  private startsDashedGenericToken(): boolean {
    const head = this.peek();
    const next = this.peekAt(1);
    return head.type === PSTokenType.PARAMETER && next !== undefined && next.type === PSTokenType.ASSIGN
      && next.position.offset === head.end;
  }

  private startsDoubleDashedToken(): boolean {
    return this.isIncrDecr() && !this.standsAlone();
  }

  private startsSignedToken(): boolean {
    const sign = this.peek();
    const suite = this.peekAt(1);
    return (sign.type === PSTokenType.MINUS || sign.type === PSTokenType.PLUS) && suite !== undefined
      && suite.type === PSTokenType.WORD && suite.position.offset === sign.position.offset + 1;
  }

  private startsDoubleDashedWord(): boolean {
    return this.startsDoubleDashedToken() && this.peekAt(1)?.type === PSTokenType.WORD;
  }

  private startsCommandArgument(): boolean {
    if (this.startsDashedGenericToken() || this.startsDoubleDashedToken() || this.startsSignedToken()) return true;
    const t = this.peek().type;
    if ((t === PSTokenType.MINUS || t === PSTokenType.PLUS) && this.standsAlone()) return true;
    if (this.canStartExpression()) return true;
    if (BAREWORD_LEADERS.has(t) || t === PSTokenType.DOT || t === PSTokenType.RANGE) return true;
    return t === PSTokenType.WORD && this.peekAt(1)?.type !== PSTokenType.LBRACE;
  }

  /** True if current token is `++` or `--` */
  private isIncrDecr(): boolean {
    return this.check(PSTokenType.INCREMENT) || this.check(PSTokenType.DECREMENT);
  }

  /** True if current token is a redirection operator */
  private isRedirection(): boolean {
    const t = this.peek().type;
    return t === PSTokenType.REDIRECT_OUT || t === PSTokenType.REDIRECT_APPEND
      || t === PSTokenType.REDIRECT_ERR_OUT || t === PSTokenType.REDIRECT_ERR_APPEND
      || t === PSTokenType.REDIRECT_ALL_OUT || t === PSTokenType.REDIRECT_ALL_APPEND;
  }

  // ─── Pipeline Statement ────────────────────────────────────────────────────

  private parsePipelineStatement(): PSPipelineStatement {
    const pos = this.pos_();
    const pipeline = this.parsePipeline();
    return makePipelineStatement(pipeline, pos);
  }

  private parsePipeline(): PSPipeline {
    const pos = this.pos_();
    if (this.check(PSTokenType.PIPE)) throw new PSParserError('An empty pipe element is not allowed.', pos, 1, 'EmptyPipeElement');
    return makePipeline(this.parsePipelineTail([this.parseCommand()]), pos);
  }

  private parsePipelineTail(commands: PSCommand[]): PSCommand[] {
    while (this.check(PSTokenType.PIPE)) {
      this.advance();
      this.skipNewlinesOnly();
      commands.push(this.parseLaterPipelineElement());
    }
    return commands;
  }

  private parseLaterPipelineElement(): PSCommand {
    const position = this.pos_();
    if (this.isAtEnd() || this.check(PSTokenType.PIPE) || this.check(PSTokenType.SEMICOLON)) throw new PSParserError('An empty pipe element is not allowed.', position, 1, 'EmptyPipeElement');
    const command = this.parseCommand();
    const kind = command.name.type as string;
    if (kind === 'LiteralExpression' || kind === 'SubExpression' || kind === 'ArrayExpression' || kind === 'HashtableExpression') {
      throw new PSParserError('Expressions are only allowed as the first element of a pipeline.', position, 1, 'ExpressionsMustBeFirstInPipeline');
    }
    return command;
  }

  private parseCommand(): PSCommand {
    const pos = this.pos_();
    let name = this.parseCommandName();

    if (name.type === 'LiteralExpression' && this.check(PSTokenType.PARAMETER)
        && PS_OPERATOR_PARAMS.has(this.peek().value)) {
      let expr: PSExpression = name;
      while (true) {
        const op = this.currentBinaryOp();
        if (!op) break;
        const prec = PRECEDENCE[op] ?? 0;
        if (prec <= 0) break;
        this.advance();
        const right = this.parseExpression(prec);
        expr = makeBinary(op as PSBinaryOperator, expr, right, expr.position);
      }
      return makeCommand(expr, [], [], pos);
    }

    if (this.check(PSTokenType.COMMA) && name.type === 'LiteralExpression' && !this.insideArrayLiteral) {
      const elements: PSStatement[] = [this.exprToStatement(name)];
      while (this.check(PSTokenType.COMMA)) {
        this.advance();
        this.skipTerminators();
        if (this.isAtEnd() || this.isTerminator() || this.check(PSTokenType.PIPE)) break;
        elements.push(this.exprToStatement(this.parsePostfixExpression()));
      }
      name = makeCommaList(elements, name.position);
    }

    const parameters: PSCommandParameter[] = [];
    const args: PSExpression[] = [];
    const sequence: Array<PSCommandParameter | PSExpression> = [];

    // Parse parameters and arguments
    while (!this.isAtEnd() && !this.isTerminator() && !this.check(PSTokenType.PIPE) && !this.isRedirection()) {
      if (this.check(PSTokenType.PARAMETER) && !this.startsDashedGenericToken()) {
        const parameter = this.parseCommandParameter();
        parameters.push(parameter);
        sequence.push(parameter);
      } else if (this.startsCommandArgument()) {
        const argument = this.parseCommandArgument();
        args.push(argument);
        sequence.push(argument);
      } else {
        break;
      }
    }

    const command = makeCommand(name, parameters, args, pos, sequence);
    const redirections = this.parseRedirections();
    if (redirections.length > 0) command.redirections = redirections;
    return this.withSpan(command, pos.offset);
  }

  /**
   * Parse the command name: a cmdlet name (WORD), variable ($var), or & expr (call operator).
   * When the head is a literal string, number, or expression, it's treated as a command name too.
   */
  private withSpan(command: PSCommand, start: number): PSCommand {
    const last = this.pos > 0 ? this.tokens[this.pos - 1] : undefined;
    if (this.source !== null && last?.end !== undefined) command.span = { source: this.source, start, end: last.end };
    return command;
  }

  private parseCommandName(): PSExpression {
    const pos = this.pos_();
    const tok = this.peek();

    if (tok.type === PSTokenType.AMPERSAND) {
      // & $var, & "script.ps1", or & { scriptblock }. For a literal scriptblock
      // we mark the node so the runtime invokes it rather than treating it as
      // a value (the parser is the only place where this distinction is
      // visible — a bare `{ ... }` reaches execCommand with the same AST).
      this.advance();
      const expr = this.parsePrimaryExpression();
      if (expr.type === 'ScriptBlock')
        (expr as unknown as Record<string, unknown>).__invoke__ = true;
      // The `&` itself must survive parsing. Without this mark the head
      // is just an expression again, so `& 'Get-Date'` and `& $path`
      // evaluated to their own text and printed it instead of running
      // anything — only the bare `& Get-Date` form ever worked, because
      // a WORD head is not a value.
      (expr as unknown as Record<string, unknown>).__callop__ = true;
      return expr;
    }

    // Unary operator at statement start: `-not $cond`, `-bnot $x` etc. Lexed
    // as a PARAMETER token because `-name` looks like a flag; here we treat
    // it as a real unary expression so the runtime doesn't dispatch a `not`
    // cmdlet.
    if (tok.type === PSTokenType.PARAMETER
        && (tok.value === 'not' || tok.value === 'bnot' || tok.value === 'join' || tok.value === 'split')) {
      return this.parseExpression(0);
    }

    // Statement / scriptblock-body starting with the unary comma operator
    // (`,@($_, $_*2)`) is an expression, not a command named ",".
    if (tok.type === PSTokenType.COMMA) {
      return this.parseExpression(0);
    }

    // Leading unary minus / plus (`-$x`, `-$_`, `+$n`) is an expression,
    // NOT a command named "-" — there are no commands named "-"/"+".
    // `Sort-Object { -$_ }` and bare `-$x` depend on this.
    if (tok.type === PSTokenType.MINUS || tok.type === PSTokenType.PLUS) {
      return this.parseExpression(0);
    }

    // Command heads parse as expressions so binary operators (2+3, $_ * 10,
    // "a" -eq "b"), postfix ($x++, $x.Prop, $x[i]) and assignment-ops ($x+=1)
    // are consumed fully.
    //
    // VARIABLE heads use minPrec=0 so that comparison/logical operators embedded
    // in a ScriptBlock body (e.g. `$_ -gt 3`) are parsed as a full expression
    // rather than left as naked command parameters.  The @() evaluator already
    // flattens one-level arrays, so consuming a comma inside @($a,$b) is safe.
    //
    // NUMBER/STRING/etc. heads use COMMA_PREC so that a literal comma in
    // contexts like @(1, 2, 3) is left for the outer @() loop to consume.
    if (tok.type === PSTokenType.VARIABLE) {
      return this.parseExpression(0);
    }
    if (tok.type === PSTokenType.NUMBER
        || tok.type === PSTokenType.STRING_SINGLE
        || tok.type === PSTokenType.STRING_DOUBLE) {
      return this.parseExpression(0, this.insideArrayLiteral);
    }

    if (tok.type === PSTokenType.WORD) {
      this.advance();
      return { type: 'CommandExpression', name: tok.value, position: pos };
    }

    // Parenthesized / array / type-literal expression as a statement /
    // pipeline head: parse the FULL expression (minPrec 0) so trailing
    // binary operators bind — `(1,2,3) -join ","`, `(1..5) -join "-"`,
    // `@(...) -replace ...`, `(...) -split ...`, etc. Using COMMA_PREC
    // here excluded all operators with precedence ≤ comma (-join /
    // -split / -replace / comparisons), leaving them mis-parsed as
    // command parameters.
    if (tok.type === PSTokenType.LPAREN || tok.type === PSTokenType.AT || tok.type === PSTokenType.TYPE
        || tok.type === PSTokenType.LBRACE || tok.type === PSTokenType.NOT
        || tok.type === PSTokenType.SUBEXPR
        || tok.type === PSTokenType.HEREDOC_SINGLE || tok.type === PSTokenType.HEREDOC_DOUBLE) {
      return this.parseExpression(0);
    }

    this.advance();
    return { type: 'CommandExpression', name: tok.value, position: pos };
  }

  private parseCommandParameter(): PSCommandParameter {
    const pos = this.pos_();
    const paramTok = this.advance(); // consume PARAMETER token
    const name = paramTok.value;    // already lowercased
    const text = tokenText(paramTok);

    // If next token can be a value (not another param, not a terminator, not a pipe)
    // and the param name is NOT a comparison/logical operator used standalone
    // (see PS_AMBIGUOUS_OPERATOR_PARAMS — Where-Object's bare chained-
    // comparison syntax needs `-eq`/`-and`/etc. to stay valueless here;
    // string/bitwise-operator-named params like `-Replace` are real cmdlet
    // parameters and DO need their value consumed).
    let value: PSExpression | null = null;
    const followedByParameter = this.check(PSTokenType.PARAMETER) && !this.startsDashedGenericToken();
    if (!PS_AMBIGUOUS_OPERATOR_PARAMS.has(name) && !followedByParameter
        && this.startsCommandArgument()
        && !this.isTerminator() && !this.check(PSTokenType.PIPE)) {
      value = this.parseCommandArgument();
    }

    return makeCommandParam(name, value, pos, text);
  }

  /**
   * Parse a command argument (value after cmdlet name or -ParamName).
   * In command mode, expressions are "argument expressions" — less permissive than
   * full expression mode (no binary operators at top level unless parenthesized).
   */
  private parseCommandArgument(): PSExpression {
    const pos = this.pos_();
    const first = this.parseCommandArgumentAtom();
    if (!this.check(PSTokenType.COMMA)) return first;
    // Comma-separated list → ArrayExpression
    const elements: PSStatement[] = [this.exprToStatement(first)];
    while (this.check(PSTokenType.COMMA)) {
      this.advance();
      if (this.isAtEnd() || this.isTerminator() || this.check(PSTokenType.PIPE)) break;
      elements.push(this.exprToStatement(this.parseCommandArgumentAtom()));
    }
    return makeCommaList(elements, pos);
  }

  /**
   * In command-argument position, a bare WORD token is a string literal
   * ("bareword"), not a nested command invocation. Real PowerShell parses
   * `Get-Alias ls` with `ls` as the string "ls" — even though `ls` is a
   * registered alias, it doesn't get executed here.
   *
   * Anything that needs to be an expression (variable, sub-expression,
   * array, quoted string, number, type-literal, …) goes through the normal
   * postfix path.
   */
  private parseCommandArgumentAtom(): PSExpression {
    if (this.startsDashedGenericToken()) return this.parseBareword(false, true);
    if (this.startsDoubleDashedToken() || this.startsSignedToken()) return this.parseBareword(false);
    const tok = this.peek();
    if ((tok.type === PSTokenType.MINUS || tok.type === PSTokenType.PLUS) && this.standsAlone()) {
      return this.parseBareword(false);
    }
    // A command-argument value beginning with unary `-`/`+` (`-Age -5`,
    // `-Minimum -10`, `-n -$x`) — parse the full unary expression;
    // parsePostfixExpression alone can't consume the prefix sign.
    if (tok.type === PSTokenType.PLUS) {
      const suite = this.peekAt(1);
      if (suite !== undefined && suite.type === PSTokenType.VARIABLE
          && suite.position.offset === tok.position.offset + 1) {
        return this.parseBareword(false);
      }
    }
    if ((tok.type === PSTokenType.MINUS || tok.type === PSTokenType.PLUS)) {
      const n = this.peekAt(1)?.type;
      if (n === PSTokenType.NUMBER || n === PSTokenType.VARIABLE
          || n === PSTokenType.LPAREN) {
        return this.parseUnaryExpression();
      }
    }
    if (tok.type === PSTokenType.DOT || tok.type === PSTokenType.RANGE) {
      return this.parseBareword(true);
    }
    if (BAREWORD_LEADERS.has(tok.type)) {
      return this.parseBareword(false);
    }
    if ((tok.type === PSTokenType.NUMBER || tok.type === PSTokenType.VARIABLE)
        && this.peekAt(1)?.type === PSTokenType.RANGE) {
      return this.parseRangeTail(this.parsePostfixExpression());
    }
    if (tok.type === PSTokenType.NUMBER) {
      const suite = this.peekAt(1);
      const glued = suite !== undefined
        && suite.position.offset === tok.position.offset + tok.value.length
        && (suite.type === PSTokenType.MODULO || suite.type === PSTokenType.DIVIDE
            || suite.type === PSTokenType.MINUS);
      if (glued) return this.parseBareword(false);
    }
    if (tok.type === PSTokenType.VARIABLE && this.variableGluedToText(tok)) return this.parseBareword(false, false, true);
    if (tok.type === PSTokenType.WORD) return this.parseBareword(false);
    return this.parsePostfixExpression();
  }

  private parseRangeTail(left: PSExpression): PSExpression {
    if (!this.check(PSTokenType.RANGE)) return left;
    this.advance();
    const end = this.parseExpression(PRECEDENCE['..']);
    return makeRange(left, end, left.position);
  }

  private variableReference(token: { readonly value: string }): string {
    return /^[A-Za-z_?][\w:?]*$/.test(token.value) ? `$${token.value}` : `\${${token.value}}`;
  }

  private variableGluedToText(variable: { readonly value: string; readonly end?: number; readonly position: { readonly offset: number } }): boolean {
    const suite = this.peekAt(1);
    if (suite === undefined) return false;
    const end = variable.end ?? variable.position.offset + this.variableReference(variable).length;
    return suite.position.offset === end && VARIABLE_TEXT_GLUE.has(suite.type);
  }

  private parseBareword(withRange: boolean, dashed = false, variableHead = false): PSExpression {
    const pos = this.pos_();
    const head = this.advance();
    // A bareword stands for itself, so it carries the spelling typed —
    // `Data` used as an argument is the string `Data`, not the `data`
    // keyword the lexer normalized for statement position.
    const parts: Array<{ readonly text: string; readonly expandable: boolean }> = [
      variableHead
        ? { text: this.variableReference(head), expandable: true }
        : { text: dashed ? `-${tokenText(head)}` : tokenText(head), expandable: false },
    ];
    let prevEnd = head.end ?? head.position.offset + (variableHead ? this.variableReference(head).length : head.value.length + (dashed ? 1 : 0));
    for (;;) {
      const nxt = this.peek();
      if (nxt.position.offset !== prevEnd) break;
      if (nxt.type === PSTokenType.VARIABLE) {
        const text = /^[A-Za-z_?][\w:?]*$/.test(nxt.value) ? `$${nxt.value}` : `\${${nxt.value}}`;
        parts.push({ text, expandable: true });
        this.advance();
        prevEnd = nxt.end ?? nxt.position.offset + text.length;
        continue;
      }
      if (nxt.type === PSTokenType.ASSIGN) {
        parts.push({ text: '=', expandable: false });
        this.advance();
        prevEnd = nxt.end ?? nxt.position.offset + 1;
        continue;
      }
      if (nxt.type === PSTokenType.RANGE && !withRange) break;
      if (nxt.type === PSTokenType.STRING_SINGLE || nxt.type === PSTokenType.STRING_DOUBLE) {
        parts.push({ text: nxt.value, expandable: nxt.type === PSTokenType.STRING_DOUBLE && /[$`]/.test(nxt.value) });
        this.advance();
        break;
      }
      if (nxt.type === PSTokenType.LBRACKET && this.peekAt(1)?.type === PSTokenType.RBRACKET
          && this.peekAt(1)!.position.offset === nxt.position.offset + 1) {
        parts.push({ text: '[]', expandable: false });
        this.advance();
        this.advance();
        break;
      }
      if (!BAREWORD_GLUE.has(nxt.type)) break;
      parts.push({ text: tokenText(nxt), expandable: false });
      this.advance();
      prevEnd = nxt.end ?? nxt.position.offset + nxt.value.length;
    }
    const expandable = parts.some((part) => part.expandable);
    const value = parts.map((part) => (expandable && !part.expandable ? part.text.replace(/[`$]/g, '`$&') : part.text)).join('');
    return makeLiteral(value, value, expandable ? 'expandable' : 'string', pos);
  }

  // ─── Redirections ──────────────────────────────────────────────────────────

  private parseRedirections(): PSRedirection[] {
    const result: PSRedirection[] = [];
    while (this.isRedirection()) {
      const pos = this.pos_();
      const op = this.advance().value as PSRedirectionOp;
      let target: PSExpression | null = null;
      if (!op.includes('&') && this.canStartExpression()) target = this.parseCommandArgumentAtom();
      result.push(makeRedirection(op, target, pos));
    }
    return result;
  }

  // ─── Assignment Statement ──────────────────────────────────────────────────

  private parseAssignmentStatement(): PSAssignmentStatement {
    const pos = this.pos_();
    // Parse a postfix expression so the target can be $v, $v[i], $v.prop, etc.
    const target = this.parsePostfixExpression() as PSAssignmentStatement['target'];
    const opTok = this.advance(); // = += -= etc.
    const operator = opTok.value as PSAssignmentStatement['operator'];
    const value = this.parseAssignmentRHS();

    return makeAssignment(target, operator, value, pos);
  }

  /**
   * Parses the right-hand side of an assignment.
   * Handles: single expression, comma list, cmdlet call with named params, and pipeline.
   */
  private parseLoopStatementOnRight(): PSStatement | null {
    if (this.checkValue(PSTokenType.WORD, 'foreach') && this.peekAt(1)?.type === PSTokenType.LPAREN) return this.parseForeachStatement();
    if (this.checkValue(PSTokenType.WORD, 'for') && this.peekAt(1)?.type === PSTokenType.LPAREN) return this.parseForStatement();
    if (this.checkValue(PSTokenType.WORD, 'while')) return this.parseWhileStatement();
    if (this.checkValue(PSTokenType.WORD, 'do')) return this.parseDoStatement();
    return null;
  }

  private parseAssignmentRHS(): PSExpression {
    const pos = this.pos_();
    const first = this.parseAssignmentRHSOperand();
    if (!this.check(PSTokenType.AND_AND) && !this.check(PSTokenType.OR_OR)) return first;
    let chain: PSStatement = this.exprToStatement(first);
    while (this.check(PSTokenType.AND_AND) || this.check(PSTokenType.OR_OR)) {
      const operator = this.advance().value as '&&' | '||';
      this.skipNewlinesOnly();
      if (this.isAtEnd() || this.isTerminator() || this.check(PSTokenType.RPAREN)) {
        throw new PSParserError('A pipeline chain operator must be followed by a pipeline.', this.peek().position, 1, 'EmptyPipelineChainElement');
      }
      const right = this.exprToStatement(this.parseAssignmentRHSOperand());
      chain = { type: 'PipelineChain', left: chain, operator, right, position: pos };
    }
    return { type: 'StatementExpression', stmt: chain, position: pos } as unknown as PSExpression;
  }

  private parseAssignmentRHSOperand(): PSExpression {
    const pos = this.pos_();

    // Keyword statements on the RHS (switch, if) produce values
    if (this.checkValue(PSTokenType.WORD, 'switch')) {
      const stmt = this.parseSwitchStatement();
      return { type: 'StatementExpression', stmt, position: pos } as unknown as PSExpression;
    }
    if (this.checkValue(PSTokenType.WORD, 'if')) {
      const stmt = this.parseIfStatement();
      return { type: 'StatementExpression', stmt, position: pos } as unknown as PSExpression;
    }
    if (this.checkValue(PSTokenType.WORD, 'try')) {
      const stmt = this.parseTryStatement();
      return { type: 'StatementExpression', stmt, position: pos } as unknown as PSExpression;
    }
    const loop = this.parseLoopStatementOnRight();
    if (loop !== null) return { type: 'StatementExpression', stmt: loop, position: pos } as unknown as PSExpression;

    if (this.check(PSTokenType.VARIABLE) && this.isAssignmentAhead()) {
      return this.parseAssignmentStatement() as unknown as PSExpression;
    }
    if (this.check(PSTokenType.VARIABLE) && this.destructuringAhead()) {
      return this.parseDestructuringAssignment() as unknown as PSExpression;
    }
    const typedChain = this.check(PSTokenType.TYPE) ? this.typedAssignmentTypeCount() : 0;
    if (typedChain > 0) return this.parseTypedAssignment(typedChain) as unknown as PSExpression;

    if (this.startsSymbolArgumentCommand()) return this.parseCommandPipelineOnRight(pos);

    const first = this.parseCommaList();

    // Cmdlet-style call on the RHS: `$r = CmdLet [args]` — either followed by a
    // named parameter OR by a positional expression argument when the head was a
    // bare command name.
    const hasNamedParam = this.check(PSTokenType.PARAMETER)
      && !PS_AMBIGUOUS_OPERATOR_PARAMS.has(this.peek().value);
    const hasPositionalArg = first.type === 'CommandExpression'
      && !this.isAtEnd() && !this.isTerminator()
      && !this.check(PSTokenType.PIPE)
      && !this.isRedirection()
      && (this.canStartExpression() || this.startsDoubleDashedToken());
    if (hasNamedParam || hasPositionalArg) {
      const params: PSCommandParameter[] = [];
      const args:   PSExpression[]       = [];
      const sequence: Array<PSCommandParameter | PSExpression> = [];
      const takeParameters = (): void => {
        while (this.check(PSTokenType.PARAMETER) && !PS_AMBIGUOUS_OPERATOR_PARAMS.has(this.peek().value)
               && !this.startsDashedGenericToken()) {
          const parameter = this.parseCommandParameter();
          params.push(parameter);
          sequence.push(parameter);
        }
      };
      takeParameters();
      while (!this.isAtEnd() && !this.isTerminator() && !this.check(PSTokenType.PIPE)
             && !this.isRedirection()
             && (this.canStartExpression() || this.startsDashedGenericToken() || this.startsDoubleDashedToken() || this.startsSignedToken())) {
        const argument = this.parseCommandArgument();
        args.push(argument);
        sequence.push(argument);
        takeParameters();
      }
      const firstCmd = this.withSpan(makeCommand(first, params, args, pos, sequence), pos.offset);
      const cmds = this.parsePipelineTail([firstCmd]);
      const redirections = this.parseRedirections();
      return { type: 'PipelineExpression', pipeline: makePipeline(cmds, pos), redirections, position: pos };
    }

    if (!this.check(PSTokenType.PIPE)) {
      const redirections = this.parseRedirections();
      if (redirections.length > 0) {
        const firstCmd = makeCommand(first, [], [], pos);
        return { type: 'PipelineExpression', pipeline: makePipeline([firstCmd], pos), redirections, position: pos };
      }
      return first;
    }
    const result = this.continuePipeline(first, pos);
    const redirections = this.parseRedirections();
    if (redirections.length > 0) {
      return { ...(result as object), redirections } as PSExpression;
    }
    return result;
  }

  /**
   * Parses a comma-separated list of expressions.
   * If only one expression, returns it directly; otherwise wraps in ArrayExpression.
   */
  parseCommaList(): PSExpression {
    const pos = this.pos_();
    const first = this.parseExpression();
    if (!this.check(PSTokenType.COMMA)) return first;
    const elements: PSStatement[] = [this.exprToStatement(first)];
    while (this.check(PSTokenType.COMMA)) {
      this.advance();
      this.skipTerminators();
      if (this.isAtEnd() || this.isTerminator() || this.check(PSTokenType.PIPE)) break;
      elements.push(this.exprToStatement(this.parseExpression()));
    }
    return makeCommaList(elements, pos);
  }

  /** Wraps an expression in a minimal PipelineStatement for ArrayExpression.elements */
  private exprToStatement(expr: PSExpression): PSStatement {
    const cmd = makeCommand(expr, [], [], expr.position);
    const pl  = makePipeline([cmd], expr.position);
    return makePipelineStatement(pl, expr.position);
  }

  /** Given a head expression already parsed, continues consuming | commands. */
  private continuePipeline(head: PSExpression, pos: SourcePosition): PSPipelineExpression {
    const commands = this.parsePipelineTail([makeCommand(head, [], [], head.position)]);
    const pipeline = makePipeline(commands, pos);
    return { type: 'PipelineExpression', pipeline, position: pos };
  }

  // ─── if / elseif / else ────────────────────────────────────────────────────

  /**
   * A parenthesized condition (if/elseif/while/do-until, switch subject) is a
   * pipeline in PowerShell grammar, not a restricted expression — it must
   * accept a bare command invocation with arguments, e.g. `if (Test-Path $p)`
   * or `while (Get-Random -Maximum 1)`, and not just a zero-arg bareword.
   */
  private parseParenthesizedCondition(): PSExpression {
    this.skipTerminators();
    const condition = this.parseAssignmentRHS();
    this.skipTerminators();
    return condition;
  }

  private parseIfStatement(): PSIfStatement {
    const pos = this.pos_();
    this.expectWord('if');
    this.expect(PSTokenType.LPAREN);
    const condition = this.parseParenthesizedCondition();
    this.expect(PSTokenType.RPAREN);
    const thenBody = this.parseScriptBlock();

    const elseifClauses: PSElseifClause[] = [];
    let elseBody: PSScriptBlock | null = null;

    // Only skip newlines here — semicolons must remain as statement separators
    // so the if-statement can be followed by `; nextStatement` in a block.
    this.skipNewlinesOnly();
    while (this.checkValue(PSTokenType.WORD, 'elseif')) {
      this.advance(); // elseif
      this.expect(PSTokenType.LPAREN);
      const eic = this.parseParenthesizedCondition();
      this.expect(PSTokenType.RPAREN);
      const eib = this.parseScriptBlock();
      elseifClauses.push({ condition: eic, body: eib });
      this.skipNewlinesOnly();
    }

    if (this.checkValue(PSTokenType.WORD, 'else')) {
      this.advance(); // else
      elseBody = this.parseScriptBlock();
    }

    return makeIfStatement(condition, thenBody, elseifClauses, elseBody, pos);
  }

  // ─── while ─────────────────────────────────────────────────────────────────

  private parseWhileStatement(): PSWhileStatement {
    const pos = this.pos_();
    this.expectWord('while');
    this.expect(PSTokenType.LPAREN);
    const condition = this.parseParenthesizedCondition();
    this.expect(PSTokenType.RPAREN);
    const body = this.parseScriptBlock();
    return { type: 'WhileStatement', condition, body, position: pos };
  }

  // ─── do / while | until ────────────────────────────────────────────────────

  private parseDoStatement(): PSDoWhileStatement | PSDoUntilStatement {
    const pos = this.pos_();
    this.expectWord('do');
    const body = this.parseScriptBlock();
    this.skipTerminators();
    const keyword = this.peek().value; // 'while' or 'until'
    this.advance();
    this.expect(PSTokenType.LPAREN);
    const condition = this.parseParenthesizedCondition();
    this.expect(PSTokenType.RPAREN);
    if (keyword === 'until') {
      return { type: 'DoUntilStatement', body, condition, position: pos };
    }
    return { type: 'DoWhileStatement', body, condition, position: pos };
  }

  // ─── for (init; cond; iter) ────────────────────────────────────────────────

  private parseForStatement(): PSForStatement {
    const pos = this.pos_();
    this.expectWord('for');
    this.expect(PSTokenType.LPAREN);

    let init: PSStatement | null = null;
    if (!this.check(PSTokenType.SEMICOLON)) {
      init = this.parseStatement();
    }
    this.expect(PSTokenType.SEMICOLON);

    let condition: PSExpression | null = null;
    if (!this.check(PSTokenType.SEMICOLON)) {
      condition = this.parseExpression();
    }
    this.expect(PSTokenType.SEMICOLON);

    let iterator: PSStatement | null = null;
    if (!this.check(PSTokenType.RPAREN)) {
      iterator = this.parseStatement();
    }
    this.expect(PSTokenType.RPAREN);
    const body = this.parseScriptBlock();
    return { type: 'ForStatement', init, condition, iterator, body, position: pos };
  }

  // ─── foreach ───────────────────────────────────────────────────────────────

  private parseForeachStatement(): PSForeachStatement {
    const pos = this.pos_();
    this.expectWord('foreach');

    // Optional flags: -parallel, etc.
    const flags: string[] = [];
    while (this.check(PSTokenType.PARAMETER)) {
      flags.push(this.advance().value);
    }

    this.expect(PSTokenType.LPAREN);
    const varTok = this.expect(PSTokenType.VARIABLE);
    const variable = makeVariable(varTok.value, varTok.position);
    this.expectWord('in');
    this.skipNewlinesOnly();
    if (this.check(PSTokenType.SEMICOLON)) {
      throw new PSParserError("Missing expression after 'in' in foreach loop.", this.pos_(), 1, 'MissingForeachExpression');
    }
    const collection = this.parseAssignmentRHS();
    this.skipTerminators();
    this.expect(PSTokenType.RPAREN);
    const body = this.parseScriptBlock();
    return { type: 'ForeachStatement', flags, variable, collection, body, position: pos };
  }

  // ─── switch ────────────────────────────────────────────────────────────────

  private parseSwitchStatement(): PSSwitchStatement {
    const pos = this.pos_();
    this.expectWord('switch');

    const flags: string[] = [];
    while (this.check(PSTokenType.PARAMETER)) {
      flags.push(this.advance().value); // regex, wildcard, exact, caseSensitive, file
    }

    this.expect(PSTokenType.LPAREN);
    const subject = this.parseParenthesizedCondition();
    this.expect(PSTokenType.RPAREN);
    this.skipTerminators();
    this.expect(PSTokenType.LBRACE);
    this.skipTerminators();

    const clauses: PSSwitchClause[] = [];
    let defaultBody: PSScriptBlock | null = null;

    while (!this.check(PSTokenType.RBRACE) && !this.isAtEnd()) {
      if (this.checkValue(PSTokenType.WORD, 'default')) {
        this.advance();
        defaultBody = this.parseScriptBlock();
      } else {
        const pattern = this.check(PSTokenType.WORD) ? this.parseBareword(false) : this.parseExpression();
        const body = this.parseScriptBlock();
        clauses.push({ pattern, body });
      }
      this.skipTerminators();
    }

    this.expect(PSTokenType.RBRACE);
    return { type: 'SwitchStatement', flags, subject, clauses, defaultBody, position: pos };
  }

  // ─── try / catch / finally ─────────────────────────────────────────────────

  private parseTryStatement(): PSTryStatement {
    const pos = this.pos_();
    this.expectWord('try');
    const tryBody = this.parseScriptBlock();

    const catchClauses: PSCatchClause[] = [];
    let finallyBody: PSScriptBlock | null = null;

    this.skipTerminators();
    while (this.checkValue(PSTokenType.WORD, 'catch')) {
      this.advance(); // catch
      const types: string[] = [];
      this.skipNewlinesOnly();
      // Optional [ExceptionType] list
      while (this.check(PSTokenType.TYPE)) {
        types.push(this.advance().value);
        this.skipNewlinesOnly();
        // Multiple types separated by comma
        if (this.check(PSTokenType.COMMA)) { this.advance(); this.skipNewlinesOnly(); }
      }
      const body = this.parseScriptBlock();
      catchClauses.push({ types, body });
      this.skipTerminators();
    }

    if (this.checkValue(PSTokenType.WORD, 'finally')) {
      this.advance();
      finallyBody = this.parseScriptBlock();
    }

    return { type: 'TryStatement', tryBody, catchClauses, finallyBody, position: pos };
  }

  // ─── function / filter ─────────────────────────────────────────────────────

  private parseFunctionDef(): PSFunctionDefinition {
    const pos = this.pos_();
    const kindTok = this.advance(); // function | filter | workflow | configuration
    const kind = kindTok.value as PSFunctionDefinition['kind'];

    // Function name: any WORD (including Verb-Noun style with hyphens)
    const nameTok = this.advance();
    const name = nameTok.value;

    // Optional C-style inline parameter list — real PowerShell allows
    // `function Name([type]$a, [type]$b = default) { ... }` as an
    // alternative to a `param(...)` block inside the braces (common in
    // nested helper functions). Equivalent to the function's own
    // param(...) block when neither the caller nor the body supplies one.
    let inlineParams: PSParamDeclaration[] | null = null;
    if (this.check(PSTokenType.LPAREN)) {
      this.advance(); // (
      inlineParams = [];
      while (!this.check(PSTokenType.RPAREN) && !this.isAtEnd()) {
        this.skipTerminators();
        if (this.check(PSTokenType.RPAREN)) break;
        inlineParams.push(this.parseParamDeclaration());
        this.skipTerminators();
        if (this.check(PSTokenType.COMMA)) { this.advance(); this.skipTerminators(); }
      }
      this.expect(PSTokenType.RPAREN);
    }

    const body = this.parseScriptBlock();
    const closing = this.tokens[this.pos - 1];
    if (this.source !== null && closing.end !== undefined) body.extentText = this.source.slice(pos.offset, closing.end);
    if (inlineParams && !body.paramBlock) {
      body.paramBlock = { type: 'ParamBlock', attributes: [], parameters: inlineParams, position: pos };
    }
    return makeFunctionDef(kind, name, body, pos);
  }

  // ─── class ─────────────────────────────────────────────────────────────────

  private parseClassDef(): PSClassDefinition {
    const pos = this.pos_();
    this.expectWord('class');
    const name = this.advance().value;
    let baseClass: string | null = null;
    const interfaces: string[] = [];

    if (this.checkValue(PSTokenType.WORD, ':')) {
      this.advance(); // :
      baseClass = this.advance().value;
      while (this.check(PSTokenType.COMMA)) {
        this.advance();
        interfaces.push(this.advance().value);
      }
    }

    this.skipNewlinesOnly();
    this.expect(PSTokenType.LBRACE);
    this.skipTerminators();
    const members: PSClassMember[] = [];
    while (!this.check(PSTokenType.RBRACE) && !this.isAtEnd()) {
      members.push(this.parseClassMember());
      this.skipTerminators();
    }
    this.expect(PSTokenType.RBRACE);
    return { type: 'ClassDefinition', name, baseClass, interfaces, members, position: pos };
  }

  private typeBeforeMoreBrackets(): boolean {
    if (!this.check(PSTokenType.TYPE)) return false;
    const next = this.peekAt(1)?.type;
    return next === PSTokenType.LBRACKET || next === PSTokenType.TYPE;
  }

  private parseClassMember(): PSClassMember {
    const pos = this.pos_();

    // Skip/collect attribute decorators like [ValidateRange(1,100)] before modifiers/type
    type AttrInfo = { name: string; args: Array<string|number> };
    const attributes: AttrInfo[] = [];
    while (this.check(PSTokenType.LBRACKET) || this.typeBeforeMoreBrackets()) {
      if (this.check(PSTokenType.TYPE)) {
        attributes.push({ name: this.advance().value, args: [] });
        continue;
      }
      const savedPos = this.pos;
      this.advance(); // consume [
      if (this.peek().type === PSTokenType.WORD) {
        const attrName = this.advance().value;
        if (this.check(PSTokenType.LPAREN)) {
          this.advance(); // (
          const args: Array<string|number> = [];
          while (!this.check(PSTokenType.RPAREN) && !this.isAtEnd()) {
            const t = this.peek();
            if (t.type === PSTokenType.NUMBER)       { args.push(Number(this.advance().value)); }
            else if (t.type === PSTokenType.STRING_SINGLE || t.type === PSTokenType.STRING_DOUBLE) { args.push(this.advance().value); }
            else if (t.type === PSTokenType.COMMA)   { this.advance(); }
            else if (t.type === PSTokenType.MINUS)   { this.advance(); if (!this.isAtEnd() && this.peek().type === PSTokenType.NUMBER) args.push(-Number(this.advance().value)); }
            else break;
          }
          if (this.check(PSTokenType.RPAREN)) this.advance();
          if (this.check(PSTokenType.RBRACKET)) this.advance();
          attributes.push({ name: attrName, args });
          continue;
        }
      }
      // Not a recognized attribute — restore position and stop
      this.pos = savedPos;
      break;
    }

    const modifiers: string[] = [];
    while (this.checkValue(PSTokenType.WORD, 'hidden') || this.checkValue(PSTokenType.WORD, 'static')) {
      modifiers.push(this.advance().value);
    }
    let memberType: string | null = null;
    if (this.check(PSTokenType.TYPE)) memberType = this.advance().value;

    const nameTok = this.advance();
    // Support both WORD (method name) and VARIABLE ($PropName) for property names
    const memberName = nameTok.type === PSTokenType.VARIABLE ? nameTok.value : nameTok.value;

    // Method: name followed by LPAREN
    if (this.check(PSTokenType.LPAREN)) {
      this.advance(); // (
      const params: PSParamDeclaration[] = [];
      if (!this.check(PSTokenType.RPAREN)) {
        do {
          if (this.check(PSTokenType.COMMA)) this.advance();
          params.push(this.parseParamDeclaration());
        } while (this.check(PSTokenType.COMMA));
      }
      this.expect(PSTokenType.RPAREN);
      let initializer: PSConstructorInitializer | undefined;
      if (this.checkValue(PSTokenType.WORD, ':') && (this.peekAt(1)?.value === 'base' || this.peekAt(1)?.value === 'this')) {
        this.advance();
        const kind = this.advance().value as 'base' | 'this';
        this.expect(PSTokenType.LPAREN);
        const args = this.parseArgumentList();
        this.expect(PSTokenType.RPAREN);
        initializer = { kind, arguments: args };
      }
      this.skipTerminators();
      this.expect(PSTokenType.LBRACE);
      const body = this.parseStatementList(() => this.check(PSTokenType.RBRACE));
      this.expect(PSTokenType.RBRACE);
      return { type: 'MethodDefinition', modifiers, returnType: memberType, name: memberName, parameters: params, body, initializer, position: pos };
    }

    // Property
    let initializer = null;
    if (this.check(PSTokenType.ASSIGN)) { this.advance(); initializer = this.parseExpression(); }
    return { type: 'PropertyDeclaration', modifiers, propertyType: memberType, name: memberName, initializer, attributes, position: pos };
  }

  // ─── enum ──────────────────────────────────────────────────────────────────

  private parseEnumDef(): PSEnumDefinition {
    const pos = this.pos_();
    this.expectWord('enum');
    const name = this.advance().value;
    let baseType: string | null = null;
    if (this.checkValue(PSTokenType.WORD, ':')) { this.advance(); baseType = this.advance().value; }
    this.skipNewlinesOnly();
    this.expect(PSTokenType.LBRACE);
    this.skipTerminators();
    const members: PSEnumMember[] = [];
    while (!this.check(PSTokenType.RBRACE) && !this.isAtEnd()) {
      const memberName = this.advance().value;
      let value = null;
      if (this.check(PSTokenType.ASSIGN)) { this.advance(); value = this.parseExpression(); }
      members.push({ name: memberName, value });
      this.skipTerminators();
    }
    this.expect(PSTokenType.RBRACE);
    return { type: 'EnumDefinition', name, baseType, members, position: pos };
  }

  // ─── Control flow ──────────────────────────────────────────────────────────

  private parseReturnStatement(): PSReturnStatement {
    const pos = this.pos_();
    this.expectWord('return');
    // `return`'s operand is a pipeline in PowerShell grammar, not a
    // restricted expression — `return Get-Something 5` must invoke
    // Get-Something with a positional arg, same as `$x = Get-Something 5`
    // already does via parseAssignmentRHS().
    const value = !this.isTerminator() && !this.isAtEnd() && this.canStartExpression()
      ? this.parseAssignmentRHS() : null;
    return { type: 'ReturnStatement', value, position: pos };
  }

  /**
   * `exit [<code>]`. A keyword, not a command — without this the word
   * fell through to command lookup and every script ending in `exit 0`
   * closed on "the term 'exit' is not recognized".
   */
  private parseExitStatement(): PSExitStatement {
    const pos = this.pos_();
    this.expectWord('exit');
    const value = !this.isTerminator() && !this.isAtEnd() && this.canStartExpression()
      ? this.parseAssignmentRHS() : null;
    return { type: 'ExitStatement', value, position: pos };
  }

  private parseBreakStatement(): PSBreakStatement {
    const pos = this.pos_();
    this.expectWord('break');
    const label = this.check(PSTokenType.WORD) && !this.isTerminator() ? this.advance().value : null;
    return { type: 'BreakStatement', label, position: pos };
  }

  private parseContinueStatement(): PSContinueStatement {
    const pos = this.pos_();
    this.expectWord('continue');
    const label = this.check(PSTokenType.WORD) && !this.isTerminator() ? this.advance().value : null;
    return { type: 'ContinueStatement', label, position: pos };
  }

  private parseThrowStatement(): PSThrowStatement {
    const pos = this.pos_();
    this.expectWord('throw');
    const value = !this.isTerminator() && !this.isAtEnd() && this.canStartExpression()
      ? this.parseExpression() : null;
    return { type: 'ThrowStatement', value, position: pos };
  }

  private parseTrapStatement(): PSTrapStatement {
    const pos = this.pos_();
    this.expectWord('trap');
    let exceptionType: string | null = null;
    if (this.check(PSTokenType.TYPE)) exceptionType = this.advance().value;
    const body = this.parseScriptBlock();
    return { type: 'TrapStatement', exceptionType, body, position: pos };
  }

  private parseUsingStatement() {
    const pos = this.pos_();
    this.expectWord('using');
    const kindTok = this.advance(); // module, namespace, assembly
    const kind = kindTok.value as 'module' | 'namespace' | 'assembly';
    const name = this.peek().type === PSTokenType.STRING_SINGLE || this.peek().type === PSTokenType.STRING_DOUBLE
      ? this.advance().value
      : this.advance().value;
    return { type: 'UsingStatement' as const, kind, name, position: pos };
  }

  // ─── Script Block { ... } ──────────────────────────────────────────────────

  private parseScriptBlock(): PSScriptBlock {
    const outerInsideArray = this.insideArrayLiteral;
    this.insideArrayLiteral = false;
    try {
      return this.parseScriptBlockBody();
    } finally {
      this.insideArrayLiteral = outerInsideArray;
    }
  }

  private parseScriptBlockBody(): PSScriptBlock {
    const pos = this.pos_();
    this.skipTerminators();
    const openBrace = this.expect(PSTokenType.LBRACE);
    this.skipTerminators();

    let paramBlock: PSParamBlock | null = null;
    let beginBlock = null, processBlock = null, endBlock = null, cleanBlock = null;
    let body = null;

    // Skip function-level attribute declarations like [CmdletBinding()] before param()
    const blockAttributes: PSAttribute[] = [];
    while (this.check(PSTokenType.LBRACKET)
           && this.peekAt(1)?.type === PSTokenType.WORD
           && !this.check(PSTokenType.RBRACE)) {
      blockAttributes.push(this.parseBracketAttribute());
      this.skipTerminators();
    }

    // param() block at the very start of the script block
    if (this.checkValue(PSTokenType.WORD, 'param')) {
      paramBlock = this.parseParamBlock();
      paramBlock.attributes = blockAttributes;
      this.skipTerminators();
    }

    // Named blocks begin/process/end
    if (this.checkValue(PSTokenType.WORD, 'begin')
        || this.checkValue(PSTokenType.WORD, 'process')
        || this.checkValue(PSTokenType.WORD, 'end')
        || (this.check(PSTokenType.WORD) && this.peek().value.toLowerCase() === 'clean' && this.peekAt(1)?.type === PSTokenType.LBRACE)
        || this.checkValue(PSTokenType.WORD, 'dynamicparam')) {
      while (!this.check(PSTokenType.RBRACE) && !this.isAtEnd()) {
        const blockKw = this.peek().value.toLowerCase();
        this.advance(); // consume begin/process/end
        this.skipNewlinesOnly();
        const bl = this.parseInnerBlock();
        if (blockKw === 'begin') beginBlock = bl;
        else if (blockKw === 'process') processBlock = bl;
        else if (blockKw === 'end') endBlock = bl;
        else if (blockKw === 'clean') cleanBlock = bl;
        this.skipTerminators();
      }
    } else {
      // Regular body
      body = this.parseStatementList(() => this.check(PSTokenType.RBRACE));
    }

    const closeBrace = this.expect(PSTokenType.RBRACE);
    const sb = makeScriptBlock(body, paramBlock, pos);
    if (this.source !== null) sb.sourceText = this.source.slice(openBrace.position.offset + 1, closeBrace.position.offset).trim();
    if (this.source !== null) sb.extentText = this.source.slice(openBrace.position.offset, closeBrace.position.offset + 1);
    sb.beginBlock = beginBlock;
    sb.processBlock = processBlock;
    sb.endBlock = endBlock;
    sb.cleanBlock = cleanBlock;
    return sb;
  }

  private parseInnerBlock() {
    this.expect(PSTokenType.LBRACE);
    this.skipTerminators();
    const stmts = this.parseStatementList(() => this.check(PSTokenType.RBRACE));
    this.expect(PSTokenType.RBRACE);
    return stmts;
  }

  // ─── param() block ─────────────────────────────────────────────────────────

  private parseParamBlock(): PSParamBlock {
    const pos = this.pos_();
    this.expectWord('param');
    this.expect(PSTokenType.LPAREN);
    const parameters: PSParamDeclaration[] = [];

    while (!this.check(PSTokenType.RPAREN) && !this.isAtEnd()) {
      this.skipTerminators();
      if (this.check(PSTokenType.RPAREN)) break;
      parameters.push(this.parseParamDeclaration());
      this.skipTerminators();
      if (this.check(PSTokenType.COMMA)) { this.advance(); this.skipTerminators(); }
    }

    this.expect(PSTokenType.RPAREN);
    return { type: 'ParamBlock', attributes: [], parameters, position: pos };
  }

  private parseParamDeclaration(): PSParamDeclaration {
    const pos = this.pos_();
    const attrs: PSAttribute[] = [];

    // [Attribute(...)] decorators — handles both TYPE-style and LBRACKET-WORD-style
    while (true) {
      const next = this.skipNewlinesPeek();
      if (next.type === PSTokenType.TYPE && this.peekAfterNewlines(1)?.type !== PSTokenType.VARIABLE) {
        this.skipNewlinesOnly();
        attrs.push(this.parseAttribute());
      } else if (next.type === PSTokenType.LBRACKET && this.peekAfterNewlines(1)?.type === PSTokenType.WORD) {
        this.skipNewlinesOnly();
        attrs.push(this.parseBracketAttribute());
      } else {
        break;
      }
    }

    // [type] annotation
    let paramType: string | null = null;
    this.skipNewlinesOnly();
    if (this.check(PSTokenType.TYPE)) {
      paramType = this.advance().value;
      this.skipNewlinesOnly();
    }

    const varTok = this.expect(PSTokenType.VARIABLE);
    const name = makeVariable(varTok.value, varTok.position);

    let defaultValue: PSExpression | null = null;
    if (this.check(PSTokenType.ASSIGN)) {
      this.advance();
      // Comma separates parameters in the param block — don't let comma form an array here.
      defaultValue = this.parseExpression(0, true);
    }

    return { type: 'ParamDeclaration', attributes: attrs, paramType, name, defaultValue, mandatory: false, position: pos };
  }

  /** Parse a [Word(...)] style attribute (LBRACKET form). */
  private parseBracketAttribute(): PSAttribute {
    const pos = this.pos_();
    this.advance(); // consume [
    const name = this.advance().value; // consume Word (attribute name)
    const positionalArgs: PSExpression[] = [];
    const namedArgs: Record<string, PSExpression> = {};
    if (this.check(PSTokenType.LPAREN)) {
      this.advance(); // consume (
      while (!this.check(PSTokenType.RPAREN) && !this.isAtEnd()) {
        if ((this.check(PSTokenType.WORD) || this.check(PSTokenType.PARAMETER))
            && this.peekAt(1)?.type === PSTokenType.ASSIGN) {
          const k = this.advance().value;
          this.advance(); // =
          namedArgs[k] = this.parseExpression(0, true);
        } else {
          positionalArgs.push(this.parseExpression(0, true));
        }
        if (this.check(PSTokenType.COMMA)) this.advance();
      }
      this.expect(PSTokenType.RPAREN);
    }
    if (this.check(PSTokenType.RBRACKET)) this.advance(); // consume ]
    return { type: 'Attribute', name, positionalArgs, namedArgs, position: pos };
  }

  /** Skip a [Word(...)] attribute without parsing it into an AST node. */
  private skipBracketAttribute(): void {
    this.advance(); // [
    this.advance(); // Word (attribute name)
    if (this.check(PSTokenType.LPAREN)) {
      this.advance(); // (
      let depth = 1;
      while (!this.isAtEnd() && depth > 0) {
        if (this.check(PSTokenType.LPAREN)) depth++;
        else if (this.check(PSTokenType.RPAREN)) depth--;
        this.advance();
      }
    }
    if (this.check(PSTokenType.RBRACKET)) this.advance(); // ]
  }

  private parseAttribute(): PSAttribute {
    const pos = this.pos_();
    const name = this.advance().value; // TYPE token contains the attribute name

    const positionalArgs: PSExpression[] = [];
    const namedArgs: Record<string, PSExpression> = {};

    if (this.check(PSTokenType.LPAREN)) {
      this.advance();
      while (!this.check(PSTokenType.RPAREN) && !this.isAtEnd()) {
        // Named arg: Name = value
        if ((this.check(PSTokenType.WORD) || this.check(PSTokenType.PARAMETER))
            && this.peekAt(1)?.type === PSTokenType.ASSIGN) {
          const k = this.advance().value;
          this.advance(); // =
          namedArgs[k] = this.parseExpression();
        } else {
          positionalArgs.push(this.parseExpression());
        }
        if (this.check(PSTokenType.COMMA)) this.advance();
      }
      this.expect(PSTokenType.RPAREN);
    }

    return { type: 'Attribute', name, positionalArgs, namedArgs, position: pos };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Expression Parsing — Pratt-style (precedence climbing)
  // ═══════════════════════════════════════════════════════════════════════════

  parseExpression(minPrec: number = 0, noComma = false): PSExpression {
    // Unary prefix operators
    let left = this.parseUnaryExpression();

    // Binary operators via precedence climbing
    while (true) {
      const op = this.currentBinaryOp();
      if (!op) break;
      const prec = PRECEDENCE[op] ?? 0;
      if (prec <= minPrec) break;
      if (noComma && op === ',') break;

      // Comma operator → build an ArrayExpression collecting all same-prec elements
      if (op === ',') {
        const elements: PSStatement[] = [this.exprToStatement(left)];
        while (this.check(PSTokenType.COMMA)) {
          const comma = this.advance();
          this.skipTerminators();
          if (this.isAtEnd()) {
            const afterComma = { ...comma.position, offset: comma.position.offset + 1, column: comma.position.column + 1 };
            throw new PSParserError("Missing expression after ','.", afterComma, 1, 'MissingExpressionAfterToken');
          }
          if (this.isTerminator() || this.check(PSTokenType.PIPE)) break;
          elements.push(this.exprToStatement(this.parseExpression(PRECEDENCE[','])));
        }
        left = makeCommaList(elements, left.position);
        continue;
      }

      this.advance(); // consume operator token
      this.skipNewlinesOnly();
      const right = this.parseExpression(op === '??' ? prec - 0.1 : prec, noComma);
      if (op === '..') {
        left = makeRange(left, right, left.position);
        continue;
      }
      left = makeBinary(op as PSBinaryOperator, left, right, left.position);
    }

    if (minPrec === 0 && this.check(PSTokenType.QUESTION)) return this.parseTernaryTail(left, noComma);
    return left;
  }

  private parseTernaryTail(condition: PSExpression, noComma: boolean): PSExpression {
    const pos = this.pos_();
    this.advance();
    this.skipNewlinesOnly();
    const whenTrue = this.parseExpression(0, noComma);
    this.skipNewlinesOnly();
    if (!this.checkValue(PSTokenType.WORD, ':')) {
      throw new PSParserError("Missing ':' in the ternary expression.", this.peek().position, 1, 'MissingColonInTernaryExpression');
    }
    this.advance();
    this.skipNewlinesOnly();
    const whenFalse = this.parseExpression(0, noComma);
    return { type: 'TernaryExpression', condition, whenTrue, whenFalse, position: pos };
  }

  private parseUnaryExpression(): PSExpression {
    const pos = this.pos_();

    // -not, !
    if (this.check(PSTokenType.NOT)) {
      this.advance();
      return makeUnary('!', this.parseUnaryExpression(), pos);
    }
    if (this.checkValue(PSTokenType.PARAMETER, 'not')) {
      this.advance();
      return makeUnary('-not', this.parseUnaryExpression(), pos);
    }
    if (this.checkValue(PSTokenType.PARAMETER, 'bnot')) {
      this.advance();
      return makeUnary('-bnot' as PSUnaryOperator, this.parseUnaryExpression(), pos);
    }
    if (this.checkValue(PSTokenType.PARAMETER, 'join') || this.checkValue(PSTokenType.PARAMETER, 'split')) {
      const operator = `-${this.advance().value}` as PSUnaryOperator;
      this.skipTerminators();
      return makeUnary(operator, this.parseUnaryExpression(), pos);
    }

    // Unary comma — `,expr` is a single-element array wrapping expr
    // (PowerShell idiom: `,$x`, `,@(1,2,3)` to emit an array as ONE
    // pipeline item without unrolling). Modelled as a UnaryExpression so
    // the array-literal evaluator (which flattens) doesn't unwrap it.
    if (this.check(PSTokenType.COMMA)) {
      this.advance();
      return makeUnary(',' as PSUnaryOperator, this.parseUnaryExpression(), pos);
    }

    // Prefix ++ and --
    if (this.check(PSTokenType.INCREMENT)) {
      this.advance();
      const operand = this.parseUnaryExpression() as PSVariableExpression;
      return makeAssignment(operand, '+=', makeLiteral(1, '1', 'number', pos), pos) as unknown as PSExpression;
    }
    if (this.check(PSTokenType.DECREMENT)) {
      this.advance();
      const operand = this.parseUnaryExpression() as PSVariableExpression;
      return makeAssignment(operand, '-=', makeLiteral(1, '1', 'number', pos), pos) as unknown as PSExpression;
    }

    const signedNumber = this.foldSignIntoNumber();
    if (signedNumber !== null) return signedNumber;

    // Unary + and - (arithmetic sign)
    if (this.check(PSTokenType.MINUS)) {
      this.advance();
      return makeUnary('-', this.parseUnaryExpression(), pos);
    }
    if (this.check(PSTokenType.PLUS)) {
      this.advance();
      return makeUnary('+', this.parseUnaryExpression(), pos);
    }

    // Type cast: [TypeName] expr — but if followed by ::, it's a type literal for static member access
    if (this.check(PSTokenType.TYPE)) {
      if (this.peekAt(1)?.type === PSTokenType.STATIC_MEMBER || this.peekAt(1)?.type === PSTokenType.DOT) {
        // Fall through to parsePrimaryExpression which handles TYPE → TypeLiteral,
        // then parsePostfixExpression handles the :: operator.
        return this.parsePostfixExpression();
      }
      // If `[type]` is a bare value (right operand of `-is`/`-as`, end of
      // expression, before a pipe, etc.) there is no operand to cast — emit
      // it as a TypeLiteral so the parent operator gets the right shape.
      const next = this.peekAt(1);
      if (!next || next.type === PSTokenType.EOF
          || next.type === PSTokenType.NEWLINE
          || next.type === PSTokenType.SEMICOLON
          || next.type === PSTokenType.PIPE
          || next.type === PSTokenType.RPAREN
          || next.type === PSTokenType.RBRACE
          || next.type === PSTokenType.RBRACKET
          || next.type === PSTokenType.COMMA
          || next.type === PSTokenType.ASSIGN
          || next.type === PSTokenType.PARAMETER) {
        return this.parsePostfixExpression();
      }
      const typeName = this.advance().value;
      const operand = this.parseUnaryExpression();
      return makeCast(typeName, operand, pos);
    }

    return this.parsePostfixExpression();
  }

  /** Returns the binary operator string for the current token, or null */
  private currentBinaryOp(): string | null {
    const tok = this.peek();

    if (tok.type === PSTokenType.PLUS) return '+';
    if (tok.type === PSTokenType.MINUS) return '-';
    if (tok.type === PSTokenType.MULTIPLY) return '*';
    if (tok.type === PSTokenType.DIVIDE) return '/';
    if (tok.type === PSTokenType.MODULO) return '%';
    if (tok.type === PSTokenType.COMMA) return ',';
    if (tok.type === PSTokenType.NULL_COALESCE) return '??';
    if (tok.type === PSTokenType.RANGE) return '..';

    if (tok.type === PSTokenType.PARAMETER) {
      const v = `-${tok.value}`;
      if (PRECEDENCE[v] !== undefined) return v;
    }

    return null;
  }

  // ─── Postfix expressions (.member, [index], method()) ─────────────────────

  private startsDynamicMemberName(): boolean {
    return this.check(PSTokenType.VARIABLE) || this.check(PSTokenType.LPAREN) || this.check(PSTokenType.SUBEXPR);
  }

  private parseDynamicMember(object: PSExpression, pos: SourcePosition, nullConditional: boolean): PSExpression {
    const name = this.parsePrimaryExpression();
    const member = nullConditional
      ? { ...makeMember(object, name, true, pos), nullConditional: true }
      : makeMember(object, name, true, pos);
    if (!this.check(PSTokenType.LPAREN)) return member;
    this.advance();
    const args = this.parseArgumentList();
    this.expect(PSTokenType.RPAREN);
    return { type: 'InvocationExpression', callee: member, arguments: args, position: pos };
  }

  private foldSignIntoNumber(): PSExpression | null {
    const sign = this.peek();
    if (sign.type !== PSTokenType.MINUS && sign.type !== PSTokenType.PLUS) return null;
    const number = this.peekAt(1);
    if (number === undefined || number.type !== PSTokenType.NUMBER || number.position.offset !== sign.position.offset + 1) return null;
    this.advance();
    if (!/^[+-]/.test(number.value)) {
      this.tokens[this.pos] = { ...number, value: (sign.type === PSTokenType.MINUS ? '-' : '+') + number.value };
    }
    return this.parsePostfixExpression();
  }

  private parsePostfixExpression(): PSExpression {
    let expr = this.parsePrimaryExpression();

    while (true) {
      if (this.check(PSTokenType.DOT)) {
        const pos = this.pos_();
        this.advance();
        // `$obj.'nom de propriété'` — la forme entre guillemets, seule
        // façon de nommer une propriété qui n'est pas un identifiant
        // simple. Sans elle, `$xml.Event.EventData.Data[0].'#text'` — la
        // manière canonique de lire un champ d'EventData — laissait le
        // point sans effet et rendait l'objet entier au lieu de la
        // valeur. Le nom n'est pas développé : à ce stade seule la forme
        // littérale est acceptée, la forme `."$var"` reste à faire.
        if (this.startsDynamicMemberName()) {
          expr = this.parseDynamicMember(expr, pos, false);
          continue;
        }
        if (this.check(PSTokenType.STRING_SINGLE) || this.check(PSTokenType.STRING_DOUBLE)) {
          const member = this.advance().value;
          if (this.check(PSTokenType.LPAREN)) {
            this.advance();
            const args = this.parseArgumentList();
            this.expect(PSTokenType.RPAREN);
            expr = { type: 'InvocationExpression', callee: makeMember(expr, member, false, pos), arguments: args, position: pos };
          } else {
            expr = makeMember(expr, member, false, pos);
          }
          continue;
        }
        if (this.check(PSTokenType.WORD) || this.check(PSTokenType.NUMBER)) {
          // The lexer may bundle "Name.ToUpper" as a single WORD token (it
          // doesn't stop at '.').  Split on '.' so we get proper chained
          // member accesses: $_.Name.ToUpper() → MemberExpr(MemberExpr($_, "Name"), "ToUpper")()
          const rawMember = this.advance().value;
          const parts = rawMember.split('.');
          for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            const isLast = i === parts.length - 1;
            if (isLast && this.check(PSTokenType.LPAREN)) {
              this.advance();
              const args = this.parseArgumentList();
              this.expect(PSTokenType.RPAREN);
              expr = { type: 'InvocationExpression', callee: makeMember(expr, part, false, pos), arguments: args, position: pos };
            } else {
              expr = makeMember(expr, part, false, pos);
            }
          }
        }
        continue;
      }

      if (this.check(PSTokenType.STATIC_MEMBER)) {
        const pos = this.pos_();
        this.advance();
        const [member, ...chain] = this.advance().value.split('.');
        const typeName = (expr as { typeName?: string }).typeName ?? '';
        const staticMember = { type: 'StaticMemberExpression' as const, typeName, member, position: pos };
        if (chain.length === 0 && this.check(PSTokenType.LPAREN)) {
          this.advance();
          const args = this.parseArgumentList();
          this.expect(PSTokenType.RPAREN);
          expr = { type: 'InvocationExpression', callee: staticMember, arguments: args, position: pos };
          continue;
        }
        expr = staticMember;
        chain.forEach((part, index) => {
          const last = index === chain.length - 1;
          if (last && this.check(PSTokenType.LPAREN)) {
            this.advance();
            const args = this.parseArgumentList();
            this.expect(PSTokenType.RPAREN);
            expr = { type: 'InvocationExpression', callee: makeMember(expr, part, false, pos), arguments: args, position: pos };
          } else {
            expr = makeMember(expr, part, false, pos);
          }
        });
        continue;
      }

      if (this.check(PSTokenType.NULL_COND_DOT)) {
        const pos = this.pos_();
        this.advance();
        if (this.startsDynamicMemberName()) {
          expr = this.parseDynamicMember(expr, pos, true);
          continue;
        }
        const member = this.check(PSTokenType.STRING_SINGLE) || this.check(PSTokenType.STRING_DOUBLE)
          ? this.advance().value : this.advance().value.split('.')[0];
        if (this.check(PSTokenType.LPAREN)) {
          this.advance();
          const args = this.parseArgumentList();
          this.expect(PSTokenType.RPAREN);
          expr = { type: 'InvocationExpression', callee: { ...makeMember(expr, member, false, pos), nullConditional: true }, arguments: args, position: pos };
        } else {
          expr = { ...makeMember(expr, member, false, pos), nullConditional: true };
        }
        continue;
      }

      if (this.check(PSTokenType.NULL_COND_INDEX)) {
        const pos = this.pos_();
        this.advance();
        const index = this.parseExpression();
        this.expect(PSTokenType.RBRACKET);
        expr = { ...makeIndex(expr, index, pos), nullConditional: true };
        continue;
      }

      // Index access: expr[index]
      if (this.check(PSTokenType.LBRACKET)) {
        const pos = this.pos_();
        this.advance();
        if (this.check(PSTokenType.SEMICOLON)) {
          throw new PSParserError('Missing array index expression.', this.pos_(), 1, 'MissingArrayIndexExpression');
        }
        const index = this.parseExpression();
        this.expect(PSTokenType.RBRACKET);
        expr = makeIndex(expr, index, pos);
        continue;
      }

      // Postfix ++ / -- : convert to assignment expression ($x++ → $x += 1)
      if (this.isIncrDecr() && (expr.type === 'CommandExpression' || expr.type === 'LiteralExpression' || this.startsDoubleDashedWord())) break;
      if (this.check(PSTokenType.INCREMENT)) {
        const pos = this.pos_();
        this.advance();
        const target = expr as PSVariableExpression;
        expr = { ...makeAssignment(target, '+=', makeLiteral(1, '1', 'number', pos), pos), postfix: true } as unknown as PSExpression;
        continue;
      }
      if (this.check(PSTokenType.DECREMENT)) {
        const pos = this.pos_();
        this.advance();
        const target = expr as PSVariableExpression;
        expr = { ...makeAssignment(target, '-=', makeLiteral(1, '1', 'number', pos), pos), postfix: true } as unknown as PSExpression;
        continue;
      }

      break;
    }

    return expr;
  }

  // ─── Primary Expressions ───────────────────────────────────────────────────

  private parsePrimaryExpression(): PSExpression {
    const pos = this.pos_();
    const tok = this.peek();

    // ── `if`/`switch` as a value-yielding expression (real PowerShell:
    // these aren't limited to a top-level `$x = if (...) {...}` assignment
    // RHS — they're valid anywhere a value is expected, e.g. a hashtable
    // literal's value position (`@{ K = if ($c) {1} else {2} }`), a
    // function argument, etc. `parseAssignmentRHS()` already had this
    // special-case for the assignment position; mirrored here so every
    // other expression context gets it too. ──
    if (tok.type === PSTokenType.WORD && tok.value === 'switch') {
      const stmt = this.parseSwitchStatement();
      return { type: 'StatementExpression', stmt, position: pos } as unknown as PSExpression;
    }
    if (tok.type === PSTokenType.WORD && tok.value === 'if') {
      const stmt = this.parseIfStatement();
      return { type: 'StatementExpression', stmt, position: pos } as unknown as PSExpression;
    }

    // ── Parenthesized expression or pipeline (expr | cmd ...) ──
    if (tok.type === PSTokenType.LPAREN) {
      this.advance();
      this.skipTerminators();
      const outerInsideArray = this.insideArrayLiteral;
      this.insideArrayLiteral = false;
      try {
        return this.parseParenthesizedBody();
      } finally {
        this.insideArrayLiteral = outerInsideArray;
      }
    }

    // ── Variable ──
    if (tok.type === PSTokenType.VARIABLE) {
      this.advance();
      // Special automatic variables → literals
      if (tok.value === 'true') return makeLiteral(true, '$true', 'boolean', pos);
      if (tok.value === 'false') return makeLiteral(false, '$false', 'boolean', pos);
      if (tok.value === 'null') return makeLiteral(null, '$null', 'null', pos);
      return makeVariable(tok.value, pos);
    }

    // ── Subexpression $(...) ──
    if (tok.type === PSTokenType.SUBEXPR) {
      this.advance();
      // Parse the inner content recursively
      const innerTokens = new PSLexer_().tokenize(tok.value);
      const innerParser = new PSParser();
      const innerAst = innerParser.parse(innerTokens);
      return { type: 'SubExpression', body: innerAst.body, position: pos };
    }

    // ── Array expression @(...) ──
    if (tok.type === PSTokenType.AT && this.peekAt(1)?.type === PSTokenType.LPAREN) {
      this.advance(); // @
      this.advance(); // (
      this.skipTerminators();
      const elements: PSStatement[] = [];
      const prevInsideArray = this.insideArrayLiteral;
      this.insideArrayLiteral = false;
      try {
        while (!this.check(PSTokenType.RPAREN) && !this.isAtEnd()) {
          elements.push(this.parseStatement());
          this.skipTerminators();
          if (this.check(PSTokenType.COMMA)) { this.advance(); this.skipTerminators(); }
        }
      } finally {
        this.insideArrayLiteral = prevInsideArray;
      }
      this.expect(PSTokenType.RPAREN);
      return makeArrayExpr(elements, pos);
    }

    // ── Hashtable @{...} ──
    if (tok.type === PSTokenType.AT && this.peekAt(1)?.type === PSTokenType.LBRACE) {
      this.advance(); // @
      this.advance(); // {
      this.skipTerminators();
      const pairs: PSHashtablePair[] = [];
      const outerInsideArray = this.insideArrayLiteral;
      this.insideArrayLiteral = false;
      while (!this.check(PSTokenType.RBRACE) && !this.isAtEnd()) {
        // In hashtable key position, barewords are string literals
        const key = this.parseHashtableKey();
        this.expect(PSTokenType.ASSIGN);
        this.skipNewlinesOnly();
        const value = this.parseAssignmentRHS();
        pairs.push({ key, value });
        this.skipTerminators();
        if (this.check(PSTokenType.SEMICOLON)) { this.advance(); this.skipTerminators(); }
      }
      this.insideArrayLiteral = outerInsideArray;
      this.expect(PSTokenType.RBRACE);
      return makeHashtable(pairs, pos);
    }

    // ── Bare @ alone ──
    if (tok.type === PSTokenType.AT) {
      this.advance();
      return { type: 'CommandExpression', name: '@', position: pos };
    }

    // ── Script block { ... } ──
    if (tok.type === PSTokenType.LBRACE) {
      return this.parseScriptBlock();
    }

    // ── Type literal [TypeName] — when used as a value ──
    if (tok.type === PSTokenType.TYPE) {
      this.advance();
      return { type: 'TypeLiteral', typeName: tok.value, position: pos };
    }

    // ── Splatting @varname ──
    if (tok.type === PSTokenType.SPLATTED) {
      this.advance();
      return { type: 'SplatExpression', name: tok.value, position: pos };
    }

    // ── Number literal ──
    if (tok.type === PSTokenType.NUMBER) {
      this.advance();
      return this.makeNumberLiteral(tok.value, pos);
    }

    // ── String literals ──
    if (tok.type === PSTokenType.STRING_SINGLE) {
      this.advance();
      return makeLiteral(tok.value, tok.value, 'string', pos);
    }
    if (tok.type === PSTokenType.STRING_DOUBLE) {
      this.advance();
      return makeLiteral(tok.value, tok.value, 'expandable', pos);
    }
    if (tok.type === PSTokenType.HEREDOC_SINGLE) {
      this.advance();
      return makeLiteral(tok.value, tok.value, 'string', pos);
    }
    if (tok.type === PSTokenType.HEREDOC_DOUBLE) {
      this.advance();
      return makeLiteral(tok.value, tok.value, 'expandable', pos);
    }

    // ── Bareword (used in expression context) ──
    if (tok.type === PSTokenType.WORD) {
      this.advance();
      return { type: 'CommandExpression', name: tok.value, position: pos };
    }

    // ── Unknown — skip and return a placeholder ──
    this.advance();
    return { type: 'CommandExpression', name: tok.value, position: pos };
  }

  /** In hashtable key position, bareword identifiers become string literals */
  private parseHashtableKey(): PSExpression {
    const pos = this.pos_();
    const tok = this.peek();
    if (tok.type === PSTokenType.WORD) {
      this.advance();
      return makeLiteral(tok.value, tok.value, 'string', pos);
    }
    return this.parseExpression();
  }

  private makeNumberLiteral(raw: string, pos: SourcePosition): PSLiteralExpression {
    const value = parseNumberLiteral(raw);
    if (value === null) throw new PSParserError(`The numeric constant ${raw} is not valid.`, pos, raw.length, 'BadNumericConstant');
    return makeLiteral(value as unknown as number, raw, 'number', pos);
  }

  // ─── Argument list (method calls) ──────────────────────────────────────────

  private parseArgumentList(): PSExpression[] {
    const args: PSExpression[] = [];
    this.skipNewlinesOnly();
    if (this.check(PSTokenType.RPAREN)) return args;
    args.push(this.parseExpression(0, true));
    this.skipNewlinesOnly();
    while (this.check(PSTokenType.COMMA)) {
      this.advance();
      this.skipNewlinesOnly();
      args.push(this.parseExpression(0, true));
      this.skipNewlinesOnly();
    }
    return args;
  }
}

// Lazy import of PSLexer to avoid circular deps — used only for parsing SUBEXPR content
import { parseNumberLiteral } from '@/powershell/runtime/semantics/PSLiteral';
import { PSLexer as PSLexer_ } from '@/powershell/lexer/PSLexer';
