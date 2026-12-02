import { queryResult } from '../../engine/executor/ResultSet';
import { col } from './_columns';
import { registerView } from './registry';

registerView({
  name: 'DBA_DATAPUMP_JOBS',
  comment: 'Data Pump jobs currently running or stopped',
  query() {
    return queryResult(
      [col.str('OWNER_NAME', 128), col.str('JOB_NAME', 128), col.str('OPERATION', 128), col.str('JOB_MODE', 128), col.str('STATE', 128), col.num('DEGREE'), col.num('ATTACHED_SESSIONS'), col.num('DATAPUMP_SESSIONS')],
      [],
    );
  },
});
