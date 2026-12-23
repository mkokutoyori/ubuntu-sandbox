import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { CONTROL_FILE_BLOCK_SIZE, CONTROL_FILE_BLOCKS } from '../storage/ControlFileImage';

registerView({
  name: 'V$CONTROLFILE',
  comment: 'Control files',
  query({ instance }) {
    return queryResult(
      [col.str('STATUS', 7), col.str('NAME', 513), col.str('IS_RECOVERY_DEST_FILE', 3), col.num('BLOCK_SIZE'), col.num('FILE_SIZE_BLKS')],
      instance.getControlFilePaths().map(path => [null, path, 'NO', CONTROL_FILE_BLOCK_SIZE, CONTROL_FILE_BLOCKS]),
    );
  },
});
