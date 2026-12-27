import type { CaseLabel, Expression, GawkProgram, Lvalue, OutputKind, OutputTarget, Place, Rule, RuleKind, Statement, UserFunction } from './GawkAst';
import { GawkLexer, type Complaints, type GawkSource, type Token } from './GawkLexer';
import { GawkFailure } from './GawkMemory';
import type { RegexCache } from './GawkRegex';
import { RESERVED, SPECIAL_VARIABLES, reservedWord, type Dialect } from './GawkVocabulary';

class SyntaxProblem extends Error {}

export interface SourceFinder {
  include(name: string): GawkSource | 'already' | string;
  load(name: string): string | null;
}

const PRECEDENCE: Readonly<Record<string, number>> = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '^': 4 };
const UNARY_PRECEDENCE = 3;
const MAIN_NAMESPACE = 'awk';
const OUTPUTS: Readonly<Record<string, OutputKind>> = { '>': 'file', '>>': 'append', '|': 'pipe', '|&': 'coprocess' };

export class GawkParser {
  private readonly rules: Rule[] = [];
  private readonly functions = new Map<string, UserFunction>();
  private readonly variables = new Set<string>();
  private lexer!: GawkLexer;
  private token!: Token;
  private rule: RuleKind | null = null;
  private inFunction = false;
  private parameters: string[] = [];
  private loops = 0;
  private breakables = 0;
  private given: Expression | null = null;
  private namespace = MAIN_NAMESPACE;
  errors = 0;

  constructor(private readonly dialect: Dialect, private readonly complaints: Complaints, private readonly finder: SourceFinder, private readonly regexes: RegexCache) {}

  get program(): GawkProgram {
    return { rules: this.rules, functions: this.functions, variables: this.variables };
  }

  finish(): void {
    if (!this.dialect.posix) return;
    for (const { name, parameters } of this.functions.values()) {
      for (const parameter of parameters) {
        if (!this.functions.has(parameter)) continue;
        this.errors++;
        this.complaints.message({ source: null, line: 0 }, `error: function \`${name}': cannot use function \`${parameter}' as a parameter name`);
      }
    }
  }

  private fatal(message: string): never {
    throw new GawkFailure(message, this.lexer.place());
  }

  private compiled(text: string): void {
    this.regexes.report = (message) => this.complaints.warning(this.lexer.place(), message);
    try {
      this.regexes.get(text, false);
    } catch (error) {
      if (error instanceof GawkFailure) this.fatal(error.message);
      throw error;
    }
  }

  parse(source: GawkSource): void {
    const outer = { lexer: this.lexer, token: this.token, namespace: this.namespace };
    this.lexer = new GawkLexer(source, this.dialect, this.complaints);
    this.lexer.isParameter = (name) => this.parameters.includes(name);
    this.namespace = MAIN_NAMESPACE;
    try {
      this.advance();
      while (this.token.kind !== 'end') this.item();
    } catch (error) {
      if (!(error instanceof SyntaxProblem)) throw error;
    }
    this.errors += this.lexer.errors;
    if (outer.lexer !== undefined) ({ lexer: this.lexer, token: this.token, namespace: this.namespace } = outer);
  }

  private advance(): Token {
    const taken = this.token;
    this.token = this.lexer.next();
    if (this.token.kind === 'broken') throw new SyntaxProblem();
    return taken;
  }

  private fail(message = 'syntax error'): never {
    this.lexer.error(message);
    throw new SyntaxProblem();
  }

  private isKind(kind: Token['kind']): boolean {
    return this.token.kind === kind;
  }

  private isSymbol(text: string): boolean {
    return this.token.kind === 'symbol' && this.token.text === text;
  }

  private isWord(wordClass: string): boolean {
    return this.token.kind === 'word' && this.token.word === wordClass;
  }

  private expect(symbol: string): void {
    if (!this.isSymbol(symbol)) this.fail();
    this.advance();
  }

  private newlines(): void {
    while (this.token.kind === 'newline') this.advance();
  }

  private place(): Place {
    return this.lexer.place(this.token.line);
  }

  private endStatement(): void {
    if (this.isSymbol(';')) this.advance();
    else if (this.token.kind !== 'newline') this.fail();
    this.newlines();
  }

  private qualified(name: string, isFunction = false): string {
    if (name.startsWith(`${MAIN_NAMESPACE}::`)) return name.slice(MAIN_NAMESPACE.length + 2);
    if (name.includes('::') || this.namespace === MAIN_NAMESPACE) return name;
    if (!isFunction && this.parameters.includes(name)) return name;
    return /^[A-Z]+$/.test(name) ? name : `${this.namespace}::${name}`;
  }

  private item(): void {
    if (this.token.kind === 'newline') { this.advance(); return; }
    if (this.isSymbol(';')) this.fail();
    if (this.isSymbol('@')) { this.directive(); return; }
    if (this.isWord('function')) { this.define(); return; }
    const place = this.place();
    let kind: RuleKind = 'Rule';
    let pattern: Expression | null = null;
    let until: Expression | null = null;
    if (this.isWord('BEGIN') || this.isWord('END') || this.isWord('BEGINFILE') || this.isWord('ENDFILE')) kind = this.advance().text as RuleKind;
    else if (!this.isSymbol('{')) {
      this.rule = 'Rule';
      pattern = this.expression();
      if (this.isSymbol(',')) {
        this.advance();
        this.newlines();
        until = this.expression();
      }
    }
    this.rule = kind;
    if (!this.isSymbol('{')) {
      if (kind !== 'Rule') {
        this.newlineOnly();
        this.lexer.errors++;
        this.complaints.message(this.place(), `${kind} blocks must have an action part`);
        return;
      }
      this.endStatement();
      this.rules.push({ kind, pattern, until, body: null, place });
      return;
    }
    this.rules.push({ kind, pattern, until, body: this.action(), place });
    this.rule = null;
  }

  private newlineOnly(): void {
    if (this.token.kind !== 'newline' && !this.isSymbol(';')) this.fail();
  }

  private action(): Statement {
    const body = this.block();
    if (this.isSymbol(';')) this.advance();
    this.newlines();
    return body;
  }

  private directive(): void {
    this.advance();
    const directive = this.token.word;
    if (directive !== 'include' && directive !== 'load' && directive !== 'namespace') this.fail();
    const { line } = this.token;
    this.advance();
    this.lexer.wantsFile = false;
    if (this.token.kind !== 'filename') this.fail();
    const name = this.token.text;
    this.advance();
    this.endStatement();
    if (this.dialect.traditional || this.dialect.posix) { this.lexer.errorAt(line, `@${directive} is a gawk extension`); return; }
    if (directive === 'namespace') { this.enterNamespace(name, line); return; }
    if (name === '') return;
    if (directive === 'load') {
      const problem = this.finder.load(name);
      if (problem !== null) this.lexer.errorAt(line, `cannot open shared library \`${name}' for reading: ${problem}`);
      return;
    }
    const found = this.finder.include(name);
    if (typeof found === 'object') this.parse(found);
    else if (found !== 'already') this.lexer.errorAt(line, `cannot open source file \`${name}' for reading: ${found}`);
  }

  private enterNamespace(name: string, line: number): void {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) this.lexer.errorAt(line, `namespace name \`${name}' must meet identifier naming rules`);
    else if (name !== MAIN_NAMESPACE && reservedWord(name, this.dialect) !== null) this.lexer.errorAt(line, `using reserved identifier \`${name}' as a namespace is not allowed`);
    else {
      this.namespace = name;
      this.lexer.isMainNamespace = name === MAIN_NAMESPACE;
    }
  }

  private define(): void {
    this.advance();
    const place = this.place();
    if (this.isWord('builtin') || this.isWord('length')) this.fail(`\`${this.token.text}' is a built-in function, it cannot be redefined`);
    if (this.token.kind !== 'name' && this.token.kind !== 'call') this.fail();
    const name = this.qualified(this.token.text, true);
    this.advance();
    if (!this.isSymbol('(')) this.fail();
    this.lexer.parameterNames = 'header';
    this.advance();
    const parameters: string[] = [];
    while (this.token.kind === 'name') {
      const parameter = this.token.text;
      if (parameter === name) this.lexer.errorAt(this.token.line, `function \`${name}': cannot use function name as parameter name`);
      else if (SPECIAL_VARIABLES.has(parameter)) this.lexer.errorAt(this.token.line, `function \`${name}': cannot use special variable \`${parameter}' as a function parameter`);
      else if (parameter.includes('::')) this.lexer.errorAt(this.token.line, `function \`${name}': parameter \`${parameter}' cannot contain a namespace`);
      const earlier = parameters.indexOf(parameter);
      if (earlier >= 0) this.lexer.errorAt(this.token.line, `function \`${name}': parameter #${parameters.length + 1}, \`${parameter}', duplicates parameter #${earlier + 1}`);
      parameters.push(parameter);
      this.advance();
      if (!this.isSymbol(',')) break;
      this.advance();
      this.newlines();
      if (this.token.kind !== 'name') this.fail();
    }
    this.parameters = parameters;
    this.lexer.parameterNames = 'body';
    this.expect(')');
    this.newlines();
    if (this.functions.has(name) || this.variables.has(name)) this.lexer.errorAt(place.line, `function name \`${name}' previously defined`);
    this.inFunction = true;
    this.rule = null;
    if (!this.isSymbol('{')) this.fail();
    const holder: UserFunction = { name, parameters, body: { kind: 'block', body: [] }, place };
    this.functions.set(name, holder);
    const body = this.action();
    this.functions.set(name, { ...holder, body });
    this.inFunction = false;
    this.parameters = [];
    this.lexer.parameterNames = 'none';
  }

  private block(): Statement {
    this.expect('{');
    this.newlines();
    const body = this.statementsUntil(() => this.isSymbol('}'));
    this.expect('}');
    return { kind: 'block', body };
  }

  private statementsUntil(stops: () => boolean): Statement[] {
    const body: Statement[] = [];
    while (!stops()) {
      if (this.token.kind === 'end') this.fail();
      if (this.token.kind === 'newline') { this.advance(); continue; }
      const statement = this.statement();
      if (statement !== null) body.push(statement);
    }
    return body;
  }

  private body(): Statement {
    this.newlines();
    return this.statement() ?? { kind: 'block', body: [] };
  }

  private statement(): Statement | null {
    if (this.isSymbol(';')) { this.advance(); this.newlines(); return null; }
    if (this.isSymbol('{')) {
      const block = this.block();
      this.newlines();
      return block;
    }
    const place = this.place();
    switch (this.token.word) {
      case 'if': return this.conditional();
      case 'while': {
        this.advance();
        const test = this.parenthesized();
        return { kind: 'while', test, body: this.looped() };
      }
      case 'do': {
        this.advance();
        const body = this.looped();
        if (!this.isWord('while')) this.fail();
        this.advance();
        const test = this.parenthesized();
        this.newlines();
        return { kind: 'do', body, test };
      }
      case 'for': return this.loop(place);
      case 'switch': return this.selection();
      case 'break': case 'continue': case 'next': case 'nextfile': {
        const kind = this.token.word;
        if (kind === 'break' && this.breakables === 0) this.lexer.errorAt(this.token.line, "`break' is not allowed outside a loop or switch");
        if (kind === 'continue' && this.loops === 0) this.lexer.errorAt(this.token.line, "`continue' is not allowed outside a loop");
        if ((kind === 'next' || kind === 'nextfile') && this.rule !== null && (this.rule !== 'Rule' && !(kind === 'nextfile' && this.rule === 'BEGINFILE'))) {
          this.lexer.errorAt(this.token.line, `\`${kind}' used in ${this.rule} action`);
        }
        this.advance();
        this.endStatement();
        return { kind, place };
      }
      case 'exit': case 'return': {
        const kind = this.token.word;
        if (kind === 'return' && !this.inFunction) this.fail("`return' used outside function context");
        this.advance();
        const value = this.token.kind === 'newline' || this.isSymbol(';') ? null : this.expression();
        this.endStatement();
        return { kind, value, place };
      }
      default: {
        const simple = this.simpleStatement();
        this.endStatement();
        return simple;
      }
    }
  }

  private looped(): Statement {
    this.loops++;
    this.breakables++;
    const body = this.body();
    this.loops--;
    this.breakables--;
    return body;
  }

  private parenthesized(): Expression {
    this.expect('(');
    const inner = this.expression();
    this.expect(')');
    return inner;
  }

  private conditional(): Statement {
    this.advance();
    const test = this.parenthesized();
    const yes = this.body();
    if (!this.isWord('else')) return { kind: 'if', test, yes, no: null };
    this.advance();
    return { kind: 'if', test, yes, no: this.body() };
  }

  private loop(place: Place): Statement {
    this.advance();
    this.expect('(');
    if (this.token.kind === 'name') {
      const name = this.token.text;
      const first = this.variableOrIndex();
      if (first.kind === 'var' && this.isWord('in')) {
        this.advance();
        const array = this.token.kind === 'name' || this.token.kind === 'call' ? this.variableOrIndex() : this.fail();
        if (this.isSymbol(')')) {
          this.advance();
          return { kind: 'for-in', variable: this.qualified(name), array, body: this.looped(), place };
        }
        this.given = { kind: 'in', subscripts: [first], array, place };
      } else this.given = first;
    }
    const first = this.isSymbol(';') ? null : this.simpleStatement();
    this.expect(';');
    this.newlines();
    const test = this.isSymbol(';') ? null : this.expression();
    this.expect(';');
    this.newlines();
    const next = this.isSymbol(')') ? null : this.simpleStatement();
    this.expect(')');
    return { kind: 'for', first, test, next, body: this.looped() };
  }

  private selection(): Statement {
    this.advance();
    const value = this.parenthesized();
    this.newlines();
    this.expect('{');
    this.newlines();
    const cases: { label: CaseLabel; body: Statement[] }[] = [];
    const seen = new Set<string>();
    this.breakables++;
    while (!this.isSymbol('}')) {
      if (this.token.kind === 'newline') { this.advance(); continue; }
      const { line } = this.token;
      let label: CaseLabel;
      if (this.isWord('default')) {
        this.advance();
        if (cases.some((known) => known.label.kind === 'default')) this.lexer.errorAt(line, "duplicate `default' detected in switch body");
        label = { kind: 'default' };
      } else if (this.isWord('case')) {
        this.advance();
        label = { kind: 'value', value: this.caseValue() };
        const text = label.value.kind === 'number' ? String(label.value.value) : label.value.kind === 'string' ? label.value.value : null;
        if (text !== null && seen.has(text)) this.lexer.errorAt(line, `duplicate case values in switch body: ${text}`);
        if (text !== null) seen.add(text);
      } else this.fail();
      this.expect(':');
      this.newlines();
      cases.push({ label, body: this.statementsUntil(() => this.isSymbol('}') || this.isWord('case') || this.isWord('default')) });
    }
    this.breakables--;
    this.expect('}');
    this.newlines();
    return { kind: 'switch', value, cases };
  }

  private caseValue(): Expression {
    const negative = this.isSymbol('-');
    if (negative || this.isSymbol('+')) this.advance();
    const { token } = this;
    if (token.kind === 'number') {
      this.advance();
      return { kind: 'number', value: negative ? -(token.number ?? 0) : token.number ?? 0, text: token.text };
    }
    if (token.kind === 'string') { this.advance(); return { kind: 'string', value: token.text }; }
    if (token.kind === 'typed-regex') { this.advance(); return { kind: 'regex', text: token.text, typed: true, place: this.place() }; }
    if (this.isSymbol('/') || token.kind === 'slash-equal') return this.regex();
    return this.fail();
  }

  private simpleStatement(): Statement {
    const place = this.place();
    if (this.given === null && (this.isWord('print') || this.isWord('printf'))) return this.print(place);
    if (this.given === null && this.isWord('delete')) {
      this.advance();
      const wrapped = this.isSymbol('(');
      if (wrapped) this.advance();
      if (this.token.kind !== 'name') this.fail();
      const name = this.variableName();
      this.advance();
      if (wrapped) this.expect(')');
      const subscripts = !wrapped && this.isSymbol('[') ? this.subscripts() : null;
      if (name === 'SYMTAB' || name === 'FUNCTAB') this.fatal(`\`delete' is not allowed with ${name}`);
      return { kind: 'delete', name, subscripts, place };
    }
    return { kind: 'expression', value: this.expression(), place };
  }

  private print(place: Place): Statement {
    const kind = this.token.word === 'printf' ? 'printf' : 'print';
    this.lexer.inPrint = true;
    this.lexer.parentheses = 0;
    this.advance();
    const args = this.printArguments();
    let target: OutputTarget | null = null;
    if (this.token.kind === 'output') {
      const output = OUTPUTS[this.token.text];
      this.lexer.inPrint = false;
      this.lexer.parentheses = 0;
      this.advance();
      target = { kind: output, name: this.commonExpression() };
      if (output === 'coprocess' && target.name.kind === 'getline' && target.name.from?.kind === 'coprocess') this.fail("multistage two-way pipelines don't work");
    }
    this.lexer.inPrint = false;
    this.lexer.parentheses = 0;
    return { kind, args, target, place };
  }

  private endsPrint(): boolean {
    return this.token.kind === 'newline' || this.token.kind === 'output' || this.token.kind === 'end' || this.isSymbol(';') || this.isSymbol('}');
  }

  private printArguments(): Expression[] {
    if (this.endsPrint()) return [];
    if (this.isSymbol('(')) {
      const place = this.place();
      this.advance();
      const inner = this.expressions();
      this.expect(')');
      if (this.endsPrint()) return inner;
      if (inner.length > 1) {
        if (!this.isWord('in')) this.fail();
        this.advance();
        this.given = { kind: 'in', subscripts: inner, array: this.arrayName(), place };
      } else this.given = { kind: 'group', inner: inner[0] };
    }
    return this.expressions();
  }

  private expressions(): Expression[] {
    const list = [this.expression()];
    while (this.isSymbol(',')) {
      this.advance();
      this.newlines();
      list.push(this.expression());
    }
    return list;
  }

  expression(): Expression {
    return this.ternary();
  }

  private assignment(target: Expression): Expression | null {
    const divides = this.token.kind === 'slash-equal';
    if (this.token.kind === 'assign' && target.kind === 'step' && !target.prefix && target.target.kind === 'field') {
      this.advance();
      this.expression();
      this.lexer.error('cannot assign a value to the result of a field post-increment expression');
      return target;
    }
    if ((this.token.kind !== 'assign' && !divides) || (target.kind !== 'var' && target.kind !== 'index' && target.kind !== 'field')) return null;
    const place = this.place();
    const operator = divides ? '/=' : this.token.text;
    this.advance();
    if (divides) this.advance();
    if (operator === '=' && this.token.kind === 'typed-regex') {
      const value: Expression = { kind: 'regex', text: this.token.text, typed: true, place };
      this.advance();
      return { kind: 'assign', operator, target, value, place };
    }
    return { kind: 'assign', operator, target, value: this.expression(), place };
  }

  private ternary(): Expression {
    const test = this.either();
    if (!this.isSymbol('?')) return test;
    this.advance();
    const yes = this.expression();
    this.expect(':');
    return { kind: 'condition', test, yes, no: this.expression() };
  }

  private either(): Expression {
    let left = this.both();
    while (this.token.kind === 'or') { this.advance(); left = { kind: 'logical', operator: '||', left, right: this.both() }; }
    return left;
  }

  private both(): Expression {
    let left = this.membership();
    while (this.token.kind === 'and') { this.advance(); left = { kind: 'logical', operator: '&&', left, right: this.membership() }; }
    return left;
  }

  private membership(): Expression {
    let left = this.matching();
    while (this.isWord('in')) {
      const place = this.place();
      this.advance();
      left = { kind: 'in', subscripts: [left], array: this.arrayName(), place };
    }
    return left;
  }

  private arrayName(): Lvalue {
    if (this.token.kind !== 'name') this.fail();
    return this.variableOrIndex();
  }

  private matching(): Expression {
    let left = this.comparison();
    while (this.token.kind === 'match') {
      const place = this.place();
      const negated = this.advance().text === '!~';
      let right: Expression;
      if (this.isKind('typed-regex')) {
        right = { kind: 'regex', text: this.token.text, typed: true, place };
        this.advance();
      } else right = this.comparison();
      left = { kind: 'match', negated, left, right, place };
    }
    return left;
  }

  private isRelation(): boolean {
    return this.token.kind === 'relation' || this.isSymbol('<') || this.isSymbol('>');
  }

  private comparison(): Expression {
    const left = this.commonExpression();
    if (!this.isRelation()) return left;
    const operator = this.advance().text;
    const right = this.commonExpression();
    if (this.isRelation()) this.fail();
    return { kind: 'compare', operator, left, right };
  }

  private startsOperand(): boolean {
    const { kind, word, text } = this.token;
    if (['name', 'call', 'number', 'string', 'increment', 'decrement'].includes(kind)) return true;
    if (kind === 'word') return word === 'builtin' || word === 'length' || word === 'getline';
    return kind === 'symbol' && ['$', '!', '(', '-', '+', '@'].includes(text);
  }

  private commonExpression(): Expression {
    let left = this.binary(0);
    const assigned = this.assignment(left);
    if (assigned !== null) return assigned;
    for (;;) {
      if (this.token.kind === 'input') {
        const kind = this.token.text === '|&' ? 'coprocess' : 'command';
        this.advance();
        if (!this.isWord('getline')) this.fail();
        const place = this.place();
        this.advance();
        left = this.binaryTail({ kind: 'getline', into: this.optionalVariable(), from: { kind, name: left }, place }, 0);
        continue;
      }
      if (!this.startsOperand() && this.token.kind !== 'slash-equal') return left;
      const right = this.binary(0);
      left = { kind: 'concat', parts: left.kind === 'concat' ? [...left.parts, right] : [left, right] };
    }
  }

  private binary(minimum: number): Expression {
    return this.binaryTail(this.operand(), minimum);
  }

  private binaryTail(start: Expression, minimum: number): Expression {
    let left = start;
    for (;;) {
      const operator = this.token.kind === 'symbol' ? this.token.text : '';
      const precedence = PRECEDENCE[operator];
      if (precedence === undefined || precedence < minimum || (minimum > 0 && precedence === minimum && operator !== '^')) return left;
      const place = this.place();
      this.advance();
      const right = this.binary(precedence);
      left = { kind: 'arithmetic', operator, left, right, place };
    }
  }

  private optionalVariable(): Lvalue | null {
    if (this.token.kind === 'name') return this.variableOrIndex();
    if (!this.isSymbol('$')) return null;
    const field = this.field();
    return field.kind === 'field' ? field : this.fail();
  }

  private getline(): Expression {
    const place = this.place();
    this.advance();
    const into = this.optionalVariable();
    const from = this.isSymbol('<') ? (this.advance(), { kind: 'file' as const, name: this.binary(0) }) : null;
    if (from === null && (this.rule === 'BEGINFILE' || this.rule === 'ENDFILE')) this.lexer.errorAt(place.line, `non-redirected \`getline' invalid inside \`${this.rule}' rule`);
    return { kind: 'getline', into, from, place };
  }

  private operand(): Expression {
    if (this.given !== null) {
      const { given } = this;
      this.given = null;
      return this.stepped(given);
    }
    if (this.isWord('getline')) return this.getline();
    return this.stepped(this.primary());
  }

  private stepped(value: Expression): Expression {
    if ((this.token.kind !== 'increment' && this.token.kind !== 'decrement') || (value.kind !== 'var' && value.kind !== 'index' && value.kind !== 'field')) return value;
    const place = this.place();
    return { kind: 'step', target: value, by: this.advance().kind === 'increment' ? 1 : -1, prefix: false, place };
  }

  private regex(): Expression {
    const place = this.place();
    const regex = this.lexer.readRegex();
    if (regex.kind !== 'regex') throw new SyntaxProblem();
    this.compiled(regex.text);
    this.token = regex;
    this.advance();
    return { kind: 'regex', text: regex.text, typed: false, place };
  }

  private primary(): Expression {
    const { token } = this;
    const place = this.place();
    switch (token.kind) {
      case 'number': this.advance(); return { kind: 'number', value: token.number ?? 0, text: token.text };
      case 'string': this.advance(); return { kind: 'string', value: token.text };
      case 'slash-equal': return this.regex();
      case 'name': return this.variableOrIndex();
      case 'call': return this.call(false);
      case 'increment': case 'decrement': {
        this.advance();
        const target = this.isSymbol('$') ? this.field() : this.token.kind === 'name' ? this.variableOrIndex() : this.fail();
        if (target.kind !== 'var' && target.kind !== 'index' && target.kind !== 'field') this.fail();
        return { kind: 'step', target, by: token.kind === 'increment' ? 1 : -1, prefix: true, place };
      }
      case 'word':
        if (token.word === 'builtin' || token.word === 'length') return this.builtin();
        return this.fail();
      default:
    }
    if (token.kind !== 'symbol') this.fail();
    switch (token.text) {
      case '/': return this.regex();
      case '$': return this.field();
      case '!': this.advance(); return { kind: 'not', operand: this.binary(UNARY_PRECEDENCE) };
      case '-': case '+': this.advance(); return { kind: 'sign', operator: token.text, operand: this.binary(UNARY_PRECEDENCE) };
      case '@':
        this.advance();
        if (this.token.kind !== 'call') this.fail();
        return this.call(true);
      case '(': {
        this.advance();
        const inner = this.expressions();
        this.expect(')');
        if (inner.length === 1) return { kind: 'group', inner: inner[0] };
        if (!this.isWord('in')) this.fail();
        this.advance();
        return { kind: 'in', subscripts: inner, array: this.arrayName(), place };
      }
      default: return this.fail();
    }
  }

  private field(): Expression {
    const place = this.place();
    this.advance();
    const index = this.primary();
    const field: Lvalue = { kind: 'field', index, place };
    return this.stepped(field);
  }

  private subscripts(): Expression[][] {
    const groups: Expression[][] = [];
    while (this.isSymbol('[')) {
      if (groups.length === 1 && this.dialect.traditional) this.fatal('multidimensional arrays are a gawk extension');
      this.advance();
      if (this.isSymbol(']')) {
        this.lexer.errorAt(this.token.line, 'invalid subscript expression');
        this.advance();
        groups.push([{ kind: 'string', value: '' }]);
        continue;
      }
      groups.push(this.expressions());
      this.expect(']');
    }
    return groups;
  }

  private variableName(): string {
    const { line } = this.place();
    const name = this.qualified(this.token.text);
    if (this.functions.has(name) && !this.parameters.includes(name)) {
      this.lexer.errorAt(line, `function \`${name}' called with space between name and \`(',\nor used as a variable or an array`);
    }
    if (!this.parameters.includes(name)) this.variables.add(name);
    return name;
  }

  private variableOrIndex(): Lvalue {
    const place = this.place();
    const name = this.variableName();
    this.advance();
    if (!this.isSymbol('[')) return { kind: 'var', name, place };
    return { kind: 'index', name, subscripts: this.subscripts(), place };
  }

  private callArguments(): Expression[] {
    this.expect('(');
    const args: Expression[] = [];
    while (!this.isSymbol(')')) {
      if (args.length > 0) {
        if (!this.isSymbol(',')) this.fail();
        this.advance();
        this.newlines();
      }
      if (this.token.kind === 'typed-regex') {
        args.push({ kind: 'regex', text: this.token.text, typed: true, place: this.place() });
        this.advance();
      } else args.push(this.expression());
    }
    this.advance();
    return args;
  }

  private call(indirect: boolean): Expression {
    const place = this.place();
    const name = this.qualified(this.token.text, !indirect);
    this.advance();
    if (indirect) {
      if (this.dialect.traditional || this.dialect.posix) this.fail('indirect function calls are a gawk extension');
      if (SPECIAL_VARIABLES.has(name)) this.fail(`cannot use special variable \`${name}' for indirect function call`);
      this.variables.add(name);
    } else if (this.parameters.includes(name) || (this.variables.has(name) && !this.functions.has(name))) {
      this.lexer.errorAt(place.line, `attempt to use non-function \`${name}' in function call`);
    }
    const args = this.callArguments();
    return { kind: 'call', name, args, indirect, place };
  }

  private builtin(): Expression {
    const place = this.place();
    const name = this.token.text;
    this.advance();
    if (name === 'length' && !this.isSymbol('(')) return { kind: 'builtin', name, args: [], place };
    const args = this.callArguments();
    const allowed = RESERVED[name].arguments;
    if (allowed !== null && !allowed.includes(args.length)) this.fail(`${args.length} is invalid as number of arguments for ${name}`);
    if ((name === 'sub' || name === 'gsub') && args.length === 3) {
      const target = args[2].kind === 'group' ? args[2].inner : args[2];
      if (!['var', 'index', 'field', 'string', 'number'].includes(target.kind)) this.fail(`${name} third parameter is not a changeable object`);
    }
    if (name === 'match' && args.length === 3 && this.dialect.traditional) this.fail('match: third argument is a gawk extension');
    if (name === 'close' && args.length === 2 && this.dialect.traditional) this.fail('close: second argument is a gawk extension');
    if (name === 'index' && args[1].kind === 'regex') this.fail('index: regexp constant as second argument is not allowed');
    return { kind: 'builtin', name, args, place };
  }
}
