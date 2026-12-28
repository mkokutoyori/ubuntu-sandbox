/**
 * DBA_TEMP_FREE_SPACE — size, allocated and free space of every TEMPORARY
 * tablespace, from the same temp files DBA_TEMP_FILES lists.
 */

import { columnsOf } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { DEFAULT_BLOCK_SIZE, parseSize } from './_fileSize';
import { TEMPORARY_EXTENT_BLOCKS } from '../storage/TemporarySpace';

const TEMP_FILE_HEADER_BYTES = 1048576;

registerView({
  name: 'DBA_TEMP_FREE_SPACE',
  comment: 'Temporary tablespace space usage',
  query({ storage }) {
    const rows = storage.temporarySpace.pools()
      .map(({ tablespace: ts, cachedExtents, usedExtents }) => {
        const [cached, used] = [cachedExtents, usedExtents].map(extents => extents * TEMPORARY_EXTENT_BLOCKS * DEFAULT_BLOCK_SIZE);
        const size = ts.datafiles.reduce((total, file) => total + parseSize(file.size), 0);
        return [ts.name, size, TEMP_FILE_HEADER_BYTES + cached, Math.max(size - TEMP_FILE_HEADER_BYTES - used, 0), 'SHARED', null];
      });
    return queryResult(
      columnsOf([['TABLESPACE_NAME', 'str', 30], ['TABLESPACE_SIZE', 'num'], ['ALLOCATED_SPACE', 'num'], ['FREE_SPACE', 'num'], ['SHARED', 'str', 13], ['INST_ID', 'num']]),
      rows,
    );
  },
});
