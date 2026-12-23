import type { OracleDatabase } from '../OracleDatabase';
import { MetadataExtractor } from '../metadata/MetadataExtractor';
import { listSchemaObjects, type SchemaObjectKind } from '../metadata/SchemaObjects';
import type { ObjectPath } from './objectPaths';

export interface DumpObjectBase {
  readonly type: 'TABLE' | 'VIEW' | 'SEQUENCE' | 'PROCEDURE' | 'FUNCTION' | 'PACKAGE';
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
  const extractor = new MetadataExtractor(db.storage, db.catalog, db.instance.types);
  const objects: DumpObject[] = [];
  const baseTypes = new Map<string, DumpObjectBase['type']>();
  for (const schema of schemas) for (const name of db.storage.getTableNames(schema)) baseTypes.set(`${schema}.${name}`, 'TABLE');

  for (const ref of listSchemaObjects(db)) {
    if (!schemas.has(ref.owner)) continue;
    if (ref.kind === 'TRIGGER') {
      const trigger = db.storage.getAllTriggers().find(candidate => candidate.schema === ref.owner && candidate.name === ref.name);
      const ddl = extractor.getDictionaryDdl('TRIGGER', ref.name, ref.owner);
      if (trigger === undefined || ddl === null) continue;
      const onTable = db.storage.tableExists(trigger.tableSchema, trigger.tableName);
      objects.push({
        path: onTable ? 'TABLE/TRIGGER' : 'VIEW/TRIGGER', type: 'TRIGGER', owner: ref.owner, name: ref.name,
        statements: ddl.split(/\n(?=ALTER TRIGGER )/), base: { type: onTable ? 'TABLE' : 'VIEW', name: trigger.tableName.toUpperCase() },
      });
      continue;
    }
    const unit = UNIT_PATHS[ref.kind];
    if (unit === undefined) continue;
    const ddl = extractor.getDictionaryDdl(ref.kind === 'PACKAGE' ? 'PACKAGE_SPEC' : ref.kind, ref.name, ref.owner)
      ?? extractor.getDdl(ref.kind, ref.name, ref.owner);
    if (ddl === null) continue;
    if (ref.kind === 'VIEW' || ref.kind === 'SEQUENCE' || ref.kind === 'PROCEDURE' || ref.kind === 'FUNCTION' || ref.kind === 'PACKAGE') baseTypes.set(`${ref.owner}.${ref.name}`, ref.kind);
    objects.push({
      ...unit, owner: ref.owner, name: ref.name,
      statements: [ref.kind === 'SEQUENCE' ? resumingAtLastNumber(db, ref.owner, ref.name, ddl) : ref.kind === 'VIEW' ? ddl.replace(/^(\s*CREATE) OR REPLACE/, '$1') : ddl],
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
  for (const type of db.instance.types.listSources()) {
    if (!schemas.has(type.owner)) continue;
    const ddl = extractor.getDictionaryDdl('TYPE', type.name, type.owner);
    if (ddl !== null) objects.push({ path: 'TYPE/TYPE_SPEC', type: 'TYPE', owner: type.owner, name: type.name, statements: [ddl] });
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

function resumingAtLastNumber(db: OracleDatabase, owner: string, name: string, ddl: string): string {
  const executor = db.executorWithoutSession();
  const last = db.executeSql(executor, `SELECT last_number FROM dba_sequences WHERE sequence_owner = ${literal(owner)} AND sequence_name = ${literal(name)}`).rows[0]?.[0];
  return last === undefined || last === null ? ddl : ddl.replace(/START WITH -?\d+/, `START WITH ${last}`);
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
