import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { FIRST_UNDO_EXTENTS, UNDO_EXTENT_BLOCKS, undoSegmentsOf, undoTablespaceFile } from '../storage/UndoSegments';
import { DEFAULT_BLOCK_SIZE } from './_fileSize';

const SYSTEM_SEGMENT = ['SYSTEM', 'SYS', 'SYSTEM', 0, 1, 128, 114688, 57344, 1, 32765, null, 'ONLINE', null, 1];
const MAX_EXTENTS = 32765;

registerView({
  name: 'DBA_ROLLBACK_SEGS',
  comment: 'Rollback segments',
  query({ instance, runtime, storage }) {
    const { tablespace, fileNo } = undoTablespaceFile(instance, storage);
    const extentBytes = UNDO_EXTENT_BLOCKS * DEFAULT_BLOCK_SIZE;
    return queryResult(
      [
        col.str('SEGMENT_NAME', 30), col.str('OWNER', 6), col.str('TABLESPACE_NAME', 30), col.num('SEGMENT_ID'), col.num('FILE_ID'), col.num('BLOCK_ID'),
        col.num('INITIAL_EXTENT'), col.num('NEXT_EXTENT'), col.num('MIN_EXTENTS'), col.num('MAX_EXTENTS'), col.num('PCT_INCREASE'), col.str('STATUS', 16),
        col.str('INSTANCE_NUM', 40), col.num('RELATIVE_FNO'),
      ],
      [
        SYSTEM_SEGMENT,
        ...undoSegmentsOf(instance, runtime).map(segment => [
          segment.name, 'PUBLIC', tablespace, segment.usn, fileNo, segment.blockId, FIRST_UNDO_EXTENTS * extentBytes, extentBytes, FIRST_UNDO_EXTENTS, MAX_EXTENTS, null,
          'ONLINE', null, fileNo,
        ]),
      ],
    );
  },
});
