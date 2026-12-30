import { WallDate } from '../functions/dateSupport';
import type { CellValue } from '../../engine/storage/BaseStorage';

export type TypeInstanceKind = 'OBJECT' | 'NESTED TABLE' | 'VARRAY';

function literalOf(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (value instanceof TypeInstance) return value.toString();
  if (typeof value === 'string' || value instanceof String) return `'${String(value)}'`;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
}

interface SavedInstance {
  readonly $type: readonly [owner: string, typeName: string, kind: TypeInstanceKind, attributes: readonly string[], values: readonly unknown[], shown: readonly unknown[], elementLength: number | null];
}

const isSavedInstance = (value: unknown): value is SavedInstance => typeof value === 'object' && value !== null && Array.isArray((value as { $type?: unknown }).$type);

const restoredValue = (value: unknown): unknown => {
  const date = (value as { $date?: unknown } | null)?.$date;
  return typeof date === 'string' ? new WallDate(date) : value;
};

export function parseCells(text: string): unknown {
  if (!text.includes('"$type"')) return JSON.parse(text);
  return JSON.parse(text, (_key, value: unknown) => {
    if (!isSavedInstance(value)) return value;
    const [owner, typeName, kind, attributes, values, shown, elementLength] = value.$type;
    return new TypeInstance(owner, typeName, kind, attributes, values.map(restoredValue), shown.map(restoredValue), elementLength ?? undefined);
  });
}

export class TypeInstance extends String {
  constructor(
    readonly owner: string,
    readonly typeName: string,
    readonly kind: TypeInstanceKind,
    readonly attributeNames: readonly string[],
    readonly values: readonly unknown[],
    readonly shownValues: readonly unknown[] = values,
    readonly elementLength?: number,
  ) {
    super(`${typeName}(${shownValues.map(literalOf).join(', ')})`);
  }

  toJSON(): SavedInstance {
    const saved = (value: unknown): unknown => (value instanceof Date ? { $date: value.toISOString() } : value);
    return { $type: [this.owner, this.typeName, this.kind, this.attributeNames, this.values.map(saved), this.shownValues.map(saved), this.elementLength ?? null] };
  }

  ownedBy(from: string, to: string): TypeInstance {
    const moved = (value: unknown): unknown => (value instanceof TypeInstance ? value.ownedBy(from, to) : value);
    return new TypeInstance(this.owner === from ? to : this.owner, this.typeName, this.kind, this.attributeNames, this.values.map(moved), this.shownValues.map(moved), this.elementLength);
  }

  holding(values: readonly unknown[]): TypeInstance {
    const shown = values.map(value => this.shownValues[this.values.indexOf(value)] ?? value);
    return new TypeInstance(this.owner, this.typeName, this.kind, this.attributeNames, values, shown);
  }
}

export const typeInstanceCell = (instance: TypeInstance): CellValue => instance as unknown as CellValue;

export const asTypeInstance = (value: unknown): TypeInstance | null => (value instanceof TypeInstance ? value : null);
