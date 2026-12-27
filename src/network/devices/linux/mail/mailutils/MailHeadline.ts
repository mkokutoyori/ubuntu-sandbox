type Align = 'left' | 'right';

interface Segment {
  readonly align: Align;
  readonly width: number;
  readonly letter: string | null;
  readonly text: string;
}

const NUMBERS = 'lLmo';

function segmentsOf(format: string): Segment[] {
  const segments: Segment[] = [];
  const pattern = /%([-+]?)(\d*)(.)|[^%]+/gs;
  for (let found = pattern.exec(format); found !== null; found = pattern.exec(format)) {
    const [text, sign, width, letter] = found;
    if (letter === undefined) segments.push({ align: 'left', width: 0, letter: null, text });
    else if (letter === '%') segments.push({ align: 'left', width: 0, letter: null, text: '%' });
    else segments.push({ align: sign === '-' ? 'left' : sign === '+' || NUMBERS.includes(letter) ? 'right' : 'left', width: Number(width), letter, text });
  }
  return segments;
}

export function formatHeadline(format: string, columns: number, valueOf: (letter: string) => string): string {
  let room = columns - 2;
  let line = '';
  for (const { align, width, letter, text } of segmentsOf(format)) {
    const value = letter === null ? text : valueOf(letter);
    const taken = Math.min(width === 0 ? value.length : width, room);
    const shown = value.slice(0, taken);
    line += align === 'right' ? shown.padStart(taken) : shown.padEnd(taken);
    room -= taken;
  }
  return line;
}
