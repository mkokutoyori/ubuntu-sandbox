import { columnsOf } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { DEFAULT_BLOCK_SIZE } from './_fileSize';
import { TEMPORARY_EXTENT_BLOCKS } from '../storage/TemporarySpace';

const inBlocks = (extents: number): number => extents * TEMPORARY_EXTENT_BLOCKS;
const inBytes = (extents: number): number => inBlocks(extents) * DEFAULT_BLOCK_SIZE;

registerView({
  name: 'V$TEMP_EXTENT_POOL',
  comment: 'Temporary extent pool',
  query({ storage }) {
    return queryResult(
      columnsOf([
        ['TABLESPACE_NAME', 'str', 30], ['FILE_ID', 'num'], ['EXTENTS_CACHED', 'num'], ['EXTENTS_USED', 'num'], ['BLOCKS_CACHED', 'num'], ['BLOCKS_USED', 'num'],
        ['BYTES_CACHED', 'num'], ['BYTES_USED', 'num'], ['RELATIVE_FNO', 'num'], ['CON_ID', 'num'],
      ]),
      storage.temporarySpace.pools().flatMap(({ tablespace, cachedExtents, usedExtents }) => tablespace.datafiles.map((_, index) => {
        const [cached, used] = index === 0 ? [cachedExtents, usedExtents] : [0, 0];
        return [tablespace.name, index + 1, cached, used, inBlocks(cached), inBlocks(used), inBytes(cached), inBytes(used), index + 1, 0];
      })),
    );
  },
});
