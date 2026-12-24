import type { BackupPiece, BackupSet } from '../catalog/types';
import type { ListedBackupPiece } from './backupPieceListing';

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

export function restrictedTo(set: BackupSet, pieces: ReadonlyArray<BackupPiece>): BackupSet {
  return pieces.length === set.pieces.length ? set : Object.freeze({ ...set, pieces: Object.freeze([...pieces]) });
}

export function availableCopiesOf(set: BackupSet): BackupSet | null {
  const kept = copyNumbersOf(set).map(copy => piecesOfCopy(set, copy)).filter(pieces => pieces.every(piece => piece.status === 'AVAILABLE')).flat();
  return kept.length === 0 ? null : restrictedTo(set, kept);
}

const SKIPPED_COPIES = new WeakMap<object, ReadonlyArray<BackupPiece>>();

export function skippedCopyPieces(set: object): ReadonlyArray<BackupPiece> {
  return SKIPPED_COPIES.get(set) ?? [];
}

export function readableCopyOf(set: BackupSet, isPieceReadable: (piece: BackupPiece) => boolean): BackupSet | null {
  const copies = copyNumbersOf(set).map(copy => piecesOfCopy(set, copy));
  const index = copies.findIndex(pieces => pieces.every(isPieceReadable));
  if (index < 0) return null;
  const readable = restrictedTo(set, copies[index]);
  if (index === 0) return readable;
  const own = readable === set ? Object.freeze({ ...set }) : readable;
  SKIPPED_COPIES.set(own, copies.slice(0, index).map(pieces => pieces.find(piece => !isPieceReadable(piece)) ?? pieces[0]));
  return own;
}

export function pieceReadLines(channel: string, set: object, piece: { readonly path: string; readonly tag: { readonly label: string } }, pieceNumber: number): string[] {
  const skipped = skippedCopyPieces(set)[0];
  if (skipped === undefined) {
    return [`channel ${channel}: reading from backup piece ${piece.path}`, `channel ${channel}: piece handle=${piece.path} tag=${piece.tag.label}`, `channel ${channel}: restored backup piece ${pieceNumber}`];
  }
  return [
    `channel ${channel}: reading from backup piece ${skipped.path}`,
    `channel ${channel}: errors found reading piece handle=${skipped.path}`,
    `channel ${channel}: failover to piece handle=${piece.path} tag=${piece.tag.label}`,
    `channel ${channel}: restored backup piece ${pieceNumber}`,
  ];
}

export function listedPieces(recorded: ReadonlyArray<BackupSet>, chosen: ReadonlyArray<BackupSet>): ListedBackupPiece[] {
  return chosen.flatMap(set => {
    const whole = recorded.find(candidate => candidate.bsKey === set.bsKey) ?? set;
    return set.pieces.map(piece => ({
      bpKey: piece.key.bpKey, bsKey: set.bsKey, copyNo: piece.key.copy, status: piece.status, path: piece.path,
      pieceNo: pieceNumberOf(whole, whole.pieces.findIndex(candidate => candidate.key.bpKey === piece.key.bpKey)),
    }));
  });
}
