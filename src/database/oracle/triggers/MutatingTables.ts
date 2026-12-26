import type { StorageRow } from '../../engine/storage/BaseStorage';

export interface ChangingRow {
  readonly schema: string;
  readonly table: string;
  readonly row: StorageRow | null;
}

interface Frame {
  readonly mutating: ReadonlySet<string>;
  readonly target: string | null;
  readonly changing: readonly ChangingRow[];
}

const UNTOUCHED: Frame = { mutating: new Set(), target: null, changing: [] };

function keyOf(schema: string, table: string): string {
  return `${schema}.${table}`.toUpperCase();
}

export class MutatingTables {
  private frame: Frame = UNTOUCHED;

  isMutating(schema: string, table: string): boolean {
    return this.frame.mutating.size > 0 && this.frame.mutating.has(keyOf(schema, table));
  }

  changes(schema: string, table: string): void {
    this.frame = { ...this.frame, target: keyOf(schema, table) };
  }

  get changesOneRow(): boolean {
    return this.frame.target === null;
  }

  duringStatement<T>(run: () => T): T {
    return this.within({ ...this.frame, target: null }, run);
  }

  resumed<T>(run: () => T): () => T {
    const { frame } = this;
    return () => this.within(frame, run);
  }

  duringCall<T>(run: () => T, changing?: ChangingRow): T {
    const { mutating, target } = this.frame;
    const added = [...(target === null ? [] : [target]), ...(changing === undefined ? [] : [keyOf(changing.schema, changing.table)])];
    return added.length === 0 ? run() : this.within({ mutating: new Set([...mutating, ...added]), target: null, changing: changing === undefined ? this.frame.changing : [...this.frame.changing, changing] }, run);
  }

  private readonly suspendedByAutonomous: Frame[] = [];

  rowsOfPausedStatements(schema: string, table: string): StorageRow[] {
    const key = keyOf(schema, table);
    return this.suspendedByAutonomous.flatMap(frame => frame.changing)
      .flatMap(changing => (changing.row !== null && keyOf(changing.schema, changing.table) === key ? [changing.row] : []));
  }

  enterAutonomous(): void {
    this.suspendedByAutonomous.push(this.frame);
    this.frame = UNTOUCHED;
  }

  exitAutonomous(): void {
    this.frame = this.suspendedByAutonomous.pop() ?? UNTOUCHED;
  }

  private within<T>(frame: Frame, run: () => T): T {
    const outer = this.frame;
    this.frame = frame;
    try {
      return run();
    } finally {
      this.frame = outer;
    }
  }
}
