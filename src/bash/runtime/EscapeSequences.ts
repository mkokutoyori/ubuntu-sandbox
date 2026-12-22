import { bytesToFileText } from '@/crypto/encoding';

export type EscapeDialect = 'ansi-c' | 'echo' | 'dash' | 'printf-b' | 'printf-format' | 'gnu-printf-format' | 'dash-printf-format';

export interface DecodedEscapes {
  readonly text: string;
  readonly stopped: boolean;
  readonly digitless: readonly string[];
}

const SIMPLE: Readonly<Record<string, string>> = {
  a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\',
};

const BYTE_MARKER_BASE = 0xf700;

function byteCharacter(value: number): string {
  return value < 0x80 ? String.fromCharCode(value) : String.fromCharCode(BYTE_MARKER_BASE + value);
}

function resolveBytes(text: string): string {
  if (!/[\uf780-\uf7ff]/.test(text)) return text;
  return text.replace(/[\uf780-\uf7ff]+/g, (run) => bytesToFileText(Uint8Array.from([...run].map((character) => character.charCodeAt(0) - BYTE_MARKER_BASE))));
}

function controlCharacter(character: string): string {
  if (character === '?') return '\x7f';
  return String.fromCharCode(character.toUpperCase().charCodeAt(0) & 0x1f);
}

function takeDigits(source: string, from: number, maximum: number, pattern: RegExp): string {
  let digits = '';
  while (digits.length < maximum && from + digits.length < source.length && pattern.test(source[from + digits.length])) {
    digits += source[from + digits.length];
  }
  return digits;
}

export function decodeBackslashEscapes(source: string, dialect: EscapeDialect): DecodedEscapes {
  let text = '';
  let index = 0;
  const digitless: string[] = [];
  const dash = dialect === 'dash' || dialect === 'dash-printf-format';
  const format = dialect === 'printf-format' || dialect === 'gnu-printf-format';
  while (index < source.length) {
    const character = source[index];
    if (character !== '\\' || index + 1 >= source.length) {
      text += character;
      index++;
      continue;
    }
    const code = source[index + 1];
    index += 2;
    if (code in SIMPLE && !((dash || dialect === 'gnu-printf-format') && code === 'E')) {
      text += SIMPLE[code];
      continue;
    }
    if (code === "'" && dialect === 'ansi-c') { text += "'"; continue; }
    if (code === '"' && (dialect === 'ansi-c' || format)) { text += '"'; continue; }
    if (code === '?' && dialect === 'ansi-c') { text += '?'; continue; }
    if (code === 'c') {
      if (dialect === 'ansi-c' && index < source.length) {
        text += controlCharacter(source[index]);
        index++;
        continue;
      }
      if (dialect !== 'ansi-c' && dialect !== 'printf-format' && dialect !== 'dash-printf-format') return { text: resolveBytes(text), stopped: true, digitless };
    }
    if (code === 'x' && !dash) {
      const digits = takeDigits(source, index, 2, /[0-9a-fA-F]/);
      if (digits !== '') {
        text += byteCharacter(parseInt(digits, 16));
        index += digits.length;
        continue;
      }
      digitless.push(code);
    }
    if ((code === 'u' || code === 'U') && !dash) {
      const digits = takeDigits(source, index, code === 'u' ? 4 : 8, /[0-9a-fA-F]/);
      if (digits !== '') {
        text += String.fromCodePoint(parseInt(digits, 16));
        index += digits.length;
        continue;
      }
      digitless.push(code);
    }
    if (/[0-7]/.test(code) && code !== '0' && dialect !== 'echo') {
      const digits = code + takeDigits(source, index, 2, /[0-7]/);
      text += byteCharacter(parseInt(digits, 8) & 0xff);
      index += digits.length - 1;
      continue;
    }
    if (code === '0') {
      const digits = takeDigits(source, index, format || dialect === 'dash-printf-format' ? 2 : 3, /[0-7]/);
      text += byteCharacter(parseInt(digits === '' ? '0' : digits, 8) & 0xff);
      index += digits.length;
      continue;
    }
    text += `\\${code}`;
  }
  return { text: resolveBytes(text), stopped: false, digitless };
}
