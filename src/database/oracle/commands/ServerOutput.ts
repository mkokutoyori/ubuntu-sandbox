export type ServerOutputFormat = 'WORD_WRAPPED' | 'WRAPPED' | 'TRUNCATED';

export interface ServerOutputSettings {
  enabled: boolean;
  size: number | null;
  format: ServerOutputFormat;
}

export type ServerOutputParse = { ok: true; settings: ServerOutputSettings } | { ok: false; lines: string[] };

const MINIMUM_SIZE = 2000;
const MAXIMUM_SIZE = 1000000;

const USAGE = ['Usage: SET SERVEROUTPUT { ON | OFF } [SIZE {n | UNL[IMITED]}]', '\t     [ FOR[MAT] { WRA[PPED] | WOR[D_WRAPPED] | TRU[NCATED] } ]'];

const FORMAT_WORDS: Array<[RegExp, ServerOutputFormat]> = [[/^WRA(?:P(?:P(?:E(?:D)?)?)?)?$/, 'WRAPPED'], [/^WOR(?:D(?:_(?:W(?:R(?:A(?:P(?:P(?:E(?:D)?)?)?)?)?)?)?)?)?$/, 'WORD_WRAPPED'], [/^TRU(?:N(?:C(?:A(?:T(?:E(?:D)?)?)?)?)?)?$/, 'TRUNCATED']];

export function parseServerOutput(value: string, current: ServerOutputSettings): ServerOutputParse {
  const words = value.trim().toUpperCase().split(/\s+/).filter(word => word !== '');
  if (words[0] !== 'ON' && words[0] !== 'OFF') return { ok: false, lines: [`SP2-0158: unknown SET option "${(value.trim().split(/\s+/)[0] ?? '').toLowerCase()}"`, 'SP2-0265: serveroutput must be set ON or OFF'] };
  const next: ServerOutputSettings = { ...current, enabled: words[0] === 'ON' };
  let index = 1;
  while (index < words.length) {
    const word = words[index];
    if (/^SIZE?$/.test(word) && words[index + 1] !== undefined) {
      const amount = words[index + 1];
      if (/^UNL(?:I(?:M(?:I(?:T(?:E(?:D)?)?)?)?)?)?$/.test(amount)) next.size = null;
      else if (/^\d+$/.test(amount)) {
        const size = Number(amount);
        if (size < MINIMUM_SIZE || size > MAXIMUM_SIZE) return { ok: false, lines: [`SP2-0547: size option ${size} out of range (${MINIMUM_SIZE} through ${MAXIMUM_SIZE})`] };
        next.size = size;
      } else return { ok: false, lines: USAGE };
      index += 2;
    } else if (/^FOR(?:M(?:A(?:T)?)?)?$/.test(word) && words[index + 1] !== undefined) {
      const format = FORMAT_WORDS.find(([pattern]) => pattern.test(words[index + 1]))?.[1];
      if (format === undefined) return { ok: false, lines: USAGE };
      next.format = format;
      index += 2;
    } else return { ok: false, lines: USAGE };
  }
  return { ok: true, settings: next };
}

export function describeServerOutput(settings: ServerOutputSettings): string {
  return settings.enabled ? `serveroutput ON SIZE ${settings.size === null ? 'UNLIMITED' : settings.size} FORMAT ${settings.format}` : 'serveroutput OFF';
}

const piecesAtWords = (text: string, width: number): string[] => {
  const pieces: string[] = [];
  let rest = text.replace(/^ +/, '');
  while (rest.length > width) {
    const space = rest.lastIndexOf(' ', width);
    const taken = space > 0 ? space : width;
    pieces.push(rest.slice(0, taken));
    rest = space > 0 ? rest.slice(taken).replace(/^ +/, '') : rest.slice(taken);
  }
  return rest === '' ? pieces : [...pieces, rest];
};

const piecesOfWidth = (text: string, width: number): string[] =>
  Array.from({ length: Math.max(1, Math.ceil(text.length / width)) }, (_, index) => text.slice(index * width, (index + 1) * width));

function printedPieces(text: string, format: ServerOutputFormat, width: number): string[] {
  if (format === 'WORD_WRAPPED') return piecesAtWords(text, width);
  return format === 'WRAPPED' ? piecesOfWidth(text, width) : [text.slice(0, width)];
}

export interface ServerOutputLayout {
  readonly format: ServerOutputFormat;
  readonly linesize: number;
  readonly repeatsFinalBreaks: boolean;
}

export function formatServerOutput(lines: readonly string[], layout: ServerOutputLayout): string[] {
  const width = Math.max(1, layout.linesize);
  return lines.flatMap(text => {
    const pieces = printedPieces(text, layout.format, width);
    if (!layout.repeatsFinalBreaks || pieces.length === 0) return pieces;
    const last = pieces[pieces.length - 1];
    return [...pieces.slice(0, -1), last.replace(/\n+$/, breaks => breaks + breaks).slice(0, Math.max(width, last.length))];
  }).flatMap(piece => piece.replace(/ +$/, '').split('\n'));
}
