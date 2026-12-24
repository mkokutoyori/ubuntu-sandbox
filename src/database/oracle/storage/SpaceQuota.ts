import { indexOwnerOf, type TableMeta } from '../../engine/storage/BaseStorage';
import type { OracleCatalog } from '../OracleCatalog';
import type { OracleStorage } from '../OracleStorage';
import { ORACLE_ERRORS } from '../OracleConfig';
import { ORACLE_MAINTAINED_USERS } from '../security/OracleMaintainedAccounts';
import { allocateExtents, indexSegmentBlocks } from './BlockModel';
import { keyLengthOf, quotaBytesUsed, segmentBytes, tableSegments, type SegmentDescription } from './SegmentCatalog';

const BLOCK_BYTES = 8192;
const UNLIMITED = -1;
export const EXTENT_BLOCKS = 8;

export interface QuotaRefusal {
  readonly template: string;
  readonly tablespace: string;
}

interface SpaceCharge {
  readonly owner: string;
  readonly tablespace: string;
  readonly bytes: number;
}

interface TableBefore {
  readonly meta: TableMeta;
  readonly charges: ReadonlyMap<string, SpaceCharge>;
  readonly peakRowCount: number | undefined;
  readonly segmentCreated: boolean | undefined;
  readonly emptyPartitions: readonly { segmentCreated?: boolean }[];
}

export type TableGrowth = Map<TableMeta, TableBefore | null>;

const chargeKey = (owner: string, tablespace: string): string => `${owner}|${tablespace}`;

function chargesOf(segments: readonly SegmentDescription[]): Map<string, SpaceCharge> {
  const charges = new Map<string, SpaceCharge>();
  for (const { owner, tablespace, ...segment } of segments) {
    const key = chargeKey(owner, tablespace);
    charges.set(key, { owner, tablespace, bytes: (charges.get(key)?.bytes ?? 0) + segmentBytes({ owner, tablespace, ...segment }) });
  }
  return charges;
}

export class SpaceQuota {
  constructor(private readonly storage: OracleStorage, private readonly catalog: OracleCatalog) {}

  limits(owner: string): boolean {
    return !ORACLE_MAINTAINED_USERS.has(owner) && this.catalog.userExists(owner) && !this.catalog.isGrantedSystemPrivilege(owner, 'UNLIMITED TABLESPACE');
  }

  observe(growth: TableGrowth, owner: string, meta: TableMeta): void {
    if (growth.has(meta)) return;
    const payers = [owner, ...this.storage.getIndexes(meta.schema, meta.name).map(index => indexOwnerOf(index, meta.schema))];
    growth.set(meta, !payers.some(payer => this.limits(payer)) ? null : {
      meta, charges: chargesOf(tableSegments(this.storage, meta)), peakRowCount: meta.peakRowCount, segmentCreated: meta.segmentCreated,
      emptyPartitions: (meta.partitioning?.partitions ?? []).flatMap(partition => [partition, ...(partition.subpartitions ?? [])]).filter(partition => partition.segmentCreated !== true),
    });
  }

  settle(growth: TableGrowth): { readonly table: TableMeta; readonly refusal: QuotaRefusal } | null {
    for (const before of growth.values()) {
      if (before === null) continue;
      for (const [key, charge] of chargesOf(tableSegments(this.storage, before.meta))) {
        if (charge.bytes <= (before.charges.get(key)?.bytes ?? 0)) continue;
        const refusal = this.refusalOf(charge.owner, charge.tablespace, 0);
        if (refusal === null) continue;
        this.shrinkToQuota(before, charge);
        return { table: before.meta, refusal };
      }
    }
    return null;
  }

  refusalOf(owner: string, tablespace: string, moreBlocks: number): QuotaRefusal | null {
    if (!this.limits(owner)) return null;
    const limit = this.catalog.getSecurityEngine()?.quotas.getQuota(owner, tablespace)?.maxBytes;
    if (limit === undefined) return { template: ORACLE_ERRORS.ORA_01950, tablespace };
    const exceeded = (): boolean => quotaBytesUsed(this.storage, owner, tablespace, this.catalog.recycledSegments()) + moreBlocks * BLOCK_BYTES > limit;
    if (limit === UNLIMITED || !exceeded()) return null;
    while (this.catalog.recyclebinReclaim(owner, tablespace)) if (!exceeded()) return null;
    return { template: ORACLE_ERRORS.ORA_01536, tablespace };
  }

  refusalOfNew(meta: TableMeta): QuotaRefusal | null {
    for (const charge of chargesOf(tableSegments(this.storage, meta)).values()) {
      const refusal = this.refusalOf(charge.owner, charge.tablespace, 0);
      if (refusal !== null) return refusal;
    }
    return null;
  }

  indexBlocks(meta: TableMeta, columns: readonly string[]): number {
    if (tableSegments(this.storage, meta).length === 0) return 0;
    const rows = this.storage.getRows(meta.schema, meta.name);
    return allocateExtents(indexSegmentBlocks(rows.length, keyLengthOf(meta, rows, columns))).reduce((sum, blocks) => sum + blocks, 0);
  }

  tableBlocks(meta: TableMeta): number {
    const own = tableSegments(this.storage, meta).filter(segment => segment.type.startsWith('TABLE'));
    return Math.max(EXTENT_BLOCKS, own.reduce((sum, segment) => sum + segmentBytes(segment), 0) / BLOCK_BYTES);
  }

  private shrinkToQuota(before: TableBefore, { owner, tablespace, bytes: reached }: SpaceCharge): void {
    const { meta } = before;
    const limit = this.catalog.getSecurityEngine()?.quotas.getQuota(owner, tablespace)?.maxBytes;
    const others = quotaBytesUsed(this.storage, owner, tablespace) - reached;
    const start = before.peakRowCount ?? 0;
    const fits = (rows: number): boolean => limit !== undefined && others + (chargesOf(tableSegments(this.storage, meta, rows)).get(chargeKey(owner, tablespace))?.bytes ?? 0) <= limit;
    let [low, high] = [start, Math.max(start, meta.rowCount)];
    while (low < high && before.segmentCreated === true && meta.partitioning === undefined) {
      const middle = Math.ceil((low + high) / 2);
      if (fits(middle)) low = middle; else high = middle - 1;
    }
    meta.peakRowCount = low;
    meta.segmentCreated = before.segmentCreated;
    for (const partition of before.emptyPartitions) partition.segmentCreated = undefined;
  }
}
