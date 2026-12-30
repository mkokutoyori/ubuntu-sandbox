export function append<T>(target: T[], added: readonly T[]): void {
  const { length } = added;
  for (let at = 0; at < length; at++) target.push(added[at]);
}

export function replaceContents<T>(target: T[], contents: readonly T[]): void {
  const kept = contents === target ? [...contents] : contents;
  target.length = 0;
  append(target, kept);
}

export function largestOf(values: Iterable<number>, floor: number): number {
  let largest = floor;
  for (const value of values) if (value > largest) largest = value;
  return largest;
}
