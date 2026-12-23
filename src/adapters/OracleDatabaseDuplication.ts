import type { OracleDatabase } from '@/database/oracle/OracleDatabase';
import type { DatabaseIdentity, DatabaseIncarnation, OnlineLogGroupFiles } from '@/database/oracle/OracleInstance';
import type { OracleDelta } from '@/database/oracle/persistence/OracleStateDelta';
import { captureOracleDelta, restoreOracleDelta } from '@/database/oracle/persistence/OracleStateDelta';
import type { SavedRmanRepository } from '@/terminal/subshells/rman/persistence/savedRepository';

export interface SavedDatabaseIdentity extends Omit<DatabaseIdentity, 'incarnations'> {
  readonly incarnations: ReadonlyArray<Omit<DatabaseIncarnation, 'resetTime' | 'priorKey'> & { readonly resetTime: string; readonly priorKey?: number }>;
}

export function savedDatabaseIdentity(identity: DatabaseIdentity): SavedDatabaseIdentity {
  return { ...identity, incarnations: identity.incarnations.map((incarnation) => ({ ...incarnation, resetTime: incarnation.resetTime.toISOString() })) };
}

export function revivedDatabaseIdentity(saved: SavedDatabaseIdentity): DatabaseIdentity {
  return {
    ...saved,
    incarnations: saved.incarnations.map((incarnation) => ({ ...incarnation, priorKey: incarnation.priorKey ?? incarnation.key - 1, resetTime: new Date(incarnation.resetTime) })),
  };
}

export interface MountedDatabaseDescription {
  readonly databaseName: string;
  readonly identity: SavedDatabaseIdentity;
  readonly redoGroups: readonly OnlineLogGroupFiles[];
  readonly dictionary: OracleDelta | null;
  readonly repository: SavedRmanRepository | null;
}

export interface FileRenaming {
  readonly from: string;
  readonly to: string;
}

export interface DatabaseToAdopt extends MountedDatabaseDescription {
  readonly becomesNewDatabase: boolean;
  readonly renamedFiles: readonly FileRenaming[];
}

const EMPTY_DICTIONARY_CHANGE: OracleDelta = { users: [], dump: null };

export function describeMountedDatabase(live: OracleDatabase, factory: OracleDatabase, repository: SavedRmanRepository | null): MountedDatabaseDescription {
  return {
    databaseName: live.instance.databaseName,
    identity: savedDatabaseIdentity(live.instance.identity()),
    redoGroups: live.instance.getRedoLogGroups().map(({ group, members, sizeBytes }) => ({ group, members, sizeBytes })),
    dictionary: captureOracleDelta(live, factory),
    repository,
  };
}

function withoutInstanceSettings(change: OracleDelta, keepsOwnPasswordFile: boolean): OracleDelta {
  const { parameters: _parameters, services: _services, ...dictionary } = change;
  return keepsOwnPasswordFile ? { ...dictionary, users: dictionary.users.filter(({ record }) => record.username !== 'SYS') } : dictionary;
}

export function adoptMountedDatabase(auxiliary: OracleDatabase, source: DatabaseToAdopt, twin: OracleDatabase): void {
  if (source.dictionary !== null) restoreOracleDelta(twin, source.dictionary);
  for (const { from, to } of source.renamedFiles) twin.storage.renameDatafile(from, to);
  const renamed = new Map(source.renamedFiles.map(({ from, to }) => [from, to]));
  const change = captureOracleDelta(twin, auxiliary) ?? EMPTY_DICTIONARY_CHANGE;
  auxiliary.instance.withDictionaryOpen(() => restoreOracleDelta(auxiliary, withoutInstanceSettings(change, source.becomesNewDatabase)));
  auxiliary.instance.adoptDuplicatedDatabase({
    databaseName: source.databaseName,
    identity: revivedDatabaseIdentity(source.identity),
    redoGroups: source.redoGroups.map((group) => ({ ...group, members: group.members.map((member) => renamed.get(member) ?? member) })),
    becomesNewDatabase: source.becomesNewDatabase,
  });
}
