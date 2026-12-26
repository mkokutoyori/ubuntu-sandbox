import type { CTEDefinition, SelectStatement, TableRef, WithClause } from '../../engine/parser/ASTNode';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailureAt } from '../OracleFailure';

const FACTORED_SCHEMA = '__CTE__';

export const factoredSchemaAt = (depth: number): string => (depth === 0 ? FACTORED_SCHEMA : `${FACTORED_SCHEMA}${depth}`);
export const isFactoredSchema = (schema: string): boolean => schema.startsWith(FACTORED_SCHEMA);

type Fields = Readonly<Record<string, unknown>>;

const isPlainObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;

const without = (names: ReadonlySet<string>, hidden: readonly string[]): ReadonlySet<string> => new Set([...names].filter(name => !hidden.includes(name)));

class FactoredNames {
  constructor(private readonly schema: string) {}

  within<T>(node: T, names: ReadonlySet<string>): T {
    if (names.size === 0) return node;
    if (Array.isArray(node)) {
      const changed = node.map(item => this.within(item as unknown, names));
      return changed.some((item, at) => item !== node[at]) ? changed as T : node;
    }
    if (!isPlainObject(node)) return node;
    const visible = node.type === 'SelectStatement' && node.withClause !== undefined ? without(names, definedIn(node.withClause as WithClause)) : names;
    const changes = Object.entries(node).flatMap(([field, value]) => {
      const changed = field === 'withClause' && value !== undefined ? this.definitions(value as WithClause, names) : this.within(value, visible);
      return changed === value ? [] : [[field, changed] as const];
    });
    const factored = node.type === 'TableRef' && node.schema === undefined && node.dbLink === undefined && names.has(String(node.name).toUpperCase());
    if (changes.length === 0 && !factored) return node;
    return { ...node, ...Object.fromEntries(changes), ...(factored ? { schema: this.schema } : {}) } as T;
  }

  private definitions(clause: WithClause, names: ReadonlySet<string>): WithClause {
    let visible = names;
    const ctes = clause.ctes.map((cte) => {
      const query = this.within(cte.query, without(visible, [cte.name.toUpperCase()]));
      visible = without(visible, [cte.name.toUpperCase()]);
      return query === cte.query ? cte : { ...cte, query };
    });
    return ctes.every((cte, at) => cte === clause.ctes[at]) ? clause : { ...clause, ctes };
  }
}

function* namedTables(node: unknown, names: ReadonlySet<string>): Generator<TableRef> {
  if (Array.isArray(node)) { for (const item of node) yield* namedTables(item, names); return; }
  if (!isPlainObject(node)) return;
  if (node.type === 'TableRef' && node.schema === undefined && names.has(String(node.name).toUpperCase())) yield node as unknown as TableRef;
  const visible = node.type === 'SelectStatement' && node.withClause !== undefined ? without(names, definedIn(node.withClause as WithClause)) : names;
  for (const value of Object.values(node)) yield* namedTables(value, visible);
}

const firstNamed = (node: unknown, name: string): TableRef | undefined => namedTables(node, new Set([name])).next().value ?? undefined;
const readsDirectly = ({ from, joins }: SelectStatement, name: string): boolean =>
  [...from ?? [], ...(joins ?? []).map(({ table }) => table)].some(table => table.type === 'TableRef' && table.schema === undefined && table.name.toUpperCase() === name);

export interface RecursiveQuery {
  readonly anchor: SelectStatement;
  readonly step: SelectStatement;
}

export function recursiveQuery({ name, query }: CTEDefinition): RecursiveQuery | null {
  const upper = name.toUpperCase();
  if (query.setOp?.op !== 'UNION_ALL' || query.setOp.right.setOp !== undefined) return null;
  const branches = [{ ...query, setOp: undefined }, query.setOp.right];
  const step = branches.find(branch => readsDirectly(branch, upper));
  return step === undefined ? null : { anchor: branches.find(branch => branch !== step)!, step };
}

export function requireSoundFactoring(ctes: readonly CTEDefinition[]): void {
  ctes.forEach((cte, at) => {
    const name = cte.name.toUpperCase();
    const itself = firstNamed(cte.query, name);
    if (itself !== undefined) {
      const { setOp } = cte.query;
      const refused = (cte.columns?.length ?? 0) === 0 ? ORACLE_ERRORS.ORA_32039
        : setOp?.op !== 'UNION_ALL' ? ORACLE_ERRORS.ORA_32040
          : setOp.right.setOp !== undefined ? ORACLE_ERRORS.ORA_32041
            : recursiveQuery(cte) === null ? ORACLE_ERRORS.ORA_32042 : null;
      if (refused !== null) throw oracleFailureAt(itself.position.offset, refused);
    }
    const later = ctes.slice(at + 1).map(({ name: following }) => following.toUpperCase()).filter(following => following !== name);
    const [early] = namedTables(cte.query, new Set(later));
    if (early !== undefined) throw oracleFailureAt(early.position.offset, ORACLE_ERRORS.ORA_32031);
  });
}

const definedIn = (clause: WithClause): string[] => clause.ctes.map(({ name }) => name.toUpperCase());

export function readingFactoredQueries(query: SelectStatement, names: readonly string[], schema: string): SelectStatement {
  return new FactoredNames(schema).within(query, new Set(names));
}
