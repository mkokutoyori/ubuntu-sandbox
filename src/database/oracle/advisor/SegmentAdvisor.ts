import type { OracleStorage } from '../OracleStorage';
import { segmentNamed, spaceOf, type SegmentSpace } from '../storage/SegmentFullness';
import type { IndexMeta, TableMeta } from '../../engine/storage/BaseStorage';
import { indexOwnerOf } from '../../engine/storage/BaseStorage';
import { describeSegments } from '../storage/SegmentCatalog';
import type { AdvisedObject } from './AdvisorTasks';

export interface SegmentFinding {
  readonly objectId: number;
  readonly worthShrinking: boolean;
  readonly message: string;
  readonly spaces: string;
  readonly shrink: string | null;
  readonly enableRowMovement: string | null;
}


export const TABLESPACE_OBJECT = 'TABLESPACE';

const BLOCK_BYTES = 8192;
const LEAST_RECLAIMABLE_BYTES = 10 * 1024 * 1024;
const LARGEST_USE_OF_A_BLOCK = BLOCK_BYTES - 1;
const BLOCK_OVERHEAD = 956;
const BLOCKS_READ_AT_MOST = 64;
const NOT_WORTH_IT = 'The free space in the object is less than 10MB.';

function usedBytes({ totalBlocks, occupancy: { rowsInBlocks, rowBytes } }: SegmentSpace): number {
  if (totalBlocks === 0) return 0;
  const read = rowsInBlocks.length <= BLOCKS_READ_AT_MOST ? rowsInBlocks
    : Array.from({ length: BLOCKS_READ_AT_MOST }, (_, at) => rowsInBlocks[Math.floor(at * rowsInBlocks.length / BLOCKS_READ_AT_MOST)]);
  const bytes = read.reduce((sum, rows) => sum + (rows === 0 ? 0 : Math.min(LARGEST_USE_OF_A_BLOCK, BLOCK_OVERHEAD + (rows + 1) * rowBytes)), 0);
  return bytes === 0 ? BLOCK_BYTES : Math.round(bytes / read.length * rowsInBlocks.length);
}

interface Located {
  readonly meta: TableMeta;
  readonly index?: IndexMeta;
}

export class SegmentAdvisor {
  constructor(private readonly storage: OracleStorage, private readonly mayExamine: (owner: string) => boolean) {}

  segmentsIn(tablespace: string): { readonly type: string; readonly attributes: readonly (string | null)[] }[] {
    const held = describeSegments(this.storage).filter(segment => segment.tablespace === tablespace && this.mayExamine(segment.owner));
    return [...held.filter(({ type }) => type.startsWith('TABLE')), ...held.filter(({ type }) => type.startsWith('INDEX'))]
      .map(({ type, owner, name, partition }) => ({ type, attributes: [owner, name, partition ?? null, null, null] }));
  }

  knows(object: AdvisedObject): boolean {
    return object.type === TABLESPACE_OBJECT ? this.storage.getTablespace(object.attributes[0] ?? '') !== undefined : this.mayExamine(object.attributes[0] ?? '') && this.locate(object) !== null;
  }

  examine(objects: readonly AdvisedObject[], everyObject: boolean): SegmentFinding[] {
    return objects.flatMap((object) => {
      const finding = this.findingFor(object);
      return finding !== null && (everyObject || finding.shrink !== null && finding.enableRowMovement === null) ? [finding] : [];
    });
  }

  tablespaceOf(object: AdvisedObject): string | null {
    const located = object.type === TABLESPACE_OBJECT ? null : this.locate(object);
    if (located === null) return null;
    const [, name, partition] = object.attributes;
    return segmentNamed(this.storage, located.meta, name!, partition ?? undefined)?.tablespace ?? located.index?.tablespace ?? this.storage.tablespaceOf(located.meta);
  }

  private locate({ type, attributes: [owner, name] }: AdvisedObject): Located | null {
    for (const meta of this.storage.getAllTables()) {
      if (type === 'TABLE' || type === 'TABLE PARTITION') {
        if (meta.schema === owner && meta.name === name) return { meta };
        continue;
      }
      const index = this.storage.getIndexes(meta.schema, meta.name).find(candidate => candidate.name === name && indexOwnerOf(candidate, meta.schema) === owner);
      if (index !== undefined) return { meta, index };
    }
    return null;
  }

  private findingFor(object: AdvisedObject): SegmentFinding | null {
    const located = object.type === TABLESPACE_OBJECT ? null : this.locate(object);
    if (located === null) return null;
    const { meta, index } = located;
    const [owner, name, partition] = object.attributes;
    const space = spaceOf(this.storage, meta, segmentNamed(this.storage, meta, name!, partition ?? undefined), index);
    const allocated = space.totalBlocks * BLOCK_BYTES;
    const used = usedBytes(space);
    const reclaimable = allocated - used;
    const spaces = `Allocated Space:${allocated}: Used Space:${used}: Reclaimable Space :${reclaimable}:`;
    if (reclaimable < LEAST_RECLAIMABLE_BYTES) return { objectId: object.id, worthShrinking: false, message: NOT_WORTH_IT, spaces, shrink: null, enableRowMovement: null };
    const rowsMayMove = index !== undefined || meta.rowMovement === true;
    const target = `alter ${index === undefined ? 'table' : 'index'} "${owner}"."${name}"`;
    return {
      objectId: object.id, worthShrinking: true, spaces,
      message: rowsMayMove ? `Perform shrink, estimated savings is ${reclaimable} bytes.` : `Enable row movement of the table ${owner}.${name} and perform shrink, estimated savings is ${reclaimable} bytes.`,
      shrink: `${target}${partition === null ? '' : ` modify partition "${partition}"`} shrink space`,
      enableRowMovement: rowsMayMove ? null : `${target} enable row movement`,
    };
  }
}
