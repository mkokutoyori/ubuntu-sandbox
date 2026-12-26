import type { OracleDatabase } from '../OracleDatabase';
import type { DictionaryObjectType } from './DictionaryDdl';

export type SchemaObjectKind = Extract<DictionaryObjectType,
  'CLUSTER' | 'VIEW' | 'SEQUENCE' | 'INDEX' | 'SYNONYM' | 'TRIGGER' | 'PROCEDURE' | 'FUNCTION' | 'PACKAGE' | 'PACKAGE_BODY'>;

export interface SchemaObjectRef {
  kind: SchemaObjectKind;
  owner: string;
  name: string;
}

export function listSchemaObjects(db: OracleDatabase): SchemaObjectRef[] {
  const refs: SchemaObjectRef[] = [];
  for (const v of db.storage.getAllViews()) refs.push({ kind: 'VIEW', owner: v.schema, name: v.name });
  for (const cluster of db.storage.getAllClusters()) refs.push({ kind: 'CLUSTER', owner: cluster.schema, name: cluster.name });
  for (const { schema, sequence } of db.storage.getAllSequences()) refs.push({ kind: 'SEQUENCE', owner: schema, name: sequence.name });
  for (const schema of db.storage.getSchemas()) {
    for (const i of db.storage.getIndexes(schema)) refs.push({ kind: 'INDEX', owner: schema, name: i.name });
  }
  for (const s of db.storage.getAllSynonyms()) refs.push({ kind: 'SYNONYM', owner: s.owner, name: s.name });
  for (const t of db.storage.getAllTriggers()) refs.push({ kind: 'TRIGGER', owner: t.schema, name: t.name });
  for (const t of db.instance.systemTriggers.list()) refs.push({ kind: 'TRIGGER', owner: t.owner, name: t.name });
  for (const u of db.catalog.getStoredUnits()) {
    const kind = u.type.toUpperCase().replace(' ', '_');
    if (kind === 'PROCEDURE' || kind === 'FUNCTION' || kind === 'PACKAGE' || kind === 'PACKAGE_BODY') {
      refs.push({ kind, owner: u.schema, name: u.name });
    }
  }
  return refs;
}
