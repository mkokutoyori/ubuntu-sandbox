import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export interface ListedBackupPiece {
  readonly bpKey: number;
  readonly bsKey: number;
  readonly pieceNo: number;
  readonly copyNo?: number;
  readonly status: string;
  readonly path: string;
}

const HEADER = 'BP Key  BS Key  Pc# Cp# Status      Device Type Piece Name';
const SEPARATOR = '------- ------- --- --- ----------- ----------- ----------';
const COLUMN_WIDTHS = [7, 7, 3, 3, 11, 11] as const;

export function backupPieceListing(pieces: ReadonlyArray<ListedBackupPiece>): string[] {
  const rows = pieces.map(piece => [
    padToWidth(String(piece.bpKey), COLUMN_WIDTHS[0]),
    padToWidth(String(piece.bsKey), COLUMN_WIDTHS[1]),
    padToWidth(String(piece.pieceNo), COLUMN_WIDTHS[2]),
    padToWidth(String(piece.copyNo ?? 1), COLUMN_WIDTHS[3]),
    padToWidth(piece.status, COLUMN_WIDTHS[4]),
    padToWidth('DISK', COLUMN_WIDTHS[5]),
    piece.path,
  ].join(' '));
  return ['', 'List of Backup Pieces', HEADER, SEPARATOR, ...rows];
}
