import type { BackupPiece, BackupSet } from '../catalog/types';

export function copyNumbersOf(set: BackupSet): ReadonlyArray<number> {
  return [...new Set(set.pieces.map(piece => piece.key.copy))].sort((a, b) => a - b);
}

export function copyCountOf(set: BackupSet): number {
  return Math.max(1, copyNumbersOf(set).length);
}

export function piecesOfCopy(set: BackupSet, copy: number): ReadonlyArray<BackupPiece> {
  return set.pieces.filter(piece => piece.key.copy === copy);
}

export function pieceCountOf(set: BackupSet): number {
  return piecesOfCopy(set, copyNumbersOf(set)[0] ?? 1).length;
}

export function pieceNumberOf(set: BackupSet, index: number): number {
  const piece = set.pieces[index];
  return piece === undefined ? index + 1 : piecesOfCopy(set, piece.key.copy).indexOf(piece) + 1;
}

function restrictedTo(set: BackupSet, pieces: ReadonlyArray<BackupPiece>): BackupSet {
  return pieces.length === set.pieces.length ? set : Object.freeze({ ...set, pieces: Object.freeze([...pieces]) });
}

export function availableCopiesOf(set: BackupSet): BackupSet | null {
  const kept = copyNumbersOf(set).map(copy => piecesOfCopy(set, copy)).filter(pieces => pieces.every(piece => piece.status === 'AVAILABLE')).flat();
  return kept.length === 0 ? null : restrictedTo(set, kept);
}

export function readableCopyOf(set: BackupSet, isPieceReadable: (piece: BackupPiece) => boolean): BackupSet | null {
  const chosen = copyNumbersOf(set).map(copy => piecesOfCopy(set, copy)).find(pieces => pieces.every(isPieceReadable));
  return chosen === undefined ? null : restrictedTo(set, chosen);
}
