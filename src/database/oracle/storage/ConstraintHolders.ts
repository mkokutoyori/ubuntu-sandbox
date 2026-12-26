import type { ColumnDataType } from '../../engine/catalog/DataType';
import type { BaseStorage, ConstraintMeta, ViewMeta } from '../../engine/storage/BaseStorage';

export interface HeldColumn {
  readonly name: string;
  readonly dataType: ColumnDataType;
}

export interface ConstraintHolder {
  readonly kind: 'TABLE' | 'VIEW';
  readonly schema: string;
  readonly name: string;
  readonly columns: readonly HeldColumn[];
  constraints: ConstraintMeta[];
}

const UNTYPED_COLUMN: ColumnDataType = { baseType: 'VARCHAR2' } as unknown as ColumnDataType;

export function viewAsHolder(view: ViewMeta): ConstraintHolder {
  return {
    kind: 'VIEW', schema: view.schema, name: view.name,
    columns: (view.columns ?? []).map((name, index) => ({ name: name.toUpperCase(), dataType: view.columnTypes?.[index] ?? UNTYPED_COLUMN })),
    get constraints(): ConstraintMeta[] { return view.constraints ?? []; },
    set constraints(next: ConstraintMeta[]) { view.constraints = next; },
  };
}

export function constraintHolder(storage: BaseStorage, schema: string, name: string): ConstraintHolder | undefined {
  const table = storage.getTableMeta(schema, name);
  if (table !== undefined && table !== null) {
    return {
      kind: 'TABLE', schema, name: table.name, columns: table.columns,
      get constraints(): ConstraintMeta[] { return table.constraints; },
      set constraints(next: ConstraintMeta[]) { table.constraints = next; },
    };
  }
  const view = storage.getViewMeta(schema, name);
  return view === undefined ? undefined : viewAsHolder(view);
}

export function constraintHoldersOf(storage: BaseStorage, schema: string): ConstraintHolder[] {
  const owner = schema.toUpperCase();
  const names = [...storage.getTableNames(owner), ...storage.getAllViews().filter(view => view.schema === owner && view.constraints !== undefined).map(view => view.name)];
  return names.map(name => constraintHolder(storage, owner, name)).filter((holder): holder is ConstraintHolder => holder !== undefined);
}

export function constraintNameTaken(storage: BaseStorage, schema: string, name: string): boolean {
  return constraintHoldersOf(storage, schema).some(holder => holder.constraints.some(constraint => constraint.name === name));
}

export function foreignKeysOn(storage: BaseStorage, schema: string, parent: string): Array<{ meta: ConstraintHolder; constraint: ConstraintMeta }> {
  return constraintHoldersOf(storage, schema).flatMap(meta => meta.constraints
    .filter(constraint => constraint.type === 'FOREIGN_KEY' && constraint.refTable?.toUpperCase().split('.').pop() === parent)
    .map(constraint => ({ meta, constraint })));
}

export const columnNamesOf = (storage: BaseStorage, schema: string, name: string): string[] => constraintHolder(storage, schema, name)?.columns.map(column => column.name.toUpperCase()) ?? [];

export function generatedConstraintName(storage: BaseStorage, nextNumber: () => number): string {
  const taken = new Set(storage.getSchemas().flatMap(schema => constraintHoldersOf(storage, schema)).flatMap(holder => holder.constraints.map(constraint => constraint.name)));
  for (;;) {
    const name = `SYS_C${String(10000 + nextNumber()).padStart(6, '0')}`;
    if (!taken.has(name)) return name;
  }
}
