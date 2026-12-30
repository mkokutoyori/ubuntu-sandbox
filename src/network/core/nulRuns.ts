import { pagesOnDemand, type BytesOnDemand } from './DeferredContent';
import { PAGE_BYTES, PAGE_SHIFT, type PagedBytes } from './PagedBytes';
import { fileTextByteLength } from '@/crypto/encoding/index';

const WORD = 4;
const RUN_END = 0x3b;
const DIGIT_ZERO = 0x30;
const LONGEST_RUN_TOKEN = 18;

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

function endOfNulRun(content: Uint8Array, words: Uint32Array | null, start: number): number {
  let end = start + 1;
  while (end < content.length && content[end] === 0 && (words === null || end % WORD !== 0)) end++;
  if (words === null || end % WORD !== 0) return end;
  while (words[end / WORD] === 0) end += WORD;
  while (end < content.length && content[end] === 0) end++;
  return end;
}

function writeNulRun(out: Uint8Array, at: number, length: number): number {
  let digits = 1;
  for (let rest = length; rest >= 10; rest = Math.floor(rest / 10)) digits++;
  out[at] = 0;
  for (let digit = digits, rest = length; digit > 0; digit--, rest = Math.floor(rest / 10)) out[at + digit] = DIGIT_ZERO + (rest % 10);
  out[at + digits + 1] = RUN_END;
  return at + digits + 2;
}

export function bytesWithNulRuns(content: Uint8Array): Uint8Array {
  const words = content.byteOffset % WORD === 0 ? new Uint32Array(content.buffer, content.byteOffset, Math.floor(content.length / WORD)) : null;
  let out = new Uint8Array(content.length / 2 + LONGEST_RUN_TOKEN);
  let at = 0;
  for (let i = 0; i < content.length;) {
    if (at + LONGEST_RUN_TOKEN > out.length) {
      const wider = new Uint8Array(out.length * 2);
      wider.set(out);
      out = wider;
    }
    const value = content[i];
    if (value !== 0) {
      out[at++] = value;
      i++;
      continue;
    }
    const end = endOfNulRun(content, words, i);
    at = writeNulRun(out, at, end - i);
    i = end;
  }
  return out.slice(0, at);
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
  return pagesOnDemand(expandedPages(written), () => expandedPages(written));
}

export function compactBytes(bytes: Uint8Array): BytesOnDemand {
  return bytesWithoutNulRuns(bytesWithNulRuns(bytes));
}

function expandedPages(compact: Uint8Array): PagedBytes {
  const pages = new Map<number, Uint8Array>();
  const end = compact.length;
  let held = new Uint8Array(0);
  let page = -1;
  let at = 0;
  for (let i = 0; i < end;) {
    let value = compact[i++];
    if (value === 0) {
      let run = 0;
      while (i < end && (value = compact[i++]) !== RUN_END) run = (run * 10 + value - DIGIT_ZERO) | 0;
      at = (at + run) | 0;
      continue;
    }
    if (at >> PAGE_SHIFT !== page) {
      page = at >> PAGE_SHIFT;
      held = new Uint8Array(PAGE_BYTES);
      pages.set(page, held);
    }
    held[at & (PAGE_BYTES - 1)] = value;
    at = (at + 1) | 0;
  }
  return { length: at, pages };
}
