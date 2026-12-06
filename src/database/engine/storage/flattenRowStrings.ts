let sink = 0;

export function flattenRowStrings(row: readonly unknown[]): void {
  for (const cell of row) if (typeof cell === 'string' && cell.length > 0) sink ^= cell.charCodeAt(0);
}

export function flattenSink(): number {
  return sink;
}
