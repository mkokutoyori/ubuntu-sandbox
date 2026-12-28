import type { TableMeta } from '../../engine/storage/BaseStorage';
import type { OracleStorage, TablespaceMeta } from '../OracleStorage';
import { indexSegmentBlocks, tableHighWaterBlocks } from './BlockModel';
import { keyLengthOf } from './SegmentCatalog';

export const TEMPORARY_EXTENT_BLOCKS = 128;
const LARGE_OBJECT_TYPES: ReadonlySet<string> = new Set(['CLOB', 'BLOB', 'NCLOB']);

export interface TemporarySegment {
  readonly sid: number;
  readonly tablespace: string;
  readonly kind: 'DATA' | 'INDEX' | 'LOB_DATA';
  readonly extents: number;
  readonly firstExtent: number;
}

export interface TemporaryPool {
  readonly tablespace: TablespaceMeta;
  readonly segments: number;
  readonly usedExtents: number;
  readonly cachedExtents: number;
  readonly largestSegment: number;
}

const extentsOf = (blocks: number): number => Math.max(1, Math.ceil(blocks / TEMPORARY_EXTENT_BLOCKS));

export class TemporarySpace {
  private readonly peaks = new Map<string, { extents: number; largest: number }>();

  constructor(private readonly storage: OracleStorage) {}

  segments(): TemporarySegment[] {
    const next = new Map<string, number>();
    return this.storage.temporaryTablesInUse().flatMap(({ sid, meta, sample, peakRows }) => {
      const tablespace = this.homeOf(meta);
      const place = (kind: TemporarySegment['kind'], blocks: number): TemporarySegment => {
        const firstExtent = next.get(tablespace) ?? 0;
        const extents = extentsOf(blocks);
        next.set(tablespace, firstExtent + extents);
        return { sid, tablespace, kind, extents, firstExtent };
      };
      const lengthOf = (columns: readonly string[]): number => keyLengthOf(meta, sample, columns);
      const largeObjects = meta.columns.filter(({ dataType }) => LARGE_OBJECT_TYPES.has(dataType.name.toUpperCase()));
      return [
        place('DATA', tableHighWaterBlocks(peakRows, lengthOf(meta.columns.map(({ name }) => name)))),
        ...this.storage.getIndexes(meta.schema, meta.name).map(({ columns }) => place('INDEX', indexSegmentBlocks(peakRows, lengthOf(columns)))),
        ...largeObjects.flatMap(() => [place('LOB_DATA', 1), place('INDEX', 1)]),
      ];
    });
  }

  pools(): TemporaryPool[] {
    this.noteUsage();
    const segments = this.segments();
    return this.storage.getAllTablespaces().filter(({ type }) => type === 'TEMPORARY').map((tablespace) => {
      const own = segments.filter((segment) => segment.tablespace === tablespace.name.toUpperCase());
      const peak = this.peaks.get(tablespace.name.toUpperCase());
      return {
        tablespace, segments: own.length, usedExtents: own.reduce((total, { extents }) => total + extents, 0),
        cachedExtents: peak?.extents ?? 0, largestSegment: peak?.largest ?? 0,
      };
    });
  }

  noteUsage(): void {
    const used = new Map<string, number>();
    for (const { tablespace, extents } of this.segments()) {
      const total = (used.get(tablespace) ?? 0) + extents;
      const peak = this.peaks.get(tablespace);
      used.set(tablespace, total);
      this.peaks.set(tablespace, { extents: Math.max(peak?.extents ?? 0, total), largest: Math.max(peak?.largest ?? 0, extents) });
    }
  }

  forget(): void {
    this.peaks.clear();
  }

  private homeOf(meta: TableMeta): string {
    const named = this.storage.getTablespace(meta.tablespace ?? '');
    const home = named?.type === 'TEMPORARY' ? named : this.storage.getAllTablespaces().find(({ type }) => type === 'TEMPORARY');
    return (home?.name ?? 'TEMP').toUpperCase();
  }
}
