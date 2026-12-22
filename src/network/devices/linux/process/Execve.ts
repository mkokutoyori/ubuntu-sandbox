import { bytesToBinaryString, fileTextOfWireString, fileTextToBytes } from '@/crypto/encoding';
import { ERRNO_TABLE } from '../audit/tools/AuditErrnoTable';

export interface ShebangLine {
  readonly interpreter: string;
  readonly argument: string | null;
}

export type ExecveVerdict =
  | { readonly kind: 'script'; readonly line: ShebangLine }
  | { readonly kind: 'refused'; readonly errno: number };

export type InterpreterOpener = (interpreter: string) => number;

const BINPRM_BUF_SIZE = 256;

export function leadingBytes(fileText: string, count: number): string {
  return bytesToBinaryString(fileTextToBytes(fileText.slice(0, count)).subarray(0, count));
}

const isSpaceTab = (character: string): boolean => character === ' ' || character === '\t';

function nextNonSpaceTab(buffer: string, first: number, last: number): number {
  for (let at = first; at <= last; at++) if (!isSpaceTab(buffer[at])) return at;
  return -1;
}

function nextTerminator(buffer: string, first: number, last: number): number {
  for (let at = first; at <= last; at++) if (isSpaceTab(buffer[at]) || buffer[at] === '\0') return at;
  return -1;
}

function cString(buffer: string, from: number, to: number): string {
  const text = buffer.slice(from, to);
  const terminator = text.indexOf('\0');
  return fileTextOfWireString(terminator < 0 ? text : text.slice(0, terminator));
}

export function parseShebangLine(fileText: string): ShebangLine | null {
  const buffer = leadingBytes(fileText, BINPRM_BUF_SIZE).padEnd(BINPRM_BUF_SIZE, '\0');
  if (buffer[0] !== '#' || buffer[1] !== '!') return null;
  const bufferEnd = BINPRM_BUF_SIZE - 1;
  let end = buffer.indexOf('\n');
  if (end < 0) {
    const first = nextNonSpaceTab(buffer, 2, bufferEnd);
    if (first < 0 || nextTerminator(buffer, first, bufferEnd) < 0) return null;
    end = bufferEnd;
  }
  while (isSpaceTab(buffer[end - 1])) end--;
  const name = nextNonSpaceTab(buffer, 2, end);
  if (name < 0 || name === end) return null;
  const separator = nextTerminator(buffer, name, end);
  const argument = separator >= 0 && buffer[separator] !== '\0' ? nextNonSpaceTab(buffer, separator, end) : -1;
  return argument < 0
    ? { interpreter: cString(buffer, name, end), argument: null }
    : { interpreter: cString(buffer, name, separator), argument: cString(buffer, argument, end) };
}

export function execveVerdict(fileText: string, openInterpreter: InterpreterOpener): ExecveVerdict {
  const line = parseShebangLine(fileText);
  if (line === null) return { kind: 'refused', errno: ERRNO_TABLE.ENOEXEC };
  const errno = openInterpreter(line.interpreter);
  return errno === 0 ? { kind: 'script', line } : { kind: 'refused', errno };
}
