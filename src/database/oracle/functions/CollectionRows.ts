import type { CellValue } from '../../engine/storage/BaseStorage';
import type { ColumnMeta } from '../../engine/executor/ResultSet';
import { parseOracleType } from '../../engine/catalog/DataType';
import type { TypeRegistry } from '../metadata/TypeRegistry';
import { asTypeInstance, TypeInstance, typeInstanceCell } from './TypeInstance';
import { elementTypeOf, findUserType, sizedType, type ElementType } from './TypeElements';

export interface CollectionShape {
  readonly element: ElementType;
  readonly object?: { readonly owner: string; readonly typeName: string; readonly attributes: readonly ElementAttribute[] };
}

interface ElementAttribute {
  readonly name: string;
  readonly type: ElementType;
}

export interface ElementColumn {
  readonly name: string;
  readonly dataType: ColumnMeta['dataType'];
}

export function shapeOfCollection(registry: TypeRegistry, qualifiedName: string, currentSchema: string): CollectionShape | undefined {
  const user = findUserType(registry, qualifiedName, currentSchema);
  if (user?.form !== 'collection') return undefined;
  const element = findUserType(registry, user.type.elemTypeName, user.type.owner);
  if (element?.form !== 'object') return { element: elementTypeOf(user.type) };
  const attributes = element.type.attributes.map(attribute => ({ name: attribute.name, type: sizedType(attribute.typeName, attribute) }));
  return { element: elementTypeOf(user.type), object: { owner: element.type.owner, typeName: element.type.typeName, attributes } };
}

export function elementColumns(shape: CollectionShape): readonly ElementColumn[] {
  return (shape.object?.attributes ?? [{ name: 'COLUMN_VALUE', type: shape.element }])
    .map(({ name, type }) => ({ name, dataType: parseOracleType(type.name, type.precision, type.scale) }));
}

export function elementRows(shape: CollectionShape, elements: readonly unknown[]): CellValue[][] {
  if (shape.object === undefined) return elements.map(element => [element as CellValue]);
  const empty = shape.object.attributes.map(() => null);
  return elements.map(element => (asTypeInstance(element)?.values as CellValue[] | undefined)?.slice() ?? [...empty]);
}

export function objectOfRow(object: NonNullable<CollectionShape['object']>, cells: readonly CellValue[]): CellValue {
  return typeInstanceCell(new TypeInstance(object.owner, object.typeName, 'OBJECT', object.attributes.map(attribute => attribute.name), cells));
}
