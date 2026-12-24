/**
 * V$CONTROLFILE — control files, from the live instance parameter.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { CONTROL_FILE_BLOCK_BYTES, CONTROL_FILE_BLOCKS } from '../storage/OracleFileSize';
import { registerView } from './registry';

registerView({
  name: 'V$CONTROLFILE',
  comment: 'Control files',
  query({ instance }) {
    const mounted = instance.state === 'MOUNT' || instance.state === 'OPEN';
    const recoveryArea = (instance.getParameter('db_recovery_file_dest') ?? '').replace(/\/+$/, '');
    return queryResult(
      [
        col.str('STATUS', 7),
        col.str('NAME', 513),
        col.str('IS_RECOVERY_DEST_FILE', 3),
        col.num('BLOCK_SIZE'),
        col.num('FILE_SIZE_BLKS'),
        col.num('CON_ID'),
      ],
      mounted
        ? instance.getControlFilePaths().map(path => [null, path, recoveryArea !== '' && path.startsWith(`${recoveryArea}/`) ? 'YES' : 'NO', CONTROL_FILE_BLOCK_BYTES, CONTROL_FILE_BLOCKS, 0])
        : [],
    );
  },
});
