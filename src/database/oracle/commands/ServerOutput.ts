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

const wrapAtWords = (line: string, width: number): string[] => {
  const out: string[] = [];
  let rest = line;
  while (rest.length > width) {
    const cut = rest.lastIndexOf(' ', width);
    if (cut <= 0) { out.push(rest.slice(0, width)); rest = rest.slice(width); continue; }
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut + 1).trimStart();
  }
  out.push(rest);
  return out;
};

export function formatServerOutput(lines: readonly string[], format: ServerOutputFormat, linesize: number): string[] {
  const width = Math.max(1, linesize);
  return lines.flatMap(raw => (raw.includes('\n') ? multilineOutput(raw, format, width) : singleLineOutput(raw, format, width)));
}

function multilineOutput(raw: string, format: ServerOutputFormat, width: number): string[] {
  const text = raw.replace(/\n+$/, '');
  const trailingBreaks = raw.length - text.length;
  const [first, ...others] = text.split('\n');
  const shown = [first, ...others].flatMap((segment, index) => {
    if (segment === '') return [''];
    if (format === 'WORD_WRAPPED') return wrapAtWords(index === 0 ? segment.trimStart() : segment, width);
    return singleLineOutput(segment, format, width);
  });
  return [...shown, ...Array<string>(2 * trailingBreaks).fill('')];
}

function singleLineOutput(raw: string, format: ServerOutputFormat, width: number): string[] {
  const line = raw.replace(/\s+$/, '');
  if (format === 'WORD_WRAPPED') {
    const trimmed = line.trim();
    return trimmed === '' ? [] : wrapAtWords(trimmed, width);
  }
  if (format === 'TRUNCATED') return [line.slice(0, width)];
  if (line.length <= width) return [line];
  const pieces: string[] = [];
  for (let at = 0; at < line.length; at += width) pieces.push(line.slice(at, at + width).replace(/\s+$/, ''));
  return pieces;
}
