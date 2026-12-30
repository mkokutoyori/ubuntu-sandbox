import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { hostTimestampTzText } from '../time/OracleHostClock';
import type { SchedulerManager } from '../scheduler/SchedulerManager';
import type { SchedulerJob } from '../scheduler/SchedulerJob';
import { nlsEnvironmentText } from '../nls/NlsSettings';
import { registerView } from './registry';

function isoDurationFromMs(ms: number): string {
  if (ms <= 0) return '+000 00:00:00';
  const s = Math.floor(ms / 1000);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `+${String(days).padStart(3, '0')} ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function jobScheduleType(scheduler: SchedulerManager, job: SchedulerJob): 'CALENDAR' | 'PLSQL' | 'ONCE' | 'NAMED' | 'IMMEDIATE' {
  if (job.scheduleName) return 'NAMED';
  if (job.queueNumber !== null) return 'PLSQL';
  if ((job.repeatInterval ?? '') === '') return job.startDate === null ? 'IMMEDIATE' : 'ONCE';
  return scheduler.intervalKindOf(job);
}

registerView({
  name: 'DBA_SCHEDULER_JOBS',
  comment: 'DBMS_SCHEDULER jobs',
  query({ instance }) {
    const jobs = instance.scheduler?.getAllJobs() ?? [];
    const zoned = (at: Date | null | undefined): string | null => at ? hostTimestampTzText(instance.hostClock(), at.getTime()) : null;
    return queryResult(
      [
        col.str('OWNER', 128), col.str('JOB_NAME', 128), col.str('JOB_SUBNAME', 128), col.str('JOB_STYLE', 17), col.str('JOB_CREATOR', 128),
        col.str('CLIENT_ID', 64), col.str('GLOBAL_UID', 32), col.str('PROGRAM_OWNER', 4000), col.str('PROGRAM_NAME', 4000), col.str('JOB_TYPE', 16),
        col.str('JOB_ACTION', 4000), col.num('NUMBER_OF_ARGUMENTS'), col.str('SCHEDULE_OWNER', 4000), col.str('SCHEDULE_NAME', 4000), col.str('SCHEDULE_TYPE', 12),
        col.date('START_DATE'), col.str('REPEAT_INTERVAL', 4000), col.str('EVENT_QUEUE_OWNER', 128), col.str('EVENT_QUEUE_NAME', 128), col.str('EVENT_QUEUE_AGENT', 523),
        col.str('EVENT_CONDITION', 4000), col.str('EVENT_RULE', 261), col.str('FILE_WATCHER_OWNER', 128), col.str('FILE_WATCHER_NAME', 128), col.date('END_DATE'),
        col.str('JOB_CLASS', 128), col.str('ENABLED', 5), col.str('AUTO_DROP', 5), col.str('RESTART_ON_RECOVERY', 5), col.str('RESTART_ON_FAILURE', 5),
        col.str('STATE', 15), col.num('JOB_PRIORITY'), col.num('RUN_COUNT'), col.num('UPTIME_RUN_COUNT'), col.num('MAX_RUNS'),
        col.num('FAILURE_COUNT'), col.num('UPTIME_FAILURE_COUNT'), col.num('MAX_FAILURES'), col.num('RETRY_COUNT'), col.date('LAST_START_DATE'),
        col.str('LAST_RUN_DURATION', 64), col.date('NEXT_RUN_DATE'), col.str('SCHEDULE_LIMIT', 64), col.str('MAX_RUN_DURATION', 64), col.str('LOGGING_LEVEL', 11),
        col.str('STORE_OUTPUT', 5), col.str('STOP_ON_WINDOW_CLOSE', 5), col.str('INSTANCE_STICKINESS', 5), col.str('RAISE_EVENTS', 4000), col.str('SYSTEM', 5),
        col.num('JOB_WEIGHT'), col.str('NLS_ENV', 4000), col.str('SOURCE', 128), col.num('NUMBER_OF_DESTINATIONS'), col.str('DESTINATION_OWNER', 128),
        col.str('DESTINATION', 128), col.str('CREDENTIAL_OWNER', 128), col.str('CREDENTIAL_NAME', 128), col.num('INSTANCE_ID'), col.str('DEFERRED_DROP', 5),
        col.str('ALLOW_RUNS_IN_RESTRICTED_MODE', 5), col.str('COMMENTS', 240), col.num('FLAGS'), col.str('RESTARTABLE', 5), col.str('HAS_CONSTRAINTS', 5),
        col.str('CONNECT_CREDENTIAL_OWNER', 128), col.str('CONNECT_CREDENTIAL_NAME', 128), col.str('FAIL_ON_SCRIPT_ERROR', 5),
      ],
      jobs.map(j => [
        j.owner, j.jobName, null, 'REGULAR', j.creator, null, null,
        j.programOwner, j.programName, j.programName === null ? j.jobType : null, j.programName === null ? j.jobAction : null, 0,
        j.scheduleOwner, j.scheduleName, jobScheduleType(instance.scheduler!, j),
        j.scheduleName === null ? zoned(j.startDate) : null,
        j.scheduleName === null ? j.repeatInterval : null,
        null, null, null, null, null, null, null,
        j.scheduleName === null ? zoned(j.endDate) : null,
        j.jobClass,
        j.enabled ? 'TRUE' : 'FALSE',
        j.autoDrop ? 'TRUE' : 'FALSE', 'FALSE', 'FALSE',
        j.state, 3, j.runCount, null, j.maxRuns, j.failureCount, null, j.maxFailures, 0,
        zoned(j.lastStartDate),
        j.lastRunDurationMs > 0 || j.runCount > 0 ? isoDurationFromMs(j.lastRunDurationMs) : null,
        zoned(j.nextRunDate),
        null, j.maxRunDuration === null ? null : isoDurationFromMs(j.maxRunDuration * 1000), 'OFF',
        'TRUE', 'FALSE', 'TRUE', null, 'TRUE',
        1, nlsEnvironmentText(j.nlsEnvironment ?? undefined), null, 1, null,
        null, null, null, j.instanceId === 0 ? null : j.instanceId, 'FALSE',
        'FALSE', j.comments === '' ? null : j.comments, null, 'FALSE', 'FALSE',
        null, null, 'FALSE',
      ]),
    );
  },
});
