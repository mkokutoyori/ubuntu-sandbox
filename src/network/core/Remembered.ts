export const REMEMBERED_TEXTS = 20_000;

export function remembered<K, T>(memory: Map<K, T>, key: K, value: T, capacity = REMEMBERED_TEXTS): T {
  if (memory.size >= capacity) memory.clear();
  memory.set(key, value);
  return value;
}

export function rememberingText<T>(compute: (text: string) => T, capacity = 2_000): (text: string) => T {
  const memory = new Map<string, { readonly value: T }>();
  return (text) => (memory.get(text) ?? remembered(memory, text, { value: compute(text) }, capacity)).value;
}
