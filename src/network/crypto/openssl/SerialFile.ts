import { asn1LibraryError } from './Asn1Dump';
import type { QueuedError } from './OpenSslErrorQueue';

const readError = (code: number, reason: string, line: number): QueuedError => asn1LibraryError(code, 'a2i_ASN1_INTEGER', reason, 'f_int.c', line);

const SHORT_LINE = readError(150, 'short line', 139);
const ODD_DIGITS = readError(145, 'odd number of chars', 103);

export type SerialOutcome = { readonly value: bigint } | { readonly error: QueuedError };

export function writtenSerial(text: string): SerialOutcome {
  let digits = '';
  for (const [index, raw] of text.split('\n').entries()) {
    const line = raw.replace(/\r$/, '');
    const continues = line.endsWith('\\');
    let read = /^[0-9a-fA-F]*/.exec(line)![0];
    if (read.length < 2) return { error: SHORT_LINE };
    if (index === 0 && read.startsWith('00')) read = read.slice(2);
    if (continues) read = read.slice(0, -1);
    if (read.length % 2 === 1) return { error: ODD_DIGITS };
    digits += read;
    if (!continues) return { value: BigInt(`0x${digits === '' ? '0' : digits}`) };
  }
  return { error: SHORT_LINE };
}

export function serialDigits(serial: bigint): string {
  const digits = serial.toString(16).toUpperCase();
  return digits.length % 2 === 1 ? `0${digits}` : digits;
}
