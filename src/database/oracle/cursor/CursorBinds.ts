import { bindDisplayType } from '../commands/SqlPlusBindVariable';
import { placeholdersOf } from '../plsql/placeholders';
import type { Scalar } from '../plsql';

export interface CursorBind {
  readonly name: string;
  readonly position: number;
  readonly duplicateOf: number | null;
  readonly datatype: string;
  readonly length: number | null;
  readonly value: string | null;
}

type NamedBinds = ReadonlyMap<string, { readonly type: string; readonly value: Scalar }>;

function describe(name: string, position: number, duplicateOf: number | null, bind: { type: string; value: Scalar }): CursorBind {
  const type = bindDisplayType(bind.type);
  const character = type.name === 'VARCHAR2';
  return {
    name, position, duplicateOf, datatype: type.name, length: character ? type.precision ?? null : null,
    value: bind.value === null || bind.value === undefined ? null : String(bind.value),
  };
}

export function bindsOfCursor(text: string, binds: NamedBinds | null): readonly CursorBind[] {
  if (binds === null || binds.size === 0) return [];
  const first = new Map<string, number>();
  const described: CursorBind[] = [];
  placeholdersOf(text).forEach((name, index) => {
    const bind = binds.get(name);
    if (bind === undefined) return;
    described.push(describe(name, index + 1, first.get(name) ?? null, bind));
    if (!first.has(name)) first.set(name, index + 1);
  });
  return described;
}

export function auditedBinds(binds: readonly CursorBind[]): string | null {
  const distinct = binds.filter(bind => bind.duplicateOf === null);
  if (distinct.length === 0) return null;
  return auditedValues(distinct.map(bind => bind.value));
}

export function auditedValues(values: readonly (string | null)[]): string | null {
  return values.length === 0 ? null : values.map((value, index) => ` #${index + 1}(${value?.length ?? 0}):${value ?? ' '}`).join('');
}
