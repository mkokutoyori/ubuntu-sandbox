/**
 * DBA_SCHEDULER_CREDENTIALS — scheduler stored credentials.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_SCHEDULER_CREDENTIALS',
  comment: 'Scheduler credentials',
  query() {
    return queryResult(
      [
        col.str('OWNER', 128),
        col.str('CREDENTIAL_NAME', 128),
        col.str('USERNAME', 4000),
        col.str('DATABASE_ROLE', 9),
        col.str('WINDOWS_DOMAIN', 30),
        col.str('COMMENTS', 4000),
      ],
      []
    );
  },
});
