import type { StorageRow, TableMeta } from './BaseStorage';

export interface TableData {
  meta: TableMeta;
  rows: StorageRow[];
  epoch: number;
}

interface SessionData extends TableData {
  inUse: boolean;
}

const keyOf = (schema: string, name: string): string => `${schema.toUpperCase()}.${name.toUpperCase()}`;

export class SessionTables {
  private readonly held = new Map<TableMeta, SessionData>();
  private readonly definitions = new Map<string, TableData>();

  constructor(readonly sid: () => number) {}

  dataOf(meta: TableMeta, newEpoch: () => number): TableData {
    const known = this.held.get(meta);
    if (known !== undefined) return known;
    const created: SessionData = { meta, rows: [], epoch: newEpoch(), inUse: false };
    this.held.set(meta, created);
    return created;
  }

  markInUse(meta: TableMeta): void {
    const data = this.held.get(meta);
    if (data !== undefined) data.inUse = true;
  }

  isUsing(meta: TableMeta): boolean {
    return this.held.get(meta)?.inUse === true;
  }

  release(meta: TableMeta): void {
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

  get holdsTransactionTables(): boolean {
    return this.privateTables().some(meta => meta.privateDefinition === 'DROP');
  }

  endTransaction(): void {
    for (const meta of [...this.held.keys()]) if (meta.onCommit === 'DELETE_ROWS') this.release(meta);
    for (const meta of this.privateTables()) if (meta.privateDefinition === 'DROP') this.undefine(meta.schema, meta.name);
  }
}
