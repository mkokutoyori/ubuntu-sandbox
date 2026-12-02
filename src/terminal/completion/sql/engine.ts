import { analyseCursor, type RelationRef, type SqlCursorContext } from './scope';
import { matchScore } from './fuzzy';
import type { ColumnInfo, CompletionItem, SqlMetadata } from './types';

export interface SqlCompletion {
  readonly start: number;
  readonly items: readonly CompletionItem[];
}

const FROM_FOLLOWERS = ['WHERE', 'GROUP BY', 'ORDER BY', 'HAVING', 'JOIN', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN', 'CROSS JOIN', 'UNION', 'UNION ALL', 'MINUS', 'INTERSECT', 'FETCH FIRST', 'CONNECT BY', 'START WITH'];
const EXPRESSION_KEYWORDS = ['AND', 'OR', 'NOT', 'IN', 'LIKE', 'BETWEEN', 'IS NULL', 'IS NOT NULL', 'EXISTS', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'GROUP BY', 'ORDER BY', 'HAVING', 'UNION', 'FETCH FIRST'];
const SELECT_KEYWORDS = ['DISTINCT', 'FROM', 'CASE', 'AS', 'ALL'];
const STATEMENT_KEYWORDS = ['SELECT', 'INSERT INTO', 'UPDATE', 'DELETE FROM', 'MERGE INTO', 'WITH', 'CREATE', 'ALTER', 'DROP', 'GRANT', 'REVOKE', 'TRUNCATE TABLE', 'COMMIT', 'ROLLBACK', 'DESCRIBE', 'EXPLAIN PLAN FOR'];

const dataType = (column: ColumnInfo): string => column.type + (column.nullable ? '' : ' NOT NULL');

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

  complete(text: string): SqlCompletion | null {
    const ctx = analyseCursor(text, { columnsOf: (schema, name) => this.columnNames(schema, name) });
    if (ctx === null) return null;
    const collector = new Collector(ctx.typing);
    this.fill(ctx, collector);
    return { start: ctx.typingStart, items: collector.result() };
  }

  private columnNames(schema: string | null, name: string): readonly string[] | null {
    const columns = this.columnsOf(schema, name);
    return columns === null ? null : columns.map((column) => column.name);
  }

  private columnsOf(schema: string | null, name: string): readonly ColumnInfo[] | null {
    const owner = schema ?? this.metadata.currentSchema();
    const direct = this.metadata.columns(owner, name);
    if (direct.length > 0) return direct;
    const target = this.metadata.synonymTarget(owner, name);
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

  private relationColumns(relation: RelationRef): readonly { name: string; detail: string }[] {
    if (relation.virtualColumns !== null) return relation.virtualColumns.map((name) => ({ name, detail: relation.label }));
    const columns = this.columnsOf(relation.schema, relation.name) ?? [];
    return columns.map((column) => ({ name: column.name, detail: `${dataType(column)} — ${relation.label}${column.primaryKey ? ' · PK' : ''}` }));
  }

  private fill(ctx: SqlCursorContext, out: Collector): void {
    if (ctx.qualifier.length > 0) {
      this.fillQualified(ctx, out);
      return;
    }
    switch (ctx.expectation) {
      case 'statement-start': STATEMENT_KEYWORDS.forEach((text) => out.add({ text, kind: 'keyword', tier: 1 })); return;
      case 'relation': this.fillRelations(ctx, out); return;
      case 'by': out.add({ text: 'BY', kind: 'keyword', tier: 1 }); return;
      case 'none': if (ctx.statementKind === 'DELETE') out.add({ text: 'FROM', kind: 'keyword', tier: 1 }); return;
      case 'after-relation': {
        const followers = ctx.statementKind === 'UPDATE' ? ['SET'] : ctx.statementKind === 'INSERT' ? ['VALUES', 'SELECT'] : ctx.statementKind === 'DELETE' ? ['WHERE'] : FROM_FOLLOWERS;
        followers.forEach((text) => out.add({ text, kind: 'keyword', tier: 2 }));
        return;
      }
      case 'condition': this.fillJoinConditions(ctx, out); this.fillExpression(ctx, out, true); return;
      case 'assign-target': this.fillTargetColumns(ctx, out, false); return;
      case 'insert-columns': this.fillTargetColumns(ctx, out, true); return;
      case 'values': this.fillFunctions(out); this.fillSequences(out); return;
      case 'select-list': SELECT_KEYWORDS.forEach((text) => out.add({ text, kind: 'keyword', tier: 3 })); out.add({ text: '*', kind: 'keyword', tier: 2, detail: 'all columns' }); this.fillExpression(ctx, out, false); return;
      case 'order-by': ctx.selectAliases.forEach((text) => out.add({ text, kind: 'alias', tier: 1, detail: 'select alias' })); ['ASC', 'DESC', 'NULLS FIRST', 'NULLS LAST'].forEach((text) => out.add({ text, kind: 'keyword', tier: 4 })); this.fillExpression(ctx, out, false); return;
      default: this.fillExpression(ctx, out, false);
    }
  }

  private fillExpression(ctx: SqlCursorContext, out: Collector, joinOnly: boolean): void {
    const relations = ctx.relations.length > 0 ? ctx.relations : ctx.target !== null ? [ctx.target] : [];
    const names = new Map<string, number>();
    relations.forEach((relation) => this.relationColumns(relation).forEach(({ name }) => names.set(name, (names.get(name) ?? 0) + 1)));
    const qualify = relations.length > 1;
    for (const relation of relations) {
      const prefix = relation.label;
      for (const column of this.relationColumns(relation)) {
        const ambiguous = (names.get(column.name) ?? 0) > 1;
        out.add({ text: qualify && ambiguous ? `${prefix}.${column.name}` : column.name, kind: 'column', detail: column.detail, tier: 2 });
        if (qualify && !ambiguous) out.add({ text: `${prefix}.${column.name}`, kind: 'column', detail: column.detail, tier: 3 });
      }
    }
    relations.forEach((relation) => out.add({ text: `${relation.label}.`, kind: 'alias', detail: 'relation in scope', tier: 4 }));
    if (!joinOnly) ctx.selectAliases.forEach((text) => out.add({ text, kind: 'alias', tier: 3, detail: 'select alias' }));
    this.fillFunctions(out);
    EXPRESSION_KEYWORDS.forEach((text) => out.add({ text, kind: 'keyword', tier: 6 }));
  }

  private fillFunctions(out: Collector): void {
    for (const fn of this.metadata.functions()) out.add({ text: fn.name, kind: 'function', tier: 5, detail: `${fn.kind.toLowerCase()} → ${fn.returns}`, documentation: fn.description });
  }

  private fillSequences(out: Collector): void {
    this.metadata.sequences(this.metadata.currentSchema()).forEach((name) => {
      out.add({ text: `${name}.NEXTVAL`, kind: 'sequence', tier: 3 });
      out.add({ text: `${name}.CURRVAL`, kind: 'sequence', tier: 4 });
    });
  }

  private fillRelations(ctx: SqlCursorContext, out: Collector): void {
    const current = this.metadata.currentSchema();
    this.metadata.relations(current).forEach((relation) => out.add({ text: relation.name, kind: relation.kind === 'VIEW' ? 'view' : relation.kind === 'SYNONYM' ? 'synonym' : 'table', detail: `${relation.kind}${relation.rows === undefined ? '' : ` · ${relation.rows} rows`} — ${current}`, tier: 1 }));
    this.metadata.schemas().forEach((schema) => out.add({ text: schema, kind: 'schema', tier: 3 }));
    if (ctx.typing !== '') this.metadata.dictionaryViews().forEach((name) => out.add({ text: name, kind: 'view', tier: 4, detail: 'data dictionary view' }));
  }

  private fillQualified(ctx: SqlCursorContext, out: Collector): void {
    const first = ctx.qualifier[0].replace(/^"|"$/g, '');
    const key = first.startsWith('"') ? first : first.toUpperCase();
    if (ctx.qualifier.length === 1) {
      const scoped = ctx.relations.find((relation) => (relation.alias ?? relation.name) === key) ?? ctx.relations.find((relation) => relation.name === key);
      if (scoped !== undefined) {
        const scopedColumns = this.relationColumns(scoped);
        scopedColumns.forEach(({ name, detail }) => out.add({ text: name, kind: 'column', detail, tier: 1 }));
        if (scopedColumns.length > 0) out.add({ text: '*', kind: 'keyword', tier: 2, detail: 'all columns' });
        return;
      }
      if (this.metadata.schemas().includes(key)) {
        this.metadata.relations(key).forEach((relation) => out.add({ text: relation.name, kind: relation.kind === 'VIEW' ? 'view' : 'table', detail: `${relation.kind} — ${key}`, tier: 1 }));
        return;
      }
      const sequenceHit = this.metadata.sequences(this.metadata.currentSchema()).includes(key);
      if (sequenceHit) { ['NEXTVAL', 'CURRVAL'].forEach((text, rank) => out.add({ text, kind: 'sequence', tier: 1 + rank / 10 })); return; }
      const direct = this.columnsOf(null, key);
      if (direct !== null) direct.forEach((column) => out.add({ text: column.name, kind: 'column', detail: dataType(column), tier: 1 }));
      return;
    }
    const table = ctx.qualifier[1].replace(/^"|"$/g, '').toUpperCase();
    (this.columnsOf(key, table) ?? []).forEach((column) => out.add({ text: column.name, kind: 'column', detail: dataType(column), tier: 1 }));
  }

  private fillTargetColumns(ctx: SqlCursorContext, out: Collector, excludeGiven: boolean): void {
    if (ctx.target === null) return;
    const taken = new Set(excludeGiven ? ctx.givenColumns : []);
    this.relationColumns(ctx.target).forEach(({ name, detail }) => { if (!taken.has(name)) out.add({ text: name, kind: 'column', detail, tier: 1 }); });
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
