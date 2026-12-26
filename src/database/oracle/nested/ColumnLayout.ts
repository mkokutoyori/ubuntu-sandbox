import type { ColumnDataType } from '../../engine/catalog/DataType';
import { parseOracleType } from '../../engine/catalog/DataType';
import type { TableMeta } from '../../engine/storage/BaseStorage';
import { elementTypeOf, findUserType, sizedType, type ElementType } from '../functions/TypeElements';
import type { CollectionType, ObjectTypeAttribute, TypeRegistry } from '../metadata/TypeRegistry';
import { NESTED_TABLE_ID, nestedKeyType } from './NestedTableKey';
import { writtenItem } from './UserTypeColumns';

const OBJECT_LENGTH = 1;
const NESTED_LENGTH = 16;
const VARRAY_HEADER = 17;
const OBJECT_HEADER = 11;
const LENGTH_BYTE = 1;
const LARGEST_INLINE_VARRAY = 4000;
const LARGE_VARRAY_LENGTH = 3752;

export interface LaidColumn {
  readonly source: number;
  readonly name: string;
  readonly item: string;
  readonly dataType: ColumnDataType;
  readonly typeOwner: string | null;
  readonly length: number | null;
  readonly hidden: boolean;
  readonly virtual: boolean;
  readonly internalId: number;
  readonly segmentId: number | null;
}

export type NativeLength = (type: ColumnDataType) => number | null;

const padded = (value: number): string => String(value).padStart(5, '0');
const native = (type: ElementType): ColumnDataType => parseOracleType(type.name, type.precision, type.scale);

export class ColumnLayout {
  constructor(private readonly types: TypeRegistry, private readonly nativeLength: NativeLength) {}

  isLargeVarray(type: CollectionType): boolean {
    return this.varrayBytes(type) > LARGEST_INLINE_VARRAY;
  }

  of(table: TableMeta): LaidColumn[] {
    const unused = new Set((table.unusedColumnDefinitions ?? []).map(column => column.internalId));
    const laid: LaidColumn[] = [];
    let internalId = 0;
    let segmentId = 0;
    const add = (column: Omit<LaidColumn, 'internalId' | 'segmentId' | 'name'> & { name?: string | ((id: number) => string) }): number => {
      do { internalId++; if (unused.has(internalId)) segmentId++; } while (unused.has(internalId));
      const name = typeof column.name === 'function' ? column.name(internalId) : column.name ?? `SYS_NC${padded(internalId)}$`;
      laid.push({ ...column, name, internalId, segmentId: column.virtual ? null : ++segmentId });
      return internalId;
    };
    const late = table.lateItems ?? [];
    const postponed = new Map<string, () => void>();
    const place = (source: number, path: readonly string[], dataType: ColumnDataType, schema: string, declared?: { hidden: boolean; virtual: boolean }, resumed = false): void => {
      const item = writtenItem(path);
      if (!resumed && late.some(waiting => waiting.item === item)) { postponed.set(item, () => place(source, path, dataType, schema, declared, true)); return; }
      const user = findUserType(this.types, String(dataType.name), schema);
      const base = { source, item, dataType, hidden: declared?.hidden ?? true, ...(declared === undefined ? {} : { name: path[0] }) };
      if (user === undefined) { add({ ...base, typeOwner: null, length: this.nativeLength(dataType), virtual: declared?.virtual ?? false }); return; }
      const typed = { ...base, dataType: { ...dataType, name: user.type.typeName }, typeOwner: user.type.owner };
      if (user.form === 'object') {
        if (declared !== undefined) add({ ...typed, length: OBJECT_LENGTH, virtual: false });
        for (const attribute of user.type.attributes) place(source, [...path, attribute.name], this.typeOfAttribute(attribute), user.type.owner);
      } else if (user.type.collType === 'TABLE') {
        const holder = add({ ...typed, length: NESTED_LENGTH, virtual: true });
        add({ source, item, dataType: nestedKeyType(), typeOwner: null, length: NESTED_LENGTH, hidden: true, virtual: false, name: id => `SYS_NC${padded(holder)}${padded(id)}$` });
      } else add({ ...typed, length: this.varrayLength(user.type), virtual: false });
    };
    const declared = table.columns.map((column, source) => ({ column, source }));
    const ordered = table.nestedIn === undefined ? declared : [...declared.filter(({ column }) => column.name === NESTED_TABLE_ID), ...declared.filter(({ column }) => column.name !== NESTED_TABLE_ID)];
    ordered.forEach(({ column, source }, index) => {
      place(source, [column.name], column.dataType, table.schema, { hidden: column.invisible === true, virtual: column.virtual !== undefined });
      if (column.name === NESTED_TABLE_ID && table.elementType !== undefined) {
        const [owner, name] = table.elementType.split('.');
        add({ source, name: 'SYS_NC_ROWINFO$', item: 'SYS_NC_ROWINFO$', dataType: { ...column.dataType, name }, typeOwner: owner, length: OBJECT_LENGTH, hidden: true, virtual: true });
      }
      for (const { item, after } of late) {
        if (after === index + 1 || (after > ordered.length && index === ordered.length - 1)) postponed.get(item)?.();
      }
    });
    return laid;
  }

  private typeOfAttribute(attribute: ObjectTypeAttribute): ColumnDataType {
    return native(sizedType(attribute.typeName, attribute));
  }

  private varrayLength(type: CollectionType): number {
    return this.isLargeVarray(type) ? LARGE_VARRAY_LENGTH : this.varrayBytes(type);
  }

  private varrayBytes(type: CollectionType): number {
    return VARRAY_HEADER + (type.upperBound ?? 0) * this.elementBytes(elementTypeOf(type), type.owner);
  }

  private elementBytes(type: ElementType, owner: string): number {
    const user = findUserType(this.types, type.name, owner);
    if (user === undefined) return (this.nativeLength(native(type)) ?? 0) + LENGTH_BYTE;
    if (user.form === 'collection') return NESTED_LENGTH + LENGTH_BYTE;
    return user.type.attributes.reduce((total, attribute) => total + this.elementBytes(sizedType(attribute.typeName, attribute), user.type.owner), OBJECT_HEADER + LENGTH_BYTE);
  }
}
