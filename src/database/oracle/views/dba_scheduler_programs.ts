import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_SCHEDULER_PROGRAMS',
  comment: 'DBMS_SCHEDULER programs',
  query({ instance }) {
    return queryResult(
      [
        col.str('OWNER', 128), col.str('PROGRAM_NAME', 128), col.str('PROGRAM_TYPE', 16), col.str('PROGRAM_ACTION', 4000), col.num('NUMBER_OF_ARGUMENTS'), col.str('ENABLED', 5),
        col.str('DETACHED', 5), col.str('SCHEDULE_LIMIT', 30), col.num('PRIORITY'), col.num('WEIGHT'), col.num('MAX_RUNS'), col.num('MAX_FAILURES'), col.str('MAX_RUN_DURATION', 30),
        col.str('HAS_CONSTRAINTS', 5), col.str('NLS_ENV', 4000), col.str('COMMENTS', 240),
      ],
      (instance.scheduler?.getAllPrograms() ?? []).map(p => [
        p.owner, p.name, p.type, p.action, p.numberOfArguments, p.enabled ? 'TRUE' : 'FALSE',
        'FALSE', null, 3, 1, null, null, null, 'FALSE', null, p.comments === '' ? null : p.comments,
      ]),
    );
  },
});
