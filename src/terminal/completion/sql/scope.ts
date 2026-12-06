import { OracleLexer } from '@/database/oracle/OracleLexer';
import { TokenType } from '@/database/engine/lexer/Token';

export interface Tok {
  readonly type: string;
  readonly text: string;
  readonly upper: string;
  readonly start: number;
  readonly end: number;
}

export interface RelationRef {
  readonly alias: string | null;
  readonly label: string;
  readonly schema: string | null;
  readonly name: string;
  readonly virtualColumns: readonly string[] | null;
  readonly outer: boolean;
}

export type Expectation =
  | 'relation' | 'after-relation' | 'condition' | 'expression' | 'select-list'
  | 'group-by' | 'order-by' | 'assign-target' | 'insert-columns' | 'values' | 'alias-position' | 'statement-start' | 'by' | 'none';

export type Slot = 'operand' | 'operator' | 'after-star' | 'after-alias' | 'after-is' | 'after-not' | 'needs-paren' | 'select-start' | 'select-quantified' | 'condition-start';
export type CaseState = 'WHEN' | 'THEN' | 'ELSE' | 'CASE' | null;

export interface SqlCursorContext {
  readonly expectation: Expectation;
  readonly slot: Slot;
  readonly caseState: CaseState;
  readonly lastWord: string;
  readonly insideParen: boolean;
  readonly typing: string;
  readonly typingStart: number;
  readonly qualifier: readonly string[];
  readonly relations: readonly RelationRef[];
  readonly selectAliases: readonly string[];
  readonly target: RelationRef | null;
  readonly givenColumns: readonly string[];
  readonly join: { readonly left: RelationRef; readonly right: RelationRef } | null;
  readonly statementKind: string;
  readonly clauseWords: readonly string[];
  readonly itemWords: readonly string[];
  readonly itemIndex: number;
  readonly selectItems: readonly string[];
  readonly comparedWith: { readonly qualifier: string | null; readonly name: string } | null;
}

const OPERAND_KEYWORDS: ReadonlySet<string> = new Set([
  'SELECT', 'DISTINCT', 'UNIQUE', 'ALL', 'WHERE', 'AND', 'OR', 'ON', 'BY', 'WHEN', 'THEN', 'ELSE', 'CASE', 'LIKE', 'BETWEEN', 'HAVING', 'SET', 'VALUES',
  'ANY', 'SOME', 'ESCAPE', 'WITH', 'START', 'CONNECT', 'PRIOR', 'RETURNING', 'INTO', 'ELSIF',
]);
const NEEDS_PAREN: ReadonlySet<string> = new Set(['IN', 'EXISTS']);

const WORD_TYPES: ReadonlySet<string> = new Set([TokenType.IDENTIFIER, TokenType.KEYWORD, TokenType.QUOTED_IDENTIFIER]);
const CLAUSE_STOPPERS: ReadonlySet<string> = new Set([
  'WHERE', 'GROUP', 'HAVING', 'ORDER', 'UNION', 'INTERSECT', 'MINUS', 'CONNECT', 'START', 'MODEL', 'FETCH', 'OFFSET', 'FOR', 'SET', 'VALUES', 'RETURNING', 'WINDOW',
]);
const JOIN_WORDS: ReadonlySet<string> = new Set(['JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'NATURAL', 'OUTER']);
const NON_ALIAS: ReadonlySet<string> = new Set([
  ...CLAUSE_STOPPERS, ...JOIN_WORDS, 'ON', 'USING', 'AS', 'SELECT', 'FROM', 'WHEN', 'PARTITION', 'SAMPLE', 'PIVOT', 'UNPIVOT', 'LATERAL', 'AND', 'OR',
]);

export function scan(text: string): Tok[] {
  return new OracleLexer().tokenize(text).filter((token) => token.type !== TokenType.EOF).map((token) => {
    const start = token.position.offset;
    return { type: token.type, text: token.value, upper: token.value.toUpperCase(), start, end: start + token.value.length };
  });
}

const unquote = (word: string): string => (word.startsWith('"') ? word.slice(1, -1) : word.toUpperCase());

function matchParens(tokens: readonly Tok[]): number[] {
  const match = new Array<number>(tokens.length).fill(-1);
  const stack: number[] = [];
  tokens.forEach((token, index) => {
    if (token.type === TokenType.LPAREN) stack.push(index);
    else if (token.type === TokenType.RPAREN && stack.length > 0) {
      const open = stack.pop()!;
      match[open] = index;
      match[index] = open;
    }
  });
  return match;
}

function lastStatement(tokens: readonly Tok[]): Tok[] {
  let from = 0;
  tokens.forEach((token, index) => { if (token.type === TokenType.SEMICOLON) from = index + 1; });
  return tokens.slice(from);
}

interface Analyzer {
  readonly tokens: readonly Tok[];
  readonly match: readonly number[];
  readonly ctes: Map<string, readonly string[] | null>;
  columnsOf(schema: string | null, name: string): readonly string[] | null;
}

function skipGroup(analyzer: Analyzer, index: number): number {
  const closing = analyzer.match[index];
  return closing < 0 ? analyzer.tokens.length : closing + 1;
}

function parseRelations(analyzer: Analyzer, from: number, to: number): { relations: RelationRef[]; join: { left: RelationRef; right: RelationRef } | null; state: Expectation } {
  const { tokens } = analyzer;
  const relations: RelationRef[] = [];
  let join: { left: RelationRef; right: RelationRef } | null = null;
  let state: Expectation = 'relation';
  let index = from;
  const isWord = (token: Tok | undefined): token is Tok => token !== undefined && WORD_TYPES.has(token.type);
  while (index < to) {
    const token = tokens[index];
    if (state === 'relation') {
      if (token.type === TokenType.LPAREN) {
        const closing = analyzer.match[index] < 0 ? to : analyzer.match[index];
        const inner = tokens.slice(index + 1, closing);
        let next = closing + 1;
        let alias: string | null = null;
        let label = '';
        if (tokens[next]?.upper === 'AS') next++;
        if (isWord(tokens[next]) && !NON_ALIAS.has(tokens[next].upper) && next < to) { alias = unquote(tokens[next].text); label = tokens[next].text; next++; }
        relations.push({ alias, label: label || '(SUBQUERY)', schema: null, name: alias ?? '(SUBQUERY)', virtualColumns: subqueryColumns(analyzer, inner), outer: false });
        index = next;
        state = 'after-relation';
        continue;
      }
      if (isWord(token) && !NON_ALIAS.has(token.upper)) {
        const path: string[] = [unquote(token.text)];
        let next = index + 1;
        while (tokens[next]?.type === TokenType.DOT && isWord(tokens[next + 1]) && next + 1 < to) { path.push(unquote(tokens[next + 1].text)); next += 2; }
        let alias: string | null = null;
        let label = tokens[index].text;
        if (tokens[next]?.upper === 'AS') next++;
        if (isWord(tokens[next]) && next < to && !NON_ALIAS.has(tokens[next].upper)) { alias = unquote(tokens[next].text); label = tokens[next].text; next++; }
        const name = path[path.length - 1];
        const schema = path.length > 1 ? path[path.length - 2] : null;
        const cte = schema === null ? analyzer.ctes.get(name) : undefined;
        const ref: RelationRef = { alias, label: alias === null ? name : label, schema, name, virtualColumns: cte === undefined ? null : cte, outer: false };
        if (state === 'relation' && relations.length > 0 && join === null && false) join = null;
        relations.push(ref);
        if (relations.length >= 2) join = { left: relations[relations.length - 2], right: ref };
        index = next;
        state = 'after-relation';
        continue;
      }
      index++;
      continue;
    }
    if (token.type === TokenType.COMMA) { state = 'relation'; index++; continue; }
    if (JOIN_WORDS.has(token.upper)) { state = token.upper === 'JOIN' ? 'relation' : 'after-relation'; index++; continue; }
    if (token.upper === 'ON') {
      state = 'condition';
      index++;
      continue;
    }
    if (token.upper === 'USING' && tokens[index + 1]?.type === TokenType.LPAREN) { index = skipGroup(analyzer, index + 1); state = 'after-relation'; continue; }
    if (state === 'condition') {
      if (JOIN_WORDS.has(token.upper) || token.type === TokenType.COMMA) { state = token.upper === 'JOIN' ? 'relation' : 'after-relation'; if (token.type === TokenType.COMMA) state = 'relation'; index++; continue; }
      index = token.type === TokenType.LPAREN ? skipGroup(analyzer, index) : index + 1;
      continue;
    }
    index = token.type === TokenType.LPAREN ? skipGroup(analyzer, index) : index + 1;
  }
  return { relations, join, state };
}

function itemsOf(analyzer: Analyzer, from: number, to: number): Tok[][] {
  const items: Tok[][] = [];
  let current: Tok[] = [];
  let index = from;
  while (index < to) {
    const token = analyzer.tokens[index];
    if (token.type === TokenType.COMMA) { items.push(current); current = []; index++; continue; }
    if (token.type === TokenType.LPAREN) {
      const next = skipGroup(analyzer, index);
      current.push(...analyzer.tokens.slice(index, Math.min(next, to)));
      index = next;
      continue;
    }
    current.push(token);
    index++;
  }
  if (current.length > 0) items.push(current);
  return items;
}

function blockBoundaries(analyzer: Analyzer, tokens: readonly Tok[]): { selectAt: number; fromAt: number; end: number } {
  const local = new Analyzer_(tokens);
  void local;
  const sub: Analyzer = { ...analyzer, tokens, match: matchParens(tokens) };
  let selectAt = -1;
  let fromAt = -1;
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index];
    if (token.type === TokenType.LPAREN) { index = skipGroup(sub, index); continue; }
    if (token.upper === 'SELECT' && selectAt < 0) selectAt = index;
    if (token.upper === 'FROM' && selectAt >= 0 && fromAt < 0) fromAt = index;
    index++;
  }
  return { selectAt, fromAt, end: tokens.length };
}

class Analyzer_ { constructor(readonly tokens: readonly Tok[]) {} }

function subqueryColumns(analyzer: Analyzer, tokens: readonly Tok[]): readonly string[] | null {
  const sub: Analyzer = { ...analyzer, tokens, match: matchParens(tokens) };
  const { selectAt, fromAt, end } = blockBoundaries(analyzer, tokens);
  if (selectAt < 0) return null;
  let itemsFrom = selectAt + 1;
  while (itemsFrom < tokens.length && ['DISTINCT', 'UNIQUE', 'ALL'].includes(tokens[itemsFrom].upper)) itemsFrom++;
  const itemsTo = fromAt < 0 ? end : fromAt;
  let stop = itemsTo;
  if (fromAt >= 0) {
    let index = fromAt + 1;
    while (index < tokens.length && !CLAUSE_STOPPERS.has(tokens[index].upper)) index = tokens[index].type === TokenType.LPAREN ? skipGroup(sub, index) : index + 1;
    stop = index;
  }
  const inner = fromAt < 0 ? { relations: [] as RelationRef[] } : parseRelations(sub, fromAt + 1, stop);
  const names: string[] = [];
  for (const item of itemsOf(sub, itemsFrom, itemsTo)) {
    const last = item[item.length - 1];
    if (last === undefined) continue;
    if (last.type === TokenType.STAR) {
      const qualifier = item.length >= 3 && item[item.length - 2].type === TokenType.DOT ? unquote(item[item.length - 3].text) : null;
      for (const relation of inner.relations) {
        if (qualifier !== null && relation.alias !== qualifier && relation.name !== qualifier) continue;
        const columns = relation.virtualColumns ?? analyzer.columnsOf(relation.schema, relation.name);
        if (columns === null) return null;
        names.push(...columns);
      }
      continue;
    }
    if (item.length >= 3 && item[item.length - 2].upper === 'AS' && WORD_TYPES.has(last.type)) { names.push(unquote(last.text)); continue; }
    if (item.length === 1 && WORD_TYPES.has(last.type)) { names.push(unquote(last.text)); continue; }
    if (item.length >= 3 && item[item.length - 2].type === TokenType.DOT && WORD_TYPES.has(last.type) && item.length === 3) { names.push(unquote(last.text)); continue; }
    if (item.length >= 2 && WORD_TYPES.has(last.type) && last.type !== TokenType.KEYWORD && ![TokenType.DOT, TokenType.LPAREN, TokenType.COMMA].includes(item[item.length - 2].type as never) && !/OP$/.test(item[item.length - 2].type)) {
      names.push(unquote(last.text));
    }
  }
  return names;
}

function parseCtes(analyzer: Analyzer): void {
  const { tokens } = analyzer;
  if (tokens[0]?.upper !== 'WITH') return;
  let index = 1;
  while (index < tokens.length) {
    const name = tokens[index];
    if (name === undefined || !WORD_TYPES.has(name.type)) return;
    let next = index + 1;
    let declared: string[] | null = null;
    if (tokens[next]?.type === TokenType.LPAREN) {
      const closing = analyzer.match[next] < 0 ? tokens.length : analyzer.match[next];
      declared = itemsOf(analyzer, next + 1, closing).map((item) => unquote(item[0].text));
      next = closing + 1;
    }
    if (tokens[next]?.upper !== 'AS' || tokens[next + 1]?.type !== TokenType.LPAREN) return;
    const open = next + 1;
    const closing = analyzer.match[open] < 0 ? tokens.length : analyzer.match[open];
    analyzer.ctes.set(unquote(name.text), declared ?? subqueryColumns(analyzer, tokens.slice(open + 1, closing)));
    next = closing + 1;
    if (tokens[next]?.type === TokenType.COMMA) { index = next + 1; continue; }
    return;
  }
}

export interface ScopeOptions {
  columnsOf(schema: string | null, name: string): readonly string[] | null;
}

function analysePrefix(text: string, options: ScopeOptions): SqlCursorContext | null {
  const all = lastStatement(scan(text));
  let tokens = all;
  const lastEnd = tokens.length > 0 ? tokens[tokens.length - 1].end : 0;
  const trailingSpace = text.length > lastEnd && /\s$/.test(text);
  let typing = '';
  let typingStart = text.length;
  const qualifier: string[] = [];
  const word = tokens[tokens.length - 1];
  if (!trailingSpace && word !== undefined && WORD_TYPES.has(word.type) && word.end === text.length) {
    typing = word.text;
    typingStart = word.start;
    tokens = tokens.slice(0, -1);
  }
  while (tokens.length >= 1 && tokens[tokens.length - 1].type === TokenType.DOT && !trailingSpace) {
    const before = tokens[tokens.length - 2];
    if (before === undefined || !WORD_TYPES.has(before.type)) break;
    qualifier.unshift(before.text);
    tokens = tokens.slice(0, -2);
  }
  const analyzer: Analyzer = { tokens, match: matchParens(tokens), ctes: new Map(), columnsOf: options.columnsOf };
  parseCtes(analyzer);
  const head = tokens.find((token) => token.upper !== 'WITH' && !WORD_TYPES.has(token.type) ? false : ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'WITH', 'CREATE', 'ALTER', 'DROP', 'GRANT', 'REVOKE', 'TRUNCATE'].includes(token.upper));
  if (tokens.length === 0) return { expectation: 'statement-start', slot: 'operand', caseState: null, lastWord: '', insideParen: false, typing, typingStart, qualifier, relations: [], selectAliases: [], target: null, givenColumns: [], join: null, statementKind: '', clauseWords: [], itemWords: [], itemIndex: 0, selectItems: [], comparedWith: null };
  let queryStart = 0;
  if (tokens[0].upper === 'WITH') {
    let index = 1;
    let depth = 0;
    for (; index < tokens.length; index++) {
      if (tokens[index].type === TokenType.LPAREN) depth++;
      else if (tokens[index].type === TokenType.RPAREN) depth--;
      else if (depth === 0 && ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'MERGE'].includes(tokens[index].upper)) break;
    }
    queryStart = index;
  }
  const open: number[] = [];
  tokens.forEach((token, index) => {
    if (token.type === TokenType.LPAREN && analyzer.match[index] < 0) open.push(index);
  });
  const outerRelations: RelationRef[] = [];
  let blockStart = queryStart;
  let inBlock = tokens.slice(queryStart);
  let baseIndex = queryStart;
  const frames: Array<{ start: number }> = [];
  for (const parenIndex of open) {
    const next = tokens[parenIndex + 1];
    if (next !== undefined && (next.upper === 'SELECT' || next.upper === 'WITH')) frames.push({ start: parenIndex + 1 });
  }
  const functionCallParen = open.length > 0 && !frames.some((frame) => frame.start === open[open.length - 1] + 1) ? open[open.length - 1] : -1;
  if (frames.length > 0) {
    for (let level = 0; level < frames.length - 1; level++) {
      const outerTokens = tokens.slice(level === 0 ? queryStart : frames[level - 1].start, frames[level].start - 1);
      const outerAnalyzer: Analyzer = { ...analyzer, tokens: outerTokens, match: matchParens(outerTokens) };
      const bounds = blockBoundaries(analyzer, outerTokens);
      if (bounds.fromAt >= 0) outerRelations.push(...parseRelations(outerAnalyzer, bounds.fromAt + 1, outerTokens.length).relations.map((relation) => ({ ...relation, outer: true })));
    }
    if (frames.length > 0) {
      const outerTokens = tokens.slice(queryStart, frames[0].start - 1);
      const outerAnalyzer: Analyzer = { ...analyzer, tokens: outerTokens, match: matchParens(outerTokens) };
      const bounds = blockBoundaries(analyzer, outerTokens);
      if (bounds.fromAt >= 0 && frames.length === 1) outerRelations.push(...parseRelations(outerAnalyzer, bounds.fromAt + 1, outerTokens.length).relations.map((relation) => ({ ...relation, outer: true })));
    }
    blockStart = frames[frames.length - 1].start;
    inBlock = tokens.slice(blockStart);
    baseIndex = blockStart;
  }
  void baseIndex; void functionCallParen; void head;
  return finish(analyzer, inBlock, outerRelations, typing, typingStart, qualifier, open.length > 0 && frames.length === 0 ? tokens.slice(open[open.length - 1] + 1) : null, tokens);
}

const SET_OPERATORS: ReadonlySet<string> = new Set(['UNION', 'INTERSECT', 'MINUS']);

function innermostSelect(analyzer: Analyzer, raw: readonly Tok[]): readonly Tok[] {
  const probe: Analyzer = { ...analyzer, tokens: raw, match: matchParens(raw) };
  let from = 0;
  let selectAt = -1;
  let index = 0;
  while (index < raw.length) {
    if (raw[index].type === TokenType.LPAREN) { index = skipGroup(probe, index); continue; }
    if (SET_OPERATORS.has(raw[index].upper)) from = index + 1;
    if (raw[index].upper === 'SELECT' && raw[0].upper === 'INSERT') selectAt = index;
    index++;
  }
  if (selectAt >= 0 && selectAt >= from) from = selectAt;
  return from === 0 ? raw : raw.slice(from);
}

export function slotAfter(tokens: readonly Tok[], clause: string): Slot {
  const last = tokens[tokens.length - 1];
  if (last === undefined) return clause === 'SELECT' ? 'select-start' : ['WHERE', 'ON', 'HAVING'].includes(clause) ? 'condition-start' : 'operand';
  const before = tokens[tokens.length - 2];
  const isOperandEnd = (token: Tok | undefined): boolean => token !== undefined && (
    token.type === TokenType.RPAREN || token.type === TokenType.NUMBER_LITERAL || token.type === TokenType.STRING_LITERAL
    || token.type === TokenType.BIND_VARIABLE || token.type === TokenType.STAR
    || (WORD_TYPES.has(token.type) && !OPERAND_KEYWORDS.has(token.upper) && !NEEDS_PAREN.has(token.upper) && !['NOT', 'IS', 'AS', 'FROM', 'JOIN'].includes(token.upper)));
  if (last.type === TokenType.COMMA) return clause === 'SELECT' ? 'select-start' : 'operand';
  if (last.type === TokenType.LPAREN) return 'condition-start';
  if (last.type === TokenType.STAR) return before === undefined || (before.type === TokenType.DOT || before.upper === 'SELECT' || before.type === TokenType.COMMA || OPERAND_KEYWORDS.has(before.upper)) ? 'after-star' : 'operand';
  if ([TokenType.COMPARISON_OP, TokenType.ARITHMETIC_OP, TokenType.CONCAT_OP, TokenType.ASSIGN_OP, TokenType.ASSOC_OP, TokenType.RANGE_OP].some((type) => type === last.type)) return 'operand';
  if (WORD_TYPES.has(last.type)) {
    if (last.upper === 'SELECT') return 'select-start';
    if (clause === 'SELECT' && ['DISTINCT', 'UNIQUE', 'ALL'].includes(last.upper)) return 'select-quantified';
    if (['WHERE', 'AND', 'OR', 'ON', 'HAVING', 'WHEN'].includes(last.upper)) return 'condition-start';
    if (last.upper === 'IS') return 'after-is';
    if (last.upper === 'NOT') return isOperandEnd(before) ? 'after-not' : 'operand';
    if (NEEDS_PAREN.has(last.upper)) return 'needs-paren';
    if (last.upper === 'AS') return 'operand';
    if (OPERAND_KEYWORDS.has(last.upper)) return 'operand';
    if (clause === 'SELECT' && (before?.upper === 'AS' || (isOperandEnd(before) && last.type !== TokenType.KEYWORD && before !== undefined && before.type !== TokenType.COMMA && before.type !== TokenType.DOT))) return 'after-alias';
    return 'operator';
  }
  return 'operator';
}

function itemCount(tokens: readonly Tok[]): number {
  let depth = 0;
  let commas = 0;
  for (const token of tokens) {
    if (token.type === TokenType.LPAREN) depth++;
    else if (token.type === TokenType.RPAREN) depth--;
    else if (token.type === TokenType.COMMA && depth === 0) commas++;
  }
  return commas;
}

function comparedColumn(tokens: readonly Tok[]): { readonly qualifier: string | null; readonly name: string } | null {
  const last = tokens[tokens.length - 1];
  if (last === undefined || last.type !== TokenType.COMPARISON_OP) return null;
  const word = tokens[tokens.length - 2];
  if (word === undefined || !WORD_TYPES.has(word.type)) return null;
  const dot = tokens[tokens.length - 3];
  const owner = tokens[tokens.length - 4];
  const qualifier = dot !== undefined && dot.type === TokenType.DOT && owner !== undefined && WORD_TYPES.has(owner.type) ? unquote(owner.text) : null;
  return { qualifier, name: unquote(word.text) };
}

function currentItemWords(tokens: readonly Tok[]): string[] {
  let words: string[] = [];
  let depth = 0;
  for (const token of tokens) {
    if (token.type === TokenType.LPAREN) depth++;
    else if (token.type === TokenType.RPAREN) depth--;
    else if (token.type === TokenType.COMMA && depth === 0) words = [];
    else if (depth === 0 && WORD_TYPES.has(token.type)) words.push(token.upper);
  }
  return words;
}

function caseStateOf(tokens: readonly Tok[]): CaseState {
  const stack: Array<Exclude<CaseState, null>> = [];
  for (const token of tokens) {
    if (token.upper === 'CASE') stack.push('CASE');
    else if (token.upper === 'END' && stack.length > 0) stack.pop();
    else if (stack.length > 0 && (token.upper === 'WHEN' || token.upper === 'THEN' || token.upper === 'ELSE')) stack[stack.length - 1] = token.upper;
  }
  return stack.length > 0 ? stack[stack.length - 1] : null;
}

function finish(
  analyzer: Analyzer, rawBlock: readonly Tok[], outer: RelationRef[], typing: string, typingStart: number, qualifier: string[],
  parenTail: readonly Tok[] | null, whole: readonly Tok[],
): SqlCursorContext {
  const block = innermostSelect(analyzer, rawBlock);
  const sub: Analyzer = { ...analyzer, tokens: block, match: matchParens(block) };
  const kind = block.find((token) => ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'MERGE'].includes(token.upper))?.upper ?? (block[0]?.upper ?? '');
  const base: Pick<SqlCursorContext, 'typing' | 'typingStart' | 'qualifier' | 'statementKind'> = { typing, typingStart, qualifier, statementKind: kind };
  const clauseWords: string[] = [];
  let clause = '';
  let clauseAt = -1;
  let index = 0;
  while (index < block.length) {
    const token = block[index];
    if (token.type === TokenType.LPAREN) { index = skipGroup(sub, index); continue; }
    if (['SELECT', 'FROM', 'WHERE', 'HAVING', 'SET', 'VALUES', 'INTO', 'UPDATE', 'USING', 'ON', 'RETURNING'].includes(token.upper)
      || (token.upper === 'BY' && ['GROUP', 'ORDER'].includes(block[index - 1]?.upper ?? ''))
      || (token.upper === 'JOIN')) {
      clause = token.upper === 'BY' ? block[index - 1].upper : token.upper;
      clauseAt = index;
      clauseWords.push(clause);
    }
    index++;
  }
  const fromIndex = block.findIndex((token, position) => token.upper === 'FROM' && !isNested(sub, position));
  const relations: RelationRef[] = [];
  let join: { left: RelationRef; right: RelationRef } | null = null;
  let relationState = 'expression' as Expectation;
  const gatherFrom = (start: number): void => {
    let stop = block.length;
    let position = start;
    while (position < block.length) {
      if (block[position].type === TokenType.LPAREN) { position = skipGroup(sub, position); continue; }
      if (CLAUSE_STOPPERS.has(block[position].upper) && position > start) { stop = position; break; }
      position++;
    }
    const parsed = parseRelations(sub, start, stop);
    relations.push(...parsed.relations);
    join = parsed.join;
    relationState = parsed.state;
  };
  if (kind === 'SELECT' && fromIndex >= 0) gatherFrom(fromIndex + 1);
  if (kind === 'UPDATE') { const at = block.findIndex((token) => token.upper === 'UPDATE'); if (at >= 0) gatherFrom(at + 1); }
  if (kind === 'DELETE') { const at = block.findIndex((token) => token.upper === 'FROM'); if (at >= 0) gatherFrom(at + 1); }
  let target: RelationRef | null = null;
  let givenColumns: string[] = [];
  if (kind === 'INSERT') {
    const into = block.findIndex((token) => token.upper === 'INTO');
    if (into >= 0 && block[into + 1] !== undefined && WORD_TYPES.has(block[into + 1].type)) {
      const path: string[] = [unquote(block[into + 1].text)];
      let next = into + 2;
      while (block[next]?.type === TokenType.DOT && block[next + 1] !== undefined) { path.push(unquote(block[next + 1].text)); next += 2; }
      target = { alias: null, label: unquote(block[into + 1].text), schema: path.length > 1 ? path[0] : null, name: path[path.length - 1], virtualColumns: null, outer: false };
      if (block[next]?.type === TokenType.LPAREN) {
        const closing = sub.match[next] < 0 ? block.length : sub.match[next];
        givenColumns = itemsOf(sub, next + 1, closing).filter((item) => item.length > 0).map((item) => unquote(item[0].text));
      }
    }
  }
  if (kind === 'UPDATE' && relations.length > 0) target = relations[0];
  if (kind === 'MERGE') {
    const into = block.findIndex((token) => token.upper === 'INTO');
    const using = block.findIndex((token, position) => position > into && token.upper === 'USING' && !isNested(sub, position));
    const stop = using >= 0 ? using : block.length;
    if (into >= 0) { const parsed = parseRelations(sub, into + 1, stop); if (parsed.relations.length > 0) { target = parsed.relations[0]; relations.push(...parsed.relations); } }
    if (using >= 0) {
      const on = block.findIndex((token, position) => position > using && token.upper === 'ON' && !isNested(sub, position));
      relations.push(...parseRelations(sub, using + 1, on >= 0 ? on : block.length).relations);
    }
  }
  const selectAliases: string[] = [];
  const selectItemNames: string[] = [];
  if (kind === 'SELECT') {
    const selectAt = block.findIndex((token) => token.upper === 'SELECT');
    const stop = fromIndex >= 0 ? fromIndex : block.length;
    for (const item of itemsOf(sub, selectAt + 1, stop)) {
      const last = item[item.length - 1];
      if (item.length >= 3 && item[item.length - 2].upper === 'AS' && last !== undefined && WORD_TYPES.has(last.type)) selectAliases.push(unquote(last.text));
      if (item.length > 0) selectItemNames.push(item.length === 1 && item[0].type === TokenType.STAR ? '*' : item.map((token) => token.text).join(' '));
    }
  }
  const lastToken = block[block.length - 1];
  const slotTokens = parenTail ?? (clauseAt >= 0 ? block.slice(clauseAt + 1) : block);
  const slot = parenTail !== null && parenTail.length === 0 ? 'condition-start' : slotAfter(slotTokens, parenTail !== null ? '' : clause);
  const caseState = caseStateOf(slotTokens);
  const context = (expectation: Expectation): SqlCursorContext => ({
    ...base, expectation, slot, caseState, lastWord: slotTokens[slotTokens.length - 1]?.upper ?? '', insideParen: parenTail !== null, relations, selectAliases, target, givenColumns, join, clauseWords, itemWords: parenTail === null ? [] : currentItemWords(parenTail), itemIndex: parenTail === null ? 0 : itemCount(parenTail), selectItems: selectItemNames, comparedWith: comparedColumn(slotTokens),
  });
  relations.push(...outer);
  if (lastToken !== undefined && (lastToken.upper === 'ORDER' || lastToken.upper === 'GROUP')) return context('by');
  if (parenTail !== null && kind === 'INSERT') return context(clause === 'VALUES' ? 'values' : 'insert-columns');
  if (kind === 'INSERT') {
    if (clause === 'INTO') {
      const afterTarget = block.findIndex((token) => token.upper === 'INTO') + 2;
      const parenOpen = block.findIndex((token, position) => position >= afterTarget - 1 && token.type === TokenType.LPAREN);
      if (parenOpen >= 0 && sub.match[parenOpen] < 0) return context('insert-columns');
      return lastToken?.upper === 'INTO' ? context('relation') : context('after-relation');
    }
    if (clause === 'VALUES') return context('values');
    return context('expression');
  }
  if (kind === 'MERGE' && clause === 'INTO') return context(lastToken?.upper === 'INTO' ? 'relation' : 'after-relation');
  if (kind === 'UPDATE') {
    if (clause === 'UPDATE') return context(lastToken?.upper === 'UPDATE' ? 'relation' : 'after-relation');
    if (clause === 'SET') {
      const assignedTo = lastToken !== undefined && (lastToken.upper === 'SET' || lastToken.type === TokenType.COMMA);
      return context(assignedTo ? 'assign-target' : 'expression');
    }
    return context('expression');
  }
  if (clause === 'ON' || relationState === 'condition') return clause === 'ON' || fromIndex >= 0 ? context('condition') : context('expression');
  if (clause === 'FROM' || clause === 'JOIN' || clause === 'USING') {
    const joinPending = lastToken !== undefined && (lastToken.upper === 'FROM' || lastToken.upper === 'JOIN' || lastToken.type === TokenType.COMMA);
    if (joinPending) return context('relation');
    return context(relationState === 'relation' ? 'relation' : 'after-relation');
  }
  if (clause === 'SELECT') return context('select-list');
  if (clause === 'GROUP') return context('group-by');
  if (clause === 'ORDER') return context('order-by');
  if (clauseAt < 0) return context(kind === '' ? 'statement-start' : 'none');
  return context('expression');
}

function isNested(analyzer: Analyzer, position: number): boolean {
  let depth = 0;
  for (let index = 0; index < position; index++) {
    if (analyzer.tokens[index].type === TokenType.LPAREN && analyzer.match[index] > position) depth++;
  }
  return depth > 0;
}

const RELATION_FREE_CLAUSES: ReadonlySet<string> = new Set(['FROM', 'JOIN', 'ON', 'USING', 'INTO', 'UPDATE']);

function blockTail(suffix: string): string {
  let depth = 0;
  for (const token of scan(suffix)) {
    if (token.type === TokenType.LPAREN) depth++;
    else if (token.type === TokenType.RPAREN) { if (depth === 0) return suffix.slice(0, token.start); depth--; }
    else if (token.type === TokenType.SEMICOLON && depth === 0) return suffix.slice(0, token.start);
  }
  return suffix;
}

const relationKey = (relation: RelationRef): string => `${relation.schema ?? ''}.${relation.name}.${relation.alias ?? ''}`;

export function analyseCursor(text: string, options: ScopeOptions, cursor: number = text.length): SqlCursorContext | null {
  const prefix = text.slice(0, cursor);
  const context = analysePrefix(prefix, options);
  if (context === null || cursor >= text.length) return context;
  const tail = blockTail(text.slice(cursor));
  if (tail.trim() === '') return context;
  const bridged = analysePrefix(`${prefix.replace(/[\w$#."]*$/, '')}1${tail} `, options);
  if (bridged === null) return context;
  const clause = context.clauseWords[context.clauseWords.length - 1] ?? '';
  const known = new Set(context.relations.map(relationKey));
  const later = RELATION_FREE_CLAUSES.has(clause) ? [] : bridged.relations.filter((relation) => !known.has(relationKey(relation)));
  const given = context.statementKind === 'INSERT' ? [...new Set([...context.givenColumns, ...bridged.givenColumns])] : context.givenColumns;
  return { ...context, relations: [...context.relations, ...later], givenColumns: given };
}
