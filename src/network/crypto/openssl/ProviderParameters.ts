import { fileTextToBytes, hexToBytes } from '@/crypto/encoding';
import type { QueuedError } from './OpenSslErrorQueue';
import { ownEntry } from './ownEntry';

export type ParameterType = 'text' | 'bytes' | 'integer' | 'unsigned';
export type ParameterTypes = Readonly<Record<string, ParameterType>>;
export type ParameterValue = string | Uint8Array | bigint;

const cryptoError = (code: number, routine: string, reason: string, file: string, line: number): QueuedError =>
  ({ code: 0x07800000 + code, library: 'common libcrypto routines', routine, reason, file: `../crypto/${file}`, line });

const ODD_DIGITS = cryptoError(103, 'hexstr2buf_sep', 'odd number of digits', 'o_str.c', 154);
const ILLEGAL_DIGIT = cryptoError(102, 'hexstr2buf_sep', 'illegal hex digit', 'o_str.c', 160);
const TOO_SMALL = cryptoError(116, 'hexstr2buf_sep', 'too small buffer', 'o_str.c', 164);
const NEGATIVE = cryptoError(122, 'prepare_from_text', 'invalid negative value', 'params_from_text.c', 60);
const NOT_HEXADECIMAL = cryptoError(0x80106, 'prepare_from_text', 'passed invalid argument', 'params_from_text.c', 100);

export class ParameterRefusal extends Error {
  constructor(readonly summary: string, readonly queue: readonly QueuedError[] = []) { super(summary); }
}

function parsedInteger(text: string, hexadecimal: boolean): bigint | null {
  const match = (hexadecimal ? /^(-?)([0-9a-fA-F]+)/ : /^(-?)(0[xX][0-9a-fA-F]+|\d+)/).exec(text);
  if (match === null) return null;
  const magnitude = BigInt(hexadecimal ? `0x${match[2]}` : match[2]);
  return match[1] === '-' ? -magnitude : magnitude;
}

function hexadecimalBytes(text: string, refuse: (error: QueuedError) => never): Uint8Array {
  const digits: string[] = [];
  for (let i = 0; i < text.length;) {
    if (text[i] === ':') { i++; continue; }
    if (i + 1 >= text.length) return refuse(ODD_DIGITS);
    const pair = text.slice(i, i + 2);
    if (!/^[0-9a-fA-F]{2}$/.test(pair)) return refuse(ILLEGAL_DIGIT);
    digits.push(pair);
    i += 2;
  }
  return digits.length > text.length >> 1 ? refuse(TOO_SMALL) : hexToBytes(digits.join(''));
}

export class ProviderParameters {
  private constructor(private readonly given: readonly (readonly [string, ParameterValue])[]) {}

  static parse(options: readonly string[], types: ParameterTypes): ProviderParameters {
    return new ProviderParameters(options.map((option) => {
      const colon = option.indexOf(':');
      if (colon < 0) throw new ParameterRefusal(`Parameter error '${option}'`);
      const refuse = (...queue: readonly QueuedError[]): never => { throw new ParameterRefusal(`Parameter error '${option}'`, queue); };
      const hexadecimal = option.startsWith('hex');
      const name = option.slice(hexadecimal ? 3 : 0, colon);
      const text = option.slice(colon + 1);
      const type = ownEntry(types, name);
      if (type === undefined) throw new ParameterRefusal(`Parameter unknown '${option}'`);
      if (type === 'text') return [name, hexadecimal ? refuse(NOT_HEXADECIMAL) : text] as const;
      if (type === 'bytes') return [name, hexadecimal ? hexadecimalBytes(text, refuse) : fileTextToBytes(text)] as const;
      const value = parsedInteger(text, hexadecimal);
      if (value === null) return refuse();
      return [name, type === 'unsigned' && value < 0n ? refuse(NEGATIVE) : value] as const;
    }));
  }

  private first(name: string): ParameterValue | undefined {
    return this.given.find(([given]) => given === name)?.[1];
  }

  text(name: string): string | undefined {
    return this.first(name) as string | undefined;
  }

  bytes(name: string): Uint8Array | undefined {
    return this.first(name) as Uint8Array | undefined;
  }

  allBytes(name: string): readonly Uint8Array[] {
    return this.given.filter(([given]) => given === name).map(([, value]) => value as Uint8Array);
  }

  number(name: string): number | undefined {
    const value = this.first(name) as bigint | undefined;
    return value === undefined ? undefined : Number(value);
  }
}
