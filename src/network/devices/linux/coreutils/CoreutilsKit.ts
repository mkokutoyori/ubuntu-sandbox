import type { WrittenChunk } from '@/bash/runtime/OutputLog';
import { bytesToFileText, fileTextByteLength, fileTextToBytes } from '@/crypto/encoding';
import { COREUTILS_DOCS } from './CoreutilsDocs';
import { isUtf8Locale } from '../locale/LocaleEnvironment';

export interface CoreutilsRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly interleaved: string;
  readonly exitCode: number;
  readonly chunks?: readonly WrittenChunk[];
}

export type FileRead =
  | { readonly kind: 'ok'; readonly text: string; readonly size?: number }
  | { readonly kind: 'missing' }
  | { readonly kind: 'directory' }
  | { readonly kind: 'denied' }
  | { readonly kind: 'unresolved'; readonly reason: string };

export interface CoreutilsIO {
  readonly stdin: string | undefined;
  read(name: string): FileRead;
  readBytes?(name: string, count: number): string | null;
  write?(name: string, text: string): boolean;
  openRefusal?(name: string): string | null;
  remove?(name: string): boolean;
  removalRefusal?(name: string): string | null;
}

export class Streams {
  private out = '';
  private err = '';
  private both = '';
  private readonly chunks: WrittenChunk[] = [];
  exitCode = 0;

  stdout(text: string): void {
    this.out += text;
    this.both += text;
    if (text !== '') this.chunks.push({ fd: 1, text });
  }

  stderr(text: string): void {
    this.err += text;
    this.both += text;
    if (text !== '') this.chunks.push({ fd: 2, text });
  }

  diagnostic(line: string): void {
    this.stderr(`${line}\n`);
  }

  result(): CoreutilsRun & { readonly chunks: readonly WrittenChunk[] } {
    return { stdout: this.out, stderr: this.err, interleaved: this.both, exitCode: this.exitCode, chunks: this.chunks };
  }
}

export interface WriteFailure {
  readonly stage: 'open' | 'write';
  readonly reason: string;
}

export function writeOutput(io: CoreutilsIO, name: string, text: string): WriteFailure | null {
  const refusal = io.openRefusal?.(name) ?? null;
  if (refusal !== null) return { stage: 'open', reason: refusal };
  if (io.write === undefined) return { stage: 'open', reason: 'No such file or directory' };
  return io.write(name, text) ? null : { stage: 'write', reason: 'No space left on device' };
}

export function writeFailureLine(program: string, name: string, failure: WriteFailure): string {
  return failure.stage === 'open' ? `${program}: ${quotef(name)}: ${failure.reason}` : `${program}: write error: ${failure.reason}`;
}

export function readFailureText(read: FileRead): string {
  switch (read.kind) {
    case 'directory': return 'Is a directory';
    case 'denied': return 'Permission denied';
    case 'unresolved': return read.reason;
    default: return 'No such file or directory';
  }
}

export function usageFailure(program: string, line: string | null): CoreutilsRun {
  const streams = new Streams();
  if (line !== null) streams.diagnostic(line);
  streams.diagnostic(`Try '${program} --help' for more information.`);
  streams.exitCode = 1;
  return streams.result();
}

export function docsResult(program: string, which: 'help' | 'version'): CoreutilsRun {
  const streams = new Streams();
  streams.stdout(`${COREUTILS_DOCS[program][which]}\n`);
  return streams.result();
}

export function asDispatch(run: CoreutilsRun): { output: string; exitCode: number; stderr?: string; interleaved?: string; chunks?: readonly WrittenChunk[] } {
  if (run.stderr === '') return { output: run.stdout, exitCode: run.exitCode };
  return { output: run.stdout, exitCode: run.exitCode, stderr: run.stderr, interleaved: run.interleaved, ...(run.chunks === undefined ? {} : { chunks: run.chunks }) };
}

let curlyQuotes = true;

export function useLocaleQuotes(locale: string): void {
  curlyQuotes = isUtf8Locale(locale);
}

export const usesCurlyQuotes = (): boolean => curlyQuotes;

const escapeQuoted = (text: string): string => text.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t');
export const quoteLocale = (text: string): string => (curlyQuotes ? `‘${escapeQuoted(text)}’` : `'${escapeQuoted(text).replace(/'/g, "\\'")}'`);
export const quoteShell = (text: string): string => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(text) ? `'${text}'` : `'${text.replace(/'/g, `'\\''`)}'`);

export const quotef = (text: string): string => (/^[A-Za-z0-9_@%+,./{}\]-][A-Za-z0-9_@%+,./{}\]~#-]*$/.test(text) ? text : `'${text.replace(/'/g, `'\\''`)}'`);

const UINTMAX_MAX = (1n << 64n) - 1n;

const SCALED_POWERS: Readonly<Record<string, number>> = {
  k: 1, K: 1, M: 2, m: 2, G: 3, g: 3, T: 4, t: 4, P: 5, E: 6, Z: 7, Y: 8, R: 9, Q: 10,
};

const FIXED_FACTORS: Readonly<Record<string, bigint>> = { b: 512n, B: 1024n, c: 1n, w: 2n };

export interface SuffixedNumber {
  readonly value: bigint;
  readonly rest: string;
  readonly consumed: number;
  readonly invalid: boolean;
  readonly invalidSuffix: boolean;
  readonly overflow: boolean;
}

export function scanSuffixedNumber(text: string, validSuffixes: string): SuffixedNumber {
  const failed = (consumed: number): SuffixedNumber => ({ value: 0n, rest: text.slice(consumed), consumed, invalid: true, invalidSuffix: false, overflow: false });
  const lead = /^\s*/.exec(text)?.[0].length ?? 0;
  if (text[lead] === '-') return failed(0);
  const digits = /^\s*\+?(\d+)/.exec(text);
  let value: bigint;
  let consumed: number;
  if (digits === null) {
    if (text === '' || !validSuffixes.includes(text[0])) return failed(0);
    value = 1n;
    consumed = 0;
  } else {
    value = BigInt(digits[1]);
    consumed = digits[0].length;
  }
  let overflow = value > UINTMAX_MAX;
  const at = text[consumed];
  if (at === undefined) return { value, rest: '', consumed, invalid: false, invalidSuffix: false, overflow };
  const unscaled = (): SuffixedNumber => ({ value, rest: text.slice(consumed), consumed, invalid: false, invalidSuffix: true, overflow });
  if (!validSuffixes.includes(at)) return unscaled();
  let base = 1024n;
  let width = 1;
  const power = SCALED_POWERS[at];
  if (power !== undefined && validSuffixes.includes('0')) {
    if (text[consumed + 1] === 'i') {
      if (text[consumed + 2] === 'B') width += 2;
    } else if (text[consumed + 1] === 'B' || text[consumed + 1] === 'D') {
      base = 1000n;
      width += 1;
    }
  }
  const factor = power !== undefined ? base ** BigInt(power) : FIXED_FACTORS[at];
  if (factor === undefined) return unscaled();
  value *= factor;
  if (value > UINTMAX_MAX) {
    overflow = true;
    value = UINTMAX_MAX;
  }
  consumed += width;
  return { value, rest: text.slice(consumed), consumed, invalid: false, invalidSuffix: consumed < text.length, overflow };
}

export function parseSizeWithSuffix(text: string): number | null {
  if (!/^\d/.test(text)) return null;
  const scanned = scanSuffixedNumber(text, 'bkKMGTPEZY0');
  return scanned.invalid || scanned.invalidSuffix ? null : Number(scanned.value);
}

export function toBytes(text: string): Buffer {
  return Buffer.from(fileTextToBytes(text));
}

export function fromBytes(bytes: Uint8Array): string {
  return bytesToFileText(bytes);
}

export function utf8Bytes(text: string): number {
  return fileTextByteLength(text);
}

export function takeBytes(text: string, count: number, fromEnd = false): string {
  const buffer = toBytes(text);
  return fromBytes(fromEnd ? buffer.subarray(Math.max(0, buffer.length - count)) : buffer.subarray(0, count));
}

export class InputQueue {
  private standardInputUsed = false;

  constructor(private readonly io: CoreutilsIO) {}

  read(name: string): FileRead {
    if (name !== '-') return this.io.read(name);
    const text = this.standardInputUsed ? '' : (this.io.stdin ?? '');
    this.standardInputUsed = true;
    return { kind: 'ok', text };
  }
}
