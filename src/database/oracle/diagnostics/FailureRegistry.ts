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
  readonly summary: string;
  readonly impact?: string;
  readonly children: readonly DatabaseFailure[];
}

const FIRST_FAILURE_ID = 142;
const FAILURE_ID_STEP = 3;

export class FailureRegistry {
  private readonly records = new Map<string, DatabaseFailure>();
  private readonly closed: DatabaseFailure[] = [];
  private nextId = FIRST_FAILURE_ID;

  assess(findings: readonly FailureFinding[], now: number): readonly DatabaseFailure[] {
    const found = new Set(findings.map(finding => finding.key));
    for (const record of [...this.records.values()]) if (!found.has(record.key)) this.close(record);
    return findings.map(finding => this.record(finding, now));
  }

  closedFailures(): readonly DatabaseFailure[] {
    return [...this.closed].sort((a, b) => Number(b.priority === 'CRITICAL') - Number(a.priority === 'CRITICAL') || b.id - a.id);
  }

  close(failure: DatabaseFailure): void {
    if (!this.records.delete(failure.key)) return;
    const { impact, ...record } = failure;
    this.closed.push(
      ...failure.children.map(child => ({ ...child, status: 'CLOSED' as const })),
      { ...record, ...(failure.children.length === 0 && impact !== undefined ? { impact } : {}), children: [], status: 'CLOSED' },
    );
  }

  changePriority(failure: DatabaseFailure, priority: 'HIGH' | 'LOW'): void {
    this.records.set(failure.key, { ...failure, priority });
  }

  private record(finding: FailureFinding, now: number): DatabaseFailure {
    const known = this.records.get(finding.key);
    const id = known?.id ?? this.reopenedId(finding) ?? this.takeId();
    const children = finding.children.map((child): DatabaseFailure => {
      const seen = known?.children.find(candidate => candidate.key === child.key);
      return { ...child, id: seen?.id ?? this.takeId(), status: 'OPEN', detectedAt: seen?.detectedAt ?? now, children: [] };
    });
    const record: DatabaseFailure = {
      ...finding, id, children, status: 'OPEN', detectedAt: known?.detectedAt ?? now, priority: known?.priority ?? finding.priority,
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
