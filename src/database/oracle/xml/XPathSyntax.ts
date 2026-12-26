export type XPathAxis = 'child' | 'descendant-or-self' | 'descendant' | 'attribute' | 'self' | 'parent' | 'ancestor' | 'following-sibling' | 'preceding-sibling';

export type XPathTest = { readonly kind: 'name'; readonly prefix: string | null; readonly name: string } | { readonly kind: 'node' | 'text' | 'comment' | 'processing-instruction' };

export interface XPathStep { readonly axis: XPathAxis; readonly test: XPathTest; readonly predicates: readonly XPathExpression[] }

export interface XPathBinding { readonly clause: 'for' | 'let'; readonly variable: string; readonly at?: string; readonly value: XPathExpression }

export type XPathContent = { readonly text: string } | { readonly value: XPathExpression } | { readonly element: XPathConstructor };

export interface XPathConstructor {
  readonly kind: 'constructor';
  readonly name: string;
  readonly attributes: ReadonlyArray<{ readonly name: string; readonly content: readonly XPathContent[] }>;
  readonly content: readonly XPathContent[];
}

export type XPathExpression =
  | { readonly kind: 'number'; readonly value: number; readonly double: boolean }
  | { readonly kind: 'string'; readonly value: string }
  | { readonly kind: 'variable'; readonly name: string }
  | { readonly kind: 'context' | 'root' }
  | { readonly kind: 'call'; readonly name: string; readonly args: readonly XPathExpression[] }
  | { readonly kind: 'sequence'; readonly items: readonly XPathExpression[] }
  | { readonly kind: 'operation'; readonly operator: string; readonly left: XPathExpression; readonly right: XPathExpression }
  | { readonly kind: 'negative'; readonly value: XPathExpression }
  | { readonly kind: 'path'; readonly from: XPathExpression; readonly steps: readonly XPathStep[] }
  | { readonly kind: 'filter'; readonly value: XPathExpression; readonly predicates: readonly XPathExpression[] }
  | { readonly kind: 'if'; readonly test: XPathExpression; readonly then: XPathExpression; readonly otherwise: XPathExpression }
  | { readonly kind: 'flwor'; readonly bindings: readonly XPathBinding[]; readonly where: XPathExpression | null; readonly order: ReadonlyArray<{ readonly key: XPathExpression; readonly descending: boolean }>; readonly result: XPathExpression }
  | XPathConstructor;

export class XPathSyntaxFault extends Error {
  constructor(readonly token: string, readonly offset: number) { super(token); }
}

const TOKEN = /\s*(?:(\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+)|("(?:[^"]|"")*"|'(?:[^']|'')*')|(\/\/|::|\.\.|!=|<=|>=|:=|[/@.()[\],|*=<>+\-$:{}])|([\p{L}_][\p{L}\p{N}_.-]*))/uy;
const AXES: ReadonlySet<string> = new Set(['child', 'descendant-or-self', 'descendant', 'attribute', 'self', 'parent', 'ancestor', 'following-sibling', 'preceding-sibling']);
const NODE_TESTS: ReadonlySet<string> = new Set(['node', 'text', 'comment', 'processing-instruction']);
const LEVELS: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['or']), new Set(['and']), new Set(['=', '!=', '<', '<=', '>', '>=', 'eq', 'ne', 'lt', 'le', 'gt', 'ge']), new Set(['to']), new Set(['+', '-']), new Set(['*', 'div', 'idiv', 'mod']), new Set(['|', 'union']),
];
const ANY_NODE: XPathStep = { axis: 'descendant-or-self', test: { kind: 'node' }, predicates: [] };

interface Lexeme { readonly text: string; readonly kind: 'number' | 'string' | 'symbol' | 'name' | 'end'; readonly offset: number; readonly end: number }

export class XPathReader {
  private at = 0;
  private token: Lexeme;

  constructor(private readonly source: string) { this.token = this.lexemeAt(0); }

  static read(source: string): XPathExpression {
    const reader = new XPathReader(source);
    const expression = reader.sequence();
    if (reader.token.kind !== 'end') throw reader.fault();
    return expression;
  }

  private lexemeAt(from: number): Lexeme {
    TOKEN.lastIndex = from;
    const found = TOKEN.exec(this.source);
    if (found === null) {
      const rest = this.source.slice(from);
      const offset = this.source.length - rest.trimStart().length;
      if (offset < this.source.length) throw new XPathSyntaxFault(this.source[offset], offset);
      return { text: 'EOF', kind: 'end', offset: this.source.length, end: this.source.length };
    }
    const [whole, number, string, symbol, name] = found;
    const text = number ?? string ?? symbol ?? name;
    return { text, kind: number !== undefined ? 'number' : string !== undefined ? 'string' : symbol !== undefined ? 'symbol' : 'name', offset: from + whole.length - text.length, end: from + whole.length };
  }

  private fault(): XPathSyntaxFault {
    return new XPathSyntaxFault(this.token.text, this.token.kind === 'end' ? this.at : this.token.offset);
  }

  private advance(): Lexeme {
    const taken = this.token;
    this.at = taken.offset;
    this.token = this.lexemeAt(taken.end);
    return taken;
  }

  private next(): Lexeme { return this.lexemeAt(this.token.end); }

  private is(text: string): boolean { return this.token.kind !== 'string' && this.token.text === text; }

  private take(text: string): boolean {
    if (!this.is(text)) return false;
    this.advance();
    return true;
  }

  private expect(text: string): void { if (!this.take(text)) throw this.fault(); }

  private name(): string {
    if (this.token.kind !== 'name') throw this.fault();
    return this.advance().text;
  }

  private sequence(): XPathExpression {
    const items = [this.single()];
    while (this.take(',')) items.push(this.single());
    return items.length === 1 ? items[0] : { kind: 'sequence', items };
  }

  private single(): XPathExpression {
    if ((this.is('for') || this.is('let')) && this.next().text === '$') return this.flwor();
    if (this.is('if') && this.next().text === '(') {
      this.advance();
      this.expect('(');
      const test = this.sequence();
      this.expect(')');
      this.expect('then');
      const then = this.single();
      this.expect('else');
      return { kind: 'if', test, then, otherwise: this.single() };
    }
    return this.operation(0);
  }

  private flwor(): XPathExpression {
    const bindings: XPathBinding[] = [];
    while (this.is('for') || this.is('let')) {
      const clause = this.advance().text as 'for' | 'let';
      do {
        this.expect('$');
        const variable = this.name();
        const at = clause === 'for' && this.take('at') ? (this.expect('$'), this.name()) : undefined;
        this.expect(clause === 'for' ? 'in' : ':=');
        bindings.push({ clause, variable, at, value: this.single() });
      } while (this.take(','));
    }
    const where = this.take('where') ? this.single() : null;
    const order: Array<{ key: XPathExpression; descending: boolean }> = [];
    if (this.take('order')) {
      this.expect('by');
      do {
        const key = this.single();
        order.push({ key, descending: this.take('descending') || (this.take('ascending'), false) });
      } while (this.take(','));
    }
    this.expect('return');
    return { kind: 'flwor', bindings, where, order, result: this.single() };
  }

  private operation(level: number): XPathExpression {
    if (level === LEVELS.length) return this.unary();
    let left = this.operation(level + 1);
    while (this.token.kind !== 'string' && LEVELS[level].has(this.token.text)) {
      const operator = this.advance().text;
      left = { kind: 'operation', operator, left, right: this.operation(level + 1) };
    }
    return left;
  }

  private unary(): XPathExpression {
    if (this.take('-')) return { kind: 'negative', value: this.unary() };
    if (this.take('+')) return this.unary();
    return this.path();
  }

  private path(): XPathExpression {
    if (this.is('/') || this.is('//')) {
      const deep = this.advance().text === '//';
      if (!deep && !this.stepAhead()) return { kind: 'root' };
      return { kind: 'path', from: { kind: 'root' }, steps: this.steps(deep) };
    }
    const from = this.primary();
    if (from === null) return { kind: 'path', from: { kind: 'context' }, steps: this.steps(false) };
    const predicates = this.predicates();
    const value: XPathExpression = predicates.length === 0 ? from : { kind: 'filter', value: from, predicates };
    if (!this.is('/') && !this.is('//')) return value;
    return { kind: 'path', from: value, steps: this.steps(this.advance().text === '//') };
  }

  private stepAhead(): boolean { return this.token.kind === 'name' || ['@', '.', '..', '*'].includes(this.token.text); }

  private steps(deep: boolean): XPathStep[] {
    const steps: XPathStep[] = deep ? [ANY_NODE] : [];
    for (;;) {
      steps.push(this.step());
      if (this.take('//')) steps.push(ANY_NODE);
      else if (!this.take('/')) return steps;
    }
  }

  private step(): XPathStep {
    if (this.take('..')) return { axis: 'parent', test: { kind: 'node' }, predicates: this.predicates() };
    if (this.take('.')) return { axis: 'self', test: { kind: 'node' }, predicates: this.predicates() };
    let axis: XPathAxis = 'child';
    if (this.take('@')) axis = 'attribute';
    else if (this.token.kind === 'name' && AXES.has(this.token.text) && this.next().text === '::') {
      axis = this.advance().text as XPathAxis;
      this.advance();
    }
    return { axis, test: this.test(), predicates: this.predicates() };
  }

  private test(): XPathTest {
    if (this.take('*')) return { kind: 'name', prefix: null, name: '*' };
    if (this.token.kind === 'name' && NODE_TESTS.has(this.token.text) && this.next().text === '(') {
      const kind = this.advance().text as 'node';
      this.expect('(');
      this.expect(')');
      return { kind };
    }
    const first = this.name();
    if (!this.take(':')) return { kind: 'name', prefix: null, name: first };
    return { kind: 'name', prefix: first, name: this.take('*') ? '*' : this.name() };
  }

  private predicates(): XPathExpression[] {
    const predicates: XPathExpression[] = [];
    while (this.take('[')) {
      predicates.push(this.sequence());
      this.expect(']');
    }
    return predicates;
  }

  private primary(): XPathExpression | null {
    const { kind, text } = this.token;
    if (kind === 'number') return { kind: 'number', value: Number(this.advance().text), double: /e/i.test(text) };
    if (kind === 'string') {
      this.advance();
      return { kind: 'string', value: text.slice(1, -1).split(text[0] + text[0]).join(text[0]) };
    }
    if (this.take('$')) return { kind: 'variable', name: this.name() };
    if (this.take('(')) {
      if (this.take(')')) return { kind: 'sequence', items: [] };
      const value = this.sequence();
      this.expect(')');
      return value;
    }
    if (this.is('<')) return this.constructed();
    if (kind !== 'name' || NODE_TESTS.has(text)) return null;
    const following = this.next();
    const qualified = following.text === ':' && this.lexemeAt(this.lexemeAt(following.end).end).text === '(';
    if (following.text !== '(' && !qualified) return null;
    if (qualified) { this.advance(); this.advance(); }
    const name = this.advance().text;
    this.expect('(');
    const args: XPathExpression[] = [];
    if (!this.is(')')) do args.push(this.single()); while (this.take(','));
    this.expect(')');
    return { kind: 'call', name, args };
  }

  private constructed(): XPathConstructor {
    const { element, end } = this.elementAt(this.token.offset);
    this.token = this.lexemeAt(end);
    return element;
  }

  private enclosedAt(from: number): { value: XPathExpression; end: number } {
    this.token = this.lexemeAt(from + 1);
    const value = this.sequence();
    if (!this.is('}')) throw this.fault();
    return { value, end: this.token.end };
  }

  private contentUntil(from: number, stop: string): { content: XPathContent[]; end: number } {
    const content: XPathContent[] = [];
    let at = from;
    let text = '';
    const flush = (): void => { if (text.trim() !== '') content.push({ text }); text = ''; };
    while (!this.source.startsWith(stop, at)) {
      const character = this.source[at];
      if (character === undefined) throw new XPathSyntaxFault('EOF', this.source.length - 1);
      if (character === '{') {
        flush();
        const enclosed = this.enclosedAt(at);
        content.push({ value: enclosed.value });
        at = enclosed.end;
      } else if (character === '<' && stop === '</') {
        flush();
        const nested = this.elementAt(at);
        content.push({ element: nested.element });
        at = nested.end;
      } else { text += character; at++; }
    }
    flush();
    return { content, end: at + stop.length };
  }

  private elementAt(from: number): { element: XPathConstructor; end: number } {
    const opening = /<([\p{L}_][\p{L}\p{N}_.:-]*)/uy;
    opening.lastIndex = from;
    const named = opening.exec(this.source);
    if (named === null) throw new XPathSyntaxFault(this.source[from + 1] ?? 'EOF', from + 1);
    const attributes: Array<{ name: string; content: XPathContent[] }> = [];
    let at = opening.lastIndex;
    for (;;) {
      const attribute = /\s+([\p{L}_][\p{L}\p{N}_.:-]*)\s*=\s*(["'])/uy;
      attribute.lastIndex = at;
      const found = attribute.exec(this.source);
      if (found === null) break;
      const { content, end } = this.contentUntil(attribute.lastIndex, found[2]);
      attributes.push({ name: found[1], content });
      at = end;
    }
    const closing = /\s*(\/?)>/y;
    closing.lastIndex = at;
    const closed = closing.exec(this.source);
    if (closed === null) throw new XPathSyntaxFault(this.source[at] ?? 'EOF', at);
    if (closed[1] === '/') return { element: { kind: 'constructor', name: named[1], attributes, content: [] }, end: closing.lastIndex };
    const { content, end } = this.contentUntil(closing.lastIndex, '</');
    const ending = new RegExp(`${named[1].replace(/[.]/g, '\\.')}\\s*>`, 'y');
    ending.lastIndex = end;
    if (ending.exec(this.source) === null) throw new XPathSyntaxFault(this.source[end] ?? 'EOF', end);
    return { element: { kind: 'constructor', name: named[1], attributes, content }, end: ending.lastIndex };
  }
}
