const DATE_TAG = '$date';
const FLOAT_TAG = '$float';

export function encodeWireValue(value: unknown): string {
  return JSON.stringify(value, function (this: Record<string, unknown>, key: string, encoded: unknown): unknown {
    const original = this[key];
    if (original instanceof Date) return { [DATE_TAG]: original.getTime() };
    if (typeof original === 'number' && !Number.isFinite(original)) return { [FLOAT_TAG]: String(original) };
    return encoded;
  });
}

export function decodeWireValue(text: string): unknown {
  return JSON.parse(text, (_, value: unknown) => {
    if (value === null || typeof value !== 'object') return value;
    if (DATE_TAG in value) return new Date(Number(value[DATE_TAG]));
    if (FLOAT_TAG in value) return Number(value[FLOAT_TAG]);
    return value;
  });
}
