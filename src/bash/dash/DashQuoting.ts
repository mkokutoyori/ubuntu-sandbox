export function requoteSingle(value: string): string {
  if (value === '') return "''";
  return value.split(/('+)/).filter((part) => part !== '').map((part) => (part.startsWith("'") ? `"${part}"` : `'${part}'`)).join('');
}
