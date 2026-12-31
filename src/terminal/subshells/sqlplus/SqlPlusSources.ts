import type { SQLPlusSession } from '@/database/oracle/commands/SQLPlusSession';
import { OracleError } from '@/database/engine/types/DatabaseError';
import { followSynonyms, isRelation, PUBLIC_OWNER, type ObjectName } from '@/database/oracle/naming/SynonymResolution';
import { findView, listRegisteredViews } from '@/database/oracle/views/registry';
import { SQLFN_CATALOGUE } from '@/database/oracle/views/v_sqlfn_metadata';
import { createDefaultSqlFunctionRegistry } from '@/database/oracle/functions';
import type { FunctionInfo, RelationInfo, SqlMetadata } from '@/terminal/completion/sql/types';
import type { SqlPlusCompletionSources } from './SqlPlusCompleter';

const SIGNATURES: Readonly<Record<string, string>> = {
  NVL: 'NVL(expr, replacement)',
  NVL2: 'NVL2(expr, if_not_null, if_null)',
  DECODE: 'DECODE(expr, search, result [, search, result]... [, default])',
  COUNT: 'COUNT({* | [DISTINCT] expr})',
  SUM: 'SUM([DISTINCT] expr)',
  AVG: 'AVG([DISTINCT] expr)',
  MIN: 'MIN(expr)',
  MAX: 'MAX(expr)',
  UPPER: 'UPPER(char)',
  LOWER: 'LOWER(char)',
  SUBSTR: 'SUBSTR(char, position [, length])',
  LENGTH: 'LENGTH(char)',
  TRIM: 'TRIM([{LEADING | TRAILING | BOTH} [trim_char] FROM] char)',
  TO_CHAR: 'TO_CHAR(expr [, format_mask])',
  TO_NUMBER: 'TO_NUMBER(char [, format_mask])',
  TO_DATE: 'TO_DATE(char [, format_mask])',
  ROUND: 'ROUND(number [, decimals])',
  TRUNC: 'TRUNC(number [, decimals])',
  REPLACE: 'REPLACE(char, search [, replacement])',
  INSTR: 'INSTR(char, substring [, position [, occurrence]])',
  COALESCE: 'COALESCE(expr, expr [, expr]...)',
  ADD_MONTHS: 'ADD_MONTHS(date, months)',
  MONTHS_BETWEEN: 'MONTHS_BETWEEN(date1, date2)',
};

const FUNCTIONS: readonly FunctionInfo[] = (() => {
  const known = new Map<string, FunctionInfo>(SQLFN_CATALOGUE.map((entry) => [entry.name, { name: entry.name, description: entry.descr, returns: entry.returnType, kind: entry.type, ...(SIGNATURES[entry.name] === undefined ? {} : { signature: SIGNATURES[entry.name] }) }]));
  for (const name of createDefaultSqlFunctionRegistry().names()) if (!known.has(name)) known.set(name, { name, description: 'built-in function', returns: 'ANY', kind: 'NORMAL', ...(SIGNATURES[name] === undefined ? {} : { signature: SIGNATURES[name] }) });
  return [...known.values()];
})();

const visibleRelationsOf = (sessionOf: () => SQLPlusSession, schema: string): RelationInfo[] => {
  const store = sessionOf().getDatabase()?.storage;
  if (store === undefined) return [];
  const session = sessionOf();
  const readable = (owner: string, name: string): boolean => session.mayRead(owner, name);
  return [
    ...store.getAllTables().filter((table) => table.schema === schema && readable(table.schema, table.name)).map((table) => ({ name: table.name, kind: 'TABLE' as const, rows: store.getTableMeta(table.schema, table.name)?.rowCount })),
    ...store.getAllViews().filter((view) => view.schema === schema && readable(view.schema, view.name)).map((view) => ({ name: view.name, kind: 'VIEW' as const })),
    ...store.getAllSynonyms().filter((synonym) => synonym.owner === schema && synonym.dbLink === undefined && readable(synonym.tableOwner, synonym.tableName)).map((synonym) => ({ name: synonym.name, kind: 'SYNONYM' as const, scope: synonym.isPublic ? 'PUBLIC' as const : 'PRIVATE' as const })),
  ];
};

const visibleSchemasOf = (sessionOf: () => SQLPlusSession): string[] => {
  const session = sessionOf();
  const own = new Set([session.getCurrentUser().toUpperCase(), session.getCurrentSchema()]);
  const users = session.getDatabase()?.catalog.getAllUsers().map((user) => user.username) ?? [];
  return users.filter((schema) => own.has(schema) || visibleRelationsOf(sessionOf, schema).length > 0);
};

const synonymTargetOf = (session: SQLPlusSession, schema: string | null, name: string): ObjectName | null => {
  const database = session.getDatabase();
  if (database === null) return null;
  const start = { schema: schema ?? session.getCurrentSchema(), name };
  try {
    const target = followSynonyms(database.storage, start, {
      exists: (candidate) => isRelation(database.storage, database.catalog, candidate),
      publicFallback: schema === null,
    });
    return target === start ? null : target;
  } catch (error) {
    if (error instanceof OracleError) return null;
    throw error;
  }
};

export function sqlPlusMetadata(sessionOf: () => SQLPlusSession): SqlMetadata {
  const database = () => sessionOf().getDatabase();
  const storage = () => database()?.storage;
  const visibleRelations = (schema: string): RelationInfo[] => visibleRelationsOf(sessionOf, schema);
  return {
    currentSchema: () => sessionOf().getCurrentSchema(),
    schemas: () => visibleSchemasOf(sessionOf),
    relations: (schema) => visibleRelations(schema),
    publicRelations: () => visibleRelations(PUBLIC_OWNER),
    dictionaryViews: () => listRegisteredViews().map((view) => view.name.toUpperCase()).filter((name) => sessionOf().mayQueryDictionaryView(name)),
    dictionaryViewComment: (name) => findView(name)?.comment ?? '',
    columns: (schema, name) => {
      const session = sessionOf();
      const restriction = session.readableColumnsOf(schema, name);
      const primary = new Set(storage()?.getTableMeta(schema, name)?.constraints.filter((constraint) => constraint.type === 'PRIMARY_KEY').flatMap((constraint) => constraint.columns) ?? []);
      if (!session.mayRead(schema, name) && !session.mayQueryDictionaryView(name)) return [];
      return session.describedColumnsOf(schema, name).filter((column) => restriction === null || restriction.has(column.name)).map((column) => ({
        name: column.name,
        type: column.precision === undefined ? column.type : `${column.type}(${column.precision}${column.scale ? `,${column.scale}` : ''})`,
        nullable: column.nullable,
        primaryKey: primary.has(column.name),
      }));
    },
    writableColumns: (schema, name, privilege) => {
      const session = sessionOf();
      const allowed = session.writableColumnsOf(schema, name, privilege);
      const primary = new Set(storage()?.getTableMeta(schema, name)?.constraints.filter((constraint) => constraint.type === 'PRIMARY_KEY').flatMap((constraint) => constraint.columns) ?? []);
      const described = session.describedColumnsOf(schema, name);
      if (described.length === 0) return null;
      return described.filter((column) => allowed === null || allowed.has(column.name)).map((column) => ({
        name: column.name,
        type: column.precision === undefined ? column.type : `${column.type}(${column.precision}${column.scale ? `,${column.scale}` : ''})`,
        nullable: column.nullable,
        primaryKey: primary.has(column.name),
      }));
    },
    foreignKeys: (schema, name) => (storage()?.getTableMeta(schema, name)?.constraints ?? [])
      .filter((constraint) => constraint.type === 'FOREIGN_KEY' && constraint.refTable !== undefined)
      .map((constraint) => {
        const target = constraint.refTable!.split('.');
        return { columns: constraint.columns, refSchema: target.length > 1 ? target[0] : schema, refTable: target[target.length - 1], refColumns: constraint.refColumns ?? [] };
      }),
    synonymTarget: (schema, name) => synonymTargetOf(sessionOf(), schema, name),
    functions: () => FUNCTIONS,
    sequences: (schema) => (storage()?.getAllSequences() ?? []).filter((entry) => entry.schema === schema).map((entry) => entry.sequence.name),
  };
}

export function sqlPlusCompletionSources(sessionOf: () => SQLPlusSession, paths: (prefix: string) => readonly string[]): SqlPlusCompletionSources {
  const database = () => sessionOf().getDatabase();
  const columnNamesOf = (schema: string, name: string): readonly string[] => sessionOf().columnNamesOf(schema, name);
  const visibleRelations = (schema: string): RelationInfo[] => visibleRelationsOf(sessionOf, schema);
  const names = (values: readonly { schema: string; name: string }[], schema: string): string[] =>
    values.filter((value) => value.schema === schema).map((value) => value.name);
  return {
    currentSchema: () => sessionOf().getCurrentSchema(),
    schemas: () => visibleSchemasOf(sessionOf),
    tables: (schema) => visibleRelations(schema).filter((relation) => relation.kind === 'TABLE').map((relation) => relation.name),
    views: (schema) => visibleRelations(schema).filter((relation) => relation.kind === 'VIEW').map((relation) => relation.name),
    relations: (schema) => visibleRelations(schema).map((relation) => relation.name),
    synonyms: (schema) => visibleRelations(schema).filter((relation) => relation.kind === 'SYNONYM').map((relation) => relation.name),
    dictionaryViews: () => listRegisteredViews().map((view) => view.name.toUpperCase()),
    columns: columnNamesOf,
    users: () => database()?.catalog.getAllUsers().map((user) => user.username) ?? [],
    containers: () => {
      const multitenant = database()?.instance.multitenant;
      if (multitenant === undefined) return [];
      return [multitenant.getCdbRoot().name, ...multitenant.getAll().filter((pdb) => pdb.name !== 'PDB$SEED' && pdb.openMode !== 'MOUNTED').map((pdb) => pdb.name)];
    },
    roles: () => database()?.catalog.getAllRoles().map((role) => role.name) ?? [],
    tablespaces: () => database()?.storage.getAllTablespaces().map((tablespace) => tablespace.name) ?? [],
    parameters: () => [...(database()?.instance.getAllParameters().keys() ?? [])],
    directories: () => database()?.catalog.getDirectories().map((directory) => directory.name) ?? [],
    profiles: () => [...(database()?.catalog.getProfiles().keys() ?? [])],
    sequences: (schema) => (database()?.storage.getAllSequences() ?? []).filter((entry) => entry.schema === schema).map((entry) => entry.sequence.name),
    datafiles: () => database()?.storage.listDatafiles().map((file) => file.fileNo) ?? [],
    procedures: () => {
      const current = sessionOf().getCurrentSchema();
      return [...new Set(sessionOf().executableUnits().map((unit) => (unit.schema === current ? unit.name : `${unit.schema}.${unit.name}`)))];
    },
    variables: () => [...sessionOf().definedVariables()],
    paths,
  };
}
