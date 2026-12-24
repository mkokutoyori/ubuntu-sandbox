import { ORACLE_ERRORS } from '../OracleConfig';
import { storedErrorText } from './ExpectedSymbols';
import { parsePlsql } from './PlsqlParser';
import { PlsqlLexParseError } from './PlsqlLexer';
import type { StoredUnitLike } from './PlsqlValue';
import type { Block, Declaration, Expr, Stmt } from './PlsqlAst';
import { PSEUDO_COLUMNS, relationReferences } from './SqlRelationReferences';

export interface PlsqlCompilationError {
  line: number;
  position: number;
  text: string;
  statement?: { line: number; position: number };
}

export interface UnitCompilationResult {
  ok: boolean;
  errors: PlsqlCompilationError[];
}

export function buildSubprogramSource(unit: StoredUnitLike): string {
  const params = unit.parameters
    .map(p => `${p.name} ${p.mode} ${p.dataType}${p.defaultValue ? ' DEFAULT ' + p.defaultValue : ''}`)
    .join(', ');
  // Package members are stored as "PKG.MEMBER"; the generated header must
  // use the bare member name (a dotted name is not a valid subprogram
  // identifier and would fail the parse, silently nulling the unit).
  const unitName = unit.name.split('.').pop()!;
  const header = unit.type === 'FUNCTION'
    ? `FUNCTION ${unitName}${params ? '(' + params + ')' : ''} RETURN ${unit.returnType} IS `
    : `PROCEDURE ${unitName}${params ? '(' + params + ')' : ''} IS `;
  const body = unit.body.trim().replace(/;+\s*$/, '');
  if (/^DECLARE\b/i.test(body)) {
    return header + body.replace(/^DECLARE/i, '') + ';';
  }
  if (/\bBEGIN\b/i.test(body)) {
    return header + body + ';';
  }
  return header + 'BEGIN ' + body + '; END;';
}

export function absoluteLineOf(unit: StoredUnitLike, relativeLine: number): number {
  const body = unit.body.trim().replace(/;+\s*$/, '');
  const flat = (unit.sourceLines ?? []).join('\n');
  const at = flat.indexOf(body);
  if (at < 0) return relativeLine;
  return flat.slice(0, at).split('\n').length + relativeLine - 1;
}

function staticSqlOf(statement: Stmt, out: string[]): void {
  if (statement.kind === 'selectInto') out.push(statement.sql.replace(/\s+FROM\s+/i, ' \u0000FROM '));
  else if (statement.kind === 'sql') out.push(statement.sql);
  else if (statement.kind === 'forCursor' && statement.query !== null) out.push(statement.query);
  else if (statement.kind === 'openFor') out.push(statement.query);
  for (const child of childStatements(statement)) staticSqlOf(child, out);
}

function staticSqlOfBlock(block: Block, out: string[]): void {
  for (const declaration of block.declarations) {
    if (declaration.kind === 'cursor') out.push(declaration.query);
    if (declaration.kind === 'subprogram' && declaration.block) staticSqlOfBlock(declaration.block, out);
  }
  for (const statement of block.body) staticSqlOf(statement, out);
  for (const handler of block.handlers) for (const statement of handler.body) staticSqlOf(statement, out);
}

function flatSource(sourceLines: readonly string[]): { text: string; lineStarts: number[] } {
  const lines = sourceLines.map((line, i) => (i === 0 ? line.replace(/^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:NON)?EDITIONABLE\s+)?/i, '') : line));
  const lineStarts: number[] = [];
  let offset = 0;
  for (const line of lines) { lineStarts.push(offset); offset += line.length + 1; }
  return { text: lines.join('\n'), lineStarts };
}

function positionOf(offset: number, lineStarts: readonly number[]): { line: number; position: number } {
  let line = lineStarts.length - 1;
  while (line > 0 && lineStarts[line] > offset) line--;
  return { line: line + 1, position: offset - lineStarts[line] + 1 };
}

const WHERE_WORDS = new Set(['AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'LIKE', 'BETWEEN', 'EXISTS', 'ANY', 'ALL', 'TRUE', 'FALSE', 'DATE', 'TIMESTAMP', 'INTERVAL', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'ESCAPE', 'FOR', 'UPDATE', 'NOWAIT', 'SKIP', 'LOCKED', 'DAY', 'MONTH', 'YEAR', 'HOUR', 'MINUTE', 'SECOND', 'TO', 'DUAL']);
const COMPLEX_WHERE = /\b(?:SELECT|ORDER|GROUP|HAVING|CONNECT|START|UNION|MINUS|INTERSECT|FETCH|OFFSET)\b/i;

function unknownWhereName(sql: string, known: ReadonlySet<string>, declared: ReadonlySet<string>): { name: string; offset: number } | null {
  const where = /\bWHERE\b/i.exec(sql);
  if (where === null) return null;
  const start = where.index + where[0].length;
  const masked = sql.slice(start).replace(/'(?:[^']|'')*'/g, quoted => ' '.repeat(quoted.length)).replace(/"[^"]*"/g, quoted => ' '.repeat(quoted.length));
  if (COMPLEX_WHERE.test(masked)) return null;
  for (const token of masked.matchAll(/(?<![\w$#.:"@])([A-Za-z_][\w$#\uE000-\uEFFF]*)(?![\w$#\uE000-\uEFFF]*\s*[.(@])/g)) {
    const upper = token[1].toUpperCase();
    if (WHERE_WORDS.has(upper) || PSEUDO_COLUMNS.has(upper) || PLSQL_PSEUDO_NAMES.has(upper) || known.has(upper) || declared.has(upper)) continue;
    return { name: token[1], offset: start + token.index };
  }
  return null;
}

function unknownColumn(sql: string, table: string[], declared: ReadonlySet<string>): { name: string; offset: number } | null {
  const known = new Set(table);
  const update = /^\s*UPDATE\s+(?:[\w$#\uE000-\uEFFF]+\s*\.\s*)?[\w$#\uE000-\uEFFF]+(?:\s+[\w$#\uE000-\uEFFF]+)?\s+SET\s+([\s\S]*?)(?:\bWHERE\b|$)/i.exec(sql);
  if (update !== null) {
    for (const assignment of update[1].matchAll(/(?:^|,)\s*([\w$#\uE000-\uEFFF]+)\s*=/g)) {
      if (!known.has(assignment[1].toUpperCase())) return { name: assignment[1], offset: update.index + update[0].indexOf(update[1]) + assignment.index + assignment[0].indexOf(assignment[1]) };
    }
    return unknownWhereName(sql, known, declared);
  }
  const select = /^\s*SELECT\s+([\w$#\s,]+?)\s+(?:INTO\s+[\w$#\s,.]+?\s+)?FROM\s+(?:[\w$#\uE000-\uEFFF]+\s*\.\s*)?[\w$#\uE000-\uEFFF]+(?:\s+[\w$#\uE000-\uEFFF]+)?\s*(?:WHERE\b[\s\S]*)?$/i.exec(sql);
  if (select !== null && !/\b(?:JOIN|UNION|GROUP|ORDER|CONNECT)\b/i.test(sql)) {
    for (const item of select[1].matchAll(/[\w$#\uE000-\uEFFF]+/g)) {
      const upper = item[0].toUpperCase();
      if (upper === 'DISTINCT' || upper === 'ALL' || upper === 'AS' || PSEUDO_COLUMNS.has(upper) || /^\d/.test(upper) || known.has(upper)) continue;
      if (select[1].slice(0, item.index).trimEnd().match(/\w$/) !== null && !select[1].slice(0, item.index).trimEnd().endsWith(',')) continue;
      return { name: item[0], offset: select.index + select[0].indexOf(select[1]) + item.index };
    }
    return unknownWhereName(sql, known, declared);
  }
  return null;
}

export function staticSqlErrors(program: Block, sourceLines: readonly string[], relationExists: RelationCheck): PlsqlCompilationError[] {
  const statements: string[] = [];
  staticSqlOfBlock(program, statements);
  const { text, lineStarts } = flatSource(sourceLines);
  const errors: PlsqlCompilationError[] = [];
  const declared = new Set<string>();
  declaredNames(program, declared);
  let cursor = 0;
  for (let sql of statements) {
    const needle = new RegExp(sql.trim().replace(/;+$/, '').split(/\s+/).map(word => (word === '\u0000FROM' ? '(?:INTO\\s+[\\w.,\\s]+?\\s+)?FROM' : word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('\\s+'), 'i');
    const found = needle.exec(text.slice(cursor));
    if (found === null) continue;
    const statementStart = cursor + found.index;
    cursor = statementStart + found[0].length;
    sql = sql.replace(/\u0000FROM/, 'FROM');
    const cursorAttribute = /\bSQL\s*(%)\s*(?:ROWCOUNT|FOUND|NOTFOUND|ISOPEN|BULK_ROWCOUNT)\b/i.exec(found[0]);
    if (cursorAttribute !== null) {
      const statement = positionOf(statementStart, lineStarts);
      errors.push(
        { ...positionOf(statementStart + cursorAttribute.index + cursorAttribute[0].indexOf('%'), lineStarts), text: 'PL/SQL: ORA-00911: invalid character', statement },
        { ...statement, text: 'PL/SQL: SQL Statement ignored', statement },
      );
      continue;
    }
    const references = relationReferences(found[0]);
    const missing = references.find(reference => !relationExists.exists(reference.qualifier, reference.name));
    if (missing !== undefined) {
      const statement = positionOf(statementStart, lineStarts);
      errors.push(
        { ...positionOf(statementStart + missing.nameIndex, lineStarts), text: 'PL/SQL: ORA-00942: table or view does not exist', statement },
        { ...statement, text: 'PL/SQL: SQL Statement ignored', statement },
      );
      continue;
    }
    const first = references[0];
    const columns = first === undefined ? (/\bFROM\s+DUAL\b/i.test(found[0]) ? ['DUMMY'] : null) : relationExists.columns(first.qualifier, first.name);
    if (columns === null || /^\s*(?:INSERT|MERGE|DELETE)\b/i.test(sql)) continue;
    const unknown = unknownColumn(found[0], columns, declared);
    if (unknown !== null) {
      const statement = positionOf(statementStart, lineStarts);
      errors.push(
        { ...positionOf(statementStart + unknown.offset, lineStarts), text: `PL/SQL: ORA-00904: "${unknown.name.toUpperCase()}": invalid identifier`, statement },
        { ...statement, text: 'PL/SQL: SQL Statement ignored', statement },
      );
    }
  }
  return errors;
}

const STANDALONE_CALLS = new Set(['RAISE_APPLICATION_ERROR', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'NULL']);

function declaredNames(block: Block, into: Set<string>): void {
  for (const declaration of block.declarations) declareNames(declaration, into);
  for (const statement of block.body) statementDeclarations(statement, into);
  for (const handler of block.handlers) for (const statement of handler.body) statementDeclarations(statement, into);
}

function declareNames(declaration: Declaration, into: Set<string>): void {
  if ('name' in declaration && typeof declaration.name === 'string') into.add(declaration.name.toUpperCase());
  if (declaration.kind === 'cursor') for (const param of declaration.params) into.add(param.name.toUpperCase());
  if (declaration.kind === 'subprogram') {
    for (const param of declaration.params) into.add(param.name.toUpperCase());
    if (declaration.block) declaredNames(declaration.block, into);
  }
}

function statementDeclarations(statement: Stmt, into: Set<string>): void {
  if (statement.kind === 'forNum' || statement.kind === 'forCursor') into.add(statement.varName.toUpperCase());
  for (const child of childStatements(statement)) statementDeclarations(child, into);
}

function childStatements(statement: Stmt): Stmt[] {
  switch (statement.kind) {
    case 'if': return [...statement.branches.flatMap(b => b.body), ...(statement.elseBody ?? [])];
    case 'case': return [...statement.whens.flatMap(w => w.body), ...(statement.elseBody ?? [])];
    case 'loop': case 'while': case 'forNum': case 'forCursor': return statement.body;
    default: return [];
  }
}

const PLSQL_PSEUDO_NAMES = new Set(['SYSDATE', 'SYSTIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP', 'USER', 'UID', 'SQLCODE', 'SQLERRM', 'ROWNUM', 'LEVEL', 'TRUE', 'FALSE', 'NULL', 'DBTIMEZONE', 'SESSIONTIMEZONE']);

function expressionNames(expression: Expr | null, out: string[]): void {
  if (expression === null) return;
  switch (expression.kind) {
    case 'ident': out.push(expression.name.toUpperCase()); break;
    case 'unary': expressionNames(expression.operand, out); break;
    case 'binary': expressionNames(expression.left, out); expressionNames(expression.right, out); break;
    case 'isnull': expressionNames(expression.operand, out); break;
    case 'between': expressionNames(expression.operand, out); expressionNames(expression.low, out); expressionNames(expression.high, out); break;
    case 'in': expressionNames(expression.operand, out); for (const item of expression.list) expressionNames(item, out); break;
    case 'like': expressionNames(expression.operand, out); expressionNames(expression.pattern, out); if (expression.escape !== undefined) expressionNames(expression.escape, out); break;
    default: break;
  }
}

function undeclaredInExpressions(statement: Stmt, declared: ReadonlySet<string>, known: ReadonlySet<string>, out: string[]): void {
  const names: string[] = [];
  if (statement.kind === 'assign') expressionNames(statement.value, names);
  else if (statement.kind === 'return') expressionNames(statement.value, names);
  else if (statement.kind === 'if') for (const branch of statement.branches) expressionNames(branch.cond, names);
  else if (statement.kind === 'while') expressionNames(statement.cond, names);
  for (const name of names) if (!declared.has(name) && !known.has(name) && !PLSQL_PSEUDO_NAMES.has(name)) out.push(name);
  for (const child of childStatements(statement)) undeclaredInExpressions(child, declared, known, out);
}

function undeclaredReferences(statement: Stmt, declared: ReadonlySet<string>, known: ReadonlySet<string>, out: string[]): void {
  if (statement.kind === 'call' && !statement.name.includes('.')) {
    const name = statement.name.toUpperCase();
    if (!declared.has(name) && !known.has(name) && !STANDALONE_CALLS.has(name)) out.push(name);
  } else if (statement.kind === 'assign' && statement.target.kind === 'ident') {
    const name = statement.target.name.toUpperCase();
    if (!declared.has(name)) out.push(name);
  }
  for (const child of childStatements(statement)) undeclaredReferences(child, declared, known, out);
}

export function semanticErrors(unit: Pick<StoredUnitLike, 'name' | 'parameters'>, program: Block, sourceLines: readonly string[], known: ReadonlySet<string>): PlsqlCompilationError[] {
  const declared = new Set<string>(unit.parameters.map(p => p.name.toUpperCase()));
  declared.add(unit.name.split('.').pop()!.toUpperCase());
  declaredNames(program, declared);
  const found: string[] = [];
  const walk = (block: Block): void => {
    for (const statement of block.body) undeclaredReferences(statement, declared, known, found);
    for (const handler of block.handlers) for (const statement of handler.body) undeclaredReferences(statement, declared, known, found);
    for (const declaration of block.declarations) if (declaration.kind === 'subprogram' && declaration.block) walk(declaration.block);
  };
  walk(program);
  const inExpressions: string[] = [];
  if (!unit.name.includes('.')) {
    const walkExpressions = (block: Block): void => {
      for (const statement of block.body) undeclaredInExpressions(statement, declared, known, inExpressions);
      for (const handler of block.handlers) for (const statement of handler.body) undeclaredInExpressions(statement, declared, known, inExpressions);
      for (const declaration of block.declarations) if (declaration.kind === 'subprogram' && declaration.block) walkExpressions(declaration.block);
    };
    walkExpressions(program);
  }
  const errors: PlsqlCompilationError[] = [];
  const { text: flat, lineStarts: flatStarts } = flatSource(sourceLines);
  for (const name of [...new Set(inExpressions)].filter(candidate => !found.includes(candidate))) {
    const occurrence = new RegExp(`(?:^|[^\\w.])(${name})\\b`, 'i').exec(flat.replace(/'(?:[^']|'')*'/g, match => ' '.repeat(match.length)));
    if (occurrence === null) continue;
    const identifierAt = occurrence.index + occurrence[0].length - name.length;
    const boundaries = [...flat.slice(0, identifierAt).matchAll(/(?:;|\b(?:BEGIN|THEN|ELSE|LOOP|AS|IS)\b)\s*/gi)];
    const last = boundaries[boundaries.length - 1];
    const statementAt = last === undefined ? identifierAt : last.index! + last[0].length;
    const statement = positionOf(statementAt, flatStarts);
    errors.push(
      { ...positionOf(identifierAt, flatStarts), text: `PLS-00201: identifier '${name}' must be declared`, statement },
      { ...statement, text: 'PL/SQL: Statement ignored', statement },
    );
  }
  for (const name of [...new Set(found)]) {
    const pattern = new RegExp(`(?:^|[^\\w.])${name}\\b`, 'i');
    let line = 2;
    let position = 1;
    for (let i = 0; i < sourceLines.length; i++) {
      const text = i === 0 ? sourceLines[i].replace(/^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:NON)?EDITIONABLE\s+)?/i, '') : sourceLines[i];
      const match = pattern.exec(text);
      if (match) { line = i + 1; position = match.index + (match[0].length - name.length) + 1; break; }
    }
    errors.push({ line, position, text: `PLS-00201: identifier '${name}' must be declared` }, { line, position, text: 'PL/SQL: Statement ignored' });
  }
  return errors;
}

export interface RelationCheck {
  exists(qualifier: string | null, name: string): boolean;
  columns(qualifier: string | null, name: string): string[] | null;
}

const ANY_RELATION: RelationCheck = { exists: () => true, columns: () => null };

function sourcePositionOf(unit: StoredUnitLike, sourceLines: readonly string[], offset: number): { line: number; position: number } | null {
  const body = unit.body.trim().replace(/;+\s*$/, '');
  const { text, lineStarts } = flatSource(sourceLines);
  const bodyAt = text.indexOf(body);
  if (bodyAt < 0) return null;
  const synthetic = buildSubprogramSource(unit);
  const headerLength = synthetic.indexOf(body.replace(/^DECLARE/i, ''));
  if (headerLength < 0) return null;
  const relative = offset - 'DECLARE '.length - headerLength + (/^DECLARE\b/i.test(body) ? 'DECLARE'.length : 0);
  if (relative < 0) return null;
  return positionOf(bodyAt + relative, lineStarts);
}

function invalidCallErrors(unit: StoredUnitLike, sourceLines: readonly string[], invalidUnits: ReadonlyMap<string, string>): PlsqlCompilationError[] {
  const errors: PlsqlCompilationError[] = [];
  const { text: flat, lineStarts: flatStarts } = flatSource(sourceLines);
  const code = flat.replace(/'(?:[^']|'')*'/g, quoted => ' '.repeat(quoted.length));
  const header = /\b(?:AS|IS)\b/i.exec(code);
  const bodyStart = header === null ? 0 : header.index + header[0].length;
  for (const [name, qualified] of invalidUnits) {
    if (name === unit.name.toUpperCase()) continue;
    const occurrence = new RegExp(`(?:^|[^\\w.])(${name.replace(/[$#]/g, '\\$&')})(?![\\w$#\\uE000-\\uEFFF])`, 'i').exec(code.slice(bodyStart));
    if (occurrence === null) continue;
    const identifierAt = bodyStart + occurrence.index + occurrence[0].length - name.length;
    const boundaries = [...code.slice(0, identifierAt).matchAll(/(?:;|\b(?:BEGIN|THEN|ELSE|LOOP)\b)\s*/gi)];
    const last = boundaries[boundaries.length - 1];
    const statement = positionOf(last === undefined ? identifierAt : last.index! + last[0].length, flatStarts);
    const at = positionOf(identifierAt, flatStarts);
    errors.push(
      { ...statement, text: 'PL/SQL: Statement ignored', statement },
      { ...at, text: `PLS-00905: object ${qualified} is invalid`, statement },
    );
  }
  return errors;
}

function defaultedOutputErrors(unit: StoredUnitLike, sourceLines: readonly string[]): PlsqlCompilationError[] {
  const defaulted = new Set(unit.parameters.filter((parameter) => parameter.mode !== 'IN' && parameter.defaultValue !== undefined).map((parameter) => parameter.name.toUpperCase()));
  const errors: PlsqlCompilationError[] = [];
  if (defaulted.size === 0) return errors;
  const { text, lineStarts } = flatSource(sourceLines);
  for (const word of text.matchAll(/(?<=[(,]\s*)[\w$#\uE000-\uEFFF]+(?=\s)/g)) {
    if (defaulted.delete(word[0].toUpperCase())) errors.push({ ...positionOf(word.index, lineStarts), text: ORACLE_ERRORS.PLS_00230 });
  }
  return errors;
}

export function compileStoredUnit(unit: StoredUnitLike, sourceLines: readonly string[] = [], knownProcedures: ReadonlySet<string> = new Set(), relationExists: RelationCheck = ANY_RELATION, invalidUnits: ReadonlyMap<string, string> = new Map()): UnitCompilationResult {
  if (unit.type !== 'PROCEDURE' && unit.type !== 'FUNCTION') {
    return { ok: true, errors: [] };
  }
  const parameterNames = unit.parameters.map(parameter => parameter.name.toUpperCase());
  if (new Set(parameterNames).size !== parameterNames.length) {
    return { ok: false, errors: [
      { line: 1, position: 1, text: 'PLS-00410: duplicate fields in RECORD,TABLE or argument list are not permitted' },
      { line: 0, position: 0, text: 'PL/SQL: Compilation unit analysis terminated' },
    ] };
  }
  const defaulted = defaultedOutputErrors(unit, sourceLines);
  if (defaulted.length > 0) return { ok: false, errors: defaulted };
  try {
    const program = parsePlsql(`DECLARE ${buildSubprogramSource(unit)} BEGIN NULL; END;`);
    const errors = [...semanticErrors(unit, program, sourceLines, knownProcedures), ...staticSqlErrors(program, sourceLines, relationExists), ...invalidCallErrors(unit, sourceLines, invalidUnits)]
      .sort((a, b) => (a.statement ?? a).line - (b.statement ?? b).line || (a.statement ?? a).position - (b.statement ?? b).position);
    return errors.length === 0 ? { ok: true, errors: [] } : { ok: false, errors };
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    if (e instanceof PlsqlLexParseError && e.offset >= 0) {
      const mapped = sourcePositionOf(unit, sourceLines, e.offset);
      if (mapped !== null) return { ok: false, errors: [{ ...mapped, text: storedErrorText(text) }] };
    }
    const line = e instanceof PlsqlLexParseError && e.line > 0 ? e.line : 1;
    return { ok: false, errors: [{ line, position: 1, text }] };
  }
}
