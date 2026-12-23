export interface RegisteredIncarnation {
  readonly key: number;
  readonly resetScn: number;
  readonly resetTime: Date;
  readonly status: 'CURRENT' | 'PARENT' | 'ORPHAN';
  readonly priorKey?: number;
}

export interface IncarnationSource {
  getIncarnations?(): ReadonlyArray<RegisteredIncarnation>;
}

export interface RedoOfIncarnation {
  readonly incarnation?: number;
  readonly firstTime?: number;
  readonly firstScn?: number;
}

const priorOf = (incarnation: RegisteredIncarnation): number => incarnation.priorKey ?? incarnation.key - 1;

export class IncarnationLineage {
  private readonly known: ReadonlyArray<RegisteredIncarnation>;

  constructor(source: IncarnationSource) {
    this.known = source.getIncarnations?.() ?? [];
  }

  keyAt(timeMs: number): number {
    return (this.known.filter(incarnation => incarnation.resetTime.getTime() <= timeMs).at(-1) ?? this.known[0])?.key ?? 0;
  }

  keyOf(redo: RedoOfIncarnation): number {
    if (redo.incarnation !== undefined) return redo.incarnation;
    if (redo.firstTime !== undefined) return this.keyAt(redo.firstTime);
    return this.known.filter(incarnation => incarnation.resetScn <= (redo.firstScn ?? 0)).at(-1)?.key ?? 0;
  }

  ceilingOf(key: number): number | null {
    if (this.known.length <= 1) return Number.POSITIVE_INFINITY;
    const incarnation = this.known.find(candidate => candidate.key === key);
    if (incarnation === undefined || incarnation.status === 'CURRENT') return Number.POSITIVE_INFINITY;
    if (incarnation.status === 'ORPHAN') return null;
    const child = this.known.find(candidate => candidate.status !== 'ORPHAN' && priorOf(candidate) === key);
    return child === undefined ? Number.POSITIVE_INFINITY : child.resetScn - 1;
  }

  redoCeiling(redo: RedoOfIncarnation): number | null {
    return this.ceilingOf(this.keyOf(redo));
  }

  holdsRedo(redo: RedoOfIncarnation): boolean {
    const ceiling = this.redoCeiling(redo);
    return ceiling !== null && (redo.firstScn ?? 0) < ceiling;
  }

  holdsBackup(startTime: number, checkpointScn: number): boolean {
    const ceiling = this.ceilingOf(this.keyAt(startTime));
    return ceiling !== null && checkpointScn < ceiling;
  }

  isCurrent(redo: RedoOfIncarnation): boolean {
    const current = this.known.find(incarnation => incarnation.status === 'CURRENT');
    return current === undefined || this.keyOf(redo) === current.key;
  }

  get current(): RegisteredIncarnation | undefined {
    return this.known.find(incarnation => incarnation.status === 'CURRENT');
  }

  get lastOpenedIsHeld(): boolean {
    const opened = this.known.at(-1);
    return opened === undefined || this.ceilingOf(opened.key) !== null;
  }
}
