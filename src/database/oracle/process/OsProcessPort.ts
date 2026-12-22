export interface OsProcessPort {
  spawn(command: string): number;
  reap(pid: number): void;
}

export class DetachedProcessPort implements OsProcessPort {
  private next = 1000;

  spawn(): number {
    return this.next++;
  }

  reap(): void {}
}
