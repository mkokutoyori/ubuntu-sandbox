import { parsePlsql } from './PlsqlParser';
import { PlsqlLexParseError } from './PlsqlLexer';
import type { StoredUnitLike } from './PlsqlValue';
import type { Block, Declaration, Stmt } from './PlsqlAst';

export interface PlsqlCompilationError {
  line: number;
  position: number;
  text: string;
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

const RELATION_REFERENCE = /\b(?:FROM|JOIN|UPDATE)\s+(?:"?(\w+)"?\s*\.\s*)?"?(\w+)"?/gi;
const INSERT_TARGET = /\b(?:INSERT\s+INTO|MERGE\s+INTO)\s+(?:"?(\w+)"?\s*\.\s*)?"?(\w+)"?/gi;
const NON_RELATIONS = new Set(['DUAL', 'SELECT', 'TABLE', 'THE', 'ONLY', 'LATERAL', 'XMLTABLE', 'JSON_TABLE']);

function commonTableNames(sql: string): Set<string> {
  const names = new Set<string>();
  for (const match of sql.matchAll(/(?:\bWITH\s+|,\s*)(\w+)\s*(?:\([^)]*\)\s*)?AS\s*\(/gi)) names.add(match[1].toUpperCase());
  return names;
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

const PSEUDO_COLUMNS = new Set(['ROWNUM', 'ROWID', 'LEVEL', 'SYSDATE', 'SYSTIMESTAMP', 'USER', 'NULL', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP', 'SESSIONTIMEZONE', 'DBTIMEZONE', 'UID', 'DEFAULT']);

function unknownColumn(sql: string, table: string[]): { name: string; offset: number } | null {
  const known = new Set(table);
  const update = /^\s*UPDATE\s+(?:\w+\s*\.\s*)?\w+(?:\s+\w+)?\s+SET\s+([\s\S]*?)(?:\bWHERE\b|$)/i.exec(sql);
  if (update !== null) {
    for (const assignment of update[1].matchAll(/(?:^|,)\s*(\w+)\s*=/g)) {
      if (!known.has(assignment[1].toUpperCase())) return { name: assignment[1], offset: update.index + update[0].indexOf(update[1]) + assignment.index + assignment[0].indexOf(assignment[1]) };
    }
    return null;
  }
  const select = /^\s*SELECT\s+([\w\s,]+?)\s+(?:INTO\s+[\w\s,.]+?\s+)?FROM\s+(?:\w+\s*\.\s*)?\w+(?:\s+\w+)?\s*(?:WHERE\b[\s\S]*)?$/i.exec(sql);
  if (select !== null && !/\b(?:JOIN|UNION|GROUP|ORDER|CONNECT)\b/i.test(sql)) {
    for (const item of select[1].matchAll(/\w+/g)) {
      const upper = item[0].toUpperCase();
      if (upper === 'DISTINCT' || upper === 'ALL' || upper === 'AS' || PSEUDO_COLUMNS.has(upper) || /^\d/.test(upper) || known.has(upper)) continue;
      if (select[1].slice(0, item.index).trimEnd().match(/\w$/) !== null && !select[1].slice(0, item.index).trimEnd().endsWith(',')) continue;
      return { name: item[0], offset: select.index + select[0].indexOf(select[1]) + item.index };
    }
  }
  return null;
}

function staticSqlErrors(program: Block, sourceLines: readonly string[], relationExists: RelationCheck): PlsqlCompilationError[] {
  const statements: string[] = [];
  staticSqlOfBlock(program, statements);
  const { text, lineStarts } = flatSource(sourceLines);
  const errors: PlsqlCompilationError[] = [];
  let cursor = 0;
  for (let sql of statements) {
    const needle = new RegExp(sql.trim().replace(/;+$/, '').split(/\s+/).map(word => (word === '\u0000FROM' ? '(?:INTO\\s+[\\w.,\\s]+?\\s+)?FROM' : word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('\\s+'), 'i');
    const found = needle.exec(text.slice(cursor));
    if (found === null) continue;
    const statementStart = cursor + found.index;
    cursor = statementStart + found[0].length;
    const ctes = commonTableNames(sql);
    sql = sql.replace(/\u0000FROM/, 'FROM');
    let tableMissing = false;
    for (const reference of [...found[0].matchAll(INSERT_TARGET), ...found[0].matchAll(RELATION_REFERENCE)]) {
      const qualifier = reference[1] ?? null;
      const name = reference[2];
      const before = found[0].slice(0, reference.index);
      const after = found[0].slice(reference.index + reference[0].length);
      if (NON_RELATIONS.has(name.toUpperCase()) || PSEUDO_COLUMNS.has(name.toUpperCase()) || (qualifier === null && ctes.has(name.toUpperCase()))) continue;
      if (/\bFOR\s+$/i.test(before) || /\b(?:EXTRACT|TRIM)\s*\([^()]*$/i.test(before) || after.startsWith('@')) continue;
      if (relationExists.exists(qualifier, name)) continue;
      const nameOffset = statementStart + reference.index + reference[0].length - name.length - (reference[0].endsWith('"') ? 1 : 0);
      errors.push(
        { ...positionOf(statementStart, lineStarts), text: 'PL/SQL: SQL Statement ignored' },
        { ...positionOf(nameOffset, lineStarts), text: 'PL/SQL: ORA-00942: table or view does not exist' },
      );
      tableMissing = true;
      break;
    }
    if (tableMissing) continue;
    const first = [...found[0].matchAll(RELATION_REFERENCE)][0];
    const columns = first === undefined ? null : relationExists.columns(first[1] ?? null, first[2]);
    if (columns === null || /^\s*(?:INSERT|MERGE|DELETE)\b/i.test(sql)) continue;
    const unknown = unknownColumn(found[0], columns);
    if (unknown !== null) {
      errors.push(
        { ...positionOf(statementStart, lineStarts), text: 'PL/SQL: SQL Statement ignored' },
        { ...positionOf(statementStart + unknown.offset, lineStarts), text: `PL/SQL: ORA-00904: "${unknown.name.toUpperCase()}": invalid identifier` },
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

function semanticErrors(unit: StoredUnitLike, program: Block, sourceLines: readonly string[], known: ReadonlySet<string>): PlsqlCompilationError[] {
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
  const errors: PlsqlCompilationError[] = [];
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

export function compileStoredUnit(unit: StoredUnitLike, sourceLines: readonly string[] = [], knownProcedures: ReadonlySet<string> = new Set(), relationExists: RelationCheck = ANY_RELATION): UnitCompilationResult {
  if (unit.type !== 'PROCEDURE' && unit.type !== 'FUNCTION') {
    return { ok: true, errors: [] };
  }
  try {
    const program = parsePlsql(`DECLARE ${buildSubprogramSource(unit)} BEGIN NULL; END;`);
    const errors = [...semanticErrors(unit, program, sourceLines, knownProcedures), ...staticSqlErrors(program, sourceLines, relationExists)]
      .sort((a, b) => a.line - b.line || a.position - b.position);
    return errors.length === 0 ? { ok: true, errors: [] } : { ok: false, errors };
  } catch (e) {
    const line = e instanceof PlsqlLexParseError && e.line > 0 ? e.line : 1;
    const text = e instanceof Error ? e.message : String(e);
    return { ok: false, errors: [{ line, position: 1, text }] };
  }
}
