export type LockMode = 'shared' | 'exclusive';

export interface LockHolder {
  readonly key: string;
  readonly releasedAt: () => number;
}

interface HeldLock {
  readonly holder: LockHolder;
  mode: LockMode;
}

export class FileLocks {
  private readonly held = new Map<number, HeldLock[]>();

  availableAt(inode: number, mode: LockMode, key: string, now: number): number {
    const others = this.current(inode, now).filter((lock) => lock.holder.key !== key && (mode === 'exclusive' || lock.mode === 'exclusive'));
    return others.reduce((latest, lock) => Math.max(latest, lock.holder.releasedAt()), now);
  }

  take(inode: number, mode: LockMode, holder: LockHolder, now: number): void {
    this.release(inode, holder.key);
    this.held.set(inode, [...this.current(inode, now), { holder, mode }]);
  }

  release(inode: number, key: string): void {
    this.held.set(inode, (this.held.get(inode) ?? []).filter((lock) => lock.holder.key !== key));
  }

  private current(inode: number, now: number): HeldLock[] {
    return (this.held.get(inode) ?? []).filter((lock) => lock.holder.releasedAt() > now);
  }
}
