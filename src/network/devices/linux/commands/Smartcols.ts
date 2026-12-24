export interface SmartColumn {
  readonly name: string;
  readonly right?: boolean;
  readonly hint?: number;
}

export interface SmartTableStyle {
  readonly raw?: boolean;
  readonly headings?: boolean;
}

const printsPlainly = (character: string): boolean => /^[!-[\]-~]$|^[^\x00-\x7f]$/.test(character);

export function withoutBlanks(cell: string): string {
  return [...cell].map((character) => (printsPlainly(character) ? character : `\\x${character.charCodeAt(0).toString(16).padStart(2, '0')}`)).join('');
}

export function smartTable(columns: readonly SmartColumn[], rows: ReadonlyArray<readonly string[]>, style: SmartTableStyle = {}): string {
  const lines = style.headings === false ? rows : [columns.map(({ name }) => name), ...rows];
  if (rows.length === 0) return '';
  if (style.raw === true) return lines.map((cells) => `${cells.map(withoutBlanks).join(' ')}\n`).join('');
  const widths = columns.map(({ name, hint = 0 }, index) => {
    const smallest = Math.max(name.length, 1);
    const widest = Math.max(...rows.map((cells) => cells[index].length));
    if (widest < smallest) return smallest;
    return widest < hint && smallest < hint ? hint : widest;
  });
  const placed = (cell: string, index: number): string => {
    if (columns[index].right === true) return cell === '' ? cell : cell.padStart(widths[index]);
    return cell;
  };
  return lines.map((cells) => `${cells.map((cell, index) => {
    const text = placed(cell, index);
    return index === columns.length - 1 ? text : text.padEnd(widths[index]);
  }).join(' ')}\n`).join('');
}

export type SmartJsonValue = string | number | boolean | null;

export function smartJson(table: string, columns: readonly string[], rows: ReadonlyArray<readonly SmartJsonValue[]>): string {
  if (rows.length === 0) return `{\n   "${table}": [\n\n   ]\n}\n`;
  const lines = rows.map((cells) => Object.fromEntries(columns.map((name, index) => [name.toLowerCase(), cells[index]])));
  return `${JSON.stringify({ [table]: lines }, null, 3)}\n`;
}
