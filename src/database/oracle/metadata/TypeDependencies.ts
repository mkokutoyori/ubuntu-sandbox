import type { BaseStorage, TableMeta } from '../../engine/storage/BaseStorage';
import { findUserType } from '../functions/TypeElements';
import type { TypeRegistry } from './TypeRegistry';

export interface TypeName {
  readonly owner: string;
  readonly typeName: string;
}

const isNamed = (type: TypeName, { owner, typeName }: TypeName): boolean => type.owner === owner && type.typeName === typeName;

function named(types: TypeRegistry, schema: string, written: readonly string[]): TypeName[] {
  return written.flatMap(name => findUserType(types, name, schema)?.type ?? []);
}

export function typesOfTable(types: TypeRegistry, table: TableMeta): TypeName[] {
  return named(types, table.schema, table.elementType !== undefined ? [table.elementType] : table.columns.map(column => String(column.dataType.name)));
}

export function typesOfType(types: TypeRegistry, type: TypeName): TypeName[] {
  const collection = types.getCollectionTypes().find(candidate => isNamed(candidate, type));
  const object = types.getObjectTypes().find(candidate => isNamed(candidate, type));
  return named(types, type.owner, collection !== undefined ? [collection.elemTypeName] : (object?.attributes ?? []).map(attribute => attribute.typeName));
}

export function dependentTypes(types: TypeRegistry, type: TypeName): TypeName[] {
  return types.getObjectTypes().filter(candidate => !candidate.predefined && typesOfType(types, candidate).some(used => isNamed(used, type)));
}

export function typesInCreationOrder(types: TypeRegistry): TypeName[] {
  const listed = types.listSources().map(({ owner, name }): TypeName => ({ owner, typeName: name }));
  const ordered: TypeName[] = [];
  const visiting = new Set<TypeName>();
  const place = (type: TypeName): void => {
    if (visiting.has(type)) return;
    visiting.add(type);
    for (const used of typesOfType(types, type)) for (const candidate of listed) if (isNamed(candidate, used)) place(candidate);
    ordered.push(type);
  };
  listed.forEach(place);
  return ordered;
}

export function dependentTables(types: TypeRegistry, storage: BaseStorage, type: TypeName): TableMeta[] {
  const reached: TypeName[] = [type];
  for (let next = 0; next < reached.length; next++) {
    for (const dependent of dependentTypes(types, reached[next])) if (!reached.some(known => isNamed(known, dependent))) reached.push(dependent);
  }
  return storage.getAllTables().filter(table => typesOfTable(types, table).some(used => reached.some(known => isNamed(known, used))));
}

export function forgetType(types: TypeRegistry, storage: BaseStorage, type: TypeName): void {
  const orphans = dependentTypes(types, type);
  for (const table of storage.getAllTables()) {
    for (const column of table.columns) {
      const used = findUserType(types, String(column.dataType.name), table.schema)?.type;
      if (used !== undefined && isNamed(used, type)) column.dataType = { ...column.dataType, name: '' };
    }
    for (const nested of table.nestedColumns ?? []) if (nested.typeOwner === type.owner && nested.typeName === type.typeName) storage.dropIndex(table.schema, nested.keyName);
  }
  types.dropType(type.owner, type.typeName);
  for (const orphan of orphans) types.markIncomplete(orphan.owner, orphan.typeName);
}
