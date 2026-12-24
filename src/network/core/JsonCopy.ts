export function jsonCopy(value: unknown, key = ''): unknown {
  if (typeof value === 'object' && value !== null) {
    const revived = typeof (value as { toJSON?: unknown }).toJSON === 'function'
      ? (value as { toJSON(key: string): unknown }).toJSON(key)
      : value;
    if (typeof revived !== 'object' || revived === null) return primitiveCopy(revived);
    if (revived instanceof String || revived instanceof Number || revived instanceof Boolean) return revived.valueOf();
    if (Array.isArray(revived)) return revived.map((entry, index) => jsonCopy(entry, String(index)) ?? null);
    const copy: Record<string, unknown> = {};
    for (const name of Object.keys(revived)) {
      const member = jsonCopy((revived as Record<string, unknown>)[name], name);
      if (member !== undefined) copy[name] = member;
    }
    return copy;
  }
  return primitiveCopy(value);
}

function primitiveCopy(value: unknown): unknown {
  switch (typeof value) {
    case 'number': return Number.isFinite(value) ? (value === 0 ? 0 : value) : null;
    case 'bigint': throw new TypeError('Do not know how to serialize a BigInt');
    case 'function':
    case 'symbol': return undefined;
    default: return value;
  }
}
