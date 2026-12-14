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
  ) {
    super(`${typeName}(${values.map(literalOf).join(', ')})`);
  }
}

export const typeInstanceCell = (instance: TypeInstance): CellValue => instance as unknown as CellValue;

export const asTypeInstance = (value: unknown): TypeInstance | null => (value instanceof TypeInstance ? value : null);
