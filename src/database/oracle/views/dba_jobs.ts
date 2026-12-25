import { queryResult } from '../../engine/executor/ResultSet';
import { hostTimestampTzText } from '../time/OracleHostClock';
import { nlsEnvironmentText } from '../nls/NlsSettings';
import { registerView } from './registry';
import { col } from './_columns';

const MISC_ENV = '0102000002100000';

registerView({
  name: 'DBA_JOBS',
  comment: 'DBMS_JOB scheduled jobs',
  query({ instance }) {
    const zoned = (at: Date | null): string | null => (at === null ? null : hostTimestampTzText(instance.hostClock(), at.getTime()));
    const time = (at: Date | null): string | null => zoned(at)?.slice(11, 19) ?? null;
    const queued = (instance.scheduler?.getAllJobs() ?? []).filter(job => job.queueNumber !== null);
    return queryResult(
      [
        col.num('JOB', 22), col.str('LOG_USER', 128), col.str('PRIV_USER', 128), col.str('SCHEMA_USER', 128), col.date('LAST_DATE'), col.str('LAST_SEC', 8),
        col.date('THIS_DATE'), col.str('THIS_SEC', 8), col.date('NEXT_DATE'), col.str('NEXT_SEC', 8), col.num('TOTAL_TIME', 22), col.str('BROKEN', 1),
        col.str('INTERVAL', 4000), col.num('FAILURES', 22), col.str('WHAT', 4000), col.str('NLS_ENV', 4000), col.raw('MISC_ENV', 32), col.num('INSTANCE', 22),
      ],
      queued.map(job => {
        const started = job.lastStartDate;
        const running = job.state === 'RUNNING' ? started : null;
        const elapsed = started !== null && job.lastEndDate !== null && job.lastEndDate > started ? Math.floor(job.lastRunDurationMs / 1000) : 0;
        return [
          job.queueNumber, job.creator, job.owner, job.owner, zoned(started), time(started), zoned(running), time(running), zoned(job.nextRunDate), time(job.nextRunDate),
          elapsed, job.enabled ? 'N' : 'Y', job.repeatInterval, job.failureCount, job.jobAction, nlsEnvironmentText(job.nlsEnvironment ?? undefined), MISC_ENV, job.instanceId,
        ];
      }),
    );
  },
});
