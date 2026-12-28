import { columnsOf } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { DEFAULT_BLOCK_SIZE, parseSize } from './_fileSize';
import { TEMPORARY_EXTENT_BLOCKS } from '../storage/TemporarySpace';

const EXTENT_BYTES = TEMPORARY_EXTENT_BLOCKS * DEFAULT_BLOCK_SIZE;

registerView({
  name: 'V$TEMP_EXTENT_MAP',
  comment: 'Temporary extent map',
  query({ storage }) {
    return queryResult(
      columnsOf([
        ['TABLESPACE_NAME', 'str', 30], ['FILE_ID', 'num'], ['BLOCK_ID', 'num'], ['BYTES', 'num'], ['BLOCKS', 'num'], ['OWNER', 'num'], ['RELATIVE_FNO', 'num'], ['CON_ID', 'num'],
      ]),
      storage.temporarySpace.pools().flatMap(({ tablespace, cachedExtents }) => tablespace.datafiles.flatMap((file, index) => {
        const extents = Math.max(0, Math.floor(parseSize(file.size) / EXTENT_BYTES) - 1);
        return Array.from({ length: extents }, (_, at) => [
          tablespace.name, index + 1, (at + 1) * TEMPORARY_EXTENT_BLOCKS, EXTENT_BYTES, TEMPORARY_EXTENT_BLOCKS, index === 0 && at < cachedExtents ? 1 : 0, index + 1, 0,
        ]);
      })),
    );
  },
});
