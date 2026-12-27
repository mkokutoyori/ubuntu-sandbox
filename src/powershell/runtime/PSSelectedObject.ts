const selected = new WeakSet<object>();

export function asSelectedObject<T extends object>(value: T): T {
  selected.add(value);
  return value;
}

export function isSelectedObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null && selected.has(value);
}
