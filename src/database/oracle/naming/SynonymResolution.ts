import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import type { SynonymMeta } from '../../engine/storage/BaseStorage';

export interface ObjectName {
  schema: string;
  name: string;
}

export interface SynonymLookup {
  getSynonym(owner: string, name: string): SynonymMeta | undefined;
}

export interface SynonymResolutionOptions {
  exists: (target: ObjectName) => boolean;
  publicFallback: boolean;
}

export const PUBLIC_OWNER = 'PUBLIC';
const MAX_CHAIN = 16;

export function followSynonyms(
  synonyms: SynonymLookup, start: ObjectName, options: SynonymResolutionOptions,
): ObjectName {
  let current = start;
  for (let hop = 0; hop < MAX_CHAIN; hop++) {
    if (options.exists(current)) return current;
    const synonym = synonyms.getSynonym(current.schema, current.name)
      ?? (hop === 0 && options.publicFallback ? synonyms.getSynonym(PUBLIC_OWNER, current.name) : undefined);
    if (!synonym || synonym.dbLink !== undefined) return current;
    current = { schema: synonym.tableOwner, name: synonym.tableName };
  }
  const message = oracleError(ORACLE_ERRORS.ORA_01775, start.name);
  throw new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
}

export interface RelationSource extends SynonymLookup {
  tableExists(schema: string, name: string): boolean;
  getTableMeta(schema: string, name: string): { columns: readonly { name: string; invisible?: boolean }[] } | undefined;
  viewExists(schema: string, name: string): boolean;
  getViewMeta(schema: string, name: string): { columns?: readonly string[] } | undefined;
}

export interface RelationCatalog {
  getMaterializedView(schema: string, name: string): unknown;
  catalogViewExists(name: string, user: string): boolean;
}

export function isRelation(storage: RelationSource, catalog: RelationCatalog, target: ObjectName): boolean {
  return storage.tableExists(target.schema, target.name)
    || storage.viewExists(target.schema, target.name)
    || catalog.getMaterializedView(target.schema, target.name) !== undefined;
}

export function relationVisible(storage: RelationSource, catalog: RelationCatalog, schema: string, qualifier: string | null, name: string): boolean {
  const upper = name.toUpperCase();
  if (qualifier === null && catalog.catalogViewExists(upper, schema)) return true;
  const target = followSynonyms(storage, { schema: (qualifier ?? schema).toUpperCase(), name: upper }, {
    exists: candidate => isRelation(storage, catalog, candidate),
    publicFallback: qualifier === null,
  });
  return isRelation(storage, catalog, target);
}

export function tableColumnNames(storage: RelationSource, catalog: RelationCatalog, schema: string, qualifier: string | null, name: string): string[] | null {
  const target = followSynonyms(storage, { schema: (qualifier ?? schema).toUpperCase(), name: name.toUpperCase() }, {
    exists: candidate => isRelation(storage, catalog, candidate),
    publicFallback: qualifier === null,
  });
  if (target.name === 'DUAL') return ['DUMMY'];
  if (storage.viewExists(target.schema, target.name)) return storage.getViewMeta(target.schema, target.name)?.columns?.map(column => column.toUpperCase()) ?? null;
  const meta = storage.tableExists(target.schema, target.name) ? storage.getTableMeta(target.schema, target.name) : undefined;
  return meta === undefined ? null : meta.columns.map(column => column.name.toUpperCase());
}
