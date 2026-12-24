import { TokenType } from '@/database/engine/lexer/Token';
import { ORACLE_ERRORS, oracleError } from '@/database/oracle/OracleConfig';
import { closestWord } from './fuzzy';
import { analyseCursor, scan, type ScopeOptions, type Tok } from './scope';

export interface Diagnostic {
  readonly message: string;
  readonly start: number;
  readonly end: number;
  readonly suggestion: string | null;
}

export interface DiagnoseSources extends ScopeOptions {
  relationKnown(schema: string | null, name: string): boolean;
  relationNames(): readonly string[];
}

const WORD_TYPES: ReadonlySet<string> = new Set([TokenType.IDENTIFIER, TokenType.QUOTED_IDENTIFIER]);
const FROM_STOPPERS: ReadonlySet<string> = new Set(['WHERE', 'GROUP', 'ORDER', 'HAVING', 'ON', 'SET', 'UNION', 'MINUS', 'INTERSECT', 'CONNECT', 'START', 'FETCH', 'USING', 'VALUES', 'SELECT']);
const unquote = (word: string): string => (word.startsWith('"') ? word.slice(1, -1) : word.toUpperCase());

function lastStatementOf(tokens: readonly Tok[]): Tok[] {
  let from = 0;
  tokens.forEach((token, index) => { if (token.type === TokenType.SEMICOLON) from = index + 1; });
  return tokens.slice(from);
}

function unbalanced(tokens: readonly Tok[]): Tok | null {
  const open: Tok[] = [];
  for (const token of tokens) {
    if (token.type === TokenType.LPAREN) open.push(token);
    else if (token.type === TokenType.RPAREN) { if (open.length === 0) return token; open.pop(); }
  }
  return open.length > 0 ? open[open.length - 1] : null;
}

export function diagnoseStatement(text: string, sources: DiagnoseSources): Diagnostic[] {
  const problems: Diagnostic[] = [];
  const statementStart = text.lastIndexOf(';') + 1;
  const statement = text.slice(statementStart);
  if ((statement.match(/'/g)?.length ?? 0) % 2 === 1) {
    const at = statementStart + statement.lastIndexOf("'");
    problems.push({ message: ORACLE_ERRORS.ORA_01756, start: at, end: text.length, suggestion: null });
    return problems;
  }
  const tokens = lastStatementOf(scan(text));
  const bad = unbalanced(tokens);
  if (bad !== null) problems.push({ message: ORACLE_ERRORS.ORA_00907, start: bad.start, end: bad.end, suggestion: null });
  let inFrom = false;
  let expectRelation = false;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.upper === 'FROM' || token.upper === 'JOIN' || token.upper === 'UPDATE' || token.upper === 'INTO') { inFrom = true; expectRelation = true; continue; }
    if (FROM_STOPPERS.has(token.upper) && token.upper !== 'FROM') { inFrom = false; expectRelation = false; continue; }
    if (token.type === TokenType.COMMA && inFrom) { expectRelation = true; continue; }
    if (!expectRelation) continue;
    expectRelation = false;
    if (!WORD_TYPES.has(token.type)) continue;
    const dotted = tokens[index + 1]?.type === TokenType.DOT && tokens[index + 2] !== undefined && WORD_TYPES.has(tokens[index + 2].type);
    const nameToken = dotted ? tokens[index + 2] : token;
    const schema = dotted ? unquote(token.text) : null;
    const name = unquote(nameToken.text);
    if (!sources.relationKnown(schema, name)) {
      problems.push({ message: ORACLE_ERRORS.ORA_00942, start: nameToken.start, end: nameToken.end, suggestion: closestWord(name, sources.relationNames()) });
    }
    if (dotted) index += 2;
  }
  const context = analyseCursor(`${text.replace(/;\s*$/, '')} `, sources);
  if (context !== null) {
    for (let index = 0; index + 2 < tokens.length; index++) {
      const [owner, dot, field] = [tokens[index], tokens[index + 1], tokens[index + 2]];
      if (dot.type !== TokenType.DOT || !WORD_TYPES.has(owner.type) || !WORD_TYPES.has(field.type)) continue;
      if (index > 0 && tokens[index - 1].type === TokenType.DOT) continue;
      if (tokens[index + 3]?.type === TokenType.DOT) continue;
      const key = unquote(owner.text);
      const relation = context.relations.find((entry) => (entry.alias ?? entry.name) === key) ?? context.relations.find((entry) => entry.name === key);
      if (relation === undefined) continue;
      const columns = relation.virtualColumns ?? sources.columnsOf(relation.schema, relation.name);
      if (columns === null || columns.length === 0) continue;
      const column = unquote(field.text);
      if (!columns.includes(column)) {
        problems.push({ message: oracleError(ORACLE_ERRORS.ORA_00904, `${owner.text}.${field.text}`.toUpperCase()), start: field.start, end: field.end, suggestion: closestWord(column, columns) });
      }
    }
  }
  return problems.sort((a, b) => a.start - b.start);
}
