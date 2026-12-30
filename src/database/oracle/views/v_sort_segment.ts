import { columnsOf } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { TEMPORARY_EXTENT_BLOCKS } from '../storage/TemporarySpace';

const inBlocks = (extents: number): number => extents * TEMPORARY_EXTENT_BLOCKS;

registerView({
  name: 'V$SORT_SEGMENT',
  comment: 'Temporary sort segment headers',
  query({ storage }) {
    return queryResult(
      columnsOf([
        ['TABLESPACE_NAME', 'str', 30], ['SEGMENT_FILE', 'num'], ['SEGMENT_BLOCK', 'num'], ['EXTENT_SIZE', 'num'], ['CURRENT_USERS', 'num'], ['TOTAL_EXTENTS', 'num'], ['TOTAL_BLOCKS', 'num'],
        ['USED_EXTENTS', 'num'], ['USED_BLOCKS', 'num'], ['FREE_EXTENTS', 'num'], ['FREE_BLOCKS', 'num'], ['ADDED_EXTENTS', 'num'], ['EXTENT_HITS', 'num'], ['FREED_EXTENTS', 'num'],
        ['FREE_REQUESTS', 'num'], ['MAX_SIZE', 'num'], ['MAX_BLOCKS', 'num'], ['MAX_USED_SIZE', 'num'], ['MAX_USED_BLOCKS', 'num'], ['MAX_SORT_SIZE', 'num'], ['MAX_SORT_BLOCKS', 'num'],
        ['RELATIVE_FNO', 'num'], ['TS#', 'num'], ['CON_ID', 'num'], ['IS_LOCAL_TEMP', 'num'],
      ]),
      storage.temporarySpace.pools().filter(({ cachedExtents }) => cachedExtents > 0).map(({ tablespace, segments, usedExtents: used, cachedExtents: cached, largestSegment: largest }) => [
        tablespace.name, 0, 0, TEMPORARY_EXTENT_BLOCKS, segments, cached, inBlocks(cached), used, inBlocks(used), cached - used, inBlocks(cached - used), cached, 0, 0, 0,
        cached, inBlocks(cached), cached, inBlocks(cached), largest, inBlocks(largest), 0, tablespace.number ?? null, 0, 0,
      ]),
    );
  },
});
