import { bytesToBase64 } from '@/crypto/encoding';
import { saveContent, type ContentToSave, type SavedContent } from './savedContent';

export async function through(bytes: Uint8Array, transform: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(transform)).arrayBuffer());
}

export async function base64Through(bytes: Uint8Array, format: CompressionFormat): Promise<string> {
  return bytesToBase64(await through(bytes, new CompressionStream(format)));
}

export type Streaming = ContentToSave | { readonly form: 'gzip'; readonly content: string };

export function streamedContent(wanted: Streaming): Promise<SavedContent> {
  if (wanted.form === 'gzip') return base64Through(new TextEncoder().encode(wanted.content), 'gzip').then((content) => ({ content }));
  return new Promise((resolve, reject) => {
    saveContent(wanted, (bytes, settle) => { base64Through(bytes, 'deflate').then(settle).catch(reject); }, resolve);
  });
}
