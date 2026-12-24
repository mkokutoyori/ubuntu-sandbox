export interface OsProcessPort {
  spawn(command: string): number;
  name(pid: number, shortName: string): void;
  reap(pid: number): void;
}

export class DetachedProcessPort implements OsProcessPort {
  private next = 1000;

  spawn(): number {
    return this.next++;
  }

  name(): void {}

  reap(): void {}
}
