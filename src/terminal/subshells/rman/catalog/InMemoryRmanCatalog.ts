/**
 * InMemoryRmanCatalog — in-memory implementation of IRmanCatalogRepository.
 *
 * Stores sets and pieces in two Maps; every write also emits a
 * CATALOG_UPDATED event on the catalog's own changes$ stream
 * (RmanSession forwards it to the central bus).
 */

import { keepAttributes, type KeepLimit } from './keep';
import { RmanSubject, type RmanObservable } from '../reactive/RmanSubject';
import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCatalogRepository } from './IRmanCatalogRepository';
import type { BackupSet, BackupPiece, CatalogSnapshot } from './types';
import type { BackupKey } from '../values/BackupKey';
import type { RmanTag } from '../values/RmanTag';
import type { RmanEvent } from '../core/types';
import { DbId } from '../values/DbId';
import { newestFirst } from './completionOrder';

function pieceKeyStr(k: BackupKey): string { return `${k.bsKey}:${k.bpKey}`; }

export class InMemoryRmanCatalog implements IRmanCatalogRepository {
  private readonly _sets   = new Map<number, BackupSet>();
  private readonly _pieces = new Map<string, BackupPiece>();
  private readonly _deletedCopies: BackupSet[] = [];
  private readonly _changes$ = new RmanSubject<Extract<RmanEvent, { type: 'CATALOG_UPDATED' }>>();

  readonly changes$: RmanObservable<Extract<RmanEvent, { type: 'CATALOG_UPDATED' }>>
    = this._changes$.asObservable();

  // ── Writer ────────────────────────────────────────────────────────

  recordBackupSet(set: BackupSet): Result<void, RmanError> {
    try {
      this._sets.set(set.bsKey, set);
      for (const p of set.pieces) this._pieces.set(pieceKeyStr(p.key), p);
      for (const p of set.pieces) {
        this._changes$.next({ type: 'CATALOG_UPDATED', operation: 'INSERT', key: p.key });
      }
      return ok(undefined);
    } catch (e) {
      return err({ code: 'CATALOG_WRITE_ERROR', message: String(e) });
    }
  }

  expirePiece(key: BackupKey): Result<void, RmanError> {
    const str = pieceKeyStr(key);
    const p = this._pieces.get(str);
    if (!p) return err({ code: 'BACKUP_KEY_NOT_FOUND', message: `Piece ${str} not found`, key: str });
    const expired = { ...p, status: 'EXPIRED' as const };
    this._pieces.set(str, expired);
    const owner = this._sets.get(key.bsKey);
    if (owner !== undefined) this._sets.set(key.bsKey, Object.freeze({ ...owner, pieces: Object.freeze(owner.pieces.map(piece => (pieceKeyStr(piece.key) === str ? Object.freeze(expired) : piece))) }));
    this._changes$.next({ type: 'CATALOG_UPDATED', operation: 'EXPIRE', key });
    return ok(undefined);
  }

  setSetStatus(bsKey: number, status: 'AVAILABLE' | 'UNAVAILABLE', bpKeys?: ReadonlyArray<number>): Result<void, RmanError> {
    const set = this._sets.get(bsKey);
    if (!set) return err({ code: 'BACKUP_KEY_NOT_FOUND', message: `BS ${bsKey} not found`, key: String(bsKey) });
    const newPieces = set.pieces.map(p => (bpKeys === undefined || bpKeys.includes(p.key.bpKey) ? Object.freeze({ ...p, status }) : p));
    for (const p of newPieces) this._pieces.set(pieceKeyStr(p.key), p);
    this._sets.set(bsKey, Object.freeze({ ...set, pieces: Object.freeze(newPieces) }));
    for (const p of newPieces) {
      this._changes$.next({ type: 'CATALOG_UPDATED', operation: 'INSERT', key: p.key });
    }
    return ok(undefined);
  }

  setSetKeep(bsKey: number, limit: KeepLimit): Result<void, RmanError> {
    const set = this._sets.get(bsKey);
    if (!set) return err({ code: 'BACKUP_KEY_NOT_FOUND', message: `BS ${bsKey} not found`, key: String(bsKey) });
    this._sets.set(bsKey, Object.freeze({ ...set, ...keepAttributes(limit) }));
    return ok(undefined);
  }

  deletedCopies(): readonly BackupSet[] {
    return this._deletedCopies;
  }

  rememberDeletedCopy(copy: BackupSet): void {
    this._deletedCopies.push(copy);
  }

  deleteBackupSet(bsKey: number, bpKeys?: ReadonlyArray<number>): Result<void, RmanError> {
    const set = this._sets.get(bsKey);
    if (!set) return err({ code: 'BACKUP_KEY_NOT_FOUND', message: `BS ${bsKey} not found`, key: String(bsKey) });
    const kept = bpKeys === undefined ? [] : set.pieces.filter(piece => !bpKeys.includes(piece.key.bpKey));
    if (kept.length > 0) {
      this._sets.set(bsKey, Object.freeze({ ...set, pieces: Object.freeze(kept) }));
      for (const piece of set.pieces.filter(candidate => !kept.includes(candidate))) {
        this._pieces.delete(pieceKeyStr(piece.key));
        this._changes$.next({ type: 'CATALOG_UPDATED', operation: 'DELETE', key: piece.key });
      }
      return ok(undefined);
    }
    for (const p of set.pieces) this._pieces.delete(pieceKeyStr(p.key));
    this._sets.delete(bsKey);
    if (set.type === 'DATAFILECOPY' || set.type === 'CONTROLFILECOPY') this.rememberDeletedCopy(set);
    for (const p of set.pieces) {
      this._changes$.next({ type: 'CATALOG_UPDATED', operation: 'DELETE', key: p.key });
    }
    return ok(undefined);
  }

  // ── Reader ────────────────────────────────────────────────────────

  findByKey(key: BackupKey): Result<BackupSet, RmanError> {
    const str = pieceKeyStr(key);
    const p = this._pieces.get(str);
    if (!p) return err({ code: 'BACKUP_KEY_NOT_FOUND', message: `Piece ${str} not found`, key: str });
    const set = this._sets.get(p.bsKey);
    if (!set) return err({ code: 'BACKUP_KEY_NOT_FOUND', message: `BS ${p.bsKey} not found`, key: String(p.bsKey) });
    return ok(set);
  }

  findByTag(tag: RmanTag): Result<BackupSet[], RmanError> {
    const out: BackupSet[] = [];
    for (const s of this._sets.values()) if (s.tag.label === tag.label) out.push(s);
    return ok(out);
  }

  listAll(): Result<CatalogSnapshot, RmanError> {
    const sets = [...this._sets.values()];
    const dbId = sets[0]?.dbId ?? DbId.DEFAULT;
    return ok({ sets, pieces: [...this._pieces.values()], dbId });
  }

  listExpired(): Result<BackupPiece[], RmanError> {
    return ok([...this._pieces.values()].filter(p => p.status === 'EXPIRED'));
  }

  listObsolete(redundancy: number): Result<BackupSet[], RmanError> {
    const sorted = [...this._sets.values()].sort(newestFirst);
    return ok(sorted.slice(redundancy));
  }

  dispose(): void { this._changes$.complete(); }
}
