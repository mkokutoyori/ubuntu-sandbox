import { analyseCursor, type RelationRef, type SqlCursorContext } from './scope';
import { matchScore } from './fuzzy';
import { diagnoseStatement, type Diagnostic } from './diagnose';
import type { ColumnInfo, CompletionItem, RelationInfo, SqlMetadata } from './types';

export interface SqlCompletion {
  readonly start: number;
  readonly end: number;
  readonly items: readonly CompletionItem[];
}

const FROM_FOLLOWERS = ['WHERE', 'GROUP BY', 'ORDER BY', 'HAVING', 'JOIN', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN', 'CROSS JOIN', 'UNION', 'UNION ALL', 'MINUS', 'INTERSECT', 'FETCH FIRST', 'CONNECT BY', 'START WITH'];
const COMPARISON_WORDS = ['IN', 'NOT', 'LIKE', 'BETWEEN', 'IS NULL', 'IS NOT NULL'];
const COMPARISON_OPERATORS = ['=', '<>', '>', '<', '>=', '<='];
const SET_FOLLOWERS = ['UNION', 'UNION ALL', 'MINUS', 'INTERSECT'];
const CLAUSE_FOLLOWERS: Readonly<Record<string, readonly string[]>> = {
  SELECT: ['FROM'],
  WHERE: ['GROUP BY', 'HAVING', 'ORDER BY', 'CONNECT BY', 'START WITH', 'FETCH FIRST', ...SET_FOLLOWERS],
  ON: ['JOIN', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN', 'CROSS JOIN', 'WHERE', 'GROUP BY', 'ORDER BY', ...SET_FOLLOWERS],
  GROUP: ['HAVING', 'ORDER BY', ...SET_FOLLOWERS],
  HAVING: ['ORDER BY', ...SET_FOLLOWERS],
  ORDER: ['FETCH FIRST'],
  SET: ['WHERE'],
};
const BOOLEAN_CLAUSES: ReadonlySet<string> = new Set(['WHERE', 'ON', 'HAVING']);
const AGGREGATE_CLAUSES: ReadonlySet<string> = new Set(['SELECT', 'HAVING', 'ORDER']);
const STATEMENT_KEYWORDS = ['SELECT', 'INSERT INTO', 'UPDATE', 'DELETE FROM', 'MERGE INTO', 'WITH', 'CREATE', 'ALTER', 'DROP', 'GRANT', 'REVOKE', 'TRUNCATE TABLE', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'DESCRIBE', 'EXPLAIN PLAN FOR', 'SET', 'SHOW', 'SPOOL', 'CONNECT', 'COLUMN', 'DEFINE', 'EXIT'];
const COLUMN_TYPES: readonly { readonly text: string; readonly detail: string }[] = [
  { text: 'NUMBER', detail: 'numeric' }, { text: 'NUMBER(10,2)', detail: 'numeric with scale' }, { text: 'INTEGER', detail: 'integer' },
  { text: 'VARCHAR2(50)', detail: 'variable-length text' }, { text: 'CHAR(1)', detail: 'fixed-length text' }, { text: 'NVARCHAR2(50)', detail: 'national text' },
  { text: 'DATE', detail: 'date and time to the second' }, { text: 'TIMESTAMP', detail: 'fractional seconds' }, { text: 'CLOB', detail: 'large text' },
  { text: 'BLOB', detail: 'large binary' }, { text: 'RAW(16)', detail: 'binary' }, { text: 'FLOAT', detail: 'floating point' }, { text: 'BINARY_DOUBLE', detail: '64-bit float' },
];
const COLUMN_CONSTRAINTS = ['NOT NULL', 'NULL', 'PRIMARY KEY', 'UNIQUE', 'DEFAULT', 'REFERENCES', 'CHECK', 'CONSTRAINT', 'GENERATED ALWAYS AS IDENTITY'];
const TABLE_CONSTRAINTS = ['CONSTRAINT', 'PRIMARY KEY', 'FOREIGN KEY', 'UNIQUE', 'CHECK'];
const STATEMENT_SNIPPETS: readonly { readonly text: string; readonly detail: string }[] = [
  { text: 'SELECT * FROM ', detail: 'select every column' },
  { text: 'SELECT COUNT(*) FROM ', detail: 'count the rows' },
  { text: 'SELECT * FROM dual', detail: 'evaluate an expression' },
];

const dataType = (column: ColumnInfo): string => column.type + (column.nullable ? '' : ' NOT NULL');

const typeFamily = (type: string): string => {
  const base = type.toUpperCase().replace(/\(.*$/, '').trim();
  if (['NUMBER', 'INTEGER', 'INT', 'FLOAT', 'BINARY_DOUBLE', 'BINARY_FLOAT', 'DECIMAL', 'NUMERIC', 'SMALLINT'].includes(base)) return 'number';
  if (['VARCHAR2', 'VARCHAR', 'CHAR', 'NVARCHAR2', 'NCHAR', 'CLOB', 'NCLOB'].includes(base)) return 'text';
  if (base === 'DATE' || base.startsWith('TIMESTAMP')) return 'date';
  return base;
};

const literalFor = (family: string): string => (family === 'number' ? '0' : family === 'date' ? 'SYSDATE' : family === 'text' ? "''" : 'NULL');

class Collector {
  private readonly seen = new Map<string, CompletionItem>();
  constructor(private readonly typed: string) {}
  add(item: CompletionItem): void {
    const score = matchScore(item.text, this.typed);
    if (score === null) return;
    const ranked: CompletionItem = { ...item, tier: (item.tier ?? 5) * 1000 - score };
    const key = `${item.kind}:${item.text.toUpperCase()}`;
    const previous = this.seen.get(key);
    if (previous === undefined || (ranked.tier ?? 0) < (previous.tier ?? 0)) this.seen.set(key, ranked);
  }
  result(): CompletionItem[] {
    return [...this.seen.values()].sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0) || a.text.localeCompare(b.text));
  }
}

export class SqlCompletionEngine {
  constructor(private readonly metadata: SqlMetadata) {}

  complete(text: string, cursor: number = text.length): SqlCompletion | null {
    const ctx = analyseCursor(text, { columnsOf: (schema, name) => this.columnNames(schema, name) }, cursor);
    if (ctx === null) return null;
    const collector = new Collector(ctx.typing);
    this.fill(ctx, collector);
    const suffix = text.slice(cursor);
    const wordAfter = /^[\w$#]*/.exec(suffix)?.[0] ?? '';
    const nextWord = /^\s*([A-Za-z]+)/.exec(suffix)?.[1]?.toUpperCase() ?? '';
    const items = collector.result().filter((item) => !(item.kind === 'keyword' && item.text.toUpperCase() === nextWord && wordAfter === ''));
    return { start: ctx.typingStart, end: cursor + wordAfter.length, items };
  }

  diagnose(text: string): Diagnostic[] {
    return diagnoseStatement(text, {
      columnsOf: (schema, name) => this.columnNames(schema, name),
      relationKnown: (schema, name) => this.relationKnown(schema, name),
      relationNames: () => this.unqualifiedRelations().map((relation) => relation.name),
    });
  }

  private unqualifiedRelations(): readonly RelationInfo[] {
    return [...this.metadata.relations(this.metadata.currentSchema()), ...(this.metadata.publicRelations?.() ?? [])];
  }

  private relationKnown(schema: string | null, name: string): boolean {
    if (name === 'DUAL' || this.columnsOf(schema, name) !== null) return true;
    const relations = schema === null ? this.unqualifiedRelations() : this.metadata.relations(schema);
    return relations.some((relation) => relation.name === name) || this.metadata.dictionaryViews().includes(name) || this.metadata.synonymTarget(schema, name) !== null;
  }

  private columnNames(schema: string | null, name: string): readonly string[] | null {
    const columns = this.columnsOf(schema, name);
    return columns === null ? null : columns.map((column) => column.name);
  }

  private columnsOf(schema: string | null, name: string): readonly ColumnInfo[] | null {
    const owner = schema ?? this.metadata.currentSchema();
    const direct = this.metadata.columns(owner, name);
    if (direct.length > 0) return direct;
    const target = this.metadata.synonymTarget(schema, name);
    if (target !== null) {
      const viaSynonym = this.metadata.columns(target.schema, target.name);
      if (viaSynonym.length > 0) return viaSynonym;
    }
    if (schema === null) {
      for (const other of this.metadata.schemas()) {
        if (other === owner) continue;
        const found = this.metadata.columns(other, name);
        if (found.length > 0) return found;
      }
    }
    return null;
  }

  private relationColumns(relation: RelationRef): readonly { name: string; detail: string; documentation: string; type: string }[] {
    if (relation.virtualColumns !== null) return relation.virtualColumns.map((name) => ({ name, detail: relation.label, documentation: `${relation.label}.${name}`, type: '' }));
    const columns = this.columnsOf(relation.schema, relation.name) ?? [];
    const keys = this.metadata.foreignKeys(relation.schema ?? this.metadata.currentSchema(), relation.name);
    return columns.map((column) => {
      const reference = keys.find((key) => key.columns.includes(column.name));
      const target = reference === undefined ? '' : ` · FK → ${reference.refTable}(${reference.refColumns[reference.columns.indexOf(column.name)] ?? ''})`;
      return {
        name: column.name,
        type: column.type,
        detail: `${dataType(column)} — ${relation.label}${column.primaryKey ? ' · PK' : ''}`,
        documentation: `${relation.label}.${column.name} ${dataType(column)}${column.primaryKey ? ' · primary key' : ''}${target}`,
      };
    });
  }

  private fill(ctx: SqlCursorContext, out: Collector): void {
    if (ctx.qualifier.length > 0) {
      this.fillQualified(ctx, out);
      return;
    }
    if (ctx.statementKind === 'CREATE' && ctx.insideParen) {
      this.fillColumnDefinition(ctx, out);
      return;
    }
    switch (ctx.expectation) {
      case 'statement-start':
        STATEMENT_KEYWORDS.forEach((text) => out.add({ text, kind: 'keyword', tier: 1 }));
        STATEMENT_SNIPPETS.forEach(({ text, detail }) => out.add({ text, kind: 'snippet', detail, tier: 2 }));
        return;
      case 'relation': this.fillRelations(ctx, out); return;
      case 'by': out.add({ text: 'BY', kind: 'keyword', tier: 1 }); return;
      case 'none': if (ctx.statementKind === 'DELETE') out.add({ text: 'FROM', kind: 'keyword', tier: 1 }); return;
      case 'after-relation': {
        this.fillAliasSuggestion(ctx, out);
        const followers = ctx.statementKind === 'UPDATE' ? ['SET'] : ctx.statementKind === 'INSERT' ? ['VALUES', 'SELECT'] : ctx.statementKind === 'DELETE' ? ['WHERE'] : ctx.statementKind === 'MERGE' ? [this.clauseOf(ctx) === 'INTO' ? 'USING' : 'ON'] : FROM_FOLLOWERS;
        followers.forEach((text) => out.add({ text, kind: 'keyword', tier: 2 }));
        return;
      }
      case 'condition': if (ctx.slot === 'condition-start') this.fillJoinConditions(ctx, out); this.fillExpression(ctx, out); return;
      case 'assign-target': this.fillTargetColumns(ctx, out, false); return;
      case 'insert-columns': this.fillTargetColumns(ctx, out, true); return;
      case 'values': if (ctx.slot === 'operand' || ctx.slot === 'condition-start') { this.fillValueHint(ctx, out); this.fillFunctions(ctx, out); this.fillSequences(out); } return;
      default: this.fillExpression(ctx, out);
    }
  }

  private fillAliasSuggestion(ctx: SqlCursorContext, out: Collector): void {
    const own = ctx.relations.filter((relation) => !relation.outer);
    const relation = own[own.length - 1];
    if (relation === undefined || relation.alias !== null || relation.virtualColumns !== null) return;
    const taken = new Set(ctx.relations.map((candidate) => (candidate.alias ?? candidate.name).toLowerCase()));
    for (let length = 1; length <= relation.name.length; length++) {
      const candidate = relation.name.slice(0, length).toLowerCase();
      if (!taken.has(candidate)) { out.add({ text: candidate, kind: 'hint', detail: `alias for ${relation.name}`, tier: 3 }); return; }
    }
  }

  private fillColumnDefinition(ctx: SqlCursorContext, out: Collector): void {
    const words = ctx.itemWords;
    const last = words[words.length - 1];
    if (words.length === 0) { TABLE_CONSTRAINTS.forEach((text) => out.add({ text, kind: 'keyword', tier: 2 })); return; }
    if (last === 'REFERENCES') { this.fillRelations(ctx, out); return; }
    if (last === 'NOT') { out.add({ text: 'NULL', kind: 'keyword', tier: 1 }); return; }
    if (last === 'PRIMARY' || last === 'FOREIGN') { out.add({ text: 'KEY', kind: 'keyword', tier: 1 }); return; }
    if (words.length === 1) { COLUMN_TYPES.forEach(({ text, detail }) => out.add({ text, kind: 'type', detail, tier: 1 })); return; }
    const present = words.join(' ');
    COLUMN_CONSTRAINTS.filter((text) => !present.includes(text)).forEach((text) => out.add({ text, kind: 'keyword', tier: 2 }));
  }

  private clauseOf(ctx: SqlCursorContext): string {
    return ctx.clauseWords[ctx.clauseWords.length - 1] ?? '';
  }

  private fillExpression(ctx: SqlCursorContext, out: Collector): void {
    const clause = this.clauseOf(ctx);
    switch (ctx.slot) {
      case 'operand': case 'condition-start': case 'select-start': case 'select-quantified': this.fillOperand(ctx, out, clause); return;
      case 'operator': this.fillOperator(ctx, out, clause); return;
      case 'after-star': case 'after-alias': if (!ctx.insideParen) out.add({ text: 'FROM', kind: 'keyword', tier: 1 }); return;
      case 'after-is': out.add({ text: 'NULL', kind: 'keyword', tier: 1 }); out.add({ text: 'NOT NULL', kind: 'keyword', tier: 2 }); return;
      case 'after-not': ['IN', 'LIKE', 'BETWEEN'].forEach((text, rank) => out.add({ text, kind: 'keyword', tier: 1 + rank / 10 })); return;
      case 'needs-paren': return;
    }
  }

  private fillOperand(ctx: SqlCursorContext, out: Collector, clause: string): void {
    const relations = ctx.relations.length > 0 ? ctx.relations : ctx.target !== null ? [ctx.target] : [];
    const names = new Map<string, number>();
    relations.forEach((relation) => this.relationColumns(relation).forEach(({ name }) => names.set(name, (names.get(name) ?? 0) + 1)));
    const qualify = relations.length > 1;
    const expected = this.comparedFamily(ctx, relations);
    for (const relation of relations) {
      const prefix = relation.label;
      for (const column of this.relationColumns(relation)) {
        const ambiguous = (names.get(column.name) ?? 0) > 1;
        const affinity = expected === null ? 0 : typeFamily(column.type) === expected ? -1 : 1;
        out.add({ text: qualify && ambiguous ? `${prefix}.${column.name}` : column.name, kind: 'column', detail: column.detail, documentation: column.documentation, tier: 2 + affinity });
        if (qualify && !ambiguous) out.add({ text: `${prefix}.${column.name}`, kind: 'column', detail: column.detail, documentation: column.documentation, tier: 3 + affinity });
      }
    }
    relations.forEach((relation) => out.add({ text: `${relation.label}.`, kind: 'alias', detail: 'relation in scope', tier: 4 }));
    if (relations.length === 0 && ctx.typing !== '' && ctx.statementKind === 'SELECT') this.fillUnscopedColumns(ctx, out);
    if (clause === 'ORDER') {
      ctx.selectAliases.forEach((text) => out.add({ text, kind: 'alias', tier: 1, detail: 'select alias' }));
      if (ctx.slot === 'operand' && !ctx.selectItems.includes('*')) ctx.selectItems.forEach((item, index) => out.add({ text: String(index + 1), kind: 'value', tier: 1.5, detail: `select item ${index + 1}: ${item}` }));
    }
    this.fillFunctions(ctx, out);
    if (ctx.slot === 'select-start' && clause === 'SELECT') {
      ['DISTINCT', 'ALL'].forEach((text) => { if (ctx.lastWord === '') out.add({ text, kind: 'keyword', tier: 3 }); });
    }
    if (clause === 'SELECT' && (ctx.slot === 'select-start' || ctx.slot === 'select-quantified')) out.add({ text: '*', kind: 'keyword', tier: 2, detail: 'all columns' });
    ['CASE', 'NULL'].forEach((text) => out.add({ text, kind: 'keyword', tier: 6 }));
    if (ctx.caseState === 'CASE') out.add({ text: 'WHEN', kind: 'keyword', tier: 1 });
    if (ctx.slot === 'condition-start' && BOOLEAN_CLAUSES.has(clause)) ['NOT', 'EXISTS'].forEach((text) => out.add({ text, kind: 'keyword', tier: 6 }));
    if (ctx.slot === 'condition-start' && ctx.insideParen && ctx.statementKind === 'SELECT' && !BOOLEAN_CLAUSES.has(clause)) out.add({ text: 'SELECT', kind: 'keyword', tier: 7 });
  }

  private comparedFamily(ctx: SqlCursorContext, relations: readonly RelationRef[]): string | null {
    const compared = ctx.comparedWith;
    if (compared === null) return null;
    const candidates = compared.qualifier === null ? relations : relations.filter((relation) => relation.label.toUpperCase() === compared.qualifier);
    for (const relation of candidates) {
      const column = this.relationColumns(relation).find((entry) => entry.name === compared.name);
      if (column !== undefined && column.type !== '') return typeFamily(column.type);
    }
    return null;
  }

  private fillValueHint(ctx: SqlCursorContext, out: Collector): void {
    if (ctx.target === null) return;
    const all = this.columnsOf(ctx.target.schema, ctx.target.name) ?? [];
    const order = ctx.givenColumns.length > 0 ? ctx.givenColumns.map((name) => all.find((column) => column.name === name)).filter((column): column is ColumnInfo => column !== undefined) : all;
    const column = order[ctx.itemIndex];
    if (column === undefined) return;
    out.add({ text: literalFor(typeFamily(column.type)), kind: 'hint', detail: `${column.name} ${dataType(column)}`, documentation: `value for ${ctx.target.label}.${column.name}`, tier: 0 });
  }

  private fillOperator(ctx: SqlCursorContext, out: Collector, clause: string): void {
    const rank = (words: readonly string[], tier: number): void => words.forEach((text, index) => out.add({ text, kind: 'keyword', tier: tier + index / 100 }));
    if (ctx.caseState === 'WHEN') rank(['THEN', 'AND', 'OR', ...COMPARISON_WORDS], 1);
    else if (ctx.caseState === 'THEN') rank(['WHEN', 'ELSE', 'END'], 1);
    else if (ctx.caseState === 'ELSE') rank(['END'], 1);
    else if (ctx.caseState === 'CASE') rank(['WHEN'], 1);
    else {
      if (BOOLEAN_CLAUSES.has(clause) || ctx.insideParen) { rank(COMPARISON_OPERATORS, 1); rank(['AND', 'OR', ...COMPARISON_WORDS], 2); }
      if (clause === 'SELECT' && !ctx.insideParen) out.add({ text: 'AS', kind: 'keyword', tier: 3 });
      if (clause === 'ORDER') rank(['ASC', 'DESC', 'NULLS FIRST', 'NULLS LAST'], 2);
      if (clause === 'SET' && !ctx.insideParen) out.add({ text: ',', kind: 'keyword', tier: 9 });
      if (!ctx.insideParen) rank(CLAUSE_FOLLOWERS[clause] ?? [], 4);
      if (ctx.insideParen && clause !== 'SELECT') out.add({ text: ')', kind: 'keyword', tier: 9 });
    }
  }

  private fillUnscopedColumns(ctx: SqlCursorContext, out: Collector): void {
    const current = this.metadata.currentSchema();
    for (const relation of this.metadata.relations(current).filter((entry) => entry.kind !== 'SYNONYM').slice(0, 60)) {
      for (const column of this.columnsOf(current, relation.name) ?? []) out.add({ text: column.name, kind: 'column', detail: `${dataType(column)} — ${relation.name}`, tier: 5 });
    }
  }

  private tablesNamed(key: string): readonly { schema: string; name: string }[] {
    const current = this.metadata.currentSchema();
    const relations = this.metadata.relations(current).filter((entry) => entry.kind !== 'SYNONYM').map((entry) => entry.name);
    const exact = relations.filter((name) => name === key || name === `${key}S` || name === `${key}ES` || `${name}S` === key);
    const found = exact.length > 0 ? exact : relations.filter((name) => key.length >= 3 && (name.startsWith(key) || key.startsWith(name.replace(/E?S$/, ''))));
    return found.slice(0, 3).map((name) => ({ schema: current, name }));
  }

  private fillFunctions(ctx: SqlCursorContext, out: Collector): void {
    const aggregatesAllowed = AGGREGATE_CLAUSES.has(this.clauseOf(ctx));
    for (const fn of this.metadata.functions()) {
      if (fn.kind !== 'NORMAL' && !aggregatesAllowed) continue;
      out.add({ text: fn.name, kind: 'function', tier: 5, detail: `${fn.kind.toLowerCase()} → ${fn.returns}`, documentation: fn.signature === undefined ? fn.description : `${fn.signature} — ${fn.description}` });
    }
  }

  private fillSequences(out: Collector): void {
    this.metadata.sequences(this.metadata.currentSchema()).forEach((name) => {
      out.add({ text: `${name}.NEXTVAL`, kind: 'sequence', tier: 3 });
      out.add({ text: `${name}.CURRVAL`, kind: 'sequence', tier: 4 });
    });
  }

  private fillRelations(ctx: SqlCursorContext, out: Collector): void {
    const current = this.metadata.currentSchema();
    if (this.clauseOf(ctx) === 'JOIN') this.fillLinkedRelations(ctx, out, current);
    this.unqualifiedRelations().forEach((relation) => out.add({ text: relation.name, kind: relation.kind === 'VIEW' ? 'view' : relation.kind === 'SYNONYM' ? 'synonym' : 'table', detail: `${relation.scope === 'PUBLIC' ? 'PUBLIC ' : ''}${relation.kind}${relation.rows === undefined ? '' : ` · ${relation.rows} rows`} — ${current}`, tier: 1 }));
    this.metadata.schemas().forEach((schema) => out.add({ text: schema, kind: 'schema', tier: 3 }));
    if (ctx.typing !== '' && !this.writesRelation(ctx)) this.metadata.dictionaryViews().forEach((name) => out.add({ text: name, kind: 'view', tier: 4, detail: 'data dictionary view', documentation: this.metadata.dictionaryViewComment?.(name) || 'data dictionary view' }));
  }

  private writesRelation(ctx: SqlCursorContext): boolean {
    const clause = this.clauseOf(ctx);
    return clause === 'INTO' || clause === 'UPDATE' || (clause === 'FROM' && ctx.statementKind === 'DELETE' && ctx.clauseWords.length === 1);
  }

  private fillLinkedRelations(ctx: SqlCursorContext, out: Collector, current: string): void {
    const taken = new Set(ctx.relations.map((relation) => (relation.alias ?? relation.name).toLowerCase()));
    const aliasFor = (table: string): string => {
      for (let length = 1; length <= table.length; length++) {
        const candidate = table.slice(0, length).toLowerCase();
        if (!taken.has(candidate)) return candidate;
      }
      return `${table.toLowerCase()}1`;
    };
    const offer = (table: string, on: string, from: RelationRef): void => {
      const alias = aliasFor(table);
      out.add({ text: table, kind: 'table', tier: 0, detail: `foreign key — ${from.label}` });
      out.add({ text: `${table} ${alias} ON ${on.replace('@', alias)}`, kind: 'snippet', tier: 0.5, detail: `join on foreign key — ${from.label}` });
    };
    const known = this.metadata.relations(current);
    for (const relation of ctx.relations.filter((candidate) => candidate.virtualColumns === null)) {
      const label = relation.label;
      for (const key of this.metadata.foreignKeys(relation.schema ?? current, relation.name)) {
        offer(key.refTable, key.columns.map((column, index) => `${label}.${column} = @.${key.refColumns[index]}`).join(' AND '), relation);
      }
      for (const other of known) {
        for (const key of this.metadata.foreignKeys(current, other.name)) {
          if (key.refTable !== relation.name) continue;
          offer(other.name, key.columns.map((column, index) => `@.${column} = ${label}.${key.refColumns[index]}`).join(' AND '), relation);
        }
      }
    }
  }

  private fillQualified(ctx: SqlCursorContext, out: Collector): void {
    const first = ctx.qualifier[0].replace(/^"|"$/g, '');
    const key = first.startsWith('"') ? first : first.toUpperCase();
    if (ctx.qualifier.length === 1) {
      const scoped = ctx.relations.find((relation) => (relation.alias ?? relation.name) === key) ?? ctx.relations.find((relation) => relation.name === key);
      if (scoped !== undefined) {
        const scopedColumns = this.relationColumns(scoped);
        scopedColumns.forEach(({ name, detail, documentation }) => out.add({ text: name, kind: 'column', detail, documentation, tier: 1 }));
        if (scopedColumns.length > 0) out.add({ text: '*', kind: 'keyword', tier: 2, detail: 'all columns' });
        return;
      }
      if (this.metadata.schemas().includes(key)) {
        this.metadata.relations(key).forEach((relation) => out.add({ text: relation.name, kind: relation.kind === 'VIEW' ? 'view' : 'table', detail: `${relation.kind} — ${key}`, tier: 1 }));
        return;
      }
      const sequenceHit = this.metadata.sequences(this.metadata.currentSchema()).includes(key);
      if (sequenceHit) { ['NEXTVAL', 'CURRVAL'].forEach((text, rank) => out.add({ text, kind: 'sequence', tier: 1 + rank / 10 })); return; }
      if (ctx.relations.length === 0) {
        for (const table of this.tablesNamed(key)) {
          (this.columnsOf(table.schema, table.name) ?? []).forEach((column) => out.add({ text: column.name, kind: 'column', detail: `${dataType(column)} — ${table.name}`, tier: 1 }));
        }
        return;
      }
      const direct = this.columnsOf(null, key);
      if (direct !== null && ctx.relations.some((relation) => relation.name === key)) direct.forEach((column) => out.add({ text: column.name, kind: 'column', detail: dataType(column), tier: 1 }));
      return;
    }
    const table = ctx.qualifier[1].replace(/^"|"$/g, '').toUpperCase();
    (this.columnsOf(key, table) ?? []).forEach((column) => out.add({ text: column.name, kind: 'column', detail: dataType(column), tier: 1 }));
  }

  private fillTargetColumns(ctx: SqlCursorContext, out: Collector, excludeGiven: boolean): void {
    if (ctx.target === null) return;
    const taken = new Set(excludeGiven ? ctx.givenColumns : []);
    const writable = ctx.target.virtualColumns === null
      ? this.metadata.writableColumns?.(ctx.target.schema ?? this.metadata.currentSchema(), ctx.target.name, excludeGiven ? 'INSERT' : 'UPDATE') ?? null
      : null;
    const columns = writable === null
      ? this.relationColumns(ctx.target)
      : writable.map((column) => ({ name: column.name, detail: `${dataType(column)} — ${ctx.target?.label ?? ''}${column.primaryKey ? ' · PK' : ''}`, documentation: `${ctx.target?.label ?? ''}.${column.name} ${dataType(column)}` }));
    columns.forEach(({ name, detail, documentation }) => { if (!taken.has(name)) out.add({ text: name, kind: 'column', detail, documentation, tier: 1 }); });
  }

  private fillJoinConditions(ctx: SqlCursorContext, out: Collector): void {
    const join = ctx.join;
    if (join === null) return;
    const label = (relation: RelationRef): string => relation.label;
    const pairs: string[] = [];
    const link = (child: RelationRef, parent: RelationRef): void => {
      const keys = this.metadata.foreignKeys(child.schema ?? this.metadata.currentSchema(), child.name);
      for (const key of keys) {
        if (key.refTable !== parent.name) continue;
        pairs.push(key.columns.map((column, index) => `${label(child)}.${column} = ${label(parent)}.${key.refColumns[index]}`).join(' AND '));
      }
    };
    link(join.right, join.left);
    link(join.left, join.right);
    pairs.forEach((text) => out.add({ text, kind: 'snippet', tier: 0, detail: 'foreign key join' }));
    if (pairs.length === 0) {
      const left = new Set(this.relationColumns(join.left).map((column) => column.name));
      for (const column of this.relationColumns(join.right)) {
        if (left.has(column.name)) out.add({ text: `${label(join.left)}.${column.name} = ${label(join.right)}.${column.name}`, kind: 'snippet', tier: 1, detail: 'common column' });
      }
    }
  }
}
