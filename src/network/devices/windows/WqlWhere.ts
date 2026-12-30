export const WMI_INVALID_QUERY = 'Invalid query';
export const WMI_INVALID_CLASS = 'Invalid class';

export class WqlInvalidQuery extends Error {
  constructor() {
    super(WMI_INVALID_QUERY);
  }
}

type Comparator = '=' | '<' | '>' | '<=' | '>=' | '<>';

type Constant =
  | { readonly type: 'string'; readonly text: string }
  | { readonly type: 'number'; readonly value: number }
  | { readonly type: 'boolean'; readonly value: boolean }
  | { readonly type: 'null' };

type Condition =
  | { readonly kind: 'and' | 'or'; readonly left: Condition; readonly right: Condition }
  | { readonly kind: 'not'; readonly operand: Condition }
  | { readonly kind: 'compare'; readonly property: string; readonly comparator: Comparator; readonly constant: Constant }
  | { readonly kind: 'like'; readonly property: string; readonly pattern: RegExp }
  | { readonly kind: 'null'; readonly property: string; readonly negated: boolean };

type Token =
  | { readonly kind: 'word'; readonly text: string }
  | { readonly kind: 'string'; readonly text: string }
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'operator'; readonly text: string }
  | { readonly kind: 'open' }
  | { readonly kind: 'close' };

type Truth = boolean | null;

const KEYWORDS = new Set(['and', 'or', 'not', 'is', 'isa', 'like', 'null', 'true', 'false']);
const OPERATORS = ['<=', '>=', '<>', '!=', '=', '<', '>'] as const;
const MIRRORED: Record<Comparator, Comparator> = { '=': '=', '<>': '<>', '<': '>', '>': '<', '<=': '>=', '>=': '<=' };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < text.length) {
    const char = text[at];
    if (/\s/.test(char)) { at += 1; continue; }
    if (char === '(') { tokens.push({ kind: 'open' }); at += 1; continue; }
    if (char === ')') { tokens.push({ kind: 'close' }); at += 1; continue; }
    if (char === '"' || char === "'") {
      let value = '';
      at += 1;
      while (at < text.length && text[at] !== char) {
        if (text[at] === '\\' && at + 1 < text.length) at += 1;
        value += text[at];
        at += 1;
      }
      if (at >= text.length) throw new WqlInvalidQuery();
      tokens.push({ kind: 'string', text: value });
      at += 1;
      continue;
    }
    const number = /^-?\d+(\.\d+)?/.exec(text.slice(at));
    if (number) { tokens.push({ kind: 'number', value: Number(number[0]) }); at += number[0].length; continue; }
    const operator = OPERATORS.find((candidate) => text.startsWith(candidate, at));
    if (operator) { tokens.push({ kind: 'operator', text: operator === '!=' ? '<>' : operator }); at += operator.length; continue; }
    const word = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(text.slice(at));
    if (!word) throw new WqlInvalidQuery();
    tokens.push({ kind: 'word', text: word[0] });
    at += word[0].length;
  }
  return tokens;
}

function likePattern(pattern: string): RegExp {
  let source = '';
  for (let at = 0; at < pattern.length; at += 1) {
    const char = pattern[at];
    if (char === '%') source += '[\\s\\S]*';
    else if (char === '_') source += '[\\s\\S]';
    else if (char === '[') {
      const end = pattern.indexOf(']', at + 1);
      if (end < 0) throw new WqlInvalidQuery();
      const body = pattern.slice(at + 1, end);
      const negated = body.startsWith('^');
      const members = (negated ? body.slice(1) : body).replace(/[\\\]^]/g, '\\$&');
      if (members === '') throw new WqlInvalidQuery();
      source += `[${negated ? '^' : ''}${members}]`;
      at = end;
    } else source += char.replace(/[.*+?^${}()|\\/-]/g, '\\$&');
  }
  return new RegExp(`^${source}$`, 'i');
}

class Parser {
  private at = 0;
  readonly properties: string[] = [];

  constructor(private readonly tokens: readonly Token[]) {}

  parse(): Condition {
    if (this.tokens.length === 0) throw new WqlInvalidQuery();
    const condition = this.disjunction();
    if (this.at !== this.tokens.length) throw new WqlInvalidQuery();
    return condition;
  }

  private peekKeyword(keyword: string): boolean {
    const token = this.tokens[this.at];
    return token?.kind === 'word' && token.text.toLowerCase() === keyword;
  }

  private next(): Token {
    const token = this.tokens[this.at];
    if (token === undefined) throw new WqlInvalidQuery();
    this.at += 1;
    return token;
  }

  private disjunction(): Condition {
    let left = this.conjunction();
    while (this.peekKeyword('or')) {
      this.at += 1;
      left = { kind: 'or', left, right: this.conjunction() };
    }
    return left;
  }

  private conjunction(): Condition {
    let left = this.negation();
    while (this.peekKeyword('and')) {
      this.at += 1;
      left = { kind: 'and', left, right: this.negation() };
    }
    return left;
  }

  private negation(): Condition {
    if (this.peekKeyword('not')) {
      this.at += 1;
      return { kind: 'not', operand: this.negation() };
    }
    if (this.tokens[this.at]?.kind === 'open') {
      this.at += 1;
      const inner = this.disjunction();
      if (this.next().kind !== 'close') throw new WqlInvalidQuery();
      return inner;
    }
    return this.predicate();
  }

  private predicate(): Condition {
    const first = this.next();
    if (this.isProperty(first)) return this.afterProperty(this.record(first.text));
    const constant = this.constant(first);
    const operator = this.next();
    if (operator.kind !== 'operator') throw new WqlInvalidQuery();
    const property = this.next();
    if (!this.isProperty(property)) throw new WqlInvalidQuery();
    return this.comparison(this.record(property.text), MIRRORED[operator.text as Comparator], constant);
  }

  private afterProperty(property: string): Condition {
    const token = this.next();
    if (token.kind === 'operator') {
      const value = this.next();
      if (this.isProperty(value)) throw new WqlInvalidQuery();
      return this.comparison(property, token.text as Comparator, this.constant(value));
    }
    if (token.kind !== 'word') throw new WqlInvalidQuery();
    const keyword = token.text.toLowerCase();
    if (keyword === 'like') {
      const pattern = this.next();
      if (pattern.kind !== 'string') throw new WqlInvalidQuery();
      return { kind: 'like', property, pattern: likePattern(pattern.text) };
    }
    if (keyword === 'is') {
      const negated = this.peekKeyword('not');
      if (negated) this.at += 1;
      if (!this.peekKeyword('null')) throw new WqlInvalidQuery();
      this.at += 1;
      return { kind: 'null', property, negated };
    }
    throw new WqlInvalidQuery();
  }

  private comparison(property: string, comparator: Comparator, constant: Constant): Condition {
    if (constant.type === 'null' && comparator !== '=' && comparator !== '<>') throw new WqlInvalidQuery();
    return { kind: 'compare', property, comparator, constant };
  }

  private isProperty(token: Token): token is { kind: 'word'; text: string } {
    return token.kind === 'word' && !KEYWORDS.has(token.text.toLowerCase());
  }

  private record(property: string): string {
    this.properties.push(property);
    return property;
  }

  private constant(token: Token): Constant {
    if (token.kind === 'string') return { type: 'string', text: token.text };
    if (token.kind === 'number') return { type: 'number', value: token.value };
    if (token.kind === 'word') {
      const keyword = token.text.toLowerCase();
      if (keyword === 'true' || keyword === 'false') return { type: 'boolean', value: keyword === 'true' };
      if (keyword === 'null') return { type: 'null' };
    }
    throw new WqlInvalidQuery();
  }
}

function ordered(difference: number, comparator: Comparator): boolean {
  switch (comparator) {
    case '=': return difference === 0;
    case '<>': return difference !== 0;
    case '<': return difference < 0;
    case '>': return difference > 0;
    case '<=': return difference <= 0;
    case '>=': return difference >= 0;
  }
}

function numericText(text: string): number | null {
  return /^-?\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : null;
}

function compareText(left: string, right: string): number {
  const a = left.toLowerCase();
  const b = right.toLowerCase();
  return a === b ? 0 : a < b ? -1 : 1;
}

function compare(value: unknown, comparator: Comparator, constant: Constant): Truth {
  if (constant.type === 'null' || value === null || value === undefined) return null;
  if (typeof value === 'boolean') {
    if (comparator !== '=' && comparator !== '<>') throw new WqlInvalidQuery();
    if (constant.type === 'string') throw new WqlInvalidQuery();
    const wanted = constant.type === 'boolean' ? constant.value : constant.value !== 0;
    return ordered(value === wanted ? 0 : 1, comparator);
  }
  if (typeof value === 'number') {
    if (constant.type === 'boolean') throw new WqlInvalidQuery();
    const wanted = constant.type === 'number' ? constant.value : numericText(constant.text);
    if (wanted === null) throw new WqlInvalidQuery();
    return ordered(value - wanted, comparator);
  }
  if (typeof value === 'string') {
    if (constant.type === 'boolean') throw new WqlInvalidQuery();
    if (constant.type === 'number') {
      const own = numericText(value);
      return own === null ? ordered(compareText(value, String(constant.value)), comparator) : ordered(own - constant.value, comparator);
    }
    return ordered(compareText(value, constant.text), comparator);
  }
  return null;
}

function evaluate(condition: Condition, lookup: (property: string) => unknown): Truth {
  switch (condition.kind) {
    case 'and': {
      const left = evaluate(condition.left, lookup);
      if (left === false) return false;
      const right = evaluate(condition.right, lookup);
      if (right === false) return false;
      return left === null || right === null ? null : true;
    }
    case 'or': {
      const left = evaluate(condition.left, lookup);
      if (left === true) return true;
      const right = evaluate(condition.right, lookup);
      if (right === true) return true;
      return left === null || right === null ? null : false;
    }
    case 'not': {
      const operand = evaluate(condition.operand, lookup);
      return operand === null ? null : !operand;
    }
    case 'null': {
      if (condition.property.includes('.')) return null;
      const value = lookup(condition.property);
      return (value === null || value === undefined) !== condition.negated;
    }
    case 'like': {
      const value = lookup(condition.property);
      if (typeof value !== 'string' && typeof value !== 'number') return null;
      return condition.pattern.test(String(value));
    }
    case 'compare':
      return compare(lookup(condition.property), condition.comparator, condition.constant);
  }
}

export interface WqlWhere {
  readonly properties: readonly string[];
  matches(lookup: (property: string) => unknown): boolean;
}

export function parseWqlWhere(text: string): WqlWhere {
  const parser = new Parser(tokenize(text));
  const condition = parser.parse();
  return {
    properties: parser.properties.filter((property) => !property.includes('.')),
    matches: (lookup) => evaluate(condition, lookup) === true,
  };
}

const SELECT = /^\s*select\s+(\*|[\w\s,]+?)\s+from\s+(\w+)(?:\s+where\s+([\s\S]+?))?\s*$/i;

export interface WqlSelect {
  readonly everyProperty: boolean;
  readonly className: string;
  readonly where?: string;
}

export function parseWqlSelect(query: string): WqlSelect | null {
  const parts = SELECT.exec(query);
  return parts === null ? null : { everyProperty: parts[1] === '*', className: parts[2], where: parts[3] };
}

export function selectWhere<T extends Record<string, unknown>>(instances: readonly T[], clause: string, classProperties: readonly string[]): T[] {
  const where = parseWqlWhere(clause);
  const known = new Set(classProperties.map((property) => property.toLowerCase()));
  if (known.size > 0 && where.properties.some((property) => !known.has(property.toLowerCase()))) throw new WqlInvalidQuery();
  return instances.filter((instance) => {
    const byName = new Map(Object.entries(instance).map(([key, value]) => [key.toLowerCase(), value]));
    return where.matches((property) => byName.get(property.toLowerCase()));
  });
}
