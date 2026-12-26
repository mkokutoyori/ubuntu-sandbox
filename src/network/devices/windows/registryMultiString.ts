export const MULTI_SZ_SEPARATOR = '\\0';

export function joinMultiString(items: readonly string[]): string {
  return items.join(MULTI_SZ_SEPARATOR);
}

export function splitMultiString(raw: string): string[] {
  return raw.split(MULTI_SZ_SEPARATOR).map(item => item.trim()).filter(item => item !== '');
}
