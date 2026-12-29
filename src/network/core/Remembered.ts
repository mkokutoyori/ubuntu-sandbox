export const REMEMBERED_TEXTS = 20_000;

export function remembered<K, T>(memory: Map<K, T>, key: K, value: T, capacity = REMEMBERED_TEXTS): T {
  if (memory.size >= capacity) memory.clear();
  memory.set(key, value);
  return value;
}

export function remembering<K, T>(compute: (key: K) => T, capacity = 2_000): (key: K) => T {
  const memory = new Map<K, { readonly value: T }>();
  return (key) => (memory.get(key) ?? remembered(memory, key, { value: compute(key) }, capacity)).value;
}
