import { utf8ToBytes } from '../encoding';
import { YESCRYPT_DEFAULTS, YESCRYPT_RW, YESCRYPT_RW_FLAVOR_MASK, yescrypt, type YescryptParameters } from '../kdf/yescrypt';
import { systemRandom, type RandomSource } from '../random';
import { atoi64, decode64, encode64, ITOA64 } from './itoa64';

export const YESCRYPT_MAGIC = '$y$';
const DEFAULT_COST = 5;
const SALT_BYTES = 16;
const HASH_BYTES = 32;
const MAX_SALT_BYTES = 64;

interface NumberClass { readonly start: number; readonly end: number; readonly digits: number }

const NUMBER_CLASSES: readonly NumberClass[] = [
  { start: 0, end: 47, digits: 0 }, { start: 48, end: 55, digits: 1 }, { start: 56, end: 59, digits: 2 },
  { start: 60, end: 61, digits: 3 }, { start: 62, end: 62, digits: 4 },
];

function encodeNumber(value: number, minimum: number): string {
  let rest = value - minimum;
  for (const { start, end, digits } of NUMBER_CLASSES) {
    const count = (end + 1 - start) * 64 ** digits;
    if (rest < count) {
      let out = ITOA64[start + Math.floor(rest / 64 ** digits)];
      for (let digit = digits - 1; digit >= 0; digit--) out += ITOA64[Math.floor(rest / 64 ** digit) % 64];
      return out;
    }
    rest -= count;
  }
  throw new RangeError('yescrypt: parameter out of range');
}

class SettingReader {
  private at = 0;

  constructor(private readonly text: string) {}

  number(minimum: number): number {
    const lead = atoi64(this.text[this.at++]);
    if (lead < 0) return Number.NaN;
    let value = minimum;
    for (const { start, end, digits } of NUMBER_CLASSES) {
      if (lead > end) {
        value += (end + 1 - start) * 64 ** digits;
        continue;
      }
      value += (lead - start) * 64 ** digits;
      for (let digit = digits - 1; digit >= 0; digit--) {
        const next = atoi64(this.text[this.at++]);
        if (next < 0) return Number.NaN;
        value += next * 64 ** digit;
      }
      return value;
    }
    return Number.NaN;
  }

  atEnd(): boolean {
    return this.at >= this.text.length;
  }
}

function parametersOf(text: string): YescryptParameters | null {
  const reader = new SettingReader(text);
  const flavor = reader.number(0);
  const flags = flavor < YESCRYPT_RW ? flavor
    : flavor <= YESCRYPT_RW + (YESCRYPT_RW_FLAVOR_MASK >> 2) ? YESCRYPT_RW + ((flavor - YESCRYPT_RW) << 2) : Number.NaN;
  const N = 2 ** reader.number(1);
  const r = reader.number(1);
  let p = 1;
  let t = 0;
  if (!reader.atEnd()) {
    const have = reader.number(1);
    if (Number.isNaN(have) || (have & ~3) !== 0) return null;
    if ((have & 1) !== 0) p = reader.number(2);
    if ((have & 2) !== 0) t = reader.number(1);
  }
  return reader.atEnd() && [flags, N, r, p, t].every((value) => !Number.isNaN(value)) ? { flags, N, r, p, t } : null;
}

function settingOf(secret: string): string {
  return secret.split('$').slice(0, 4).join('$');
}

export function yescryptCrypt(password: string, secret: string): string | null {
  const setting = settingOf(secret);
  const [, , numbers, salted] = setting.split('$');
  if (!setting.startsWith(YESCRYPT_MAGIC) || !numbers || salted === undefined) return null;
  const parameters = parametersOf(numbers);
  const salt = decode64(salted);
  if (parameters === null || salt === null || salt.length > MAX_SALT_BYTES) return null;
  try {
    return `${setting}$${encode64(yescrypt(utf8ToBytes(password), salt, parameters, HASH_BYTES))}`;
  } catch {
    return null;
  }
}

export function newYescryptSetting(cost = DEFAULT_COST, random: RandomSource = systemRandom): string {
  const small = cost < 3;
  const flavor = YESCRYPT_RW + ((YESCRYPT_DEFAULTS & YESCRYPT_RW_FLAVOR_MASK) >> 2);
  const numbers = encodeNumber(flavor, 0) + encodeNumber(small ? cost + 9 : cost + 7, 1) + encodeNumber(small ? 8 : 32, 1);
  return `${YESCRYPT_MAGIC}${numbers}$${encode64(random(SALT_BYTES))}`;
}
