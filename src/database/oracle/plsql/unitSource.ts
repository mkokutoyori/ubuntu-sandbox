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

export function compileStoredUnit(unit: StoredUnitLike, sourceLines: readonly string[] = [], knownProcedures: ReadonlySet<string> = new Set()): UnitCompilationResult {
  if (unit.type !== 'PROCEDURE' && unit.type !== 'FUNCTION') {
    return { ok: true, errors: [] };
  }
  try {
    const program = parsePlsql(`DECLARE ${buildSubprogramSource(unit)} BEGIN NULL; END;`);
    const errors = semanticErrors(unit, program, sourceLines, knownProcedures);
    return errors.length === 0 ? { ok: true, errors: [] } : { ok: false, errors };
  } catch (e) {
    const line = e instanceof PlsqlLexParseError && e.line > 0 ? e.line : 1;
    const text = e instanceof Error ? e.message : String(e);
    return { ok: false, errors: [{ line, position: 1, text }] };
  }
}
