import type { Expression, IdentifierExpr, SelectItem, SelectStatement, TableReference } from '../../engine/parser/ASTNode';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailureAt } from '../OracleFailure';
import { conjunctsOf } from '../plan/PredicateText';
import { conjunction } from '../views/UpdatableView';

export interface NamedRelations {
  columnNames(reference: TableReference): ReadonlySet<string> | null;
  readonly sqlText: string;
}

interface MarkedCondition {
  readonly condition: Expression;
  readonly optional: string;
  readonly others: ReadonlySet<string>;
}

type Node = Readonly<Record<string, unknown>> & { readonly type?: string };

const upper = (text: string): string => text.toUpperCase();
const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null;
const isQuery = ({ type }: Node): boolean => type === 'SelectStatement' || type === 'SubqueryExpr';
const childrenOf = (node: Node): unknown[] => Object.entries(node).filter(([key]) => key !== 'position').map(([, value]) => value);
const nameOf = (reference: TableReference): string => upper((reference as { alias?: string }).alias ?? (reference as { name?: string }).name ?? '');

export function identifiersIn(node: unknown): IdentifierExpr[] {
  if (Array.isArray(node)) return node.flatMap(identifiersIn);
  if (!isNode(node) || isQuery(node)) return [];
  return node.type === 'Identifier' ? [node as unknown as IdentifierExpr] : childrenOf(node).flatMap(identifiersIn);
}

const marksIn = (node: unknown): IdentifierExpr[] => identifiersIn(node).filter(({ outerJoin }) => outerJoin === true);

function withoutMarks<T>(node: T): T {
  if (Array.isArray(node)) return node.map(withoutMarks) as T;
  if (!isNode(node) || isQuery(node)) return node;
  return Object.fromEntries(Object.entries(node).filter(([key]) => key !== 'outerJoin').map(([key, value]) => [key, key === 'position' ? value : withoutMarks(value)])) as T;
}

function offsetPastQuery(sqlText: string, from: number): number {
  let depth = 0;
  for (let at = sqlText.indexOf('(', from); at >= 0 && at < sqlText.length; at++) {
    if (sqlText[at] === '(') depth++;
    if (sqlText[at] === ')' && --depth === 0) return at + 1 + (/^\s*/.exec(sqlText.slice(at + 1))?.[0].length ?? 0);
  }
  return from;
}

class OuterJoins {
  private readonly sources: readonly TableReference[];

  constructor(private readonly statement: SelectStatement, private readonly relations: NamedRelations) {
    this.sources = statement.from ?? [];
  }

  joined(): SelectStatement {
    const { statement } = this;
    const conditions = conjunctsOf(statement.where);
    const marked = conditions.filter(condition => marksIn(condition).length > 0).map(condition => this.read(condition));
    const joining = marked.filter(({ others }) => others.size > 0);
    const optional = new Set(joining.map(({ optional: alias }) => alias));
    const kept = [...conditions.filter(condition => marksIn(condition).length === 0), ...marked.filter(({ optional: alias }) => !optional.has(alias)).map(({ condition }) => withoutMarks(condition))];
    const where = kept.reduce<Expression | undefined>((left, right) => conjunction(left, right), undefined);
    if (optional.size === 0) return { ...statement, where };
    const placed = this.sources.filter(source => !optional.has(nameOf(source)));
    const joins = this.inOrder(placed.map(nameOf), marked.filter(({ optional: alias }) => optional.has(alias)));
    const { position } = statement;
    const on = (alias: string): Expression => withoutMarks(marked.filter(condition => condition.optional === alias).map(({ condition }) => condition).reduce((left, right) => conjunction(left, right)!));
    if (this.sources.length === 2 && optional.has(nameOf(this.sources[0]))) {
      return { ...statement, from: [this.sources[0]], joins: [{ type: 'JoinClause', position, joinType: 'RIGHT', table: this.sources[1], on: on(joins[0]) }], where };
    }
    const order = [...placed.map(nameOf), ...joins];
    return {
      ...statement, from: placed, where, columns: this.sources.every((source, at) => nameOf(source) === order[at]) ? statement.columns : this.starsAsWritten(),
      joins: joins.map(alias => ({ type: 'JoinClause', position, joinType: 'LEFT', table: this.sources.find(source => nameOf(source) === alias)!, on: on(alias) })),
    };
  }

  private aliasOf({ table, name }: IdentifierExpr): string | undefined {
    if (table !== undefined) return this.sources.map(nameOf).find(alias => alias === upper(table));
    const owner = this.sources.find(source => this.relations.columnNames(source)?.has(upper(name)) === true);
    return owner === undefined ? undefined : nameOf(owner);
  }

  private read(condition: Expression): MarkedCondition {
    const marks = marksIn(condition);
    const correlated = marks.find(mark => mark.table !== undefined && this.aliasOf(mark) === undefined);
    if (correlated !== undefined) throw oracleFailureAt(correlated.position.offset + correlated.table!.length + 1, ORACLE_ERRORS.ORA_01705);
    this.refuseAlternatives(condition);
    const optional = new Set(marks.flatMap(mark => this.aliasOf(mark) ?? []));
    if (optional.size > 1) throw oracleFailureAt(condition.position.offset, ORACLE_ERRORS.ORA_01468);
    this.refuseSubqueries(condition);
    const [alias] = optional;
    const others = identifiersIn(condition).filter(({ outerJoin }) => outerJoin !== true).flatMap(written => this.aliasOf(written) ?? []);
    return { condition, optional: alias, others: new Set(others.filter(other => other !== alias)) };
  }

  private mixes(node: unknown): boolean {
    const aliases = new Set(marksIn(node).flatMap(mark => this.aliasOf(mark) ?? []));
    return aliases.size > 0 && identifiersIn(node).some((written) => { const alias = this.aliasOf(written); return alias !== undefined && !aliases.has(alias); });
  }

  private refuseAlternatives(node: unknown, within = false): void {
    if (Array.isArray(node)) { node.forEach(item => this.refuseAlternatives(item, within)); return; }
    if (!isNode(node) || isQuery(node)) return;
    const operator = node.type === 'BinaryExpr' ? upper(String(node.operator)) : '';
    const alternatives = within || operator === 'OR' || (node.type === 'InExpr' && Array.isArray(node.values));
    const compared = node.type !== 'ParenExpr' && operator !== 'OR' && operator !== 'AND';
    if (alternatives && compared && this.mixes(node)) throw oracleFailureAt((node as unknown as Expression).position.offset, ORACLE_ERRORS.ORA_01719);
    childrenOf(node).forEach(child => this.refuseAlternatives(child, alternatives));
  }

  private refuseSubqueries(node: unknown): void {
    if (Array.isArray(node)) { node.forEach(item => this.refuseSubqueries(item)); return; }
    if (!isNode(node) || isQuery(node)) return;
    const queried = [node.left, node.right, node.values].some(operand => isNode(operand) && isQuery(operand));
    if (queried && marksIn(node).length > 0) throw oracleFailureAt(offsetPastQuery(this.relations.sqlText, (node as unknown as Expression).position.offset), ORACLE_ERRORS.ORA_01799);
    childrenOf(node).forEach(child => this.refuseSubqueries(child));
  }

  private inOrder(placed: readonly string[], conditions: readonly MarkedCondition[]): string[] {
    const reached = new Set(placed);
    const waiting = this.sources.map(nameOf).filter(alias => conditions.some(({ optional }) => optional === alias));
    const ordered: string[] = [];
    while (waiting.length > 0) {
      const at = waiting.findIndex(alias => conditions.filter(({ optional }) => optional === alias).every(({ others }) => [...others].every(other => reached.has(other))));
      if (at < 0) throw oracleFailureAt(conditions[0].condition.position.offset, ORACLE_ERRORS.ORA_01416);
      const [next] = waiting.splice(at, 1);
      reached.add(next);
      ordered.push(next);
    }
    return ordered;
  }

  private starsAsWritten(): SelectItem[] {
    return this.statement.columns.flatMap(item => (item.expr.type !== 'Star' || item.expr.table !== undefined ? [item]
      : this.sources.map(source => ({ ...item, expr: { ...item.expr, table: (source as { alias?: string }).alias ?? (source as { name: string }).name } as Expression }))));
  }
}

export function withOuterJoins(statement: SelectStatement, relations: NamedRelations): SelectStatement {
  const { columns, groupBy, having, orderBy, where } = statement;
  const [misplaced] = marksIn([columns.map(({ expr }) => expr), groupBy, having, orderBy?.map(({ expr }) => expr)]);
  if (misplaced !== undefined) throw oracleFailureAt(misplaced.position.offset + (misplaced.table === undefined ? misplaced.name.length : 0), ORACLE_ERRORS.ORA_30563);
  const [written] = marksIn(where);
  if (written === undefined || statement.from === undefined) return statement;
  if ((statement.joins?.length ?? 0) > 0) throw oracleFailureAt(written.position.offset, ORACLE_ERRORS.ORA_25156);
  return new OuterJoins(statement, relations).joined();
}
