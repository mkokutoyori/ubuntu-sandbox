import { columnsOf } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { TEMPORARY_EXTENT_BLOCKS } from '../storage/TemporarySpace';
import { parseSize, bytesToBlocks, DEFAULT_BLOCK_SIZE } from './_fileSize';

const TEMP_FILE_HEADER_BYTES = 1048576;

registerView({
  name: 'V$TEMP_SPACE_HEADER',
  comment: 'Temporary file space usage',
  query({ storage }) {
    const rows = storage.temporarySpace.pools()
      .flatMap(({ tablespace: ts, cachedExtents }) => {
        const blockSize = ts.blockSize || DEFAULT_BLOCK_SIZE;
        return ts.datafiles.map((file, index) => {
          const size = parseSize(file.size);
          const used = TEMP_FILE_HEADER_BYTES + (index === 0 ? cachedExtents * TEMPORARY_EXTENT_BLOCKS * blockSize : 0);
          const free = Math.max(size - used, 0);
          return [ts.name, index + 1, used, bytesToBlocks(used, blockSize), free, bytesToBlocks(free, blockSize), index + 1, 0];
        });
      });
    return queryResult(
      columnsOf([['TABLESPACE_NAME', 'str', 30], ['FILE_ID', 'num'], ['BYTES_USED', 'num'], ['BLOCKS_USED', 'num'], ['BYTES_FREE', 'num'], ['BLOCKS_FREE', 'num'], ['RELATIVE_FNO', 'num'], ['CON_ID', 'num']]),
      rows,
    );
  },
});
