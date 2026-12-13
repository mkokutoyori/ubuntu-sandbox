import type { BackupPiece, BackupSet } from '../catalog/types';

export function copyCountOf(set: BackupSet): number {
  return set.pieces.reduce((highest, piece) => Math.max(highest, piece.key.copy), 1);
}

export function piecesOfCopy(set: BackupSet, copy: number): ReadonlyArray<BackupPiece> {
  return set.pieces.filter(piece => piece.key.copy === copy);
}

export function pieceCountOf(set: BackupSet): number {
  return piecesOfCopy(set, 1).length;
}

export function pieceNumberOf(set: BackupSet, index: number): number {
  const piece = set.pieces[index];
  return piece === undefined ? index + 1 : piecesOfCopy(set, piece.key.copy).indexOf(piece) + 1;
}
