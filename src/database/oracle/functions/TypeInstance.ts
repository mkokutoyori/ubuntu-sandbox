import type { CellValue } from '../../engine/storage/BaseStorage';

export type TypeInstanceKind = 'OBJECT' | 'NESTED TABLE' | 'VARRAY';

function literalOf(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (value instanceof TypeInstance) return value.toString();
  if (typeof value === 'string' || value instanceof String) return `'${String(value)}'`;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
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

  holding(values: readonly unknown[]): TypeInstance {
    const shown = values.map(value => this.shownValues[this.values.indexOf(value)] ?? value);
    return new TypeInstance(this.owner, this.typeName, this.kind, this.attributeNames, values, shown);
  }
}

export const typeInstanceCell = (instance: TypeInstance): CellValue => instance as unknown as CellValue;

export const asTypeInstance = (value: unknown): TypeInstance | null => (value instanceof TypeInstance ? value : null);
