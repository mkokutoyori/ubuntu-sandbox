import type { SQLPlusSession } from '@/database/oracle/commands/SQLPlusSession';
import { listRegisteredViews } from '@/database/oracle/views/registry';
import type { SqlPlusCompletionSources } from './SqlPlusCompleter';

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
