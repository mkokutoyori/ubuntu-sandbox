import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { parseOracleType } from '../../engine/catalog/DataType';
import { UNDO_EXTENT_BLOCKS, undoSegmentsOf, undoTablespaceFile } from '../storage/UndoSegments';
import { DEFAULT_BLOCK_SIZE } from './_fileSize';

registerView({
  name: 'DBA_UNDO_EXTENTS',
  comment: 'Extents comprising all segments in all undo tablespaces in the database',
  query({ instance, runtime, storage }) {
    const { tablespace, fileNo } = undoTablespaceFile(instance, storage);
    return queryResult(
      [
        { name: 'OWNER', dataType: parseOracleType('CHAR', 3) }, col.str('SEGMENT_NAME', 30), col.str('TABLESPACE_NAME', 30), col.num('EXTENT_ID'), col.num('FILE_ID'),
        col.num('BLOCK_ID'), col.num('BYTES'), col.num('BLOCKS'), col.num('RELATIVE_FNO'), col.num('COMMIT_JTIME'), col.str('COMMIT_WTIME', 20), col.str('STATUS', 9),
      ],
      undoSegmentsOf(instance, runtime).flatMap(segment => segment.extents.map((extent, extentId) => [
        'SYS', segment.name, tablespace, extentId, fileNo, extent.blockId, UNDO_EXTENT_BLOCKS * DEFAULT_BLOCK_SIZE, UNDO_EXTENT_BLOCKS, fileNo, null, null, extent.status,
      ])),
    );
  },
});
