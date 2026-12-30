const INTERFACE_TABLE = 'config system interface';

export function withoutReservedInterfaces(lines: readonly string[], isReserved: (name: string) => boolean): string[] {
  const kept: string[] = [];
  let depth = 0;
  let tableDepth: number | null = null;
  let skipping = false;
  for (const line of lines) {
    const trimmed = line.trim();
    const atEntryLevel = tableDepth !== null && depth === tableDepth;
    if (trimmed.startsWith('config ')) depth += 1;
    if (trimmed === INTERFACE_TABLE) tableDepth = depth;
    if (atEntryLevel && trimmed.startsWith('edit ')) skipping = isReserved(trimmed.slice('edit '.length).replace(/"/g, ''));
    if (!skipping) kept.push(line);
    if (atEntryLevel && trimmed === 'next') skipping = false;
    if (trimmed !== 'end') continue;
    if (atEntryLevel) tableDepth = null;
    depth -= 1;
  }
  return kept;
}
