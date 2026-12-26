export type LockKind = 'shared' | 'exclusive';

export interface HeldLock {
  readonly inode: number;
  readonly kind: LockKind;
  readonly owner: object;
  readonly device: number;
  readonly pid: number;
  holders: readonly number[];
  readonly from: number;
  until: number;
}

export type HolderIsAlive = (pid: number) => boolean;

export class FileLockTable {
  private held: HeldLock[] = [];

  freeAt(inode: number, kind: LockKind, owner: object, at: number, isAlive: HolderIsAlive): number {
    let free = at;
    for (;;) {
      const blocker = this.held.find((lock) => lock.inode === inode && lock.owner !== owner && (kind === 'exclusive' || lock.kind === 'exclusive')
        && lock.from <= free && lock.until > free && lock.holders.some(isAlive));
      if (blocker === undefined) return free;
      if (blocker.until === Infinity) return Infinity;
      free = blocker.until;
    }
  }

  acquire(lock: Omit<HeldLock, 'from' | 'until'>, at: number): void {
    this.release(lock.owner, at);
    this.held.push({ ...lock, from: at, until: Infinity });
  }

  leaveTo(owner: object, holders: readonly number[]): void {
    for (const lock of this.held) if (lock.owner === owner && lock.until === Infinity) lock.holders = holders;
  }

  release(owner: object, at: number): void {
    for (const lock of this.held) if (lock.owner === owner && lock.until === Infinity) lock.until = at;
  }

  current(at: number, isAlive: HolderIsAlive): readonly HeldLock[] {
    this.held = this.held.filter((lock) => lock.until > at && lock.holders.some(isAlive));
    return this.held.filter((lock) => lock.from <= at);
  }
}
