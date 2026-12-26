import type { CollectionType, TypeRegistry } from '../metadata/TypeRegistry';
import type { ColumnMeta } from '../../engine/storage/BaseStorage';
import { findUserType } from '../functions/TypeElements';

export interface CollectionItem {
  readonly path: readonly string[];
  readonly item: string;
  readonly type: CollectionType;
}

export function writtenItem(path: readonly string[]): string {
  return path.length === 1 ? path[0] : path.map(part => `"${part}"`).join('.');
}

export function itemPath(written: string): string[] {
  return written.startsWith('"') ? written.slice(1, -1).split('"."') : [written];
}

export function collectionItems(types: TypeRegistry, path: readonly string[], typeName: string, schema: string): CollectionItem[] {
  const user = findUserType(types, typeName, schema);
  if (user === undefined) return [];
  if (user.form === 'collection') return [{ path, item: writtenItem(path), type: user.type }];
  return user.type.attributes.flatMap(attribute => collectionItems(types, [...path, attribute.name], attribute.typeName, user.type.owner));
}

export function userTypeColumns(types: TypeRegistry, schema: string, columns: readonly ColumnMeta[]): CollectionItem[] {
  return columns.flatMap(column => collectionItems(types, [column.name], String(column.dataType.name), schema));
}
