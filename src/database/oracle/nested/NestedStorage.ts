import { indexOwnerOf } from '../../engine/storage/BaseStorage';
import type { BaseStorage, CellValue, IndexMeta, TableMeta } from '../../engine/storage/BaseStorage';
import { asTypeInstance } from '../functions/TypeInstance';

export interface NestedStorageTable {
  readonly meta: TableMeta;
  readonly indexes: IndexMeta[];
}

export function nestedStorageOf(storage: BaseStorage, parent: TableMeta): NestedStorageTable[] {
  return (parent.nestedColumns ?? []).map(({ storageTable }) => ({
    meta: storage.getTableMeta(parent.schema, storageTable)!, indexes: storage.getIndexes(parent.schema, storageTable).map(index => ({ ...index })),
  }));
}

export function restoreNestedStorage(storage: BaseStorage, schema: string, nested: readonly NestedStorageTable[]): void {
  for (const { meta, indexes } of nested) {
    storage.createTable({ ...meta, schema });
    for (const index of indexes) storage.createIndex(indexOwnerOf(index, schema), index);
  }
}

export function valueAt(cell: CellValue, attributes: readonly string[]): CellValue {
  return attributes.reduce<CellValue>((held, name) => {
    const instance = asTypeInstance(held);
    return instance === null ? null : (instance.values[instance.attributeNames.indexOf(name)] ?? null) as CellValue;
  }, cell);
}
