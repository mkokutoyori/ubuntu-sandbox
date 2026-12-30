import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { jobScheduleType } from './dba_scheduler_jobs';

registerView({
  name: 'DBA_SCHEDULER_JOB_ROLES',
  comment: 'Database role of each DBMS_SCHEDULER job',
  query({ instance }) {
    const jobs = instance.scheduler?.getAllJobs() ?? [];
    return queryResult(
      [
        col.str('OWNER', 128),
        col.str('JOB_NAME', 128),
        col.str('JOB_SUBNAME', 128),
        col.str('JOB_CREATOR', 128),
        col.str('DATABASE_ROLE', 16),
        col.str('PROGRAM_OWNER', 4000),
        col.str('PROGRAM_NAME', 4000),
        col.str('JOB_TYPE', 16),
        col.str('JOB_ACTION', 4000),
        col.str('JOB_CLASS', 128),
        col.str('SCHEDULE_OWNER', 4000),
        col.str('SCHEDULE_NAME', 4000),
        col.str('SCHEDULE_TYPE', 12),
        col.date('START_DATE'),
        col.str('REPEAT_INTERVAL', 4000),
        col.date('END_DATE'),
        col.date('LAST_START_DATE'),
        col.str('ENABLED', 5),
        col.str('STATE', 15),
        col.str('COMMENTS', 4000),
      ],
      jobs.map(j => [
        j.owner, j.jobName, null, j.creator, j.databaseRole, null, j.programName, j.jobType, j.jobAction, j.jobClass,
        null, j.scheduleName, jobScheduleType(instance.scheduler!, j),
        j.startDate ? j.startDate.toISOString() : null,
        j.repeatInterval,
        j.endDate ? j.endDate.toISOString() : null,
        j.lastStartDate ? j.lastStartDate.toISOString() : null,
        j.enabled ? 'TRUE' : 'FALSE',
        j.state,
        j.comments,
      ]),
    );
  },
});
