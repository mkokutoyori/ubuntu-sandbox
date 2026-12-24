import type { OracleStorage, SegmentPlacement } from '../OracleStorage';
import type { SegmentRedo } from './RedoStream';

export type SegmentPlacements = ReadonlyMap<string, SegmentPlacement>;

export function segmentChanges(
  storage: OracleStorage, before: SegmentPlacements, now: SegmentPlacements, altered: { readonly schema: string; readonly table: string } | null,
): SegmentRedo[] {
  const touched = (key: string, placement: SegmentPlacement): boolean => before.get(key)?.tablespace !== placement.tablespace
    || (altered !== null && placement.schema.toUpperCase() === altered.schema.toUpperCase() && placement.table.toUpperCase() === altered.table.toUpperCase());
  const dropped = [...before].filter(([key]) => !now.has(key)).map(([, { schema, table }]): SegmentRedo => ({ kind: 'segment', seq: 0, schema, table, tablespace: null, after: null }));
  const written = [...now].filter(([key, placement]) => touched(key, placement))
    .map(([, { schema, table, tablespace }]): SegmentRedo => ({ kind: 'segment', seq: 0, schema, table, tablespace, after: storage.serializeTable(schema, table) }));
  return [...dropped, ...written];
}
