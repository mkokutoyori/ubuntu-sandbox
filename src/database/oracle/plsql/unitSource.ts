import { asBinds, isPlaceholderVariable, placeholderUses } from './placeholders';
import { numberByLatestLastOccurrence } from './staticSqlText';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { writtenName } from '../naming/QuotedNames';
import { storedErrorText } from './ExpectedSymbols';
import { parsePlsql } from './PlsqlParser';
import { PlsqlLexParseError } from './PlsqlLexer';
import type { StoredUnitLike } from './PlsqlValue';
import type { AssignTarget, Block, Declaration, Stmt } from './PlsqlAst';
import { relationReferences } from './SqlRelationReferences';
import { anchoredTypeFailure, recordComponents, semanticFailures, type SemanticFailure, type SemanticSettings } from './SemanticNames';
import { selectedColumnCount, staticSqlFailure, type StaticSqlDictionary, type StaticSqlFailure } from './StaticSqlCheck';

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

interface StaticSqlUse {
  readonly sql: string;
  readonly into?: readonly AssignTarget[];
  readonly bulk?: boolean;
  readonly alone: boolean;
}

function staticSqlOf(statement: Stmt, out: StaticSqlUse[]): void {
  if (statement.kind === 'block') { staticSqlOfBlock(statement, out); return; }
  if (statement.kind === 'selectInto') out.push({ sql: statement.sql.replace(/\s+FROM\s+/i, ' \u0000FROM '), into: statement.intoTargets, bulk: statement.bulk, alone: true });
  else if (statement.kind === 'sql') out.push({ sql: statement.sql, alone: true });
  else if (statement.kind === 'forCursor' && statement.query !== null) out.push({ sql: statement.query, alone: false });
  else if (statement.kind === 'openFor' && statement.dynamic === undefined) out.push({ sql: statement.query, alone: false });
  for (const child of childStatements(statement)) staticSqlOf(child, out);
}

function staticSqlOfBlock(block: Block, out: StaticSqlUse[]): void {
  for (const declaration of block.declarations) {
    if (declaration.kind === 'cursor') out.push({ sql: declaration.query, alone: false });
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

const INTO_CLAUSE = /\b(?:BULK\s+COLLECT\s+)?INTO\s+(?:"[^"]*"|:?[\w$#\uE000-\uEFFF]+)(?:\s*\.\s*(?:"[^"]*"|[\w$#\uE000-\uEFFF]+)|\s*\([^()]*\))*(?:\s*,\s*(?:"[^"]*"|:?[\w$#\uE000-\uEFFF]+)(?:\s*\.\s*(?:"[^"]*"|[\w$#\uE000-\uEFFF]+)|\s*\([^()]*\))*)*/i;

function withoutInto(sql: string): string {
  return sql.replace(INTO_CLAUSE, clause => clause.replace(/[^\n]/g, ' '));
}

function undeclaredTarget(use: StaticSqlUse, sql: string, declared: ReadonlySet<string>): { name: string; offset: number; fromOffset: number } | null {
  const target = use.into?.find(candidate => candidate.kind === 'ident' && /^[A-Z]/.test(candidate.name) && !declared.has(candidate.name));
  const into = target === undefined ? null : INTO_CLAUSE.exec(sql);
  if (target === undefined || target.kind !== 'ident' || into === null) return null;
  const name = new RegExp(`(?<![\\w$#.])${target.name.replace(/[$]/g, '\\$&')}(?![\\w$#])`, 'i').exec(into[0]);
  const end = into.index + into[0].length;
  return name === null ? null : { name: target.name, offset: into.index + name.index, fromOffset: end + /^\s*/.exec(sql.slice(end))![0].length };
}

function intoFailure(use: StaticSqlUse, sql: string, scalars: ReadonlySet<string>): StaticSqlFailure | null {
  if (use.into === undefined) return null;
  const selected = selectedColumnCount(withoutInto(sql));
  const [only] = use.into;
  const single = use.into.length === 1;
  if (selected === null || selected === use.into.length || (single && !(only.kind === 'ident' && (isPlaceholderVariable(only.name) || scalars.has(only.name.toUpperCase()))))) return null;
  const into = INTO_CLAUSE.exec(sql);
  const from = into === null ? null : /\S/.exec(sql.slice(into.index + into[0].length));
  if (into === null || from === null) return null;
  return { text: selected > use.into.length ? ORACLE_ERRORS.ORA_00947 : ORACLE_ERRORS.ORA_00913, offset: into.index + into[0].length + from.index };
}

function bindWidening(sql: string, from: number, to: number): number {
  const uses = placeholderUses(sql);
  const numbers = numberByLatestLastOccurrence(uses.map(use => use.name), 1);
  return uses.filter(use => use.offset >= from && use.offset < to)
    .reduce((added, use) => added + Math.max(0, `:B${numbers.get(use.name)} `.length - use.length), 0);
}

export function staticSqlErrors(program: Block, sourceLines: readonly string[], relationExists: RelationCheck, hostBinds: ReadonlySet<string> = new Set()): PlsqlCompilationError[] {
  const statements: StaticSqlUse[] = [];
  staticSqlOfBlock(program, statements);
  const { text, lineStarts } = flatSource(sourceLines);
  const errors: PlsqlCompilationError[] = [];
  const declared = new Set<string>(hostBinds);
  declaredNames(program, declared);
  const scalars = scalarNames(program);
  const records = recordComponents(program, relationExists);
  let cursor = 0;
  for (const use of statements) {
    const needle = new RegExp(use.sql.trim().replace(/;+$/, '').split(/\s+/).map(word => (word === '\u0000FROM' ? '(?:INTO\\s+[\\w$#\uE000-\uEFFF.,\\s]+?\\s+)?FROM' : word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\bTRG_(NEW|OLD)_([\w$#\uE000-\uEFFF]+)/gi, ':$1\\s*\\.\\s*"?$2"?'))).join('\\s+'), 'i');
    const found = needle.exec(text.slice(cursor));
    if (found === null) continue;
    const statementStart = cursor + found.index;
    cursor = statementStart + found[0].length;
    const written = asBinds(found[0]);
    const failedAt = (offset: number): { line: number; position: number } => {
      const at = positionOf(statementStart + offset, lineStarts);
      return { ...at, position: at.position + bindWidening(written, Math.max(0, lineStarts[at.line - 1] - statementStart), offset) };
    };
    const cursorAttribute = /\bSQL\s*(%)\s*(?:ROWCOUNT|FOUND|NOTFOUND|ISOPEN|BULK_ROWCOUNT)\b/i.exec(found[0]);
    if (cursorAttribute !== null) {
      const statement = positionOf(statementStart, lineStarts);
      errors.push(
        { ...positionOf(statementStart + cursorAttribute.index + cursorAttribute[0].indexOf('%'), lineStarts), text: 'PL/SQL: ORA-00911: invalid character', statement },
        { ...statement, text: 'PL/SQL: SQL Statement ignored', statement },
      );
      continue;
    }
    const references = relationReferences(written);
    const missing = references.find(reference => !relationExists.exists(reference.qualifier, reference.name));
    if (missing !== undefined) {
      const statement = positionOf(statementStart, lineStarts);
      errors.push(
        { ...failedAt(missing.nameIndex), text: 'PL/SQL: ORA-00942: table or view does not exist', statement },
        { ...statement, text: 'PL/SQL: SQL Statement ignored', statement },
      );
      continue;
    }
    const unnamed = undeclaredTarget(use, written, declared);
    if (unnamed !== null) {
      const statement = positionOf(statementStart, lineStarts);
      errors.push(
        { ...failedAt(unnamed.offset), text: oracleError(ORACLE_ERRORS.PLS_00201, writtenName(unnamed.name)), statement },
        { ...failedAt(unnamed.fromOffset), text: `PL/SQL: ${ORACLE_ERRORS.ORA_00904_UNNAMED}`, statement },
        { ...statement, text: 'PL/SQL: SQL Statement ignored', statement },
      );
      continue;
    }
    const sql = use.into === undefined ? written : withoutInto(written);
    const failure = staticSqlFailure(sql, declared, records, relationExists) ?? intoFailure(use, written, scalars);
    if (failure !== null) {
      const statement = positionOf(statementStart, lineStarts);
      errors.push(
        { ...failedAt(failure.offset), text: `PL/SQL: ${failure.text}`, statement },
        { ...statement, text: 'PL/SQL: SQL Statement ignored', statement },
      );
      continue;
    }
    if (use.alone && use.into === undefined && /^\s*(?:SELECT|WITH)\b/i.test(found[0])) {
      const statement = positionOf(statementStart, lineStarts);
      errors.push({ ...statement, text: ORACLE_ERRORS.PLS_00428, statement });
    }
  }
  return errors;
}

const SCALAR_TYPES = /^(?:NUMBER|INTEGER|INT|SMALLINT|PLS_INTEGER|BINARY_INTEGER|NATURAL|POSITIVE|FLOAT|VARCHAR2|VARCHAR|NVARCHAR2|CHAR|NCHAR|DATE|TIMESTAMP|BOOLEAN|CLOB|BLOB|RAW|ROWID|BINARY_FLOAT|BINARY_DOUBLE)$/i;

function scalarNames(program: Block): Set<string> {
  const names = new Set<string>();
  for (const declaration of program.declarations) {
    if (declaration.kind === 'var' && (declaration.type.anchored === undefined ? SCALAR_TYPES.test(declaration.type.name) : declaration.type.anchored.kind === 'TYPE')) names.add(declaration.name.toUpperCase());
  }
  return names;
}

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
  if (statement.kind === 'block') { declaredNames(statement, into); return; }
  if (statement.kind === 'forNum' || statement.kind === 'forCursor') into.add(statement.varName.toUpperCase());
  for (const child of childStatements(statement)) statementDeclarations(child, into);
}

function childStatements(statement: Stmt): Stmt[] {
  switch (statement.kind) {
    case 'if': return [...statement.branches.flatMap(b => b.body), ...(statement.elseBody ?? [])];
    case 'case': return [...statement.whens.flatMap(w => w.body), ...(statement.elseBody ?? [])];
    case 'loop': case 'while': case 'forNum': case 'forCursor': return statement.body;
    case 'block': return [...statement.body, ...statement.handlers.flatMap(handler => handler.body)];
    default: return [];
  }
}

export function semanticErrors(program: Block, parameters: ReadonlySet<string>, positionAt: (offset: number) => { line: number; position: number } | null, settings: SemanticSettings): PlsqlCompilationError[] {
  const errors: PlsqlCompilationError[] = [];
  for (const failure of semanticFailures(program, parameters, settings)) {
    const at = positionAt(failure.offset);
    const statement = positionAt(failure.statementOffset ?? failure.offset);
    if (at === null || statement === null) continue;
    errors.push({ ...at, text: failure.text, statement }, { ...statement, text: `PL/SQL: ${failure.ofSql ? 'SQL ' : ''}Statement ignored`, statement });
  }
  return errors;
}

export function anonymousBlockErrors(program: Block, source: string, hostBinds: ReadonlySet<string>, known: ReadonlySet<string>, relations: RelationCheck): PlsqlCompilationError[] {
  const lines = source.split('\n');
  const { lineStarts } = flatSource(lines);
  const at = (offset: number): { line: number; position: number } => positionOf(offset, lineStarts);
  const staticErrors = staticSqlErrors(program, lines, relations, hostBinds);
  const anchor = anchoredFailure(program, hostBinds, relations);
  if (anchor !== null) return withAnchorFailure(staticErrors, { ...at(anchor.offset), text: anchor.text });
  return inSourceOrder([...semanticErrors(program, hostBinds, at, { known, dictionary: relations, packageMember: false }), ...staticErrors]);
}

function anchoredFailure(program: Block, parameters: ReadonlySet<string>, relations: RelationCheck): SemanticFailure | null {
  const declared = new Set(parameters);
  declaredNames(program, declared);
  return anchoredTypeFailure(program, declared, relations, (qualifier, name) => relations.exists(qualifier, name));
}

function withAnchorFailure(errors: readonly PlsqlCompilationError[], failure: PlsqlCompilationError): PlsqlCompilationError[] {
  const before = errors.filter(error => precedes(error.statement ?? error, failure));
  return [...before, failure, { line: 0, position: 0, text: 'PL/SQL: Compilation unit analysis terminated' }];
}

function precedes(left: { line: number; position: number }, right: { line: number; position: number }): boolean {
  return left.line < right.line || (left.line === right.line && left.position < right.position);
}

function inSourceOrder(errors: PlsqlCompilationError[]): PlsqlCompilationError[] {
  return errors.sort((a, b) => (a.statement ?? a).line - (b.statement ?? b).line || (a.statement ?? a).position - (b.statement ?? b).position);
}

export interface RelationCheck extends StaticSqlDictionary {
  exists(qualifier: string | null, name: string): boolean;
}

const ANY_RELATION: RelationCheck = {
  exists: () => true, columns: () => null, sequenceExists: () => true, functionUnknown: () => false, namesCallable: () => true, namesQualifier: () => true, packageLacks: () => false,
};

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
    const parameters = new Set([...parameterNames, unit.name.split('.').pop()!.toUpperCase()]);
    const at = (offset: number): { line: number; position: number } | null => sourcePositionOf(unit, sourceLines, offset);
    const staticErrors = staticSqlErrors(program, sourceLines, relationExists);
    const anchor = anchoredFailure(program, parameters, relationExists);
    const anchorAt = anchor === null ? null : at(anchor.offset);
    if (anchor !== null && anchorAt !== null) return { ok: false, errors: withAnchorFailure(staticErrors, { ...anchorAt, text: anchor.text }) };
    const settings = { known: knownProcedures, dictionary: relationExists, packageMember: unit.name.includes('.') };
    const errors = inSourceOrder([...semanticErrors(program, parameters, at, settings), ...staticErrors, ...invalidCallErrors(unit, sourceLines, invalidUnits)]);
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
