import { deflateRawDecompress } from '../../../rsyslog/Zlib';

const LOCAL_HEADER_BYTES = 30;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const ENCRYPTED_FLAG = 0x0001;
const STORED = 0;
const DEFLATED = 8;
const MAX_INSPECTED_BYTES = 4096;

export interface ZipEntry {
  readonly encrypted: boolean;
  content(): Uint8Array | undefined;
}

export function zipEntries(archive: Uint8Array): readonly ZipEntry[] {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const entries: ZipEntry[] = [];
  let at = 0;
  while (at + LOCAL_HEADER_BYTES <= archive.length && view.getUint32(at, true) === LOCAL_HEADER_SIGNATURE) {
    const method = view.getUint16(at + 8, true);
    const size = view.getUint32(at + 18, true);
    const start = at + LOCAL_HEADER_BYTES + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
    const data = archive.subarray(start, start + size);
    entries.push({
      encrypted: (view.getUint16(at + 6, true) & ENCRYPTED_FLAG) !== 0,
      content: () => uncompressed(method, data),
    });
    at = start + size;
  }
  return entries;
}

function uncompressed(method: number, data: Uint8Array): Uint8Array | undefined {
  if (method === STORED) return data.subarray(0, MAX_INSPECTED_BYTES);
  if (method !== DEFLATED) return undefined;
  try {
    return deflateRawDecompress(data);
  } catch {
    return undefined;
  }
}
