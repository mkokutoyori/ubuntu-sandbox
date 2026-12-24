import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_SCHEDULER_JOB_RUN_DETAILS',
  comment: 'Scheduler job run details',
  query({ instance }) {
    const runs = instance.scheduler?.getAllRuns() ?? [];
    const duration = (milliseconds: number): string => {
      const total = Math.floor(milliseconds / 1000);
      const clock = [Math.floor(total / 3600) % 24, Math.floor(total / 60) % 60, total % 60].map(part => String(part).padStart(2, '0')).join(':');
      return `+${String(Math.floor(total / 86400)).padStart(3, '0')} ${clock}`;
    };
    const failure = (text: string | null): string | null => (text === null ? null : `${text.trimEnd()}\n`);
    return queryResult(
      [
        col.num('LOG_ID'),
        col.date('LOG_DATE'),
        col.str('OWNER', 128),
        col.str('JOB_NAME', 128),
        col.str('JOB_SUBNAME', 128),
        col.str('STATUS', 30),
        col.num('ERROR#'),
        col.date('REQ_START_DATE'),
        col.date('ACTUAL_START_DATE'),
        col.str('RUN_DURATION', 30),
        col.num('INSTANCE_ID'),
        col.str('SESSION_ID', 128),
        col.str('SLAVE_PID', 12),
        col.str('CPU_USED', 30),
        col.str('CREDENTIAL_OWNER', 128),
        col.str('CREDENTIAL_NAME', 128),
        col.str('DESTINATION_OWNER', 128),
        col.str('DESTINATION', 128),
        col.str('ADDITIONAL_INFO', 4000),
        col.str('ERRORS', 4000),
        col.str('OUTPUT', 4000),
        col.str('BINARY_ERRORS', 4000),
        col.str('BINARY_OUTPUT', 4000),
      ],
      runs.map(r => [
        r.runId, r.endedAt.toISOString(), r.owner, r.jobName, null, r.status,
        r.errorCode, r.startedAt.toISOString(), r.startedAt.toISOString(),
        duration(r.durationMs), 1, null, null, null, null, null, null, null,
        failure(r.errorMessage), failure(r.errorMessage), r.output, null, null,
      ]),
    );
  },
});
