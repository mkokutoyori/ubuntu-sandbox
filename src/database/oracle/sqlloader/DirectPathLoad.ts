import type { BaseStorage, IndexMeta, StorageRow } from '../../engine/storage/BaseStorage';

export interface DirectPathOpening {
  readonly unusableIndex: string | null;
  readonly disabledConstraints: readonly string[];
  readonly disabledTriggers: readonly string[];
}

export interface DirectPathIndex {
  readonly name: string;
  readonly keys: number;
  readonly disabledConstraint: string | null;
  readonly unusable: boolean;
}

export interface DirectPathClosing {
  readonly indexes: readonly DirectPathIndex[];
}

export type DirectPathRequest = { readonly owner: string; readonly table: string } & (
  | { readonly phase: 'open' }
  | { readonly phase: 'close'; readonly columnsLoaded: number }
);

export interface DirectPathReply {
  readonly opening?: DirectPathOpening;
  readonly closing?: DirectPathClosing;
}

export class DirectPathLoad {
  private readonly rowsBefore: number;

  constructor(private readonly storage: BaseStorage, readonly owner: string, readonly table: string) {
    this.rowsBefore = this.rows().length;
  }

  open(triggers: readonly string[]): DirectPathOpening {
    const unusable = this.indexes().find(index => index.unique && index.unusable === true);
    if (unusable !== undefined) return { unusableIndex: unusable.name, disabledConstraints: [], disabledTriggers: triggers };
    const suspended = this.constraints().filter(constraint => (constraint.type === 'CHECK' || constraint.type === 'FOREIGN_KEY') && constraint.enabled !== false);
    for (const constraint of suspended) {
      constraint.enabled = false;
      constraint.validated = false;
    }
    return { unusableIndex: null, disabledConstraints: suspended.map(constraint => constraint.name).reverse(), disabledTriggers: triggers };
  }

  close(): DirectPathClosing {
    return { indexes: this.indexes().reverse().map(index => this.rebuilt(index)) };
  }

  private rebuilt(index: IndexMeta): DirectPathIndex {
    const keys = this.keysOf(index);
    if (!index.unique || new Set(keys).size === keys.length) {
      return { name: index.name, keys: this.keysOf(index, this.rowsBefore).length, disabledConstraint: null, unusable: false };
    }
    index.unusable = true;
    const constraint = this.constraints().find(candidate => (candidate.type === 'PRIMARY_KEY' || candidate.type === 'UNIQUE') && (candidate.indexName ?? candidate.name) === index.name);
    if (constraint !== undefined) {
      constraint.enabled = false;
      constraint.validated = false;
    }
    return { name: index.name, keys: 0, disabledConstraint: constraint?.name ?? null, unusable: true };
  }

  private keysOf(index: IndexMeta, from = 0): string[] {
    const positions = index.columns.map(name => this.storage.getTableMeta(this.owner, this.table)!.columns.findIndex(column => column.name === name));
    return this.rows().slice(from).map(row => positions.map(at => row[at] ?? null)).filter(key => key.some(value => value !== null)).map(key => JSON.stringify(key));
  }

  private rows(): readonly StorageRow[] {
    return this.storage.getTableMeta(this.owner, this.table) ? this.storage.getRows(this.owner, this.table) : [];
  }

  private indexes(): IndexMeta[] {
    return this.storage.getTableMeta(this.owner, this.table) ? [...this.storage.getIndexes(this.owner, this.table)] : [];
  }

  private constraints() {
    return this.storage.getTableMeta(this.owner, this.table)?.constraints ?? [];
  }
}
