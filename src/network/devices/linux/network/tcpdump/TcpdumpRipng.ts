import { ipv6Text } from './TcpdumpTokens';
import { Truncated } from './TcpdumpTruncated';

const RIPNG_PORT = 521;
const RIPNG_VERSION = 1;
const REQUEST = 1;
const RESPONSE = 2;
const HEADER_BYTES = 4;
const ENTRY_BYTES = 20;
const INFINITY_METRIC = 16;
const INVALID = ' (invalid)';
const TRUNCATED = ' [|ripng]';

export function isRipngPort(port: number): boolean {
  return port === RIPNG_PORT;
}

function entryText(bytes: readonly number[], at: number, printMetric: boolean, name: (address: string) => string): string {
  if (at + ENTRY_BYTES > bytes.length) throw new Truncated();
  let text = `${name(ipv6Text(bytes, at))}/${bytes[at + 18]}`;
  const tag = (bytes[at + 16] << 8) | bytes[at + 17];
  if (tag !== 0) text += ` [${tag}]`;
  const metric = bytes[at + 19];
  if (metric !== 0 && printMetric) text += ` (${metric})`;
  return text;
}

function entries(
  bytes: readonly number[], length: number, verbose: number, printMetric: boolean, name: (address: string) => string,
  emit: (text: string) => void,
): boolean {
  let remaining = length - HEADER_BYTES;
  let at = HEADER_BYTES;
  while (remaining >= ENTRY_BYTES) {
    emit(verbose > 1 ? '\n\t' : ' ');
    emit(entryText(bytes, at, printMetric, name));
    remaining -= ENTRY_BYTES;
    at += ENTRY_BYTES;
  }
  return remaining === 0;
}

function allZero(bytes: readonly number[], at: number): boolean {
  for (let i = 0; i < 16; i++) if (bytes[at + i] !== 0) return false;
  return true;
}

export function ripngText(bytes: readonly number[], length: number, verbose: number, name: (address: string) => string): string {
  let text = '';
  const emit = (piece: string): void => { text += piece; };
  try {
    if (bytes.length < 2) throw new Truncated();
    const version = bytes[1];
    if (version !== RIPNG_VERSION) return `ripng [version ${version}, must be ${RIPNG_VERSION}]${INVALID}`;
    const command = bytes[0];
    if (command === REQUEST || command === RESPONSE) {
      if (length < HEADER_BYTES) return INVALID;
      const count = Math.floor((length - HEADER_BYTES) / ENTRY_BYTES);
      const exact = count * ENTRY_BYTES === length - HEADER_BYTES;
      if (command === REQUEST) {
        if (count === 1) {
          if (HEADER_BYTES + ENTRY_BYTES > bytes.length) throw new Truncated();
          if (bytes[HEADER_BYTES + 19] === INFINITY_METRIC && allZero(bytes, HEADER_BYTES)) return ' ripng-req dump';
        }
        emit(exact ? ` ripng-req ${count}:` : ` ripng-req ${count}[${length}]:`);
      } else {
        emit(exact ? ` ripng-resp ${count}:` : ` ripng-resp ${count}[${length}]:`);
      }
      return entries(bytes, length, verbose, command === RESPONSE, name, emit) ? text : text + INVALID;
    }
    return ` ripng-${command} ?? ${length}${INVALID}`;
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
}
