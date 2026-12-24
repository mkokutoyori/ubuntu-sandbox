import { indexOwnerOf, type ConstraintMeta, type IndexMeta, type StorageRow, type TableMeta, type TriggerMeta } from '../../engine/storage/BaseStorage';
import type { RecyclebinEntry } from '../OracleCatalog';

export interface RecycledTablePayload {
  readonly meta: TableMeta;
  readonly rows: StorageRow[];
  readonly indexes?: IndexMeta[];
  readonly triggers?: TriggerMeta[];
}

export interface RestoredTable {
  readonly meta: TableMeta;
  readonly rows: StorageRow[];
  readonly indexes: readonly { readonly owner: string; readonly index: IndexMeta }[];
  readonly triggers: readonly TriggerMeta[];
}

export function recycledConstraintNames(table: RecyclebinEntry, meta: TableMeta): Map<ConstraintMeta, string> {
  return new Map(meta.constraints
    .filter(constraint => constraint.type !== 'FOREIGN_KEY')
    .map((constraint, position) => [constraint, table.objectName.replace(/^(BIN\$.{6}).(.*)$/, (_, head: string, tail: string) => `${head}${position + 3}${tail}`)] as const));
}

export function restoreRecycledTable(table: RecyclebinEntry, dependents: readonly RecyclebinEntry[], restoredName: string): RestoredTable {
  const payload = table.payload as RecycledTablePayload;
  const binName = (type: string, owner: string, name: string): string | undefined =>
    dependents.find(entry => entry.parent === table.objectName && entry.type === type && entry.owner === owner && entry.originalName === name)?.objectName;
  const constraintNames = recycledConstraintNames(table, payload.meta);
  const indexes = (payload.indexes ?? []).flatMap(index => {
    const owner = indexOwnerOf(index, table.owner);
    const name = binName('INDEX', owner, index.name);
    return name === undefined ? [] : [{ owner, index: { ...index, name, tableName: restoredName } }];
  });
  const constraints = [...constraintNames].map(([constraint, name]) => {
    const backing = binName('INDEX', constraint.indexOwner ?? table.owner, constraint.indexName ?? constraint.name);
    return { ...constraint, name, ...(backing === undefined ? {} : { indexName: backing }) };
  });
  const triggers = (payload.triggers ?? []).map(trigger => ({
    ...trigger, name: binName('TRIGGER', trigger.schema, trigger.name) ?? trigger.name, tableName: restoredName, valid: false,
  }));
  return { meta: { ...payload.meta, name: restoredName, constraints, rowCount: payload.rows.length }, rows: payload.rows, indexes, triggers };
}
