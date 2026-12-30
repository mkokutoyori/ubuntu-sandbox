import type { CellValue } from '../../engine/storage/BaseStorage';
import { escapedText } from './XmlNode';

const PLAIN_DECLARATION = '<?xml version="1.0"?>';

export const xmlTagName = (name: string): string => [...name].map((character, index) => (/[\p{L}_]/u.test(character) || (index > 0 && /[\p{N}.-]/u.test(character)) ? character
  : `_x${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}_`)).join('');

export function rowSetXml(columns: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | null>>, layout: 'TEXT' | 'XMLTYPE'): string | null {
  if (rows.length === 0) return null;
  const step = layout === 'TEXT' ? 1 : 2;
  const margin = (depth: number): string => ' '.repeat(depth * step);
  const lines = rows.flatMap(row => [
    `${margin(1)}<ROW>`,
    ...row.flatMap((value, index) => (value === null ? [] : [`${margin(2)}<${xmlTagName(columns[index])}>${escapedText(value)}</${xmlTagName(columns[index])}>`])),
    `${margin(1)}</ROW>`,
  ]);
  return `${[...(layout === 'TEXT' ? [PLAIN_DECLARATION] : []), '<ROWSET>', ...lines, '</ROWSET>'].join('\n')}\n`;
}

const DECODED: ReadonlyArray<readonly [RegExp, string]> = [[/&lt;/g, '<'], [/&gt;/g, '>'], [/&quot;/g, '"'], [/&apos;/g, "'"], [/&amp;/g, '&']];

export function convertedXml(text: CellValue, flag: CellValue | undefined): string | null {
  if (text === null) return null;
  if (Number(flag ?? 0) === 1) return DECODED.reduce((decoded, [entity, character]) => decoded.replace(entity, character), String(text));
  return escapedText(String(text));
}
