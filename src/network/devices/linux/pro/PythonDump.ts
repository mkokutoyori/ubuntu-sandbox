export type DumpedValue = string | number | boolean | null | readonly DumpedValue[] | { readonly [key: string]: DumpedValue };

const isMapping = (value: DumpedValue): value is { readonly [key: string]: DumpedValue } => value !== null && typeof value === 'object' && !Array.isArray(value);
const asciiOnly = (text: string): string => JSON.stringify(text).replace(/[\u007f-\uffff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
const sortedEntries = (value: { readonly [key: string]: DumpedValue }): Array<[string, DumpedValue]> => Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

export function pythonJson(value: DumpedValue, sorted = true): string {
  if (typeof value === 'string') return asciiOnly(value);
  if (Array.isArray(value)) return `[${value.map((item: DumpedValue) => pythonJson(item, sorted)).join(', ')}]`;
  if (isMapping(value)) {
    const entries = sorted ? sortedEntries(value) : Object.entries(value);
    return `{${entries.map(([key, item]) => `${asciiOnly(key)}: ${pythonJson(item, sorted)}`).join(', ')}}`;
  }
  return String(value);
}

const YAML_WIDTH = 80;
const RESOLVED_OTHERWISE = /^(?:|~|null|true|false|yes|no|on|off|[-+]?[\d.][\d._]*(?:e[-+]?\d+)?|\d{4}-\d\d?-\d\d?.*)$/i;
const NOT_PLAIN = /^[\s\-?:,[\]{}#&*!|>'"%@`]|: |:$| #|\s$|\n/;

function folded(text: string, column: number, indent: number): string {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const start = lines.length === 0 ? column : indent;
    if (line !== '' && start + line.length > YAML_WIDTH) {
      lines.push(line);
      line = word;
    } else line = line === '' ? word : `${line} ${word}`;
  }
  return [...lines, line].join(`\n${' '.repeat(indent)}`);
}

function yamlScalar(value: string | number | boolean | null, column: number, indent: number): string {
  if (typeof value !== 'string') return value === null ? 'null' : String(value);
  if (!RESOLVED_OTHERWISE.test(value) && !NOT_PLAIN.test(value)) return folded(value, column, indent);
  const quoted = value.split('\n').map((line) => line.replace(/'/g, "''")).join(`\n\n${' '.repeat(indent)}`);
  return `'${value.includes('\n') ? quoted : folded(quoted, column + 1, indent)}'`;
}

function yamlLines(value: DumpedValue, indent: number): string {
  const margin = ' '.repeat(indent);
  if (Array.isArray(value)) {
    return value.map((item: DumpedValue) => (item !== null && typeof item === 'object'
      ? `${margin}- ${yamlLines(item, indent + 2).slice(indent + 2)}` : `${margin}- ${yamlScalar(item as string, indent + 2, indent + 2)}\n`)).join('');
  }
  if (!isMapping(value)) return `${margin}${yamlScalar(value as string, indent, indent + 2)}\n`;
  return sortedEntries(value).map(([key, item]) => {
    const head = `${margin}${yamlScalar(key, indent, indent)}:`;
    if (Array.isArray(item)) return item.length === 0 ? `${head} []\n` : `${head}\n${yamlLines(item, indent)}`;
    if (isMapping(item)) return Object.keys(item).length === 0 ? `${head} {}\n` : `${head}\n${yamlLines(item, indent + 2)}`;
    return `${head} ${yamlScalar(item as string, head.length + 1, indent + 2)}\n`;
  }).join('');
}

export const pythonYaml = (value: DumpedValue): string => yamlLines(value, 0);
