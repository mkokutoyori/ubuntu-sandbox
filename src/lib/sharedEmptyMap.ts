class SharedEmptyMap<K, V> extends Map<K, V> {
  constructor(private readonly refusal: string) {
    super();
  }

  override set(key: K): never {
    throw new Error(`${String(key)}: ${this.refusal}`);
  }
}

export function sharedEmptyMap<K, V>(refusal: string): Map<K, V> {
  return new SharedEmptyMap<K, V>(refusal);
}
