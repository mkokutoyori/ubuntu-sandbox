import type { ColumnDataType } from '../engine/catalog/DataType';

export interface UnusedColumnDefinition {
  internalId: number;
  name: string;
  dataType: ColumnDataType;
  nullable: boolean;
}

export function liveInternalIds(liveCount: number, unused: readonly UnusedColumnDefinition[]): number[] {
  const taken = new Set(unused.map(column => column.internalId));
  const ids: number[] = [];
  for (let id = 1; ids.length < liveCount; id++) if (!taken.has(id)) ids.push(id);
  return ids;
}

export function unusedColumnName(internalId: number, when: Date): string {
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
  const stamp = `${pad(when.getFullYear() % 100)}${pad(when.getMonth() + 1)}${pad(when.getDate())}${pad(when.getHours())}:${pad(when.getMinutes())}:${pad(when.getSeconds())}`;
  return `SYS_C${pad(internalId, 5)}_${stamp}$`;
}
