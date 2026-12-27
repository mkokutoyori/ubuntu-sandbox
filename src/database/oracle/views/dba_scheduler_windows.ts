import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { hostTimestampTzText } from '../time/OracleHostClock';
import { hostZoneOf } from '../time/OracleHostClock';
import { Calendar, calendarClockOf } from '../scheduler/CalendarEvaluator';
import { registerView } from './registry';

interface MaintenanceWindow {
  readonly name: string;
  readonly days: string;
  readonly hour: number;
  readonly duration: string;
  readonly enabled: boolean;
  readonly comments: string;
}

const weekday = (day: string, hour: number, duration: string): MaintenanceWindow => ({
  name: `${day.toUpperCase()}_WINDOW`, days: day.slice(0, 3).toUpperCase(), hour, duration, enabled: true, comments: `${day} window for maintenance tasks`,
});

const WINDOWS: readonly MaintenanceWindow[] = [
  ...['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map(day => weekday(day, 22, '+000 04:00:00')),
  ...['Saturday', 'Sunday'].map(day => weekday(day, 6, '+000 20:00:00')),
  { name: 'WEEKNIGHT_WINDOW', days: 'MON,TUE,WED,THU,FRI', hour: 22, duration: '+000 08:00:00', enabled: false, comments: 'Weeknight window - for compatibility only' },
  { name: 'WEEKEND_WINDOW', days: 'SAT', hour: 0, duration: '+002 00:00:00', enabled: false, comments: 'Weekend window - for compatibility only' },
];

const calendarOf = ({ days, hour }: MaintenanceWindow): string => `freq=daily;byday=${days};byhour=${hour};byminute=0;${hour === 0 ? '' : ' '}bysecond=0`;

registerView({
  name: 'DBA_SCHEDULER_WINDOWS',
  comment: 'Scheduler maintenance windows',
  query({ instance }) {
    const clock = instance.hostClock();
    const now = clock.nowMs();
    return queryResult(
      [
        col.str('OWNER', 128), col.str('WINDOW_NAME', 128), col.str('RESOURCE_PLAN', 128), col.str('SCHEDULE_TYPE', 8), col.str('REPEAT_INTERVAL', 4000),
        col.str('DURATION', 30), col.str('WINDOW_PRIORITY', 4), col.tstz('NEXT_START_DATE'), col.str('ENABLED', 5), col.str('ACTIVE', 5), col.str('COMMENTS', 4000),
      ],
      WINDOWS.map((window) => {
        const next = window.enabled ? Calendar.of(calendarOf(window), { owner: 'SYS', find: () => undefined, clock: calendarClockOf(hostZoneOf(clock)) }).nextAfter(now, now) : null;
        return [
          'SYS', window.name, window.enabled ? 'DEFAULT_MAINTENANCE_PLAN' : null, 'CALENDAR', calendarOf(window),
          window.duration, 'LOW', next === null ? null : hostTimestampTzText(clock, next), window.enabled ? 'TRUE' : 'FALSE', 'FALSE', window.comments,
        ];
      }),
    );
  },
});
