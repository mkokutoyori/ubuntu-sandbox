import type { GawkRegex } from './GawkRegex';

export interface Pieces {
  readonly fields: readonly string[];
  readonly separators: readonly (string | null)[];
}

export type Splitter = (text: string) => Pieces;

export const LITERAL_SPECIAL = /[\\^$.[\]|()*+?{}]/;

export const splitBlanks: Splitter = (text) => {
  const fields = text.split(/[ \t\n]+/).filter((piece) => piece !== '');
  const runs = text.match(/[ \t\n]+/g) ?? [];
  const leads = /^[ \t\n]/.test(text);
  return { fields, separators: leads ? [...runs] : [null, ...runs] };
};

export const splitCharacters: Splitter = (text) => {
  const fields = Array.from(text);
  return { fields, separators: [null, ...fields.slice(1).map(() => '')] };
};

export const splitOn = (character: string): Splitter => (text) => {
  if (text === '') return { fields: [], separators: [] };
  const fields = text.split(character);
  return { fields, separators: [null, ...fields.slice(1).map(() => character)] };
};

export const splitByRegex = (regex: GawkRegex, stripsBlanks = false): Splitter => (text) => {
  if (text === '') return { fields: [], separators: [] };
  const fields: string[] = [];
  const separators: (string | null)[] = [null];
  let at = 0;
  if (stripsBlanks) {
    const blanks = /^[ \t\n]+/.exec(text);
    if (blanks !== null) {
      separators[0] = blanks[0];
      at = blanks[0].length;
    }
  }
  let start = at;
  while (at < text.length) {
    const found = regex.search(text, at, at > 0);
    if (found === null) break;
    if (found.end === found.index) {
      at = found.index + 1;
      continue;
    }
    fields.push(text.slice(start, found.index));
    separators.push(text.slice(found.index, found.end));
    at = found.end;
    start = at;
    if (at === text.length) {
      if (!stripsBlanks) fields.push('');
      return { fields, separators };
    }
  }
  if (start < text.length) fields.push(text.slice(start));
  return { fields, separators };
};

export const splitByContent = (regex: GawkRegex): Splitter => (text) => {
  const fields: string[] = [];
  const separators: string[] = [];
  let at = 0;
  let found = false;
  while (at < text.length) {
    const start = at;
    let match = regex.search(text.slice(at), 0);
    let offset = at;
    if (fields.length > 0 && match !== null && match.end === 0) {
      offset = at + 1;
      match = regex.search(text.slice(offset), 0);
    }
    found = match !== null;
    if (match === null) {
      separators.push(text.slice(start));
      break;
    }
    separators.push(text.slice(start, offset + match.index));
    fields.push(text.slice(offset + match.index, offset + match.end));
    at = offset + match.end;
  }
  if (found && at === text.length) separators.push('');
  return { fields, separators };
};

export interface FieldWidth {
  readonly skip: number;
  readonly width: number;
}

export class WidthProblem extends Error {}

export function readFieldWidths(text: string): FieldWidth[] {
  const widths: FieldWidth[] = [];
  let rest = text.trimStart();
  while (rest !== '') {
    const found = /^(?:(\d+):)?(\d+|\*)(?=\s|$)\s*/.exec(rest);
    const skipsNothing = found?.[1] !== undefined && Number(found[1]) === 0;
    if (found === null || skipsNothing || Number(found[2]) === 0) {
      const near = skipsNothing ? rest : rest.replace(/^0*[1-9]\d*:/, '');
      throw new WidthProblem(`invalid FIELDWIDTHS value, for field ${widths.length + 1}, near \`${near}'`);
    }
    rest = rest.slice(found[0].length);
    if (found[2] === '*' && rest !== '') throw new WidthProblem("`*' must be the last designator in FIELDWIDTHS");
    widths.push({ skip: Number(found[1] ?? 0), width: found[2] === '*' ? Infinity : Number(found[2]) });
  }
  return widths;
}

export const splitByWidths = (widths: readonly FieldWidth[]): Splitter => (text) => {
  const characters = Array.from(text);
  const fields: string[] = [];
  let at = 0;
  for (const { skip, width } of widths) {
    at += skip;
    if (at >= characters.length) break;
    fields.push(characters.slice(at, width === Infinity ? undefined : at + width).join(''));
    at += width;
  }
  return { fields, separators: [] };
};
