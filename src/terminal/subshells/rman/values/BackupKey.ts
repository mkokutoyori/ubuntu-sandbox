/**
 * BackupKey — composite (bsKey, bpKey, copy) value object used by every
 * BackupSet/BackupPiece persisted in the catalog.
 *
 * Mirrors V$BACKUP_SET.BS_KEY + V$BACKUP_PIECE.BP_KEY semantics.
 */

export interface BackupKey {
  readonly _tag:  'BackupKey';
  readonly bsKey: number;
  readonly bpKey: number;
  readonly copy:  number;
  readonly recid?: number;
}

let _bsCounter = 1;
let _bpCounter = 1;

export const BackupKey = {
  next(): BackupKey {
    return Object.freeze({
      _tag: 'BackupKey' as const,
      bsKey: _bsCounter++,
      bpKey: _bpCounter++,
      copy: 1,
    });
  },
  nextPiece(bsKey: number): BackupKey {
    return Object.freeze({ _tag: 'BackupKey' as const, bsKey, bpKey: _bpCounter++, copy: 1 });
  },
  nextCopy(bsKey: number, copy: number): BackupKey {
    return Object.freeze({ _tag: 'BackupKey' as const, bsKey, bpKey: _bpCounter++, copy });
  },
  peekBsKey(): number { return _bsCounter; },
  continueAfter(used: { readonly bsKey: number; readonly bpKey: number }): void {
    _bsCounter = Math.max(_bsCounter, used.bsKey + 1);
    _bpCounter = Math.max(_bpCounter, used.bpKey + 1);
  },
  toString: (k: BackupKey): string => `BS:${k.bsKey}/BP:${k.bpKey}`,
  /** Test-only reset. */
  _reset(): void { _bsCounter = 1; _bpCounter = 1; },
};
