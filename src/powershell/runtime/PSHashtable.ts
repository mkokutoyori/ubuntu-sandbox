const hashtables = new WeakSet<object>();

export function asHashtable<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) hashtables.add(value as unknown as object);
  return value;
}

export function asObject<T>(value: T): T {
  if (typeof value === 'object' && value !== null) hashtables.delete(value as unknown as object);
  return value;
}

export function isHashtable(value: unknown): boolean {
  return typeof value === 'object' && value !== null && hashtables.has(value);
}
