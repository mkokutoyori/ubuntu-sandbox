import { typesInCreationOrder } from '../metadata/TypeDependencies';
import type { OracleDatabase } from '../OracleDatabase';
import { DictionaryDdl, ddlStatements } from '../metadata/DictionaryDdl';
import { listSchemaObjects, type SchemaObjectKind } from '../metadata/SchemaObjects';
import type { ObjectPath } from './objectPaths';

export interface DumpObjectBase {
  readonly type: 'CLUSTER' | 'TABLE' | 'VIEW' | 'SEQUENCE' | 'PROCEDURE' | 'FUNCTION' | 'PACKAGE';
  readonly name: string;
}

export interface DumpObject {
  readonly path: ObjectPath;
  readonly type: string;
  readonly owner: string;
  readonly name: string;
  readonly label?: string;
  readonly statements: readonly string[];
  readonly base?: DumpObjectBase;
}

const UNIT_PATHS: Partial<Record<SchemaObjectKind, { path: ObjectPath; type: string }>> = {
  SYNONYM: { path: 'SYNONYM/SYNONYM', type: 'SYNONYM' },
  SEQUENCE: { path: 'SEQUENCE/SEQUENCE', type: 'SEQUENCE' },
  VIEW: { path: 'VIEW/VIEW', type: 'VIEW' },
  PACKAGE: { path: 'PACKAGE/PACKAGE_SPEC', type: 'PACKAGE' },
  PACKAGE_BODY: { path: 'PACKAGE/PACKAGE_BODY', type: 'PACKAGE_BODY' },
  FUNCTION: { path: 'FUNCTION/FUNCTION', type: 'FUNCTION' },
  PROCEDURE: { path: 'PROCEDURE/PROCEDURE', type: 'PROCEDURE' },
};

const quotedName = (owner: string, name: string): string => `"${owner}"."${name}"`;
const literal = (text: string): string => `'${text.replace(/'/g, "''")}'`;

export function objectLabel(object: DumpObject): string {
  return `${object.type}:${object.label ?? quotedName(object.owner, object.name)}`;
}

export function collectDumpObjects(db: OracleDatabase, schemas: ReadonlySet<string>): DumpObject[] {
  const extractor = new DictionaryDdl(db.storage, db.catalog, db.instance.types);
  const objects: DumpObject[] = [];
  const baseTypes = new Map<string, Exclude<DumpObjectBase['type'], 'CLUSTER'>>();
  for (const schema of schemas) for (const name of db.storage.getTableNames(schema)) baseTypes.set(`${schema}.${name}`, 'TABLE');

  for (const ref of listSchemaObjects(db)) {
    if (!schemas.has(ref.owner)) continue;
    if (ref.kind === 'TRIGGER') {
      const trigger = db.storage.getAllTriggers().find(candidate => candidate.schema === ref.owner && candidate.name === ref.name);
      const ddl = extractor.ddlOf('TRIGGER', ref.name, ref.owner);
      if (trigger === undefined || ddl === null) continue;
      const onTable = db.storage.tableExists(trigger.tableSchema, trigger.tableName);
      objects.push({
        path: onTable ? 'TABLE/TRIGGER' : 'VIEW/TRIGGER', type: 'TRIGGER', owner: ref.owner, name: ref.name,
        statements: ddlStatements(ddl), base: { type: onTable ? 'TABLE' : 'VIEW', name: trigger.tableName.toUpperCase() },
      });
      continue;
    }
    const unit = UNIT_PATHS[ref.kind];
    if (unit === undefined) continue;
    const ddl = extractor.ddlOf(ref.kind === 'PACKAGE' ? 'PACKAGE_SPEC' : ref.kind, ref.name, ref.owner);
    if (ddl === null) continue;
    if (ref.kind === 'VIEW' || ref.kind === 'SEQUENCE' || ref.kind === 'PROCEDURE' || ref.kind === 'FUNCTION' || ref.kind === 'PACKAGE') baseTypes.set(`${ref.owner}.${ref.name}`, ref.kind);
    objects.push({
      ...unit, owner: ref.owner, name: ref.name,
      statements: [ref.kind === 'VIEW' ? ddl.replace(/^(\s*CREATE) OR REPLACE/, '$1') : ddl],
      ...(ref.kind === 'PACKAGE_BODY' ? { base: { type: 'PACKAGE' as const, name: ref.name } } : {}),
    });
    if (ref.kind === 'PROCEDURE' || ref.kind === 'FUNCTION' || ref.kind === 'PACKAGE') {
      const path = ref.kind === 'PACKAGE' ? 'PACKAGE/COMPILE_PACKAGE/PACKAGE_SPEC/ALTER_PACKAGE_SPEC' : `${ref.kind}/ALTER_${ref.kind}` as ObjectPath;
      objects.push({
        path, type: ref.kind === 'PACKAGE' ? 'ALTER_PACKAGE_SPEC' : `ALTER_${ref.kind}`, owner: ref.owner, name: ref.name,
        statements: [`ALTER ${ref.kind} ${quotedName(ref.owner, ref.name)} COMPILE${ref.kind === 'PACKAGE' ? ' SPECIFICATION' : ''}`],
        base: { type: ref.kind, name: ref.name },
      });
    }
  }
  objects.push(...clustersOf(db, schemas, extractor));
  for (const type of typesInCreationOrder(db.instance.types)) {
    if (!schemas.has(type.owner)) continue;
    objects.push({ path: 'TYPE/TYPE_SPEC', type: 'TYPE', owner: type.owner, name: type.typeName, statements: extractor.typeStatements(type.owner, type.typeName) });
  }
  for (const [key, type] of baseTypes) {
    if (type !== 'TABLE' && type !== 'VIEW') continue;
    const [owner, name] = [key.slice(0, key.indexOf('.')), key.slice(key.indexOf('.') + 1)];
    objects.push(...commentsOf(db, owner, { type, name }));
  }
  for (const grant of db.catalog.getTablePrivilegeGrants()) {
    const owner = grant.objectSchema?.toUpperCase() ?? '', name = grant.objectName?.toUpperCase() ?? '';
    const type = baseTypes.get(`${owner}.${name}`);
    if (!schemas.has(owner) || type === undefined) continue;
    objects.push({
      path: `${type}/GRANT/OWNER_GRANT/OBJECT_GRANT`, type: 'OBJECT_GRANT', owner, name: grant.privilege, base: { type, name },
      statements: [`GRANT ${grant.privilege} ON ${quotedName(owner, name)} TO ${grant.grantee === 'PUBLIC' ? 'PUBLIC' : `"${grant.grantee}"`}${grant.grantable ? ' WITH GRANT OPTION' : ''}`],
    });
  }
  return objects;
}

function clustersOf(db: OracleDatabase, schemas: ReadonlySet<string>, extractor: DictionaryDdl): DumpObject[] {
  const clusters = db.storage.getAllClusters().filter(cluster => schemas.has(cluster.schema)).sort((left, right) => left.name.localeCompare(right.name));
  const definitions = clusters.map((cluster): DumpObject => ({
    path: 'CLUSTER/CLUSTER', type: 'CLUSTER', owner: cluster.schema, name: cluster.name, statements: [extractor.ddlOf('CLUSTER', cluster.name, cluster.schema) ?? ''],
  }));
  const indexes = clusters.flatMap((cluster): DumpObject[] => {
    const built = db.storage.clusterIndexOf(cluster.schema, cluster.name);
    if (built === undefined) return [];
    const { owner, index: { name } } = built;
    return [{ path: 'CLUSTER/INDEX', type: 'INDEX', owner, name, statements: [extractor.ddlOf('INDEX', name, owner) ?? ''], base: { type: 'CLUSTER', name: cluster.name } }];
  });
  return [...definitions, ...indexes];
}

function commentsOf(db: OracleDatabase, owner: string, base: DumpObjectBase & { type: 'TABLE' | 'VIEW' }): DumpObject[] {
  const columns = base.type === 'TABLE'
    ? (db.storage.getTableMeta(owner, base.name)?.columns ?? []).map(column => column.name)
    : db.storage.getViewMeta(owner, base.name)?.columns ?? [];
  const comments: DumpObject[] = [];
  const add = (label: string, target: string, text: string | null): void => {
    if (text !== null && text !== '') comments.push({ path: `${base.type}/COMMENT`, type: 'COMMENT', owner, name: base.name, label, base, statements: [`COMMENT ON ${target} IS ${literal(text)}`] });
  };
  add(quotedName(owner, base.name), `TABLE ${quotedName(owner, base.name)}`, db.catalog.getTableComment(owner, base.name));
  for (const column of columns) add(`"${column}"`, `COLUMN ${quotedName(owner, base.name)}."${column}"`, db.catalog.getColumnComment(owner, base.name, column));
  return comments;
}
