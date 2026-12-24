import { sha256Hex } from '@/crypto/hash/sha256';
import { base64ToBytes, bytesToBase64 } from '@/crypto/encoding';
import { zlibCompress, zlibDecompress } from '@/network/rsyslog/Zlib';

const PAYLOAD_MARKER = 'ORACLE-BACKUP-PIECE-IMAGE';
const DEFLATED_PAYLOAD_MARKER = `${PAYLOAD_MARKER}-DEFLATE`;

export interface BackupPieceImage {
  readonly datafiles: Readonly<Record<string, string>>;
  readonly archivedLogs?: Readonly<Record<string, string>>;
  readonly scn?: number;
  readonly checksum?: string;
}

export interface ParsedBackupPiece {
  readonly image: BackupPieceImage;
  readonly checksumOk: boolean;
}

function payloadChecksum(image: BackupPieceImage): string {
  const { datafiles, archivedLogs, scn } = image;
  return sha256Hex(JSON.stringify({ datafiles, archivedLogs, scn })).slice(0, 16);
}

export function renderBackupPieceImage(banner: string, image: BackupPieceImage | null, capacityBytes?: number): string {
  if (!image) return banner;
  const empty = Object.keys(image.datafiles).length === 0
    && Object.keys(image.archivedLogs ?? {}).length === 0;
  if (empty) return banner;
  const stamped = JSON.stringify({ ...image, checksum: payloadChecksum(image) });
  const plain = `${banner}\n${PAYLOAD_MARKER} ${stamped}\n`;
  const encoder = new TextEncoder();
  if (capacityBytes === undefined || encoder.encode(plain).length <= capacityBytes) return plain;
  return `${banner}\n${DEFLATED_PAYLOAD_MARKER} ${bytesToBase64(zlibCompress(encoder.encode(stamped), 9))}\n`;
}

function payloadOf(text: string): string | null | undefined {
  for (const line of text.split('\n')) {
    if (line.startsWith(`${PAYLOAD_MARKER} `)) return line.slice(PAYLOAD_MARKER.length + 1);
    if (!line.startsWith(`${DEFLATED_PAYLOAD_MARKER} `)) continue;
    try {
      return new TextDecoder().decode(zlibDecompress(base64ToBytes(line.slice(DEFLATED_PAYLOAD_MARKER.length + 1))));
    } catch {
      return null;
    }
  }
  return undefined;
}

export function readBackupPieceImage(text: string | null): ParsedBackupPiece | null {
  if (!text) return null;
  const payload = payloadOf(text);
  if (payload === undefined) return null;
  const damaged: ParsedBackupPiece = { image: { datafiles: {} }, checksumOk: false };
  if (payload === null) return damaged;
  try {
    const parsed: unknown = JSON.parse(payload);
    if (!parsed || typeof parsed !== 'object') return damaged;
    const candidate = parsed as Partial<BackupPieceImage>;
    if (!candidate.datafiles || typeof candidate.datafiles !== 'object') return damaged;
    const logs = candidate.archivedLogs && typeof candidate.archivedLogs === 'object'
      ? { archivedLogs: candidate.archivedLogs }
      : {};
    const image: BackupPieceImage = typeof candidate.scn === 'number'
      ? { datafiles: candidate.datafiles, ...logs, scn: candidate.scn }
      : { datafiles: candidate.datafiles, ...logs };
    return {
      image,
      checksumOk: typeof candidate.checksum !== 'string'
        || candidate.checksum === payloadChecksum(image),
    };
  } catch {
    return damaged;
  }
}

export function imageCopyBody(text: string): string {
  return Object.values(parseBackupPieceImage(text)?.datafiles ?? {})[0] ?? text;
}

export function parseBackupPieceImage(text: string | null): BackupPieceImage | null {
  const read = readBackupPieceImage(text);
  return read && read.checksumOk ? read.image : null;
}
