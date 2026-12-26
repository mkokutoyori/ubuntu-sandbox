import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { UNDO_EXTENT_BLOCKS, undoSegmentsOf } from '../storage/UndoSegments';
import { DEFAULT_BLOCK_SIZE } from './_fileSize';

const LATCH_COUNT = 5;
const SYSTEM_SEGMENT = [0, 0, 7, 450560, 0, 'ONLINE'];

registerView({
  name: 'V$ROLLSTAT',
  comment: 'Rollback segment statistics',
  query({ instance, runtime }) {
    const usableBytes = (extents: number): number => (extents * UNDO_EXTENT_BLOCKS - 1) * DEFAULT_BLOCK_SIZE;
    return queryResult(
      [col.num('USN'), col.num('LATCH'), col.num('EXTENTS'), col.num('RSSIZE', 20), col.num('XACTS'), col.str('STATUS', 15)],
      [
        SYSTEM_SEGMENT,
        ...undoSegmentsOf(instance, runtime).map(segment => [
          segment.usn, segment.usn % LATCH_COUNT, segment.extents.length, usableBytes(segment.extents.length), segment.activeTransactions, 'ONLINE',
        ]),
      ],
    );
  },
});
