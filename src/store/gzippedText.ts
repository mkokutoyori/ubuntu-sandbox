import { base64ToBytes, bytesToBase64 } from '@/crypto/encoding';

export async function through(bytes: Uint8Array, transform: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(transform)).arrayBuffer());
}

export async function gzippedText(text: string): Promise<string> {
  return bytesToBase64(await through(new TextEncoder().encode(text), new CompressionStream('gzip')));
}

export async function gunzippedText(packed: string): Promise<string> {
  return new TextDecoder().decode(await through(base64ToBytes(packed), new DecompressionStream('gzip')));
}
