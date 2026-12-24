import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_SCHEDULER_SCHEDULES',
  comment: 'DBMS_SCHEDULER schedules',
  query({ instance }) {
    return queryResult(
      [
        col.str('OWNER', 128), col.str('SCHEDULE_NAME', 128), col.str('SCHEDULE_TYPE', 12), col.date('START_DATE'), col.str('REPEAT_INTERVAL', 4000),
        col.str('EVENT_QUEUE_OWNER', 128), col.str('EVENT_QUEUE_NAME', 128), col.str('EVENT_QUEUE_AGENT', 128), col.str('EVENT_CONDITION', 4000),
        col.str('FILE_WATCHER_OWNER', 128), col.str('FILE_WATCHER_NAME', 128), col.date('END_DATE'), col.str('COMMENTS', 240),
      ],
      (instance.scheduler?.getAllSchedules() ?? []).map(s => [
        s.owner, s.name, 'CALENDAR', s.startDate ? s.startDate.toISOString() : null, s.repeatInterval,
        null, null, null, null, null, null, s.endDate ? s.endDate.toISOString() : null, s.comments === '' ? null : s.comments,
      ]),
    );
  },
});
