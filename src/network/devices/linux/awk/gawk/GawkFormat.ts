import { exponential, fixed, formatGeneral, hexFloat } from '@/bash/runtime/Printf';
import { UserInput, integerText, isNumeric, magicText, numberOf, type Scalar } from './GawkValues';

const DEFAULT_PRECISION = 6;
const UINT64 = 1n << 64n;
const INT64_MIN = -(1n << 63n);

export class FormatFailure extends Error {}

export interface FormatContext {
  readonly thousands: string;
  readonly nonDecimal: boolean;
  textOf(value: Scalar): string;
}

interface Specifier {
  width: number;
  precision: number | null;
  left: boolean;
  zero: boolean;
  sign: '+' | ' ' | '';
  alternate: boolean;
  grouped: boolean;
}

const length = (text: string): number => (/[\ud800-\udfff]/.test(text) ? Array.from(text).length : text.length);

const padded = (text: string, { width, left }: Specifier, fill = ' '): string => {
  const missing = width - length(text);
  if (missing <= 0) return text;
  return left ? text + ' '.repeat(missing) : fill.repeat(missing) + text;
};

const grouped = (digits: string, separator: string): string => (separator === '' ? digits : digits.replace(/\B(?=(\d{3})+(?!\d))/g, separator));

function character(value: Scalar): string {
  if (typeof value === 'number' || (value instanceof UserInput && isNumeric(value))) {
    const code = Math.trunc(numberOf(value));
    if (code < 0 || code > 0x10ffff || (code >= 0xd800 && code < 0xe000)) return String.fromCharCode(((code % 256) + 256) % 256);
    return String.fromCodePoint(code);
  }
  return '';
}

function integer(value: number, specifier: Specifier, separator: string): string {
  const { precision, zero, left, sign, width } = specifier;
  const whole = Math.trunc(value);
  if (precision === 0 && whole === 0) return padded('', specifier);
  let digits = grouped(integerText(Math.abs(whole)), specifier.grouped ? separator : '');
  if (precision !== null) digits = digits.padStart(precision, '0');
  const lead = whole < 0 ? '-' : sign;
  if (zero && !left && precision === null) return lead + digits.padStart(width - lead.length, '0');
  return padded(lead + digits, specifier);
}

function unsigned(value: number, letter: string, specifier: Specifier, separator: string): string | null {
  const { precision, alternate, zero, left, width } = specifier;
  const whole = Math.trunc(value);
  if (!alternate && precision === 0 && value === 0) return padded('', specifier);
  let bits = BigInt(whole);
  if (bits < 0n) {
    if (bits < INT64_MIN) return null;
    bits += UINT64;
  } else if (bits >= UINT64 && letter !== 'u') return null;
  const base = letter === 'o' ? 8 : letter === 'u' ? 10 : 16;
  let digits = bits.toString(base);
  if (letter === 'X') digits = digits.toUpperCase();
  if (specifier.grouped && base === 10) digits = grouped(digits, separator);
  if (precision !== null) digits = digits.padStart(precision, '0');
  const prefix = alternate && bits !== 0n ? (base === 16 ? `0${letter}` : base === 8 ? '0' : '') : '';
  if (zero && !left && precision === null) return prefix + digits.padStart(width - prefix.length, '0');
  return padded(prefix + digits, specifier);
}

function floating(value: number, letter: string, specifier: Specifier, separator: string): string {
  const { alternate, sign, zero, left, width } = specifier;
  const precision = specifier.precision ?? DEFAULT_PRECISION;
  const size = Math.abs(value);
  let text = '';
  switch (letter.toLowerCase()) {
    case 'f': text = fixed(size, precision); break;
    case 'e': text = exponential(size, precision); break;
    case 'g': text = formatGeneral(size, precision, alternate); break;
    default: text = hexFloat(size, false);
  }
  if (alternate && !text.includes('.') && !/^0x/.test(text)) text = text.replace(/^(\d+)/, '$1.');
  if (specifier.grouped && !text.includes('e')) text = text.replace(/^\d+/, (whole) => grouped(whole, separator));
  if (letter === letter.toUpperCase()) text = text.toUpperCase();
  const lead = value < 0 || Object.is(value, -0) ? '-' : sign;
  if (zero && !left) return lead + text.padStart(width - lead.length, '0');
  return padded(lead + text, specifier);
}

const magic = (value: number, letter: string): string | null => {
  const text = magicText(value);
  return text !== null && letter === letter.toUpperCase() ? text.toUpperCase() : text;
};

export function formatText(format: string, args: readonly Scalar[], context: FormatContext): string {
  let out = '';
  let next = 0;
  let usesCount = false;
  const mixed = 'fatal: must use `count$\' on all formats or none';
  let at = 0;
  const lacking = (end: number): never => {
    throw new FormatFailure(`fatal: not enough arguments to satisfy format string\n\t\`${format}'\n\t${' '.repeat(end)}^ ran out for this one`);
  };
  while (at < format.length) {
    if (format[at] !== '%') {
      const stop = format.indexOf('%', at);
      out += format.slice(at, stop < 0 ? undefined : stop);
      at = stop < 0 ? format.length : stop;
      continue;
    }
    const start = at++;
    const specifier: Specifier = { width: 0, precision: null, left: false, zero: false, sign: '', alternate: false, grouped: false };
    let position: number | null = null;
    let stage: 'width' | 'precision' | 'done' = 'width';
    let negativePrecision = false;
    const take = (): Scalar => {
      if (position === null ? usesCount : next > 0) throw new FormatFailure(mixed);
      const index = position ?? next++;
      return index < args.length ? args[index] : lacking(at - 1);
    };
    const star = (): number => {
      const explicit = /^(\d+)\$/.exec(format.slice(at));
      if (usesCount && !/^\d/.test(format.slice(at))) throw new FormatFailure(`fatal: ${mixed}`);
      if (explicit === null) {
        if (/^\d/.test(format.slice(at))) throw new FormatFailure("fatal: no `$' supplied for positional field width or precision");
        return Math.trunc(numberOf(next < args.length ? args[next++] : lacking(at - 1)));
      }
      at += explicit[0].length;
      const index = Number(explicit[1]) - 1;
      return Math.trunc(numberOf(index < args.length ? args[index] : lacking(at - 1)));
    };
    let finished = false;
    while (!finished) {
      const letter = format[at++];
      if (letter === undefined) { out += format.slice(start); at = format.length; break; }
      if (letter >= '0' && letter <= '9') {
        if (letter === '0' && stage === 'width' && specifier.width === 0 && !specifier.left) specifier.zero = true;
        const digits = /^\d+/.exec(format.slice(at - 1))![0];
        at += digits.length - 1;
        if (stage === 'width') specifier.width = Number(digits);
        else if (!negativePrecision) specifier.precision = Number(digits);
        if (stage === 'precision') stage = 'done';
        continue;
      }
      switch (letter) {
        case '%': out += '%'; finished = true; break;
        case '$':
          if (stage !== 'width') throw new FormatFailure("fatal: `$' not permitted after period in format");
          if (specifier.width <= 0) throw new FormatFailure("fatal: argument index with `$' must be > 0");
          if (specifier.width > args.length) throw new FormatFailure(`fatal: argument index ${specifier.width} greater than total number of supplied arguments`);
          position = specifier.width - 1;
          usesCount = true;
          specifier.width = 0;
          specifier.zero = false;
          break;
        case '*': {
          const size = star();
          if (stage === 'width') {
            specifier.width = Math.abs(size);
            if (size < 0) specifier.left = true;
          } else {
            specifier.precision = size < 0 ? null : size;
            stage = 'done';
          }
          break;
        }
        case ' ': if (specifier.sign === '') specifier.sign = ' '; break;
        case '+': specifier.sign = '+'; break;
        case '-':
          if (stage === 'precision') { negativePrecision = true; specifier.precision = null; } else specifier.left = true;
          break;
        case '.': stage = 'precision'; specifier.precision = 0; break;
        case '#': specifier.alternate = true; break;
        case "'": specifier.grouped = true; break;
        case 'l': case 'L': case 'h': case 'P': break;
        case 'c': {
          const value = take();
          const text = character(value);
          out += padded(text === '' && !(typeof value === 'number') ? Array.from(context.textOf(value))[0] ?? '' : text, specifier);
          finished = true;
          break;
        }
        case 's': {
          const text = context.textOf(take());
          out += padded(specifier.precision === null ? text : Array.from(text).slice(0, specifier.precision).join(''), specifier);
          finished = true;
          break;
        }
        case 'd': case 'i': case 'u': case 'o': case 'x': case 'X':
        case 'a': case 'A': case 'e': case 'E': case 'f': case 'F': case 'g': case 'G': {
          const value = numberOf(take(), context.nonDecimal);
          const special = magic(value, letter);
          if (special !== null) out += special;
          else if (letter === 'd' || letter === 'i') out += integer(value, specifier, context.thousands);
          else if ('uoxX'.includes(letter)) out += unsigned(value, letter, specifier, context.thousands) ?? floating(value, 'g', specifier, context.thousands);
          else out += floating(value, letter, specifier, context.thousands);
          finished = true;
          break;
        }
        default: out += format.slice(start, at); finished = true;
      }
    }
  }
  return out;
}

