import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export type ListField = readonly [label: string, value: string];

export function renderListBlock(fields: readonly ListField[]): string[] {
  const width = Math.max(...fields.map(([label]) => label.length)) + 2;
  return fields.map(([label, value]) => `${padToWidth(`${label}:`, width)}${value}`);
}

export function csvLine(cells: readonly string[]): string {
  return cells.map((cell) => `"${cell}"`).join(',');
}
