export interface SqlPlusDefineValue {
  readonly text: string;
  readonly number?: number;
}

export function defineListing(name: string, value: SqlPlusDefineValue): string {
  const prefix = `DEFINE ${name.padEnd(15)} =`;
  return value.number === undefined ? `${prefix} "${value.text}" (CHAR)` : `${prefix} ${value.text} (NUMBER)`;
}
