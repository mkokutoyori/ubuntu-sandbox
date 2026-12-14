import { columnsOf } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { parseSize, bytesToBlocks, DEFAULT_BLOCK_SIZE } from './_fileSize';

const TEMP_FILE_HEADER_BYTES = 1048576;

registerView({
  name: 'V$TEMP_SPACE_HEADER',
  comment: 'Temporary file space usage',
  query({ storage }) {
    const rows = storage.getAllTablespaces()
      .filter(ts => ts.type === 'TEMPORARY')
      .flatMap(ts => {
        const blockSize = ts.blockSize || DEFAULT_BLOCK_SIZE;
        return ts.datafiles.map((file, index) => {
          const size = parseSize(file.size);
          const free = Math.max(size - TEMP_FILE_HEADER_BYTES, 0);
          return [ts.name, index + 1, TEMP_FILE_HEADER_BYTES, bytesToBlocks(TEMP_FILE_HEADER_BYTES, blockSize), free, bytesToBlocks(free, blockSize), index + 1, 0];
        });
      });
    return queryResult(
      columnsOf([['TABLESPACE_NAME', 'str', 30], ['FILE_ID', 'num'], ['BYTES_USED', 'num'], ['BLOCKS_USED', 'num'], ['BYTES_FREE', 'num'], ['BLOCKS_FREE', 'num'], ['RELATIVE_FNO', 'num'], ['CON_ID', 'num']]),
      rows,
    );
  },
});
