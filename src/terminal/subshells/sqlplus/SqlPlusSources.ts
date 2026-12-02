import type { SQLPlusSession } from '@/database/oracle/commands/SQLPlusSession';
import { listRegisteredViews } from '@/database/oracle/views/registry';
import { SQLFN_CATALOGUE } from '@/database/oracle/views/v_sqlfn_metadata';
import { createDefaultSqlFunctionRegistry } from '@/database/oracle/functions';
import type { FunctionInfo, SqlMetadata } from '@/terminal/completion/sql/types';
import type { SqlPlusCompletionSources } from './SqlPlusCompleter';

const FUNCTIONS: readonly FunctionInfo[] = (() => {
  const known = new Map<string, FunctionInfo>(SQLFN_CATALOGUE.map((entry) => [entry.name, { name: entry.name, description: entry.descr, returns: entry.returnType, kind: entry.type }]));
  for (const name of createDefaultSqlFunctionRegistry().names()) if (!known.has(name)) known.set(name, { name, description: 'built-in function', returns: 'ANY', kind: 'NORMAL' });
  return [...known.values()];
})();

export function sqlPlusMetadata(sessionOf: () => SQLPlusSession): SqlMetadata {
  const database = () => sessionOf().getDatabase();
  const storage = () => database()?.storage;
  return {
    currentSchema: () => sessionOf().getCurrentUser().toUpperCase(),
    schemas: () => database()?.catalog.getAllUsers().map((user) => user.username) ?? [],
    relations: (schema) => {
      const store = storage();
      if (store === undefined) return [];
      return [
        ...store.getAllTables().filter((table) => table.schema === schema).map((table) => ({ name: table.name, kind: 'TABLE' as const, rows: store.getTableMeta(table.schema, table.name)?.rowCount })),
        ...store.getAllViews().filter((view) => view.schema === schema).map((view) => ({ name: view.name, kind: 'VIEW' as const })),
        ...store.getAllSynonyms().filter((synonym) => synonym.owner === schema || synonym.isPublic).map((synonym) => ({ name: synonym.name, kind: 'SYNONYM' as const })),
      ];
    },
    dictionaryViews: () => listRegisteredViews().map((view) => view.name.toUpperCase()),
    columns: (schema, name) => {
      const primary = new Set(storage()?.getTableMeta(schema, name)?.constraints.filter((constraint) => constraint.type === 'PRIMARY_KEY').flatMap((constraint) => constraint.columns) ?? []);
      return sessionOf().describedColumnsOf(schema, name).map((column) => ({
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
    synonymTarget: (schema, name) => {
      const found = storage()?.getAllSynonyms().find((synonym) => synonym.name === name && (synonym.owner === schema || synonym.isPublic) && synonym.dbLink === undefined);
      return found === undefined ? null : { schema: found.tableOwner, name: found.tableName };
    },
    functions: () => FUNCTIONS,
    sequences: (schema) => (storage()?.getAllSequences() ?? []).filter((entry) => entry.schema === schema).map((entry) => entry.sequence.name),
  };
}

export function sqlPlusCompletionSources(sessionOf: () => SQLPlusSession, paths: (prefix: string) => readonly string[]): SqlPlusCompletionSources {
  const database = () => sessionOf().getDatabase();
  const session = { getCurrentUser: () => sessionOf().getCurrentUser(), columnNamesOf: (schema: string, name: string) => sessionOf().columnNamesOf(schema, name) };
  const names = (values: readonly { schema: string; name: string }[], schema: string): string[] =>
    values.filter((value) => value.schema === schema).map((value) => value.name);
  return {
    currentUser: () => session.getCurrentUser().toUpperCase(),
    schemas: () => database()?.catalog.getAllUsers().map((user) => user.username) ?? [],
    tables: (schema) => names(database()?.storage.getAllTables() ?? [], schema),
    views: (schema) => names(database()?.storage.getAllViews() ?? [], schema),
    relations: (schema) => {
      const storage = database()?.storage;
      if (storage === undefined) return [];
      return [...names(storage.getAllTables(), schema), ...names(storage.getAllViews(), schema), ...storage.getAllSynonyms().filter((synonym) => synonym.owner === schema || synonym.isPublic).map((synonym) => synonym.name)];
    },
    dictionaryViews: () => listRegisteredViews().map((view) => view.name.toUpperCase()),
    columns: (schema, name) => session.columnNamesOf(schema, name),
    users: () => database()?.catalog.getAllUsers().map((user) => user.username) ?? [],
    roles: () => database()?.catalog.getAllRoles().map((role) => role.name) ?? [],
    tablespaces: () => database()?.storage.getAllTablespaces().map((tablespace) => tablespace.name) ?? [],
    parameters: () => [...(database()?.instance.getAllParameters().keys() ?? [])],
    directories: () => database()?.catalog.getDirectories().map((directory) => directory.name) ?? [],
    profiles: () => [...(database()?.catalog.getProfiles().keys() ?? [])],
    sequences: (schema) => (database()?.storage.getAllSequences() ?? []).filter((entry) => entry.schema === schema).map((entry) => entry.sequence.name),
    datafiles: () => database()?.storage.listDatafiles().map((file) => file.fileNo) ?? [],
    paths,
  };
}
