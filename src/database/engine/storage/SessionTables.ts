import type { StorageRow, TableMeta } from './BaseStorage';

export interface TableData {
  meta: TableMeta;
  rows: StorageRow[];
  epoch: number;
}

interface SessionData extends TableData {
  inUse: boolean;
  peakRows: number;
  sample: readonly StorageRow[];
}

const SAMPLED_ROWS = 100;

export interface OccupiedTable {
  readonly meta: TableMeta;
  readonly sample: readonly StorageRow[];
  readonly peakRows: number;
}

const keyOf = (schema: string, name: string): string => `${schema.toUpperCase()}.${name.toUpperCase()}`;

export class SessionTables {
  private readonly held = new Map<TableMeta, SessionData>();
  private readonly definitions = new Map<string, TableData>();

  beforeRelease: (() => void) | null = null;

  constructor(readonly sid: () => number) {}

  dataOf(meta: TableMeta, newEpoch: () => number): TableData {
    const known = this.held.get(meta);
    if (known !== undefined) return known;
    const created: SessionData = { meta, rows: [], epoch: newEpoch(), inUse: false, peakRows: 0, sample: [] };
    this.held.set(meta, created);
    return created;
  }

  markInUse(meta: TableMeta): void {
    const data = this.held.get(meta);
    if (data === undefined) return;
    data.inUse = true;
    data.peakRows = Math.max(data.peakRows, data.rows.length);
    if (data.sample.length < SAMPLED_ROWS && data.rows.length >= 2 * data.sample.length) data.sample = data.rows.slice(0, SAMPLED_ROWS);
  }

  isUsing(meta: TableMeta): boolean {
    return this.held.get(meta)?.inUse === true;
  }

  occupied(): OccupiedTable[] {
    return [...this.held.values()].filter(({ inUse }) => inUse);
  }

  release(meta: TableMeta): void {
    if (this.isUsing(meta)) this.beforeRelease?.();
    this.held.delete(meta);
  }

  define(meta: TableMeta, epoch: number): void {
    this.definitions.set(keyOf(meta.schema, meta.name), { meta, rows: [], epoch });
  }

  definitionOf(schema: string, name: string): TableData | undefined {
    return this.definitions.size === 0 ? undefined : this.definitions.get(keyOf(schema, name));
  }

  undefine(schema: string, name: string): void {
    this.definitions.delete(keyOf(schema, name));
  }

  privateTables(): TableMeta[] {
    return [...this.definitions.values()].map(({ meta }) => meta);
  }

  endTransaction(): void {
    for (const meta of [...this.held.keys()]) if (meta.onCommit === 'DELETE_ROWS') this.release(meta);
    for (const meta of this.privateTables()) if (meta.privateDefinition === 'DROP') this.undefine(meta.schema, meta.name);
  }
}
