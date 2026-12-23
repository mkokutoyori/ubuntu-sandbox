export interface TimedOutput {
  readonly fd: 1 | 2;
  readonly text: string;
  readonly at: number;
}

interface Entry extends TimedOutput {
  readonly pid: number;
  readonly endsAt: number;
}

export interface OutputWriter {
  readonly completesAt?: number;
  isStopped(): boolean;
}

const ORPHANED = 0;

export class BackgroundOutput {
  private entries: Entry[] = [];

  constructor(private readonly writerOf: (pid: number) => OutputWriter | undefined) {}

  add(pid: number, chunks: readonly TimedOutput[], endsAt: number): void {
    for (const chunk of chunks) if (chunk.text !== '') this.entries.push({ ...chunk, pid, endsAt });
  }

  takeUntil(limit: number, writers?: ReadonlySet<number>): Entry[] {
    return this.take((entry) => (writers === undefined || entry.pid === ORPHANED || writers.has(entry.pid))
      && this.writerOf(entry.pid)?.isStopped() !== true && this.writtenAt(entry) <= limit);
  }

  takeOf(writers: ReadonlySet<number>): Entry[] {
    return this.take((entry) => entry.pid === ORPHANED || writers.has(entry.pid));
  }

  takeAll(): Entry[] {
    return this.take(() => true);
  }

  orphan(writers: ReadonlySet<number>): void {
    this.entries = this.entries.map((entry) => (writers.has(entry.pid) ? { ...entry, at: this.writtenAt(entry), pid: ORPHANED } : entry));
  }

  inherit(child: BackgroundOutput): void {
    this.entries.push(...child.takeAll().map((entry) => ({ ...entry, pid: ORPHANED })));
  }

  silence(pid: number, after: number): void {
    this.entries = this.entries.filter((entry) => entry.pid !== pid || this.writtenAt(entry) <= after);
  }

  private writtenAt(entry: Entry): number {
    const end = this.writerOf(entry.pid)?.completesAt;
    return end === undefined ? entry.at : entry.at + end - entry.endsAt;
  }

  private take(wanted: (entry: Entry) => boolean): Entry[] {
    const taken: Entry[] = [];
    const kept: Entry[] = [];
    for (const entry of this.entries) (wanted(entry) ? taken : kept).push(entry);
    this.entries = kept;
    return taken.sort((a, b) => a.at - b.at);
  }
}
