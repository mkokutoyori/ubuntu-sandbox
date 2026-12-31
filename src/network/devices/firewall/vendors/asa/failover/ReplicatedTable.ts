export interface TableChanges<Row> { readonly changed: readonly Row[]; readonly gone: readonly string[] }

export class ReplicatedTable<Row> {
  private readonly announced = new Map<string, string>();

  constructor(private readonly keyOf: (row: Row) => string, private readonly signatureOf: (row: Row) => string) {}

  changes(rows: readonly Row[]): TableChanges<Row> {
    const present = new Map(rows.map((row) => [this.keyOf(row), row]));
    const gone = [...this.announced.keys()].filter((key) => !present.has(key));
    const changed = [...present].filter(([key, row]) => this.announced.get(key) !== this.signatureOf(row)).map(([, row]) => row);
    for (const key of gone) this.announced.delete(key);
    for (const row of changed) this.announced.set(this.keyOf(row), this.signatureOf(row));
    return { changed, gone };
  }

  forget(): void { this.announced.clear(); }
}

export class ReplicationPace {
  private credit = 0;
  private paidAt = Number.NEGATIVE_INFINITY;

  grant(wanted: number, perSecond: number, now: number): number {
    this.credit = Math.min(perSecond, this.credit + ((now - this.paidAt) * perSecond) / 1000);
    this.paidAt = now;
    const granted = Math.min(wanted, Math.floor(this.credit));
    this.credit -= granted;
    return granted;
  }
}
