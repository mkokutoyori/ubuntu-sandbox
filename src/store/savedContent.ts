import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { bytesWithNulRuns } from '@/network/core/nulRuns';

export interface SavedContent {
  content: string;
  encoding?: 'nul-runs' | 'deflate' | 'deflated-nul-runs';
}

export type ContentToSave =
  | { readonly form: 'bytes'; readonly content: Uint8Array }
  | { readonly form: 'text' | 'nul-runs' | 'json'; readonly content: string };

type Settle<T> = (settled: T) => void;

export type Pack = (bytes: Uint8Array, settle: Settle<string>) => void;

export const PACKED_FROM_LENGTH = 65_536;
const MOST_BYTES_PER_CHARACTER = 3;

function isShorter(packed: string, text: string): boolean {
  return packed.length < text.length || packed.length < JSON.stringify(text).length;
}

function savedText(plain: SavedContent, packedEncoding: SavedContent['encoding'], pack: Pack, settle: Settle<SavedContent>): void {
  const bytes = plain.content.length < PACKED_FROM_LENGTH ? null : fileTextToBytes(plain.content);
  if (bytes === null || bytesToFileText(bytes) !== plain.content) settle(plain);
  else pack(bytes, (packed) => settle(isShorter(packed, plain.content) ? { content: packed, encoding: packedEncoding } : plain));
}

function savedNulRuns(content: string, pack: Pack, settle: Settle<SavedContent>): void {
  if (content.includes('\0')) savedText({ content, encoding: 'nul-runs' }, 'deflated-nul-runs', pack, settle);
  else savedText({ content }, 'deflate', pack, settle);
}

function savedBytes(content: Uint8Array, pack: Pack, settle: Settle<SavedContent>): void {
  const written = bytesWithNulRuns(content);
  if (written.length < PACKED_FROM_LENGTH) {
    settle({ content: bytesToFileText(written), ...(written.includes(0) ? { encoding: 'nul-runs' } : {}) });
    return;
  }
  pack(written, (packed) => {
    if (packed.length * MOST_BYTES_PER_CHARACTER >= written.length) savedNulRuns(bytesToFileText(written), pack, settle);
    else settle({ content: packed, encoding: written.includes(0) ? 'deflated-nul-runs' : 'deflate' });
  });
}

export function saveContent(wanted: ContentToSave, pack: Pack, settle: Settle<SavedContent>): void {
  switch (wanted.form) {
    case 'bytes': return savedBytes(wanted.content, pack, settle);
    case 'nul-runs': return savedNulRuns(wanted.content, pack, settle);
    case 'text': return savedText({ content: wanted.content }, 'deflate', pack, settle);
    case 'json': return pack(fileTextToBytes(wanted.content), (content) => settle({ content, encoding: 'deflate' }));
  }
}
