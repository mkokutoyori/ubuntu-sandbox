import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_SCHEDULER_JOB_LOG',
  comment: 'Scheduler job log entries',
  query({ instance }) {
    const runs = instance.scheduler?.getAllRuns() ?? [];
    return queryResult(
      [
        col.num('LOG_ID'),
        col.date('LOG_DATE'),
        col.str('OWNER', 128),
        col.str('JOB_NAME', 128),
        col.str('JOB_SUBNAME', 128),
        col.str('JOB_CLASS', 128),
        col.str('OPERATION', 30),
        col.str('STATUS', 30),
        col.str('USER_NAME', 128),
        col.str('CLIENT_ID', 64),
        col.str('GLOBAL_UID', 32),
        col.str('CREDENTIAL_OWNER', 128),
        col.str('CREDENTIAL_NAME', 128),
        col.str('DESTINATION_OWNER', 128),
        col.str('DESTINATION', 128),
        col.str('ADDITIONAL_INFO', 4000),
      ],
      runs.map(r => [
        r.runId, r.endedAt.toISOString(), r.owner, r.jobName, null,
        instance.scheduler?.getJob(r.owner, r.jobName)?.jobClass ?? 'DEFAULT_JOB_CLASS',
        'RUN', r.status, r.owner, null, null, null, null, null, null, r.errorMessage,
      ]),
    );
  },
});
