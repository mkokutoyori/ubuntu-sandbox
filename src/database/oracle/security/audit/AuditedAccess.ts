import { collectSelectColumnUsage } from '../SelectColumnUsage';
import type {
  ExplainPlanStatement, GrantStatement, IdentifierExpr, InsertStatement, MergeStatement, RevokeStatement, SelectItem, SelectStatement, Statement, TableRef,
} from '../../../engine/parser/ASTNode';
import { ALL_OBJECT_PRIVILEGES, isAllObjectPrivileges, type GrantableObjectKind } from '../objectPrivilegeKinds';
import { OBJECT_PRIVILEGE_FLAGS, TABLE_PRIVILEGE_NAMES } from '../tablePrivileges';

export interface AuditedObject {
  owner: string | null;
  name: string | null;
}

export interface AuditedAccess {
  readonly action: string;
  readonly auditedAs: string;
  readonly object: AuditedObject;
  readonly within?: SelectStatement;
}

export type RelationName = Pick<TableRef, 'schema' | 'name'>;

export interface RelationResolver {
  resolve(relation: RelationName): AuditedObject;
  viewQuery(object: AuditedObject): object | undefined;
  viewColumns(object: AuditedObject): readonly string[] | undefined;
}

interface FoundRelation {
  readonly relation: RelationName;
  readonly within: SelectStatement | undefined;
}

function relationsIn(node: unknown, found: FoundRelation[], within?: SelectStatement): void {
  if (Array.isArray(node)) {
    for (const item of node) relationsIn(item, found, within);
    return;
  }
  if (node === null || typeof node !== 'object' || node instanceof Date) return;
  const candidate = node as Partial<TableRef> & Partial<Pick<SelectStatement, 'withClause'>>;
  if (candidate.type === 'TableRef' && candidate.inlineQuery === undefined && candidate.name !== undefined) {
    found.push({ relation: candidate as TableRef, within });
    return;
  }
  const block = (node as { type?: string }).type === 'SelectStatement' ? node as SelectStatement : within;
  for (const key of Object.keys(node)) {
    if (key !== 'withClause' && key !== 'position') relationsIn((node as Record<string, unknown>)[key], found, block);
  }
  if (candidate.withClause !== undefined) relationsIn(candidate.withClause, found, block);
}

const DEEPEST_VIEW = 16;

export function namesUsedIn(block: SelectStatement | undefined): ReadonlySet<string> | null {
  if (block === undefined) return null;
  const usage = collectSelectColumnUsage(block);
  return usage.stars.size > 0 ? null : new Set([...usage.unqualified, ...[...usage.qualified.values()].flatMap(names => [...names])]);
}

function withoutUnusedColumns(query: object, wanted: ReadonlySet<string> | null, viewColumns: readonly string[] | undefined): object {
  const block = query as SelectStatement;
  if (wanted === null || block.type !== 'SelectStatement' || block.distinct || block.setOp !== undefined) return query;
  if (block.columns.some(({ expr }) => expr.type === 'Star')) {
    const columns = [...wanted].map((name): SelectItem => ({ type: 'SelectItem', position: block.position, expr: { type: 'Identifier', name } as IdentifierExpr }));
    return { ...block, columns };
  }
  const exposed = (item: SelectItem, at: number): string | undefined => viewColumns?.[at] ?? item.alias ?? (item.expr as Partial<IdentifierExpr>).name;
  return { ...block, columns: block.columns.filter((item, at) => {
    const name = exposed(item, at);
    return name === undefined || wanted.has(name.toUpperCase());
  }) };
}

function reads(node: unknown, resolver: RelationResolver, depth = 0, narrowed?: SelectStatement): AuditedAccess[] {
  const relations: FoundRelation[] = [];
  relationsIn(node, relations);
  return relations.flatMap(({ relation, within: block }) => {
    const within = block === node && narrowed !== undefined ? narrowed : block;
    const object = resolver.resolve(relation);
    const query = depth < DEEPEST_VIEW ? resolver.viewQuery(object) : undefined;
    return [...(query === undefined ? [] : reads(query, resolver, depth + 1, withoutUnusedColumns(query, namesUsedIn(within), resolver.viewColumns(object)) as SelectStatement)), { action: 'SELECT', auditedAs: 'SELECT', object, within }];
  });
}

export function relationAccesses(statement: Statement, resolver: RelationResolver): AuditedAccess[] | null {
  const written = (action: string, table: RelationName): AuditedAccess => ({ action, auditedAs: action, object: resolver.resolve(table) });
  switch (statement.type) {
    case 'SelectStatement':
      return reads(statement, resolver);
    case 'InsertStatement': {
      const { table, multi, ...sources } = statement as InsertStatement;
      const targets = multi === undefined ? [table]
        : [...multi.clauses.flatMap(clause => clause.targets), ...multi.otherwise].map(target => target.table);
      return [...targets.map(target => written('INSERT', target)), ...reads([sources, multi?.query], resolver)];
    }
    case 'UpdateStatement':
    case 'DeleteStatement': {
      const { table, ...rest } = statement;
      return [...reads(rest, resolver), written(statement.type === 'UpdateStatement' ? 'UPDATE' : 'DELETE', table)];
    }
    case 'MergeStatement': {
      const { target, ...rest } = statement as MergeStatement;
      return [
        ...(rest.whenMatched === undefined ? [] : [written('UPDATE', target)]),
        ...(rest.whenNotMatched === undefined ? [] : [written('INSERT', target)]),
        ...reads(rest, resolver),
      ];
    }
    case 'ExplainPlanStatement':
      return (relationAccesses((statement as ExplainPlanStatement).statement, resolver) ?? []).map(access => ({ ...access, action: 'EXPLAIN' }));
    default:
      return null;
  }
}

export function tableDefinitionReads(statement: Statement, resolver: RelationResolver): AuditedAccess[] {
  return statement.type === 'CreateTableStatement' ? reads((statement as { asSelect?: unknown }).asSelect, resolver) : [];
}

export function viewDefinitionReads(statement: Statement, resolver: RelationResolver): AuditedAccess[] {
  return statement.type === 'CreateViewStatement' ? reads((statement as unknown as { query: unknown }).query, resolver) : [];
}

export interface AuditedGrant {
  readonly grantee: string;
  readonly role: string | null;
  readonly systemPrivilege: string | null;
  readonly flags: string | null;
}

export function auditedGrants(
  statement: GrantStatement | RevokeStatement, isRole: (name: string) => boolean, kind: GrantableObjectKind | null,
): AuditedGrant[] {
  const granting = statement.type === 'GrantStatement';
  const names = statement.privileges.map(name => name.toUpperCase());
  const grantees = statement.grantees.map(name => name.toUpperCase());
  if (statement.objectName !== undefined) {
    const mark = !granting ? 'N' : statement.withGrantOption ? 'G' : 'Y';
    const concerned = new Set(names.flatMap(name => (isAllObjectPrivileges(name) ? [...ALL_OBJECT_PRIVILEGES[kind ?? 'TABLE']] : [name])));
    const flags = Array.from({ length: OBJECT_PRIVILEGE_FLAGS }, (_, index) => {
      const name = TABLE_PRIVILEGE_NAMES.get(index);
      return name !== undefined && concerned.has(name) ? mark : '-';
    }).join('');
    return grantees.map(grantee => ({ grantee, role: null, systemPrivilege: null, flags }));
  }
  const flags = granting ? (statement.withAdminOption ? 'A' : '-') : null;
  const roles = names.filter(isRole).sort();
  const privileges = names.filter(name => !isRole(name));
  return grantees.flatMap(grantee => [
    ...privileges.map(systemPrivilege => ({ grantee, role: null, systemPrivilege, flags })),
    ...roles.map(role => ({ grantee, role, systemPrivilege: null, flags })),
  ]);
}
