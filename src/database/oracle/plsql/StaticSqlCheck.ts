import { OracleLexer } from '../OracleLexer';
import { OracleParser } from '../OracleParser';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import type { PackageCallFault, PackageUse } from '../packages/BuiltinPackageCalls';
import { writtenName } from '../naming/QuotedNames';
import type {
  FunctionCallExpr, IdentifierExpr, InsertStatement, SelectStatement, SequenceExpr, Statement, TableRef, TableReference,
} from '../../engine/parser/ASTNode';
import { PSEUDO_COLUMNS } from './SqlRelationReferences';
import type { TypeRef } from './PlsqlAst';

export interface FormalArgument {
  readonly name: string;
  readonly mode: 'IN' | 'OUT' | 'IN OUT';
  readonly type?: TypeRef;
}

export interface StaticSqlDictionary {
  exists(qualifier: string | null, name: string): boolean;
  isPrivateToSession?(qualifier: string | null, name: string): boolean;
  columns(qualifier: string | null, name: string): readonly string[] | null;
  sequenceExists(qualifier: string | null, name: string): boolean;
  functionUnknown(name: string): boolean;
  namesCallable(name: string): boolean;
  namesQualifier(name: string): boolean;
  packageLacks(packageName: string, member: string): boolean;
  packageCallFault?(packageName: string, member: string, given: readonly { readonly name: string | null; readonly text?: boolean }[], use: PackageUse): PackageCallFault | null;
  objectAttributeCount?(name: string): number | undefined;
  callModes?(name: string, given: readonly { readonly name: string | null; readonly text?: boolean }[]): readonly FormalArgument[] | null;
  returnType?(name: string): string | null;
  invalidPackage?(name: string): string | null;
  refusedPackage?(name: string): string | null;
  accessFailure?(qualifier: string | null, name: string, operation: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE'): string | null;
}

export interface StaticSqlFailure {
  readonly text: string;
  readonly offset: number;
}

interface NamedSource {
  readonly name: string;
  readonly columns: ReadonlySet<string> | null;
}

interface NameScope {
  readonly sources: readonly NamedSource[];
  readonly aliases: ReadonlySet<string>;
  readonly parent: NameScope | null;
}

const NO_ALIASES: ReadonlySet<string> = new Set();
const EXTRA_PSEUDO_COLUMNS = /^(?:NEXTVAL|CURRVAL|DUMMY|COLUMN_VALUE|OBJECT_VALUE|XMLDATA|ORA_ROWSCN|CONNECT_BY_\w+|VERSIONS_\w+|TRUE|FALSE|DEFAULT)$/;

function parseStatement(sql: string): Statement | null {
  try { return new OracleParser().parse(new OracleLexer().tokenize(sql)); } catch { return null; }
}

function invalidIdentifier(...parts: string[]): string {
  return oracleError(ORACLE_ERRORS.ORA_00904, parts.map(part => writtenName(part.toUpperCase())).join('"."'));
}

class StaticSqlNames {
  private last: StaticSqlFailure | null = null;
  private first: StaticSqlFailure | null = null;
  private readonly commonTables = new Set<string>();

  constructor(
    private readonly sql: string, private readonly variables: ReadonlySet<string>,
    private readonly records: ReadonlyMap<string, ReadonlySet<string>>, private readonly dictionary: StaticSqlDictionary,
  ) {}

  failureOf(statement: Statement): StaticSqlFailure | null {
    switch (statement.type) {
      case 'SelectStatement': this.select(statement, null); break;
      case 'InsertStatement': this.insert(statement); break;
      case 'UpdateStatement': {
        const scope = this.scopeOf([statement.table], null);
        this.reach(statement.table, 'UPDATE');
        for (const assignment of statement.assignments) {
          if (assignment.qualifier === undefined && assignment.column.toUpperCase() === 'ROW') { this.visit(assignment.value, scope); continue; }
          if (!this.isColumn(scope, assignment.column)) {
            this.note(invalidIdentifier(...(assignment.qualifier === undefined ? [] : assignment.qualifier.split('.')), assignment.column), assignment.position.offset);
          }
          this.visit(assignment.value, scope);
        }
        this.visit(statement.where, scope);
        break;
      }
      case 'DeleteStatement': {
        this.reach(statement.table, 'DELETE');
        this.visit(statement.where, this.scopeOf([statement.table], null));
        break;
      }
      default: return null;
    }
    return this.first ?? this.last;
  }

  private note(text: string, offset: number): void {
    if (this.last === null || offset >= this.last.offset) this.last = { text, offset };
  }

  private refuse(text: string, offset: number): void {
    this.first ??= { text, offset };
  }

  private reach(table: TableRef, operation: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE'): void {
    if (table.dbLink !== undefined || table.inlineQuery !== undefined || this.commonTables.has(table.name.toUpperCase())) return;
    const refusal = this.dictionary.accessFailure?.(table.schema ?? null, table.name, operation) ?? null;
    if (refusal === null) return;
    this.refuse(refusal, table.schema === undefined ? table.position.offset : this.afterDot(table.position.offset));
  }

  private afterDot(start: number): number {
    return start + (/^[^.]*\.\s*/.exec(this.sql.slice(start))?.[0].length ?? 0);
  }

  private reads(qualifier: string, name: string): boolean {
    if (this.isPseudo(name)) return true;
    if (this.records.get(qualifier)?.has(name) === false) return false;
    return this.variables.has(qualifier) || this.dictionary.namesCallable(qualifier) || this.dictionary.namesCallable(`${qualifier}.${name}`) || this.dictionary.namesQualifier(qualifier);
  }

  private sourceOf(reference: TableReference): NamedSource {
    const alias = (reference as { alias?: string }).alias;
    if (reference.type !== 'TableRef') return { name: (alias ?? '').toUpperCase(), columns: null };
    const name = (alias ?? reference.name).toUpperCase();
    const opaque = reference.dbLink !== undefined || reference.inlineQuery !== undefined || reference.pivot !== undefined || this.commonTables.has(reference.name.toUpperCase());
    const columns = opaque ? null : this.dictionary.columns(reference.schema ?? null, reference.name);
    return { name, columns: columns === null ? null : new Set(columns) };
  }

  private scopeOf(references: readonly TableReference[], parent: NameScope | null, aliases: ReadonlySet<string> = NO_ALIASES): NameScope {
    return { sources: references.map(reference => this.sourceOf(reference)), aliases, parent };
  }

  private select(statement: SelectStatement, parent: NameScope | null): void {
    for (const definition of statement.withClause?.ctes ?? []) this.commonTables.add(definition.name.toUpperCase());
    for (const definition of statement.withClause?.ctes ?? []) this.select(definition.query, null);
    const references = [...(statement.from ?? []), ...(statement.joins ?? []).map(join => join.table)];
    for (const reference of references) {
      if (reference.type === 'TableRef') { this.reach(reference, 'SELECT'); if (reference.inlineQuery !== undefined) this.select(reference.inlineQuery, parent); } else this.visit(reference, parent);
    }
    const scope = this.scopeOf(references, parent);
    for (const item of statement.columns) this.visit(item.expr, scope);
    for (const join of statement.joins ?? []) this.visit(join.on, scope);
    for (const clause of [statement.where, statement.connectBy, statement.groupBy, statement.groupingSets, statement.having]) this.visit(clause, scope);
    if (statement.setOp !== undefined) this.select(statement.setOp.right, parent);
    const aliases = new Set(statement.columns.flatMap(item => (item.alias === undefined ? [] : [item.alias.toUpperCase()])));
    if (statement.setOp === undefined) this.visit(statement.orderBy, { ...scope, aliases });
  }

  private insert(statement: InsertStatement): void {
    if (statement.multi !== undefined) return;
    this.reach(statement.table, 'INSERT');
    const target = this.sourceOf(statement.table);
    if (target.columns !== null) {
      for (const column of statement.columnTargets ?? []) {
        if (!target.columns.has(column.column.toUpperCase())) this.note(invalidIdentifier(...(column.qualifier === undefined ? [] : column.qualifier.split('.')), column.column), column.columnOffset ?? column.position.offset);
      }
    }
    if (statement.query !== undefined) this.select(statement.query, null);
    if (this.last !== null) return;
    for (const row of statement.values ?? []) for (const value of row) this.visitInserted(value);
  }

  private visitInserted(value: unknown): void {
    if (value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(item => this.visitInserted(item)); return; }
    const node = value as { type?: string };
    if (node.type === 'SelectStatement') { this.select(value as SelectStatement, null); return; }
    if (node.type === 'Identifier') {
      const identifier = value as IdentifierExpr;
      const name = identifier.name.toUpperCase();
      const plain = identifier.table === undefined && identifier.schema === undefined;
      if (plain && !this.isPseudo(name) && !this.variables.has(name) && !this.dictionary.namesCallable(name)) {
        this.refuse(ORACLE_ERRORS.ORA_00984, identifier.position.offset);
        return;
      }
      if (plain) return;
      if (identifier.schema === undefined && identifier.table !== undefined && !this.reads(identifier.table.toUpperCase(), name)) this.refuse(ORACLE_ERRORS.ORA_00984, this.afterDot(identifier.position.offset));
      return;
    }
    if (node.type === 'SequenceExpr') { this.sequence(value as SequenceExpr); return; }
    if (node.type === 'FunctionCall') this.call(value as FunctionCallExpr);
    Object.entries(value).forEach(([key, child]) => { if (key !== 'position') this.visitInserted(child); });
  }

  private visit(node: unknown, scope: NameScope | null): void {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(item => this.visit(item, scope)); return; }
    const candidate = node as { type?: string };
    if (candidate.type === 'SelectStatement') { this.select(node as SelectStatement, scope); return; }
    if (candidate.type === 'Identifier') { this.identifier(node as IdentifierExpr, scope); return; }
    if (candidate.type === 'SequenceExpr') { this.sequence(node as SequenceExpr); return; }
    if (candidate.type === 'FunctionCall') this.call(node as FunctionCallExpr);
    Object.entries(node).forEach(([key, value]) => { if (key !== 'position') this.visit(value, scope); });
  }

  private sequence(expression: SequenceExpr): void {
    if (!this.dictionary.sequenceExists(expression.schema ?? null, expression.sequenceName)) this.refuse(ORACLE_ERRORS.ORA_02289, expression.position.offset);
  }

  private call(expression: FunctionCallExpr): void {
    const name = expression.name.toUpperCase();
    if (expression.schema !== undefined || expression.over !== undefined || expression.withinGroup !== undefined || expression.keep !== undefined) return;
    if (this.variables.has(name) || this.dictionary.namesCallable(name)) return;
    if (this.dictionary.functionUnknown(name)) this.note(invalidIdentifier(name), expression.position.offset);
  }

  private isPseudo(name: string): boolean {
    return PSEUDO_COLUMNS.has(name) || EXTRA_PSEUDO_COLUMNS.test(name);
  }

  private isColumn(scope: NameScope | null, name: string): boolean {
    for (let level = scope; level !== null; level = level.parent) {
      if (level.aliases.has(name.toUpperCase()) || level.sources.some(source => source.columns === null || source.columns.has(name.toUpperCase()))) return true;
    }
    return false;
  }

  private identifier(identifier: IdentifierExpr, scope: NameScope | null): void {
    const name = identifier.name.toUpperCase();
    if (identifier.table === undefined) {
      if (identifier.schema !== undefined || this.isPseudo(name) || this.isColumn(scope, name) || this.variables.has(name) || this.dictionary.namesCallable(name)) return;
      this.note(invalidIdentifier(name), identifier.position.offset);
      return;
    }
    const qualifier = identifier.table.toUpperCase();
    if (identifier.schema !== undefined || this.isPseudo(name)) return;
    for (let level = scope; level !== null; level = level.parent) {
      const source = level.sources.find(candidate => candidate.name === qualifier);
      if (source === undefined) continue;
      if (source.columns !== null && !source.columns.has(name)) this.note(invalidIdentifier(qualifier, name), identifier.position.offset);
      return;
    }
    for (let level = scope; level !== null; level = level.parent) if (level.sources.some(source => source.name === '' || source.columns === null)) return;
    if (!this.reads(qualifier, name)) this.note(invalidIdentifier(qualifier, name), identifier.position.offset);
  }
}

function insertedCount(statement: InsertStatement): number | null {
  if (statement.values !== undefined) return statement.values[0]?.length ?? null;
  const columns = statement.query?.columns;
  return columns === undefined || columns.some(item => item.expr.type === 'Star') ? null : columns.length;
}

function arityFailure(statement: InsertStatement, sql: string, dictionary: StaticSqlDictionary): StaticSqlFailure | null {
  if (statement.multi !== undefined || statement.table.dbLink !== undefined) return null;
  const supplied = insertedCount(statement);
  const wanted = statement.columnTargets?.length ?? statement.columns?.length ?? dictionary.columns(statement.table.schema ?? null, statement.table.name)?.length;
  if (supplied === null || wanted === undefined || supplied === wanted) return null;
  if (supplied > wanted) return { text: ORACLE_ERRORS.ORA_00913, offset: statement.table.position.offset };
  const lastTarget = statement.columnTargets?.[statement.columnTargets.length - 1];
  const from = lastTarget === undefined ? statement.table.position.offset : lastTarget.position.offset;
  const source = lastTarget === undefined ? null : /\b(?:VALUES|SELECT|WITH)\b/i.exec(sql.slice(from));
  return { text: ORACLE_ERRORS.ORA_00947, offset: source === null ? from : from + source.index };
}

export function staticSqlFailure(sql: string, variables: ReadonlySet<string>, records: ReadonlyMap<string, ReadonlySet<string>>, dictionary: StaticSqlDictionary): StaticSqlFailure | null {
  const statement = parseStatement(sql);
  if (statement === null) return null;
  return (statement.type === 'InsertStatement' ? arityFailure(statement, sql, dictionary) : null)
    ?? new StaticSqlNames(sql, variables, records, dictionary).failureOf(statement);
}

export function selectedColumnNames(sql: string, dictionary: StaticSqlDictionary): readonly string[] | null {
  const statement = parseStatement(sql);
  if (statement?.type !== 'SelectStatement') return null;
  const sources = [...(statement.from ?? []), ...(statement.joins ?? []).map(join => join.table)];
  const names: string[] = [];
  for (const { expr, alias } of statement.columns) {
    if (alias !== undefined) names.push(alias.toUpperCase());
    else if (expr.type === 'Identifier') names.push(expr.name.toUpperCase());
    else if (expr.type === 'Star') {
      const wanted = expr.table?.toUpperCase();
      for (const source of sources) {
        if (source.type !== 'TableRef' || source.dbLink !== undefined || source.inlineQuery !== undefined || source.pivot !== undefined) return null;
        if (wanted !== undefined && (source.alias ?? source.name).toUpperCase() !== wanted) continue;
        const columns = statement.withClause === undefined ? dictionary.columns(source.schema ?? null, source.name) : null;
        if (columns === null) return null;
        names.push(...columns);
      }
    }
  }
  return names;
}

export function selectedColumnCount(sql: string): number | null {
  const statement = parseStatement(sql);
  if (statement?.type !== 'SelectStatement' || statement.columns.some(item => item.expr.type === 'Star')) return null;
  return statement.columns.length;
}
