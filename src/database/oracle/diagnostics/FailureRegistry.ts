export type FailurePriority = 'CRITICAL' | 'HIGH' | 'LOW';
export type FailureStatus = 'OPEN' | 'CLOSED';

export interface FailureFinding {
  readonly key: string;
  readonly priority: FailurePriority;
  readonly summary: string;
  readonly impact?: string;
  readonly children: readonly FailureFinding[];
}

export interface DatabaseFailure {
  readonly id: number;
  readonly key: string;
  readonly priority: FailurePriority;
  readonly status: FailureStatus;
  readonly detectedAt: number;
  readonly modifiedAt?: number;
  readonly parentId?: number;
  readonly grouping: boolean;
  readonly summary: string;
  readonly impact?: string;
  readonly children: readonly DatabaseFailure[];
}

export interface AdvisedAction {
  readonly message: string;
  readonly required: boolean;
}

export interface AdvisedRepair {
  readonly id: number;
  readonly strategy: string;
  readonly scriptPath: string;
}

export interface RecordedAdvice {
  readonly id: number;
  readonly advisedAt: number;
  readonly failureIds: readonly number[];
  readonly actions: readonly AdvisedAction[];
  readonly repair?: AdvisedRepair;
}

export type AdviceContent = Pick<RecordedAdvice, 'actions'> & { readonly repair?: Omit<AdvisedRepair, 'id'> };

export interface SavedFailures {
  readonly open: readonly DatabaseFailure[];
  readonly closed: readonly DatabaseFailure[];
  readonly advices: readonly RecordedAdvice[];
  readonly nextId: number;
}

const FIRST_FAILURE_ID = 142;
const FAILURE_ID_STEP = 3;

export class FailureRegistry {
  private readonly records = new Map<string, DatabaseFailure>();
  private readonly closed: DatabaseFailure[] = [];
  private readonly advices: RecordedAdvice[] = [];
  private nextId = FIRST_FAILURE_ID;

  assess(findings: readonly FailureFinding[], now: number): readonly DatabaseFailure[] {
    const found = new Set(findings.map(finding => finding.key));
    for (const record of [...this.records.values()]) if (!found.has(record.key)) this.close(record, now);
    return findings.map(finding => {
      const present = new Set(finding.children.map(child => child.key));
      const repaired = this.records.get(finding.key)?.children.filter(child => !present.has(child.key)) ?? [];
      this.closed.push(...repaired.map(child => this.closedRecord(child, now)));
      return this.record(finding, now);
    });
  }

  observe(findings: readonly FailureFinding[], now: number): void {
    for (const finding of findings) {
      const present = new Set(finding.children.map(child => child.key));
      const kept = this.records.get(finding.key)?.children.filter(child => !present.has(child.key)) ?? [];
      this.record({ ...finding, children: [...kept, ...finding.children] }, now);
    }
  }

  save(): SavedFailures | undefined {
    if (this.nextId === FIRST_FAILURE_ID) return undefined;
    return { open: [...this.records.values()], closed: [...this.closed], advices: [...this.advices], nextId: this.nextId };
  }

  load(saved: SavedFailures): void {
    this.records.clear();
    for (const record of saved.open) this.records.set(record.key, record);
    this.closed.splice(0, this.closed.length, ...saved.closed);
    this.advices.splice(0, this.advices.length, ...saved.advices);
    this.nextId = saved.nextId;
  }

  history(): readonly DatabaseFailure[] {
    const open = [...this.records.values()].flatMap(record => [record, ...record.children]);
    return [...open, ...this.closed].sort((a, b) => a.id - b.id);
  }

  recordAdvice(failures: readonly DatabaseFailure[], content: AdviceContent, now: number): void {
    const id = this.takeId();
    const failureIds = failures.flatMap(failure => (failure.children.length === 0 ? [failure.id] : failure.children.map(child => child.id).sort((a, b) => a - b)));
    this.advices.push({ id, advisedAt: now, failureIds, actions: content.actions, ...(content.repair === undefined ? {} : { repair: { ...content.repair, id: id + 1 } }) });
  }

  advicesGiven(): readonly RecordedAdvice[] { return this.advices; }

  closedFailures(): readonly DatabaseFailure[] {
    return [...this.closed].sort((a, b) => Number(b.priority === 'CRITICAL') - Number(a.priority === 'CRITICAL') || b.id - a.id);
  }

  close(failure: DatabaseFailure, now: number): void {
    if (!this.records.delete(failure.key)) return;
    this.closed.push(...failure.children.map(child => this.closedRecord(child, now)), this.closedRecord(failure, now));
  }

  changePriority(failure: DatabaseFailure, priority: 'HIGH' | 'LOW', now: number): void {
    this.records.set(failure.key, { ...failure, priority, modifiedAt: now });
  }

  private closedRecord(failure: DatabaseFailure, now: number): DatabaseFailure {
    return { ...failure, children: [], status: 'CLOSED', modifiedAt: now };
  }

  private record(finding: FailureFinding, now: number): DatabaseFailure {
    const known = this.records.get(finding.key);
    const id = known?.id ?? this.reopenedId(finding) ?? this.takeId();
    const children = finding.children.map((child): DatabaseFailure => {
      const seen = known?.children.find(candidate => candidate.key === child.key);
      return { ...child, id: seen?.id ?? this.takeId(), parentId: id, grouping: false, status: 'OPEN', detectedAt: seen?.detectedAt ?? now, children: [] };
    });
    const grouping = children.length > 0;
    const grown = grouping && children.some(child => !known?.children.some(candidate => candidate.id === child.id));
    const modifiedAt = grown ? now : known?.modifiedAt;
    const record: DatabaseFailure = {
      ...finding, id, children, grouping, ...(modifiedAt === undefined ? {} : { modifiedAt }), status: 'OPEN', detectedAt: known?.detectedAt ?? now, priority: known?.priority ?? finding.priority,
    };
    this.records.set(finding.key, record);
    return record;
  }

  private reopenedId(finding: FailureFinding): number | undefined {
    const at = finding.children.length === 0 ? -1 : this.closed.findIndex(candidate => candidate.key === finding.key);
    return at < 0 ? undefined : this.closed.splice(at, 1)[0].id;
  }

  private takeId(): number {
    const id = this.nextId;
    this.nextId += FAILURE_ID_STEP;
    return id;
  }
}
