import { bytesOnDemand, type BytesOnDemand } from './DeferredContent';
import { bytesToFileText, fileTextByteLength, fileTextToBytes } from '@/crypto/encoding/index';

const WORD = 4;
const RUN_END = 0x3b;
const DIGIT_ZERO = 0x30;

export interface NulRuns {
  readonly text: string;
  readonly bytes: number;
}

export function withNulRuns(content: string): NulRuns {
  let bytes = 0;
  let text = '';
  let at = 0;
  for (let start = content.indexOf('\0'); start >= 0; start = content.indexOf('\0', at)) {
    let end = start;
    while (content.charCodeAt(end) === 0) end++;
    const token = `\0${end - start};`;
    bytes += end - start - token.length;
    text += content.slice(at, start) + token;
    at = end;
  }
  text += content.slice(at);
  return { text, bytes: bytes + fileTextByteLength(text) };
}

function withNulRunsWritten(content: Uint8Array): Uint8Array {
  const compact = new Uint8Array(compactInto(content, null));
  compactInto(content, compact);
  return compact;
}

export function nulRunsOf(content: Uint8Array): NulRuns {
  return { text: bytesToFileText(withNulRunsWritten(content)), bytes: content.length };
}

function compactInto(content: Uint8Array, out: Uint8Array | null): number {
  const words = content.byteOffset % WORD === 0 ? new Uint32Array(content.buffer, content.byteOffset, Math.floor(content.length / WORD)) : null;
  let at = 0;
  for (let i = 0; i < content.length;) {
    if (content[i] !== 0) {
      if (out !== null) out[at] = content[i];
      at++;
      i++;
      continue;
    }
    const start = i;
    while (i < content.length && content[i] === 0) i += i % WORD === 0 && words?.[i / WORD] === 0 ? WORD : 1;
    const token = fileTextToBytes(`\0${i - start};`);
    out?.set(token, at);
    at += token.length;
  }
  return at;
}

export function withoutNulRuns(written: string): NulRuns {
  let bytes = fileTextByteLength(written);
  const text = written.replace(/\0(\d+);/g, (token, length: string) => {
    bytes += Number(length) - token.length;
    return '\0'.repeat(Number(length));
  });
  return { text, bytes };
}

export function bytesWithoutNulRuns(written: Uint8Array): BytesOnDemand {
  const length = expandInto(written, null);
  return bytesOnDemand(length, () => {
    const bytes = new Uint8Array(length);
    expandInto(written, bytes);
    return bytes;
  });
}

export function compactBytes(bytes: Uint8Array): BytesOnDemand {
  return bytesWithoutNulRuns(withNulRunsWritten(bytes));
}

function expandInto(compact: Uint8Array, out: Uint8Array | null): number {
  let at = 0;
  for (let i = 0; i < compact.length; i++) {
    if (compact[i] !== 0) {
      if (out !== null) out[at] = compact[i];
      at++;
      continue;
    }
    let run = 0;
    while (++i < compact.length && compact[i] !== RUN_END) run = run * 10 + compact[i] - DIGIT_ZERO;
    at += run;
  }
  return at;
}
