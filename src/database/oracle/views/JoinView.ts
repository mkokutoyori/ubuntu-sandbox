import type { Expression, IdentifierExpr, JoinClause, SelectItem, SelectStatement, TableReference } from '../../engine/parser/ASTNode';
import type { ViewMeta } from '../../engine/storage/BaseStorage';
import type { OracleStorage } from '../OracleStorage';
import { identifiersIn } from '../naming/OuterJoinMarks';
import { conjunctsOf } from '../plan/PredicateText';
import { mentionsRownum, mentionsWindow } from './UpdatableView';

export type AggregateDetector = (query: SelectStatement) => boolean;

export interface BaseTable {
  readonly schema: string;
  readonly table: string;
}

export interface BaseColumn {
  readonly path: string;
  readonly column: string;
}

export interface JoinedColumn {
  readonly name: string;
  readonly source: Expression;
  readonly base: BaseColumn | null;
}

interface Source {
  readonly alias: string;
  readonly reference: TableReference;
  readonly columns: readonly JoinedColumn[];
  readonly keys: readonly (readonly string[])[];
  readonly tables: ReadonlyMap<string, BaseTable>;
  readonly block: JoinView | null;
}

interface Equality {
  readonly left: { readonly alias: string; readonly column: string };
  readonly right: { readonly alias: string; readonly column: string };
}

const ROW_ADDRESS = 'ROW_ADDRESS$';
const upper = (text: string): string => text.toUpperCase();
const identifier = (table: string | undefined, name: string, position: Expression['position']): IdentifierExpr => ({ type: 'Identifier', table, name, position });

const aliasOf = (reference: TableReference): string => upper((reference as { alias?: string }).alias ?? (reference as { name?: string }).name ?? '');
const outputName = ({ alias, expr, sourceText }: SelectItem): string => upper(alias ?? (expr.type === 'Identifier' ? expr.name : sourceText ?? ''));

class SourceReader {
  constructor(private readonly storage: OracleStorage, private readonly hasAggregate: AggregateDetector) {}

  read(reference: TableReference, schema: string): Source {
    const alias = aliasOf(reference);
    if (reference.type === 'SubqueryTableRef' && reference.pivot === undefined) return this.queried(alias, reference, reference.query, schema, undefined);
    if (reference.type !== 'TableRef' || reference.dbLink !== undefined || reference.pivot !== undefined) return { alias, reference, columns: [], keys: [], tables: new Map(), block: null };
    const owner = upper(reference.schema ?? schema);
    const name = upper(reference.name);
    const view = this.storage.getViewMeta(owner, name);
    if (view?.queryAST !== undefined) return this.queried(alias, reference, view.queryAST as SelectStatement, view.schema, view);
    const meta = this.storage.getTableMeta(owner, name);
    const named = (reference as { alias?: string }).alias ?? reference.name;
    return {
      alias, reference, block: null,
      columns: (meta?.columns ?? []).map(column => ({ name: upper(column.name), source: identifier(named, column.name, reference.position), base: { path: alias, column: upper(column.name) } })),
      keys: [
        ...(meta?.constraints ?? []).filter(constraint => (constraint.type === 'PRIMARY_KEY' || constraint.type === 'UNIQUE') && constraint.enabled !== false).map(({ columns }) => columns.map(upper)),
        ...(meta === undefined ? [] : this.storage.getIndexes(owner, name)).filter(index => index.unique).map(({ columns }) => columns.map(upper)),
      ],
      tables: meta === undefined ? new Map() : new Map([[alias, { schema: owner, table: name }]]),
    };
  }

  block(query: SelectStatement, schema: string, view: ViewMeta | undefined, grouped = false): JoinView | null {
    if (view?.withReadOnly === true || query.distinct || query.setOp || query.connectBy || query.withClause || !query.from?.length) return null;
    if (!grouped && (query.groupBy?.length || query.having || this.hasAggregate(query))) return null;
    if (mentionsRownum(query.columns) || mentionsRownum(query.where)) return null;
    const sources = [...query.from, ...(query.joins ?? []).map(({ table }) => table)].map(reference => this.read(reference, schema));
    return new JoinView(query, sources, view?.columns, view?.withCheckOption === true);
  }

  private queried(alias: string, reference: TableReference, query: SelectStatement, schema: string, view: ViewMeta | undefined): Source {
    const block = this.block(query, schema, view);
    const named = (reference as { alias?: string }).alias ?? (reference as { name?: string }).name;
    const outside = (name: string): Expression => identifier(named, name, reference.position);
    if (block !== null) {
      const visible = block.columns.map(({ name, base }) => ({ name, source: outside(name), base: base === null ? null : { ...base, path: `${alias}/${base.path}` } }));
      return {
        alias, reference, block, columns: visible,
        keys: block.visibleKeys(),
        tables: new Map([...block.preserved].map(([path, table]) => [`${alias}/${path}`, table])),
      };
    }
    const names = view?.columns?.map(upper) ?? query.columns.map(outputName);
    const wholeKey = query.distinct ? names : (query.groupBy ?? []).map(expr => (expr.type === 'Identifier' ? names[query.columns.findIndex(({ expr: item }) => item.type === 'Identifier' && upper(item.name) === upper(expr.name))] : undefined));
    return {
      alias, reference, block: null, tables: new Map(),
      columns: names.map(name => ({ name, source: outside(name), base: { path: alias, column: name } })),
      keys: wholeKey.length === 0 || wholeKey.includes(undefined) ? [] : [wholeKey as string[]],
    };
  }
}

export class JoinView {
  readonly columns: readonly JoinedColumn[];
  readonly preserved: ReadonlyMap<string, BaseTable>;
  private readonly equalities: readonly Equality[];
  private readonly optional: ReadonlySet<string>;
  private readonly sameRow: ReadonlyMap<string, string>;

  static of(view: ViewMeta, storage: OracleStorage, hasAggregate: AggregateDetector, grouped = false): JoinView | null {
    const query = view.queryAST as SelectStatement | undefined;
    const block = query === undefined ? null : new SourceReader(storage, hasAggregate).block(query, view.schema, view, grouped);
    if (block === null) return null;
    return block.sources.length > 1 || block.sources[0].reference.type === 'SubqueryTableRef' || block.sources[0].block?.joins === true ? block : null;
  }

  constructor(readonly query: SelectStatement, private readonly sources: readonly Source[], names: readonly string[] | undefined, private readonly checked: boolean) {
    this.optional = this.optionalAliases();
    this.equalities = this.equalitiesWritten();
    this.sameRow = this.aliasesOfOneRow();
    this.columns = query.columns.flatMap(item => this.selected(item)).map((column, index) => (names?.[index] === undefined ? column : { ...column, name: upper(names[index]) }));
    this.preserved = new Map(sources.filter(source => this.keepsItsRows(source)).flatMap(source => [...source.tables].filter(([path]) => this.canonical(path) === path)));
  }

  get joins(): boolean {
    return this.sources.length > 1 || this.sources.some(({ block }) => block?.joins === true);
  }

  get usesWindows(): boolean {
    return mentionsWindow(this.query.columns);
  }

  get declaredWritable(): ReadonlySet<string> {
    const written = [...this.sources.flatMap(({ tables }) => [...tables.values()])].map(({ schema, table }) => `${schema}.${table}`);
    return new Set(this.columns.filter(({ base }) => {
      const table = base === null ? undefined : this.preserved.get(base.path);
      return table !== undefined && !(this.checked && (this.joinsOn(base!) || written.filter(name => name === `${table.schema}.${table.table}`).length > 1));
    }).map(({ name }) => name));
  }

  get refusesInsert(): boolean {
    return this.checked && new Set([...this.sources.map(({ alias }) => this.canonical(alias))]).size > 1;
  }

  joinsOn({ path, column }: BaseColumn): boolean {
    return this.checked && this.equalities.some(({ left, right }) => this.canonical(left.alias) !== this.canonical(right.alias)
      && [left, right].some(side => { const base = this.columnOf(side.alias, side.column)?.base; return base !== null && base?.path === path && base.column === column; }));
  }

  visibleKeys(): string[][] {
    return this.sources.filter(source => this.keepsItsRows(source)).flatMap(source => source.keys.flatMap((key) => {
      const shown = key.map(part => this.columns.find(({ source: expr }) => {
        const found = expr.type === 'Identifier' ? this.resolved(expr) : null;
        return found !== null && this.canonical(found.alias) === this.canonical(source.alias) && found.column === part;
      })?.name);
      return shown.includes(undefined) ? [] : [shown as string[]];
    }));
  }

  baseOf(expr: IdentifierExpr): BaseColumn | null {
    const found = this.resolved(expr);
    return found === null ? null : this.columnOf(found.alias, found.column)?.base ?? null;
  }

  selecting(path: string, items: (rowAddress: Expression) => SelectItem[], where: Expression | undefined): SelectStatement {
    const [alias, inside] = path.includes('/') ? [path.slice(0, path.indexOf('/')), path.slice(path.indexOf('/') + 1)] : [path, null];
    const { position } = this.query;
    const pointed = (reference: TableReference): TableReference => (inside === null || aliasOf(reference) !== alias ? reference
      : { type: 'SubqueryTableRef', position, alias: (reference as { alias?: string }).alias ?? (reference as { name: string }).name, query: this.source(alias)!.block!.withRowAddress(inside) });
    const written = this.source(alias)!.reference as { alias?: string; name?: string };
    return {
      type: 'SelectStatement', position,
      columns: items(identifier(written.alias ?? written.name, inside === null ? 'ROWID' : ROW_ADDRESS, position)),
      from: this.query.from?.map(pointed),
      joins: this.query.joins?.map(join => ({ ...join, table: pointed(join.table) })),
      where,
    };
  }

  guardsOf(path: string): SelectStatement[] {
    const at = path.indexOf('/');
    const inner = at < 0 ? [] : this.source(path.slice(0, at))?.block?.guardsOf(path.slice(at + 1)) ?? [];
    return this.checked ? [...inner, this.selecting(path, address => [{ type: 'SelectItem', position: address.position, expr: address }], this.query.where)] : inner;
  }

  private withRowAddress(path: string): SelectStatement {
    const { position } = this.query;
    return this.selecting(path, address => [
      ...this.columns.map(({ name, source }) => ({ type: 'SelectItem' as const, position, expr: source, alias: name })),
      { type: 'SelectItem', position, expr: address, alias: ROW_ADDRESS },
    ], this.query.where);
  }

  private source(alias: string): Source | undefined {
    return this.sources.find(candidate => candidate.alias === alias);
  }

  private columnOf(alias: string, name: string): JoinedColumn | undefined {
    const found = this.source(alias)?.columns.find(column => column.name === name);
    return found?.base ? { ...found, base: { ...found.base, path: this.canonical(found.base.path) } } : found;
  }

  private canonical(path: string): string {
    return this.sameRow?.get(path) ?? path;
  }

  private resolved({ table, name }: IdentifierExpr): { alias: string; column: string } | null {
    const column = upper(name);
    if (table !== undefined) return this.source(upper(table)) === undefined ? null : { alias: upper(table), column };
    const shared = (this.query.joins ?? []).findIndex(join => this.sharedColumns(join).includes(column));
    if (shared >= 0) {
      const { joinType, table: joined } = this.query.joins![shared];
      if (joinType === 'FULL') return null;
      if (joinType !== 'LEFT') return { alias: aliasOf(joined), column };
    }
    const owner = this.sources.find(({ columns }) => columns.some(candidate => candidate.name === column));
    return owner === undefined ? null : { alias: owner.alias, column };
  }

  private sharedColumns(join: JoinClause): string[] {
    if (join.using !== undefined) return join.using.map(upper);
    if (join.natural !== true) return [];
    const at = this.sources.findIndex(({ reference }) => reference === join.table);
    const before = new Set(this.sources.slice(0, at).flatMap(({ columns }) => columns.map(({ name }) => name)));
    return this.sources[at].columns.map(({ name }) => name).filter(name => before.has(name));
  }

  private selected(item: SelectItem): JoinedColumn[] {
    const { expr } = item;
    if (expr.type === 'Star') {
      const shown = expr.table === undefined ? this.sources : this.sources.filter(({ alias }) => alias === upper(expr.table!));
      const shared = expr.table === undefined ? (this.query.joins ?? []).flatMap(join => this.sharedColumns(join)) : [];
      const once = [...new Set(shared)].map((name) => {
        const source = identifier(undefined, name, expr.position);
        return { name, source, base: this.writtenBase(source) };
      });
      return [...once, ...shown.flatMap(({ alias, columns }) => columns.filter(({ name }) => !shared.includes(name)).map(({ name, source }) => ({ name, source, base: this.throughFullJoin() ? null : this.columnOf(alias, name)!.base })))];
    }
    return [{ name: outputName(item), source: expr, base: expr.type === 'Identifier' ? this.writtenBase(expr) : null }];
  }

  private writtenBase(expr: IdentifierExpr): BaseColumn | null {
    return this.throughFullJoin() ? null : this.baseOf(expr);
  }

  private throughFullJoin(): boolean {
    return (this.query.joins ?? []).some(({ joinType }) => joinType === 'FULL');
  }

  private optionalAliases(): Set<string> {
    const optional = new Set(identifiersIn(this.query.where).filter(({ outerJoin }) => outerJoin === true).flatMap(written => this.resolved(written)?.alias ?? []));
    const before = (this.query.from ?? []).map(aliasOf);
    for (const { joinType, table } of this.query.joins ?? []) {
      if (joinType === 'LEFT' || joinType === 'FULL') optional.add(aliasOf(table));
      if (joinType === 'RIGHT' || joinType === 'FULL') before.forEach(alias => optional.add(alias));
      before.push(aliasOf(table));
    }
    return optional;
  }

  private equalitiesWritten(): Equality[] {
    const joins = this.query.joins ?? [];
    const written = [...conjunctsOf(this.query.where), ...joins.flatMap(({ on }) => conjunctsOf(on))].flatMap((condition) => {
      if (condition.type !== 'BinaryExpr' || condition.operator !== '=' || condition.left.type !== 'Identifier' || condition.right.type !== 'Identifier') return [];
      const [left, right] = [this.resolved(condition.left), this.resolved(condition.right)];
      return left === null || right === null ? [] : [{ left, right }];
    });
    const shared = joins.flatMap(join => this.sharedColumns(join).flatMap((column) => {
      const owner = this.sources.find(({ columns }) => columns.some(({ name }) => name === column));
      return owner === undefined ? [] : [{ left: { alias: owner.alias, column }, right: { alias: aliasOf(join.table), column } }];
    }));
    return [...written, ...shared];
  }

  private equatedTo(alias: string, reached: ReadonlySet<string>): Set<string> {
    return new Set(this.equalities.flatMap(({ left, right }) => [[left, right], [right, left]].flatMap(([mine, other]) => (mine.alias === alias && reached.has(other.alias) ? [mine.column] : []))));
  }

  private keepsItsRows(source: Source): boolean {
    if (this.optional.has(source.alias)) return false;
    const reached = new Set([source.alias]);
    for (let before = 0; before !== reached.size;) {
      before = reached.size;
      for (const { alias, keys } of this.sources) {
        const equated = this.equatedTo(alias, reached);
        if (keys.some(key => key.every(column => equated.has(column)))) reached.add(alias);
      }
    }
    return reached.size === this.sources.length;
  }

  private aliasesOfOneRow(): Map<string, string> {
    const same = new Map<string, string>();
    this.sources.forEach((source, at) => {
      const table = source.block === null ? source.tables.get(source.alias) : undefined;
      if (table === undefined || this.optional.has(source.alias)) return;
      const first = this.sources.slice(0, at).find((earlier) => {
        const other = earlier.block === null ? earlier.tables.get(earlier.alias) : undefined;
        return other?.schema === table.schema && other.table === table.table && !this.optional.has(earlier.alias) && source.keys.some(key => key.every(column => this.equalities.some(({ left, right }) =>
          left.column === column && right.column === column && [left.alias, right.alias].includes(source.alias) && [left.alias, right.alias].includes(earlier.alias))));
      });
      if (first !== undefined) same.set(source.alias, same.get(first.alias) ?? first.alias);
    });
    return same;
  }
}
