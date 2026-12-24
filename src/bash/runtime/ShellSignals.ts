interface PendingSignal {
  readonly name: string;
  readonly at: number;
  readonly concurrent: boolean;
}

export interface ShellSignalPort {
  listen(pid: number, ignores: (name: string) => boolean): void;
  post(pid: number, name: string, concurrent?: boolean): boolean;
  take(pid: number, waiting?: boolean): string | undefined;
}

export class ShellSignals implements ShellSignalPort {
  private readonly pending = new Map<number, PendingSignal[]>();
  private readonly dispositions = new Map<number, (name: string) => boolean>();

  constructor(private readonly now: () => number) {}

  listen(pid: number, ignores: (name: string) => boolean): void {
    this.dispositions.set(pid, ignores);
  }

  post(pid: number, name: string, concurrent = false): boolean {
    if (this.dispositions.get(pid)?.(name) === true) return false;
    const queue = this.pending.get(pid) ?? [];
    const at = this.now();
    if (!queue.some((signal) => signal.name === name && signal.at === at)) queue.push({ name, at, concurrent });
    queue.sort((left, right) => left.at - right.at);
    this.pending.set(pid, queue);
    return true;
  }

  take(pid: number, waiting = false): string | undefined {
    const now = this.now();
    const queue = this.pending.get(pid) ?? [];
    const index = queue.findIndex(({ at, concurrent }) => (concurrent && !waiting ? at < now : at <= now));
    return index === -1 ? undefined : queue.splice(index, 1)[0].name;
  }

  nextAt(pid: number): number | undefined {
    return this.pending.get(pid)?.[0]?.at;
  }

  forget(pid: number): void {
    this.pending.delete(pid);
    this.dispositions.delete(pid);
  }
}
