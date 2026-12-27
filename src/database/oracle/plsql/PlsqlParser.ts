import { XML_METHODS, xmlMethod } from '../xml/XmlFunctions';
import { isPlaceholderVariable } from './placeholders';
import { timingPointOf, type CompoundTriggerBody, type TimingPoint, type TimingSection } from '../triggers/CompoundTrigger';
import { tokenizePlsql, PlsqlToken, PlsqlLexParseError } from './PlsqlLexer';
import { COMPOUND_SECTION_WORDS, EMPTY_COMPOUND_TRIGGER, AFTER_CALL_NAME, AFTER_CALL_STATEMENT, AFTER_BLOCK_END, AFTER_END_OF_FILE, AFTER_EXPRESSION_OPERAND, AFTER_PARAMETER_TYPE, EXPRESSION_AFTER_ASSIGNMENT, EXPRESSION_AFTER_OPERATOR, encounteredMessage, ignoredSymbolMessage } from './ExpectedSymbols';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { DateTimeValue } from './DateTimeValue';
import { formatInterval, INTERVAL_ARITHMETIC_PRECISION, parseIntervalText } from '../functions/intervalValue';
import type {
  Block, Stmt, Expr, Declaration, TypeRef, CallArg, ExceptionHandler,
  AssignTarget, ParamDecl, SubprogramDecl, VarDecl, CursorDecl,
} from './PlsqlAst';

export const PREDEFINED_NOT_NULL_SUBTYPES: readonly string[] = ['NATURALN', 'POSITIVEN', 'SIMPLE_INTEGER', 'SIMPLE_FLOAT', 'SIMPLE_DOUBLE'];
const STMT_KEYWORDS = new Set([
  'IF', 'CASE', 'LOOP', 'WHILE', 'FOR', 'EXIT', 'CONTINUE', 'GOTO', 'RETURN',
  'RAISE', 'NULL', 'BEGIN', 'DECLARE', 'OPEN', 'FETCH', 'CLOSE', 'END',
  'ELSIF', 'ELSE', 'WHEN', 'THEN', 'EXCEPTION',
]);

const INTERVAL_FIELDS: ReadonlySet<string> = new Set(['YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND']);

const AFTER_DEFINED_SUBPROGRAM: readonly string[] = ['FUNCTION', 'PRAGMA', 'PROCEDURE'];

const SELECT_CLAUSES: ReadonlySet<string> = new Set(['FROM', 'WHERE', 'GROUP', 'HAVING', 'ORDER', 'CONNECT', 'START', 'UNION', 'FETCH', 'FOR']);

export class PlsqlParser {
  private toks: PlsqlToken[];
  private i = 0;
  private source: string;

  constructor(source: string) {
    this.source = source;
    this.toks = tokenizePlsql(source);
  }

  static parse(source: string): Block {
    return new PlsqlParser(source).parseProgram();
  }

  /**
   * Parse a standalone PL/SQL expression (e.g. a collection subscript
   * appearing inside embedded SQL). Throws PlsqlLexParseError on garbage.
   */
  static parseExpression(source: string): Expr {
    const p = new PlsqlParser(source);
    const e = p.parseExpr();
    if (!p.atEof()) p.err(`unexpected '${p.cur().value}' after expression`);
    return e;
  }

  /**
   * Parse the content of a CREATE PACKAGE [BODY] unit — everything after
   * IS/AS, including the closing `END [name];`. Grammar:
   *
   *   declarations [BEGIN init_statements [EXCEPTION handlers]] END [name][;]
   *
   * A spec carries forward subprogram declarations (no block); a body
   * carries the implementations, private declarations, and the optional
   * one-shot initialization block Oracle runs at package instantiation.
   */
  static parsePackageSection(source: string): {
    declarations: Declaration[];
    initBody: Stmt[];
    initHandlers: ExceptionHandler[];
  } {
    const p = new PlsqlParser(source);
    const declarations: Declaration[] = [];
    p.parseDeclarations(declarations, ['BEGIN', 'END']);
    let initBody: Stmt[] = [];
    const initHandlers: ExceptionHandler[] = [];
    if (p.isKw('BEGIN')) {
      p.advance();
      initBody = p.parseStatementsUntil(['END', 'EXCEPTION']);
      if (p.isKw('EXCEPTION')) {
        p.advance();
        p.parseHandlers(initHandlers);
      }
    }
    p.eatKw('END');
    if (p.cur().type === 'ident') p.advance();
    if (p.isOp(';')) p.advance();
    if (!p.atEof()) p.err(`unexpected trailing input '${p.cur().value}' after END`);
    return { declarations, initBody, initHandlers };
  }

  static parseCompoundTrigger(source: string): CompoundTriggerBody {
    const p = new PlsqlParser(source);
    p.eatKw('COMPOUND');
    p.eatKw('TRIGGER');
    const declarations: Declaration[] = [];
    const sections: TimingSection[] = [];
    p.parseDeclarations(declarations, COMPOUND_SECTION_WORDS.map(word => word.toUpperCase()).concat('END'));
    if (p.isKw('END')) p.encounteredExpecting(EMPTY_COMPOUND_TRIGGER);
    while (!p.isKw('END') && !p.atEof()) {
      const offset = p.cur().pos;
      const point = p.parseTimingPoint();
      if (p.isKw('AS')) p.advance();
      else p.eatKw('IS');
      const local: Declaration[] = [];
      p.parseDeclarations(local);
      const block = p.parseBlockBody(local);
      const closedAt = p.cur().pos;
      const closedAs = p.parseTimingPoint();
      p.eatOp(';');
      sections.push({ point, offset, endOffset: p.cur().pos, closedAs: { point: closedAs, offset: closedAt }, block });
    }
    p.eatKw('END');
    if (p.cur().type === 'ident') p.advance();
    if (p.isOp(';')) p.advance();
    if (!p.atEof()) p.encountered();
    return { declarations, sections };
  }

  private parseTimingPoint(): TimingPoint {
    const timing = this.isKw('BEFORE') || this.isKw('AFTER') ? this.advance().upper as 'BEFORE' | 'AFTER' : 'INSTEAD OF';
    if (timing === 'INSTEAD OF') {
      this.eatKw('INSTEAD');
      this.eatKw('OF');
    } else if (this.isKw('STATEMENT')) {
      this.advance();
      return timingPointOf(timing, false);
    }
    this.eatKw('EACH');
    this.eatKw('ROW');
    return timingPointOf(timing, true);
  }

  private peek(o = 0): PlsqlToken { return this.toks[Math.min(this.i + o, this.toks.length - 1)]; }
  private cur(): PlsqlToken { return this.toks[this.i]; }
  private atEof(): boolean { return this.cur().type === 'eof'; }
  private advance(): PlsqlToken { return this.toks[this.i++]; }

  private isKw(kw: string, o = 0): boolean {
    const t = this.peek(o);
    return t.type === 'ident' && t.upper === kw;
  }
  private isOp(op: string, o = 0): boolean {
    const t = this.peek(o);
    return t.type === 'op' && t.value === op;
  }
  private eatKw(kw: string): void {
    if (!this.isKw(kw)) {
      if (kw === 'LOOP') this.encounteredExpecting(['loop'], 'loop');
      this.err(`expected ${kw} but found '${this.cur().value || 'end-of-input'}'`);
    }
    this.advance();
  }
  private eatOp(op: string): void {
    if (!this.isOp(op)) {
      if (op === ';' && this.atEof() && this.toks[this.i - 1]?.upper === 'NULL') this.encounteredExpecting([';']);
      if (op === ';') this.encounteredExpecting(this.atEof() ? AFTER_END_OF_FILE : this.endsExpressionOperand() ? AFTER_EXPRESSION_OPERAND : [';'], ';');
      this.err(`expected '${op}' but found '${this.cur().value || 'end-of-input'}'`);
    }
    this.advance();
  }
  private endsExpressionOperand(): boolean {
    const previous = this.toks[this.i - 1];
    return previous !== undefined && (previous.type === 'number' || previous.type === 'string' || (previous.type === 'op' && previous.value === ')'));
  }
  private columnOf(token: PlsqlToken): number {
    if (token.type === 'eof') return Math.max(1, token.pos);
    return token.pos - (this.source.lastIndexOf('\n', token.pos - 1) + 1) + 1;
  }
  private err(msg: string): never {
    throw new PlsqlLexParseError(`PLS-00103: ${msg}`, this.cur().line, this.columnOf(this.cur()), this.cur().pos);
  }
  private symbolOf(token: PlsqlToken): string {
    if (token.type === 'eof') return 'end-of-file';
    if (isPlaceholderVariable(token.value)) return '';
    return token.type === 'ident' ? token.upper : token.value;
  }
  private encounteredExpecting(expected: readonly string[], substitute?: string): never {
    const token = this.cur();
    throw new PlsqlLexParseError(encounteredMessage(this.symbolOf(token), expected, substitute), token.line, this.columnOf(token), token.pos);
  }

  private encountered(): never {
    const token = this.cur();
    const column = token.pos - (this.source.lastIndexOf('\n', token.pos - 1) + 1) + 1;
    throw new PlsqlLexParseError(oracleError(ORACLE_ERRORS.PLS_00103, this.symbolOf(token)), token.line, column, token.pos);
  }

  parseProgram(): Block {
    const block = this.parseBlock(true);
    if (this.isOp(';')) this.advance();
    if (!this.atEof()) this.encountered();
    return block;
  }

  private parseBlock(outermost = false): Block {
    const declarations: Declaration[] = [];
    if (this.isKw('DECLARE')) {
      this.advance();
      this.parseDeclarations(declarations);
    }
    const block = this.parseBlockBody(declarations);
    if (this.cur().type === 'ident' && !isPlaceholderVariable(this.cur().value)) this.advance();
    else if (!outermost) this.requireBlockEnd();
    return block;
  }

  private parseBlockBody(declarations: Declaration[]): Block {
    this.eatKw('BEGIN');
    const body = this.parseStatementsUntil(['END', 'EXCEPTION']);
    const handlers: ExceptionHandler[] = [];
    if (this.isKw('EXCEPTION')) {
      this.advance();
      this.parseHandlers(handlers);
    }
    this.eatKw('END');
    return { kind: 'block', declarations, body, handlers };
  }

  private requireBlockEnd(): void {
    const token = this.cur();
    if (isPlaceholderVariable(token.value)) this.encounteredExpecting(AFTER_BLOCK_END, ';');
    if (token.type === 'number') throw new PlsqlLexParseError(ignoredSymbolMessage(token.value, AFTER_BLOCK_END), token.line, this.columnOf(token), token.pos);
  }

  private parseDeclarations(out: Declaration[], closing: readonly string[] = ['BEGIN']): void {
    while (!closing.some(word => this.isKw(word)) && !this.atEof()) {
      const defined = out.some(declaration => declaration.kind === 'subprogram' && declaration.block !== null);
      if (defined && !AFTER_DEFINED_SUBPROGRAM.some(word => this.isKw(word))) {
        this.encounteredExpecting([[...closing, ...AFTER_DEFINED_SUBPROGRAM].map(word => word.toLowerCase()).join(' ')]);
      }
      out.push(this.parseDeclaration());
    }
  }

  private parseDeclaration(): Declaration {
    const first = this.cur();
    const declaration = this.parseDeclarationForm();
    if (declaration.kind !== 'var') return { ...declaration, at: first.pos };
    return { ...declaration, nameAt: first.pos };
  }

  private parseDeclarationForm(): Declaration {
    if (this.isKw('PRAGMA')) {
      this.advance();
      const pragmaName = this.advance().upper;
      if (pragmaName === 'EXCEPTION_INIT') {
        this.eatOp('(');
        const name = this.advance().upper;
        this.eatOp(',');
        let sign = 1;
        if (this.isOp('-')) { this.advance(); sign = -1; }
        const code = sign * parseInt(this.advance().value, 10);
        this.eatOp(')');
        this.eatOp(';');
        return { kind: 'pragma_exception_init', exceptionName: name, code };
      }
      // AUTONOMOUS_TRANSACTION, SERIALLY_REUSABLE, UDF, INLINE(...),
      // RESTRICT_REFERENCES(...) — compile-time directives with no runtime
      // effect here; consume any argument list through the terminator.
      while (!this.isOp(';') && !this.atEof()) this.advance();
      this.eatOp(';');
      return { kind: 'pragma', name: pragmaName };
    }

    if (this.isKw('CURSOR')) return this.parseCursorDecl();

    if (this.isKw('TYPE')) return this.parseTypeDecl();
    if (this.isKw('SUBTYPE') && this.isKw('IS', 2)) return this.parseSubtypeDecl();

    if (this.isKw('PROCEDURE') || this.isKw('FUNCTION')) return this.parseSubprogram();

    const name = this.advance().value;
    if (this.isKw('EXCEPTION')) {
      this.advance();
      this.eatOp(';');
      return { kind: 'exception', name: name.toUpperCase() };
    }

    let constant = false;
    const at = this.cur().pos;
    if (this.isKw('CONSTANT')) { this.advance(); constant = true; }
    const typeToken = this.cur();
    const type = this.parseTypeRef();
    let notNull = false;
    if (this.isKw('NOT') && this.isKw('NULL', 1)) { this.advance(); this.advance(); notNull = true; }
    let init: Expr | null = null;
    if (this.isOp(':=') || this.isKw('DEFAULT')) {
      this.advance();
      init = this.parseExpr();
    }
    if ((notNull || type.notNull === true) && init === null) throw new PlsqlLexParseError(ORACLE_ERRORS.PLS_00218, typeToken.line, this.columnOf(typeToken), typeToken.pos);
    this.eatOp(';');
    return { kind: 'var', name: name.toUpperCase(), type, constant, notNull, init, at };
  }

  private parseCursorDecl(): CursorDecl {
    this.eatKw('CURSOR');
    const name = this.advance().upper;
    const params: { name: string; type: TypeRef; init: Expr | null }[] = [];
    if (this.isOp('(')) {
      this.advance();
      while (!this.isOp(')')) {
        const pn = this.advance().upper;
        if (this.isKw('IN')) this.advance();
        const pt = this.parseTypeRef();
        let init: Expr | null = null;
        if (this.isOp(':=') || this.isKw('DEFAULT')) { this.advance(); init = this.parseExpr(); }
        params.push({ name: pn, type: pt, init });
        if (this.isOp(',')) this.advance();
      }
      this.eatOp(')');
    }
    if (this.isKw('RETURN')) { this.advance(); this.parseTypeRef(); }
    this.eatKw('IS');
    const queryLine = this.cur().line;
    const query = this.captureSqlText();
    this.eatOp(';');
    return { kind: 'cursor', name, params, query, queryLine };
  }

  private readonly notNullSubtypes = new Set<string>(PREDEFINED_NOT_NULL_SUBTYPES);

  private parseSubtypeDecl(): Declaration {
    this.advance();
    const name = this.advance().upper;
    this.eatKw('IS');
    const base = this.parseTypeRef();
    if (this.isKw('RANGE')) {
      this.advance();
      const low = this.parseRangeBound();
      this.eatOp('..');
      base.range = { low, high: this.parseRangeBound() };
    }
    if (this.isKw('NOT') && this.isKw('NULL', 1)) { this.advance(); this.advance(); base.notNull = true; }
    if (base.notNull === true) this.notNullSubtypes.add(name);
    this.eatOp(';');
    return { kind: 'type', name, def: { form: 'subtype', base } };
  }

  private parseRangeBound(): number {
    const negative = this.isOp('-');
    if (negative) this.advance();
    const bound = Number(this.advance().value);
    return negative ? -bound : bound;
  }

  private parseTypeDecl(): Declaration {
    this.eatKw('TYPE');
    const name = this.advance().upper;
    this.eatKw('IS');
    if (this.isKw('RECORD')) {
      this.advance();
      this.eatOp('(');
      const fields: { name: string; type: TypeRef; init: Expr | null }[] = [];
      while (!this.isOp(')')) {
        const fn = this.advance().upper;
        const ft = this.parseTypeRef();
        if (this.isKw('NOT') && this.isKw('NULL', 1)) { this.advance(); this.advance(); }
        let fi: Expr | null = null;
        if (this.isOp(':=') || this.isKw('DEFAULT')) { this.advance(); fi = this.parseExpr(); }
        fields.push({ name: fn, type: ft, init: fi });
        if (this.isOp(',')) this.advance();
      }
      this.eatOp(')');
      this.eatOp(';');
      return { kind: 'type', name, def: { form: 'record', fields } };
    }
    if (this.isKw('TABLE')) {
      this.advance();
      this.eatKw('OF');
      const element = this.parseTypeRef();
      this.readElementNotNull(element);
      let indexed = false;
      let stringKeys = false;
      if (this.isKw('INDEX')) {
        this.advance(); this.eatKw('BY');
        const keyType = this.parseTypeRef();
        stringKeys = /^(VARCHAR2?|STRING|CHAR|LONG|NVARCHAR2)$/i.test(keyType.name);
        indexed = true;
      }
      this.eatOp(';');
      return { kind: 'type', name, def: { form: 'table', element, indexed, stringKeys } };
    }
    if (this.isKw('VARRAY') || this.isKw('VARYING')) {
      if (this.isKw('VARYING')) { this.advance(); this.eatKw('ARRAY'); }
      else this.advance();
      this.eatOp('(');
      const limit = parseInt(this.advance().value, 10);
      this.eatOp(')');
      this.eatKw('OF');
      const element = this.parseTypeRef();
      this.readElementNotNull(element);
      this.eatOp(';');
      return { kind: 'type', name, def: { form: 'varray', element, limit } };
    }
    if (this.isKw('REF')) {
      this.advance(); this.eatKw('CURSOR');
      if (this.isKw('RETURN')) { this.advance(); this.parseTypeRef(); }
      this.eatOp(';');
      return { kind: 'type', name, def: { form: 'record', fields: [] } };
    }
    this.err(`unsupported TYPE definition for ${name}`);
  }

  private parseSubprogram(): SubprogramDecl {
    const isFunction = this.cur().upper === 'FUNCTION';
    this.advance();
    const name = this.advance().upper;
    const params = this.parseParamList();
    let returnType: TypeRef | null = null;
    if (isFunction) { this.eatKw('RETURN'); returnType = this.parseTypeRef(); }
    if (this.isKw('IS') || this.isKw('AS')) {
      this.advance();
      const declarations: Declaration[] = [];
      this.parseDeclarations(declarations);
      this.eatKw('BEGIN');
      const body = this.parseStatementsUntil(['END', 'EXCEPTION']);
      const handlers: ExceptionHandler[] = [];
      if (this.isKw('EXCEPTION')) { this.advance(); this.parseHandlers(handlers); }
      this.eatKw('END');
      if (this.cur().type === 'ident') this.advance();
      this.eatOp(';');
      return { kind: 'subprogram', isFunction, name, params, returnType, block: { kind: 'block', declarations, body, handlers } };
    }
    this.eatOp(';');
    return { kind: 'subprogram', isFunction, name, params, returnType, block: null };
  }

  private parseParamList(): ParamDecl[] {
    const params: ParamDecl[] = [];
    if (!this.isOp('(')) return params;
    this.advance();
    while (!this.isOp(')')) {
      const nameToken = this.advance();
      const pn = nameToken.upper;
      let mode: 'IN' | 'OUT' | 'IN OUT' = 'IN';
      if (this.isKw('IN') && this.isKw('OUT', 1)) { this.advance(); this.advance(); mode = 'IN OUT'; }
      else if (this.isKw('IN')) { this.advance(); mode = 'IN'; }
      else if (this.isKw('OUT')) { this.advance(); mode = 'OUT'; }
      if (this.isKw('NOCOPY')) this.advance();
      const type = this.parseTypeRef();
      if (this.isKw('NOT')) this.encounteredExpecting(AFTER_PARAMETER_TYPE, ':=');
      let init: Expr | null = null;
      if (this.isOp(':=') || this.isKw('DEFAULT')) {
        if (mode !== 'IN') throw new PlsqlLexParseError(ORACLE_ERRORS.PLS_00230, nameToken.line, this.columnOf(nameToken), nameToken.pos);
        this.advance();
        init = this.parseExpr();
      }
      params.push({ name: pn, mode, type, init });
      if (this.isOp(',')) this.advance();
    }
    this.eatOp(')');
    return params;
  }

  private parseIntervalType(args: number[]): TypeRef {
    const field = (): string => {
      const unit = this.advance().upper;
      if (!this.isOp('(')) return unit;
      this.advance();
      const digits = this.advance().value;
      this.eatOp(')');
      return `${unit}(${digits})`;
    };
    const start = field();
    this.eatKw('TO');
    return { name: `INTERVAL ${start} TO ${field()}`, args };
  }

  private readElementNotNull(element: TypeRef): void {
    if (!this.isKw('NOT') || !this.isKw('NULL', 1)) return;
    this.advance();
    this.advance();
    element.notNull = true;
  }

  private parseTypeRef(): TypeRef {
    const at = this.cur().pos;
    let name = this.advance().value;
    while (this.isOp('.') && this.peek(1).type === 'ident' && !(this.peek(2).type === 'op' && this.peek(2).value === '%')) {
      this.advance();
      name += '.' + this.advance().value;
    }
    if (this.isOp('.')) {
      this.advance();
      name += '.' + this.advance().value;
    }
    if (this.isOp('%')) {
      this.advance();
      const kindTok = this.advance().upper;
      const kind = kindTok === 'ROWTYPE' ? 'ROWTYPE' : 'TYPE';
      return { name: kind === 'ROWTYPE' ? 'ROWTYPE' : 'TYPE', args: [], anchored: { target: name.toUpperCase(), kind }, at };
    }
    const qualifier = this.typeQualifier(name.toUpperCase());
    const args: number[] = [];
    if (this.isOp('(')) {
      this.advance();
      while (!this.isOp(')')) {
        if (this.cur().type === 'number') args.push(parseInt(this.advance().value, 10));
        else this.advance();
        if (this.isOp(',')) this.advance();
      }
      this.eatOp(')');
    }
    if (name.toUpperCase() === 'INTERVAL' && INTERVAL_FIELDS.has(this.cur().upper ?? '')) return this.parseIntervalType(args);
    if (this.isKw('CHAR') || this.isKw('BYTE')) this.advance();
    if (this.isKw('WITH') && name.toUpperCase() === 'TIMESTAMP') return { name: `TIMESTAMP ${this.words(this.isKw('LOCAL', 1) ? 4 : 3)}`, args };
    if (this.isKw('WITH')) {
      while (!this.isOp(';') && !this.isOp(':=') && !this.isKw('DEFAULT') && !this.atEof()) this.advance();
    }
    return { name: name.toUpperCase(), args, at, ...(qualifier !== undefined ? { qualifier } : {}), ...(this.notNullSubtypes.has(name.toUpperCase()) ? { notNull: true } : {}) };
  }

  private words(count: number): string {
    return Array.from({ length: count }, () => this.advance().upper).join(' ');
  }

  private typeQualifier(name: string): string | undefined {
    const twoWords = (name === 'LONG' && this.isKw('RAW')) || (name === 'DOUBLE' && this.isKw('PRECISION'));
    return twoWords ? this.words(1) : undefined;
  }

  private parseHandlers(out: ExceptionHandler[]): void {
    while (this.isKw('WHEN')) {
      this.advance();
      const names: string[] = [];
      const nameOffsets: number[] = [];
      let others = false;
      if (this.isKw('OTHERS')) { this.advance(); others = true; }
      else {
        const nameOne = (): void => { nameOffsets.push(this.cur().pos); names.push(this.parseDottedName()); };
        nameOne();
        while (this.isKw('OR')) { this.advance(); nameOne(); }
      }
      this.eatKw('THEN');
      const body = this.parseStatementsUntil(['END', 'WHEN', 'EXCEPTION']);
      out.push({ names, nameOffsets, others, body });
    }
  }

  private parseStatementsUntil(terminators: string[]): Stmt[] {
    const stmts: Stmt[] = [];
    while (!this.atEof()) {
      const t = this.cur();
      if (t.type === 'ident' && terminators.includes(t.upper)) break;
      if (t.type === 'eof') break;
      const line = t.line;
      const s = this.parseStatement();
      if (s) { (s as { line?: number }).line = line; s.at = t.pos; stmts.push(s); }
    }
    return stmts;
  }

  private parseStatement(): Stmt | null {
    if (this.isOp('<<')) {
      this.advance();
      const label = this.advance().upper;
      this.eatOp('>>');
      const next = this.parseLoopWithLabel(label);
      if (next) return next;
      return { kind: 'labelMark', label };
    }

    const t = this.cur();
    if (t.type === 'ident') {
      switch (t.upper) {
        case 'NULL': this.advance(); this.eatOp(';'); return { kind: 'null' };
        case 'BEGIN': case 'DECLARE': { const b = this.parseBlock(); this.eatOp(';'); return b; }
        case 'IF': return this.parseIf();
        case 'CASE': return this.parseCaseStatement();
        case 'LOOP': return this.parseLoopWithLabel(null)!;
        case 'WHILE': return this.parseWhile(null);
        case 'FOR': return this.parseFor(null);
        case 'FORALL': return this.parseForall();
        case 'EXIT': return this.parseExit();
        case 'CONTINUE': return this.parseContinue();
        case 'GOTO': { this.advance(); const l = this.advance().upper; this.eatOp(';'); return { kind: 'goto', label: l }; }
        case 'RETURN': { this.advance(); let v: Expr | null = null; if (!this.isOp(';')) v = this.parseExpr(); this.eatOp(';'); return { kind: 'return', value: v }; }
        case 'RAISE': return this.parseRaise();
        case 'OPEN': return this.parseOpen();
        case 'FETCH': return this.parseFetch();
        case 'CLOSE': { this.advance(); const cursorAt = this.cur().pos; const c = this.parseDottedName(); this.eatOp(';'); return { kind: 'close', cursorName: c, cursorAt }; }
        case 'SELECT': case 'WITH': return this.parseSelectInto();
        case 'INSERT': case 'UPDATE': case 'DELETE': case 'MERGE':
        case 'COMMIT': case 'ROLLBACK': case 'SAVEPOINT': case 'SET':
        case 'LOCK': return this.parseEmbeddedSql();
        case 'EXECUTE': return this.parseExecuteImmediate();
        case 'PIPE': { this.advance(); this.eatKw('ROW'); this.eatOp('('); const e = this.parseExpr(); this.eatOp(')'); this.eatOp(';'); return { kind: 'pipeRow', value: e }; }
      }
    }
    return this.parseAssignOrCall();
  }

  private parseLoopWithLabel(label: string | null): Stmt | null {
    if (this.isKw('LOOP')) {
      this.advance();
      const body = this.parseStatementsUntil(['END']);
      this.eatKw('END'); this.eatKw('LOOP');
      if (this.cur().type === 'ident') this.advance();
      this.eatOp(';');
      return { kind: 'loop', label, body };
    }
    if (this.isKw('WHILE')) return this.parseWhile(label);
    if (this.isKw('FOR')) return this.parseFor(label);
    return null;
  }

  private parseWhile(label: string | null): Stmt {
    this.eatKw('WHILE');
    const cond = this.parseExpr();
    this.eatKw('LOOP');
    const body = this.parseStatementsUntil(['END']);
    this.eatKw('END'); this.eatKw('LOOP');
    if (this.cur().type === 'ident') this.advance();
    this.eatOp(';');
    return { kind: 'while', label, cond, body };
  }

  private parseFor(label: string | null): Stmt {
    this.eatKw('FOR');
    const varName = this.advance().upper;
    this.eatKw('IN');

    if (this.isOp('(')) {
      this.advance();
      const query = this.captureSqlText();
      this.eatOp(')');
      this.eatKw('LOOP');
      const body = this.parseStatementsUntil(['END']);
      const endLine = this.cur().line;
      this.eatKw('END'); this.eatKw('LOOP');
      if (this.cur().type === 'ident') this.advance();
      this.eatOp(';');
      return { kind: 'forCursor', label, varName, cursorName: null, args: [], query, body, endLine };
    }

    let reverse = false;
    if (this.isKw('REVERSE')) { this.advance(); reverse = true; }

    const save = this.i;
    const isRange = this.tryDetectRange();
    if (isRange) {
      this.i = save;
      const low = this.parseExpr();
      this.eatOp('..');
      const high = this.parseExpr();
      this.eatKw('LOOP');
      const body = this.parseStatementsUntil(['END']);
      this.eatKw('END'); this.eatKw('LOOP');
      if (this.cur().type === 'ident') this.advance();
      this.eatOp(';');
      return { kind: 'forNum', label, varName, reverse, low, high, body };
    }

    this.i = save;
    const cursorAt = this.cur().pos;
    const cursorName = this.parseDottedName();
    const args: CallArg[] = [];
    if (this.isOp('(')) {
      this.advance();
      this.parseCallArgs(args);
      this.eatOp(')');
    }
    this.eatKw('LOOP');
    const body = this.parseStatementsUntil(['END']);
    const endLine = this.cur().line;
    this.eatKw('END'); this.eatKw('LOOP');
    if (this.cur().type === 'ident') this.advance();
    this.eatOp(';');
    return { kind: 'forCursor', label, varName, cursorName, cursorAt, args, query: null, body, endLine };
  }

  /**
   * FORALL index IN low..high [SAVE EXCEPTIONS] dml_statement
   *
   * Real Oracle batches the binds into one engine round-trip; the
   * simulator has no bulk-bind engine, so FORALL desugars to a numeric
   * FOR over the single DML statement — row-level semantics, and thus
   * results, are identical.
   */
  private parseForall(): Stmt {
    this.eatKw('FORALL');
    const varName = this.advance().upper;
    this.eatKw('IN');
    const low = this.parseExpr();
    this.eatOp('..');
    const high = this.parseExpr();
    if (this.isKw('SAVE')) { this.advance(); this.eatKw('EXCEPTIONS'); }
    const dmlStart = this.i;
    const dml = this.parseStatement();
    this.rejectForallIndexOutsideSubscript(varName, dmlStart, this.i);
    return { kind: 'forNum', label: null, varName, reverse: false, low, high, body: dml ? [dml] : [], bulk: true };
  }

  private rejectForallIndexOutsideSubscript(indexName: string, from: number, to: number): void {
    const operatorsBeforeParenthesis = new Set(['VALUES', 'IN', 'AND', 'OR', 'NOT', 'WHERE', 'SET', 'SELECT', 'ON', 'BETWEEN']);
    const subscriptDepths: boolean[] = [];
    for (let k = from; k < to; k++) {
      const token = this.toks[k];
      if (token.type === 'op' && token.value === '(') {
        const previous = this.toks[k - 1];
        subscriptDepths.push(previous !== undefined && previous.type === 'ident' && !operatorsBeforeParenthesis.has(previous.upper));
      } else if (token.type === 'op' && token.value === ')') subscriptDepths.pop();
      else if (token.type === 'ident' && token.upper === indexName && !subscriptDepths.some(Boolean) && this.toks[k - 1]?.value !== '.') {
        const statement = this.toks[from];
        throw new PlsqlLexParseError(
          `${ORACLE_ERRORS.PLS_00430.replace('%s', indexName)}\n${oracleError(ORACLE_ERRORS.ORA_06550, statement.line, this.columnOf(statement), '00435', ORACLE_ERRORS.PLS_00435.replace(/^PLS-\d+: /, ''))}`,
          token.line, this.columnOf(token), token.pos);
      }
    }
  }

  private tryDetectRange(): boolean {
    let depth = 0;
    for (let k = this.i; k < this.toks.length; k++) {
      const tk = this.toks[k];
      if (tk.type === 'op' && tk.value === '(') depth++;
      else if (tk.type === 'op' && tk.value === ')') depth--;
      else if (depth === 0 && tk.type === 'op' && tk.value === '..') return true;
      else if (depth === 0 && tk.type === 'ident' && tk.upper === 'LOOP') return false;
      else if (tk.type === 'eof') return false;
    }
    return false;
  }

  private parseExit(): Stmt {
    this.eatKw('EXIT');
    let label: string | null = null;
    if (this.cur().type === 'ident' && !this.isKw('WHEN') && this.cur().upper !== 'NULL') {
      label = this.advance().upper;
    }
    let when: Expr | null = null;
    if (this.isKw('WHEN')) { this.advance(); when = this.parseExpr(); }
    this.eatOp(';');
    return { kind: 'exit', label, when };
  }

  private parseContinue(): Stmt {
    this.eatKw('CONTINUE');
    let label: string | null = null;
    if (this.cur().type === 'ident' && !this.isKw('WHEN')) label = this.advance().upper;
    let when: Expr | null = null;
    if (this.isKw('WHEN')) { this.advance(); when = this.parseExpr(); }
    this.eatOp(';');
    return { kind: 'continue', label, when };
  }

  private parseRaise(): Stmt {
    this.eatKw('RAISE');
    if (this.isOp(';')) { this.advance(); return { kind: 'raise', name: null }; }
    const nameAt = this.cur().pos;
    const name = this.parseDottedName();
    this.eatOp(';');
    return { kind: 'raise', name, nameAt };
  }

  private parseIf(): Stmt {
    this.eatKw('IF');
    const branches: { cond: Expr; body: Stmt[] }[] = [];
    const cond = this.parseExpr();
    this.eatKw('THEN');
    branches.push({ cond, body: this.parseStatementsUntil(['ELSIF', 'ELSE', 'END']) });
    while (this.isKw('ELSIF')) {
      this.advance();
      const c = this.parseExpr();
      this.eatKw('THEN');
      branches.push({ cond: c, body: this.parseStatementsUntil(['ELSIF', 'ELSE', 'END']) });
    }
    let elseBody: Stmt[] | null = null;
    if (this.isKw('ELSE')) { this.advance(); elseBody = this.parseStatementsUntil(['END']); }
    this.eatKw('END'); this.eatKw('IF'); this.eatOp(';');
    return { kind: 'if', branches, elseBody };
  }

  private parseCaseStatement(): Stmt {
    this.eatKw('CASE');
    let selector: Expr | null = null;
    if (!this.isKw('WHEN')) selector = this.parseExpr();
    const whens: { match: Expr; body: Stmt[] }[] = [];
    while (this.isKw('WHEN')) {
      this.advance();
      const match = this.parseExpr();
      this.eatKw('THEN');
      whens.push({ match, body: this.parseStatementsUntil(['WHEN', 'ELSE', 'END']) });
    }
    let elseBody: Stmt[] | null = null;
    if (this.isKw('ELSE')) { this.advance(); elseBody = this.parseStatementsUntil(['END']); }
    this.eatKw('END'); this.eatKw('CASE'); this.eatOp(';');
    return { kind: 'case', selector, whens, elseBody };
  }

  private parseOpen(): Stmt {
    this.eatKw('OPEN');
    const cursorAt = this.cur().pos;
    const name = this.parseDottedName();
    if (this.isKw('FOR')) {
      this.advance();
      if (!this.isKw('SELECT') && !this.isKw('WITH') && !this.isOp('(')) {
        const dynamic = this.parseExpr();
        const using: Expr[] = [];
        if (this.isKw('USING')) {
          this.advance();
          do {
            if (this.isKw('IN')) this.advance();
            using.push(this.parseExpr());
          } while (this.isOp(',') && (this.advance(), true));
        }
        this.eatOp(';');
        return { kind: 'openFor', varName: name, query: '', dynamic, using };
      }
      const query = this.captureSqlText();
      this.eatOp(';');
      return { kind: 'openFor', varName: name, query };
    }
    const args: CallArg[] = [];
    if (this.isOp('(')) { this.advance(); this.parseCallArgs(args); this.eatOp(')'); }
    this.eatOp(';');
    return { kind: 'open', cursorName: name, cursorAt, args };
  }

  private parseFetch(): Stmt {
    this.eatKw('FETCH');
    const cursorAt = this.cur().pos;
    const cursorName = this.parseDottedName();
    let bulk = false;
    let limit: Expr | null = null;
    if (this.isKw('BULK')) { this.advance(); this.eatKw('COLLECT'); bulk = true; }
    this.eatKw('INTO');
    const intoTargets: AssignTarget[] = [];
    intoTargets.push(this.parseAssignTarget());
    while (this.isOp(',')) { this.advance(); intoTargets.push(this.parseAssignTarget()); }
    if (this.isKw('LIMIT')) { this.advance(); limit = this.parseExpr(); }
    this.eatOp(';');
    return { kind: 'fetch', cursorName, cursorAt, intoTargets, bulk, limit };
  }

  private parseSelectInto(): Stmt {
    const start = this.cur().pos;
    const intoIdx = this.scanForInto();
    if (intoIdx < 0) {
      const sql = this.captureSqlText();
      this.eatOp(';');
      return { kind: 'sql', sql };
    }
    let bulk = false;
    let listEndIdx = intoIdx;
    if (this.toks[intoIdx - 1] && this.toks[intoIdx - 1].upper === 'COLLECT'
      && this.toks[intoIdx - 2] && this.toks[intoIdx - 2].upper === 'BULK') {
      bulk = true;
      listEndIdx = intoIdx - 2;
    }
    if (listEndIdx === this.i + 1 || this.isOp(',', listEndIdx - 1 - this.i)) return this.refusedSelectInto(this.toks[listEndIdx].pos, ORACLE_ERRORS.ORA_00936);
    const beforeIntoEnd = this.toks[listEndIdx].pos;
    this.i = intoIdx + 1;
    const intoTargets: AssignTarget[] = [];
    do {
      if (intoTargets.length > 0) this.advance();
      if (this.isOp(';') || this.cur().type === 'eof' || SELECT_CLAUSES.has(this.cur().upper)) return this.refusedSelectInto(this.cur().pos, ORACLE_ERRORS.ORA_00936);
      intoTargets.push(this.parseAssignTarget());
    } while (this.isOp(','));
    if (!this.isKw('FROM')) return this.refusedSelectInto(this.cur().pos, ORACLE_ERRORS.ORA_00923);
    const fromStart = this.cur().pos;
    const sqlBefore = this.source.substring(start, beforeIntoEnd);
    this.captureSqlTailFrom();
    const end = this.cur().pos;
    this.eatOp(';');
    const sql = sqlBefore + ' ' + this.source.substring(fromStart, end);
    return { kind: 'selectInto', sql: sql.trim(), intoTargets, bulk };
  }

  private refusedSelectInto(offset: number, failure: string): Stmt {
    this.captureSqlTailFrom();
    this.eatOp(';');
    return { kind: 'selectInto', sql: '', intoTargets: [], bulk: false, refusal: { text: `PL/SQL: ${failure}`, offset } };
  }

  private scanForInto(): number {
    let depth = 0;
    for (let k = this.i; k < this.toks.length; k++) {
      const tk = this.toks[k];
      if (tk.type === 'op' && tk.value === '(') depth++;
      else if (tk.type === 'op' && tk.value === ')') depth--;
      else if (depth === 0 && tk.type === 'ident' && tk.upper === 'INTO') return k;
      else if (depth === 0 && tk.type === 'ident' && tk.upper === 'FROM') return -1;
      else if (depth === 0 && tk.type === 'op' && tk.value === ';') return -1;
      else if (tk.type === 'eof') return -1;
    }
    return -1;
  }

  private captureSqlTailFrom(): void {
    let depth = 0;
    while (!this.atEof()) {
      if (this.isOp('(')) depth++;
      else if (this.isOp(')')) depth--;
      else if (depth === 0 && this.isOp(';')) return;
      this.advance();
    }
  }

  private parseEmbeddedSql(): Stmt {
    const sql = this.captureSqlText();
    this.eatOp(';');
    return { kind: 'sql', sql };
  }

  private captureSqlText(): string {
    const start = this.cur().pos;
    let depth = 0;
    while (!this.atEof()) {
      if (this.isOp('(')) depth++;
      else if (this.isOp(')')) { if (depth === 0) break; depth--; }
      else if (depth === 0 && this.isOp(';')) break;
      this.advance();
    }
    const end = this.cur().pos;
    return this.source.substring(start, end).trim();
  }

  private parseExecuteImmediate(): Stmt {
    this.eatKw('EXECUTE');
    this.eatKw('IMMEDIATE');
    const sqlExpr = this.parseExpr();
    const intoTargets: AssignTarget[] = [];
    let bulkInto = false;
    const using: { mode: string; expr: Expr }[] = [];

    const returnInto: AssignTarget[] = [];
    while (this.isKw('INTO') || this.isKw('BULK') || this.isKw('USING') || this.isKw('RETURNING') || this.isKw('RETURN')) {
      if (this.isKw('RETURNING') || this.isKw('RETURN')) { this.advance(); this.eatKw('INTO'); returnInto.push(this.parseAssignTarget()); while (this.isOp(',')) { this.advance(); returnInto.push(this.parseAssignTarget()); } }
      else if (this.isKw('BULK')) { this.advance(); this.eatKw('COLLECT'); this.eatKw('INTO'); bulkInto = true; intoTargets.push(this.parseAssignTarget()); while (this.isOp(',')) { this.advance(); intoTargets.push(this.parseAssignTarget()); } }
      else if (this.isKw('INTO')) { this.advance(); intoTargets.push(this.parseAssignTarget()); while (this.isOp(',')) { this.advance(); intoTargets.push(this.parseAssignTarget()); } }
      else if (this.isKw('USING')) {
        this.advance();
        do {
          let mode = 'IN';
          if (this.isKw('IN') && this.isKw('OUT', 1)) { this.advance(); this.advance(); mode = 'IN OUT'; }
          else if (this.isKw('IN')) { this.advance(); mode = 'IN'; }
          else if (this.isKw('OUT')) { this.advance(); mode = 'OUT'; }
          using.push({ mode, expr: this.parseExpr() });
        } while (this.isOp(',') && (this.advance(), true));
      }
    }
    this.eatOp(';');
    return { kind: 'executeImmediate', sqlExpr, intoTargets, bulkInto, using, ...(returnInto.length > 0 ? { returnInto } : {}) };
  }

  private parseAssignOrCall(): Stmt {
    const start = this.i;
    let target: AssignTarget | null = null;
    try { target = this.parseAssignTarget(); } catch { target = null; }
    if (target && this.isOp(':=')) {
      this.advance();
      const value = this.parseExpr();
      this.eatOp(';');
      return { kind: 'assign', target, value };
    }
    this.i = start;
    const offset = this.cur().pos;
    const name = this.parseDottedName();
    const args: CallArg[] = [];
    let rawArgs = '';
    const hadArguments = this.isOp('(');
    if (hadArguments) {
      this.advance();
      const argStart = this.cur().pos;
      this.parseCallArgs(args);
      const argEnd = this.cur().pos;
      rawArgs = this.source.substring(argStart, argEnd).trim();
      this.eatOp(')');
    }
    if (!this.isOp(';') && !this.atEof()) this.encounteredExpecting(hadArguments ? AFTER_CALL_STATEMENT : AFTER_CALL_NAME, ':=');
    this.eatOp(';');
    return { kind: 'call', name, args, rawArgs, offset };
  }

  private parseAssignTarget(): AssignTarget {
    const first = this.advance();
    let target: AssignTarget = { kind: 'ident', name: first.upper, at: first.pos };
    for (;;) {
      if (this.isOp('.')) {
        this.advance();
        const component = this.advance();
        target = { kind: 'member', object: target, name: component.upper, at: component.pos };
      } else if (this.isOp('(')) {
        this.advance();
        const index = this.parseExpr();
        this.eatOp(')');
        target = { kind: 'index', base: target, index };
      } else break;
    }
    return target;
  }

  private parseDottedName(): string {
    let name = this.advance().value;
    while (this.isOp('.')) { this.advance(); name += '.' + this.advance().value; }
    return name.toUpperCase();
  }

  private parseCallArgs(out: CallArg[]): void {
    if (this.isOp(')')) return;
    for (;;) {
      let name: string | null = null;
      const at = this.cur().pos;
      if (this.cur().type === 'ident' && this.peek(1).type === 'op' && this.peek(1).value === '=>') {
        name = this.advance().upper;
        this.advance();
      }
      const from = this.cur().pos;
      const value = this.parseExpr();
      out.push({ name, value, at, written: this.source.slice(from, this.cur().pos).trimEnd() });
      if (this.isOp(',')) { this.advance(); continue; }
      break;
    }
  }

  parseExpr(): Expr { return this.parseOr(); }

  private parseOr(): Expr {
    const typedAt = this.cur().pos;
    let left = this.parseAnd();
    while (this.isKw('OR')) { this.advance(); left = { kind: 'binary', op: 'OR', left, right: this.parseAnd(), typedAt }; }
    return left;
  }
  private parseAnd(): Expr {
    const typedAt = this.cur().pos;
    let left = this.parseNot();
    while (this.isKw('AND')) { this.advance(); left = { kind: 'binary', op: 'AND', left, right: this.parseNot(), typedAt }; }
    return left;
  }
  private parseNot(): Expr {
    if (this.isKw('NOT')) { const typedAt = this.advance().pos; return { kind: 'unary', op: 'NOT', operand: this.parseNot(), typedAt }; }
    return this.parseComparison();
  }
  private parseComparison(): Expr {
    const typedAt = this.cur().pos;
    let left = this.parseConcat();
    if (this.isKw('IS')) {
      this.advance();
      let negated = false;
      if (this.isKw('NOT')) { this.advance(); negated = true; }
      if (this.isKw('EMPTY')) { this.advance(); return { kind: 'isnull', operand: left, negated, empty: true, typedAt }; }
      if (this.isKw('A') && this.isKw('SET', 1)) { this.advance(); this.advance(); return { kind: 'isnull', operand: left, negated, unique: true, typedAt }; }
      this.eatKw('NULL');
      return { kind: 'isnull', operand: left, negated, typedAt };
    }
    while (this.isKw('MULTISET')) {
      this.advance();
      const operator = this.advance().upper;
      let quantifier = 'ALL';
      if (this.isKw('ALL') || this.isKw('DISTINCT')) quantifier = this.advance().upper;
      left = { kind: 'binary', op: `MULTISET ${operator} ${quantifier}`, left, right: this.parseConcat() };
    }
    let negated = false;
    if (this.isKw('NOT') && (this.isKw('BETWEEN', 1) || this.isKw('IN', 1) || this.isKw('LIKE', 1) || this.isKw('MEMBER', 1) || this.isKw('SUBMULTISET', 1))) {
      this.advance(); negated = true;
    }
    if (this.isKw('MEMBER') || this.isKw('SUBMULTISET')) {
      const operator = this.advance().upper;
      if (this.isKw('OF')) this.advance();
      const collection = this.parseConcat();
      const test: Expr = { kind: 'binary', op: `${operator} OF`, left, right: collection, typedAt };
      return negated ? { kind: 'unary', op: 'NOT', operand: test, typedAt } : test;
    }
    if (this.isKw('BETWEEN')) {
      this.advance();
      const low = this.parseConcat();
      this.eatKw('AND');
      const high = this.parseConcat();
      return { kind: 'between', operand: left, low, high, negated, typedAt };
    }
    if (this.isKw('IN')) {
      this.advance();
      this.eatOp('(');
      const list: Expr[] = [];
      if (!this.isOp(')')) {
        list.push(this.parseExpr());
        while (this.isOp(',')) { this.advance(); list.push(this.parseExpr()); }
      }
      this.eatOp(')');
      return { kind: 'in', operand: left, list, negated, typedAt };
    }
    if (this.isKw('LIKE')) {
      this.advance();
      const pattern = this.parseConcat();
      if (!this.isKw('ESCAPE')) return { kind: 'like', operand: left, pattern, negated, typedAt };
      this.advance();
      return { kind: 'like', operand: left, pattern, escape: this.parseConcat(), negated, typedAt };
    }
    for (const op of ['=', '<>', '!=', '<=', '>=', '<', '>']) {
      if (this.isOp(op)) { const operatorAt = this.advance().pos; return { kind: 'binary', op, left, right: this.parseConcat(), typedAt: operatorAt }; }
    }
    return left;
  }
  private parseConcat(): Expr {
    const typedAt = this.cur().pos;
    let left = this.parseAdd();
    while (this.isOp('||')) { this.advance(); left = { kind: 'binary', op: '||', left, right: this.parseAdd(), typedAt }; }
    return left;
  }
  private parseAdd(): Expr {
    const typedAt = this.cur().pos;
    let left = this.parseMul();
    while (this.isOp('+') || this.isOp('-')) { const op = this.advance().value; left = { kind: 'binary', op, left, right: this.parseMul(), typedAt }; }
    return left;
  }
  private parseMul(): Expr {
    const typedAt = this.cur().pos;
    let left = this.parseUnary();
    while (this.isOp('*') || this.isOp('/') || this.isKw('MOD')) {
      const op = this.isKw('MOD') ? 'MOD' : this.cur().value;
      this.advance();
      left = { kind: 'binary', op, left, right: this.parseUnary(), typedAt };
    }
    return left;
  }
  private parseUnary(): Expr {
    if (this.isOp('-')) { const typedAt = this.advance().pos; return { kind: 'unary', op: '-', operand: this.parseUnary(), typedAt }; }
    if (this.isOp('+')) { this.advance(); return this.parseUnary(); }
    return this.parsePower();
  }
  private parsePower(): Expr {
    const typedAt = this.cur().pos;
    const base = this.parsePostfix();
    if (this.isOp('**')) { this.advance(); return { kind: 'binary', op: '**', left: base, right: this.parseUnary(), typedAt }; }
    return base;
  }

  private parsePostfix(): Expr {
    const typedAt = this.cur().pos;
    let e = this.parsePrimary();
    for (;;) {
      if (this.isOp('%')) {
        this.advance();
        const attr = this.advance().upper;
        const target = e.kind === 'ident' ? e.name : e.kind === 'member' ? exprToName(e) : '';
        e = { kind: 'attr', target, attribute: attr };
        if (attr === 'BULK_ROWCOUNT' && this.isOp('(')) { this.advance(); e.index = this.parseExpr(); this.eatOp(')'); }
      } else if (this.isOp('.')) {
        this.advance();
        if (this.isOp('(')) break;
        const component = this.advance();
        const nm = component.upper;
        if (this.isOp('(')) {
          this.advance();
          const args: CallArg[] = [];
          this.parseCallArgs(args);
          this.eatOp(')');
          const receiver: Expr = e;
          const base = e.kind === 'ident' ? e.name : exprToName(e);
          if (receiver.kind === 'call' && XML_METHODS.has(nm)) e = { kind: 'call', name: xmlMethod(nm), args: [{ name: null, value: receiver }, ...args], at: startOf(receiver) };
          else e = { kind: 'call', name: base + '.' + nm, args, at: startOf(e) };
        } else {
          e = { kind: 'member', object: e, name: nm, at: component.pos };
        }
      } else if (this.isOp('(')) {
        this.advance();
        const args: CallArg[] = [];
        this.parseCallArgs(args);
        this.eatOp(')');
        if (e.kind === 'ident') e = { kind: 'call', name: e.name, args, at: e.at };
        else if (e.kind === 'member') e = { kind: 'call', name: exprToName(e), args, at: startOf(e) };
        else if (e.kind === 'call' && args.length === 1) e = { kind: 'index', collection: e, index: args[0].value };
        else e = { kind: 'index', collection: e, index: args[0]?.value ?? { kind: 'null' } };
      } else break;
    }
    e.typedAt = typedAt;
    return e;
  }

  private intervalLiteralAhead(): { readonly value: string; readonly length: number } | null {
    const fieldAt = (at: number): { readonly unit: string; readonly next: number } | null => {
      const unit = this.toks[at]?.upper ?? '';
      if (!INTERVAL_FIELDS.has(unit)) return null;
      let next = at + 1;
      if (this.toks[next]?.type === 'op' && this.toks[next].value === '(') {
        while (next < this.toks.length && this.toks[next].value !== ')') next++;
        next++;
      }
      return { unit, next };
    };
    const start = fieldAt(this.i + 2);
    if (start === null) return null;
    const end = this.toks[start.next]?.upper === 'TO' ? fieldAt(start.next + 1) : null;
    const interval = parseIntervalText(`${this.toks[this.i + 1].value.trim()} ${start.unit}${end === null ? '' : ` TO ${end.unit}`}`);
    return interval === null ? null : { value: formatInterval(interval, INTERVAL_ARITHMETIC_PRECISION), length: (end ?? start).next - this.i };
  }

  private parsePrimary(): Expr {
    const t = this.cur();
    if (t.type === 'number') { this.advance(); return { kind: 'num', value: Number(t.value) }; }
    if (t.type === 'string') { this.advance(); return { kind: 'str', value: t.value }; }
    if (this.isOp('(')) {
      this.advance();
      const e = this.parseExpr();
      this.eatOp(')');
      return e;
    }
    if (t.type === 'ident') {
      switch (t.upper) {
        case 'NULL': return { kind: 'null', at: this.advance().pos };
        case 'TRUE': this.advance(); return { kind: 'bool', value: true };
        case 'FALSE': this.advance(); return { kind: 'bool', value: false };
        case 'CASE': return this.parseCaseExpr();
        case 'EXTRACT': {
          const [open, field, from] = [this.toks[this.i + 1], this.toks[this.i + 2], this.toks[this.i + 3]];
          if (open?.value !== '(' || from?.upper !== 'FROM') break;
          this.i += 4;
          const source = this.parseExpr();
          this.eatOp(')');
          return { kind: 'call', name: 'EXTRACT', args: [{ name: null, value: { kind: 'str', value: field.upper } }, { name: null, value: source }], at: t.pos };
        }
        case 'INTERVAL': {
          if (this.toks[this.i + 1]?.type !== 'string') break;
          const literal = this.intervalLiteralAhead();
          if (literal === null) break;
          this.i += literal.length;
          return { kind: 'str', value: literal.value };
        }
        case 'DATE': case 'TIMESTAMP': {
          // ANSI literal: DATE '2020-01-01' / TIMESTAMP '2020-01-01 12:00:00'.
          // Desugared to TO_DATE so evaluation flows through the SQL engine's
          // date machinery. A bare DATE/TIMESTAMP identifier stays an ident.
          if (this.toks[this.i + 1]?.type === 'string') {
            this.advance();
            const lit = this.advance().value;
            const zoned = /[+-]\d{2}:\d{2}$/.test(lit.trim());
            const moment = DateTimeValue.ofCell(lit, t.upper === 'DATE' ? 'DATE' : zoned ? 'TIMESTAMP WITH TIME ZONE' : 'TIMESTAMP');
            if (moment !== null) return { kind: 'cell', value: moment };
            const fmt = lit.includes(' ') ? 'YYYY-MM-DD HH24:MI:SS' : 'YYYY-MM-DD';
            return {
              kind: 'call', name: 'TO_DATE',
              args: [
                { name: null, value: { kind: 'str', value: lit } },
                { name: null, value: { kind: 'str', value: fmt } },
              ],
            };
          }
          break;
        }
      }
      this.advance();
      return { kind: 'ident', name: t.upper, at: t.pos };
    }
    const previous = this.toks[this.i - 1];
    const afterAssignment = previous === undefined || (previous.type === 'op' && previous.value === ':=') || previous.type === 'ident';
    this.encounteredExpecting(afterAssignment ? EXPRESSION_AFTER_ASSIGNMENT : EXPRESSION_AFTER_OPERATOR);
  }

  private parseCaseExpr(): Expr {
    this.eatKw('CASE');
    let selector: Expr | null = null;
    if (!this.isKw('WHEN')) selector = this.parseExpr();
    const whens: { when: Expr; then: Expr }[] = [];
    while (this.isKw('WHEN')) {
      this.advance();
      const w = this.parseExpr();
      this.eatKw('THEN');
      const th = this.parseExpr();
      whens.push({ when: w, then: th });
    }
    let elseExpr: Expr | null = null;
    if (this.isKw('ELSE')) { this.advance(); elseExpr = this.parseExpr(); }
    this.eatKw('END');
    return { kind: 'case', selector, whens, elseExpr };
  }
}

function startOf(e: Expr): number | undefined {
  if (e.kind === 'member') return startOf(e.object);
  return e.kind === 'ident' || e.kind === 'call' ? e.at : undefined;
}

function exprToName(e: Expr): string {
  if (e.kind === 'ident') return e.name;
  if (e.kind === 'member') return exprToName(e.object) + '.' + e.name;
  return '';
}

export function parseCompoundTrigger(source: string): CompoundTriggerBody {
  return PlsqlParser.parseCompoundTrigger(source);
}

export function parsePlsql(source: string): Block {
  return PlsqlParser.parse(source);
}

export { PlsqlLexParseError };
