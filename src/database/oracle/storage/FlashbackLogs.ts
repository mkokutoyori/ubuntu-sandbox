import { IncarnationLineage, type RegisteredIncarnation } from './IncarnationLineage';

export const FLASHBACK_LOG_BYTES = 209_715_200;

export interface FlashbackLogFile {
  readonly log: number;
  readonly path: string;
  readonly firstScn: number;
  readonly firstTimeMs: number;
}

export interface FlashbackLogEntry {
  readonly seq: number;
  readonly scn: number;
  readonly timeMs: number;
  readonly bytes: number;
  readonly incarnation: number;
  readonly file: string;
}

export interface FlashbackMoment {
  readonly scn: number;
  readonly timeMs: number;
  readonly bytes: number;
  readonly incarnation: number;
}

export interface DiscardedFlashbackLogs {
  readonly entries: readonly FlashbackLogEntry[];
  readonly files: readonly FlashbackLogFile[];
}

export interface RestorePoint {
  readonly name: string;
  readonly scn: number;
  readonly time: Date;
  readonly restorePointTime?: Date;
  readonly guarantee: boolean;
  readonly preserved: boolean;
  readonly incarnation: number;
}

export class FlashbackLogs {
  private entries: FlashbackLogEntry[] = [];
  private files: FlashbackLogFile[] = [];
  private sequence = 0;
  private logNumber = 0;

  get recorded(): readonly FlashbackLogEntry[] { return this.entries; }
  get allocated(): readonly FlashbackLogFile[] { return this.files; }

  record(moment: FlashbackMoment, nextPath: () => string): { readonly entry: FlashbackLogEntry; readonly created: FlashbackLogFile | null } {
    const current = this.files.at(-1);
    const written = this.entries.filter(entry => entry.file === current?.path).reduce((total, entry) => total + entry.bytes, 0);
    const created = current === undefined || written + moment.bytes > FLASHBACK_LOG_BYTES
      ? { log: ++this.logNumber, path: nextPath(), firstScn: moment.scn, firstTimeMs: moment.timeMs } : null;
    if (created !== null) this.files.push(created);
    const entry = { ...moment, seq: ++this.sequence, file: (created ?? current!).path };
    this.entries.push(entry);
    return { entry, created };
  }

  held(incarnations: ReadonlyArray<RegisteredIncarnation>): FlashbackLogEntry[] {
    const lineage = new IncarnationLineage({ getIncarnations: () => incarnations });
    return this.entries.filter(entry => entry.scn <= (lineage.ceilingOf(entry.incarnation) ?? -1));
  }

  pinOf(point: RestorePoint): FlashbackLogEntry | undefined {
    return this.entries.filter(entry => entry.incarnation === point.incarnation && entry.scn <= point.scn).at(-1);
  }

  discardBefore(cutoffMs: number | null, guaranteed: ReadonlyArray<RestorePoint>): DiscardedFlashbackLogs {
    const pinned = guaranteed.map(point => this.pinOf(point)?.seq ?? Number.POSITIVE_INFINITY);
    const recent = cutoffMs === null ? Number.POSITIVE_INFINITY : (this.entries.find(entry => entry.timeMs >= cutoffMs) ?? this.entries.at(-1))?.seq ?? Number.POSITIVE_INFINITY;
    return this.keep(Math.min(recent, ...pinned));
  }

  private keep(fromSeq: number): DiscardedFlashbackLogs {
    const entries = this.entries.filter(entry => entry.seq < fromSeq);
    this.entries = this.entries.filter(entry => entry.seq >= fromSeq);
    const used = new Set(this.entries.map(entry => entry.file));
    const files = this.files.filter(file => !used.has(file.path));
    this.files = this.files.filter(file => used.has(file.path));
    return { entries, files };
  }
}
