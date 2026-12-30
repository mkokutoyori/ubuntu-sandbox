import type { Expression } from '../../engine/parser/ASTNode';

export interface MentionedColumns {
  readonly all: boolean;
  readonly byName: ReadonlySet<string>;
  readonly byTable: ReadonlyMap<string, ReadonlySet<string>>;
  readonly starredTables: ReadonlySet<string>;
}

type Visitor = (node: { type: string; table?: string; name?: string }) => void;

function visit(node: unknown, visitor: Visitor): void {
  if (node === null || typeof node !== 'object' || node instanceof Date) return;
  if (Array.isArray(node)) { node.forEach(item => visit(item, visitor)); return; }
  const { type, name, args } = node as { type?: string; name?: string; args?: unknown[] };
  if (type === 'FunctionCall' && name?.toUpperCase() === 'COUNT' && (args?.[0] as { type?: string } | undefined)?.type === 'Star') return;
  if (type !== undefined) visitor(node as { type: string });
  Object.values(node).forEach(value => visit(value, visitor));
}

export function mentionedColumns(node: unknown): MentionedColumns {
  const byName = new Set<string>();
  const byTable = new Map<string, Set<string>>();
  const starredTables = new Set<string>();
  let all = false;
  visit(node, ({ type, table, name }) => {
    if (type === 'Star') { if (table === undefined) all = true; else starredTables.add(table.toUpperCase()); }
    if (type !== 'Identifier' || name === undefined) return;
    if (table === undefined) { byName.add(name.toUpperCase()); return; }
    const columns = byTable.get(table.toUpperCase()) ?? new Set<string>();
    byTable.set(table.toUpperCase(), columns.add(name.toUpperCase()));
  });
  return { all, byName, byTable, starredTables };
}

export function neededColumns(mentioned: MentionedColumns, alias: string, columns: readonly string[]): ReadonlySet<string> | null {
  if (mentioned.all || mentioned.starredTables.has(alias)) return null;
  const qualified = mentioned.byTable.get(alias);
  return new Set(columns.filter(column => mentioned.byName.has(column) || qualified?.has(column) === true));
}

export function containsQuery(expr: Expression): boolean {
  let found = false;
  visit(expr, ({ type }) => { found ||= type === 'SelectStatement'; });
  return found;
}

export function mapIdentifiers(expr: Expression, change: (identifier: Expression & { type: 'Identifier' }) => Expression): Expression {
  const mapped = (node: unknown): unknown => {
    if (node === null || typeof node !== 'object' || node instanceof Date) return node;
    if (Array.isArray(node)) return node.map(mapped);
    const { type } = node as { type?: string };
    if (type === 'SelectStatement') return node;
    if (type === 'Identifier') return change(node as Expression & { type: 'Identifier' });
    return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, mapped(value)]));
  };
  return mapped(expr) as Expression;
}

export function tablesOf(expr: Expression): ReadonlySet<string> {
  return new Set(mentionedColumns(expr).byTable.keys());
}
