import { nextElapseOf } from '../../linux/systemd/CalendarSpec';
import type { TriggerSchedule } from './AutomationTypes';

const twoDigits = (value: number): string => String(value).padStart(2, '0');

function calendarOf(schedule: TriggerSchedule): string {
  const time = `${twoDigits(schedule.hour)}:${twoDigits(schedule.minute)}:00`;
  switch (schedule.frequency) {
    case 'hourly': return `*-*-* *:${twoDigits(schedule.minute)}:00`;
    case 'weekly': return `${schedule.weekday.slice(0, 3)} *-*-* ${time}`;
    case 'monthly': return `*-*-${twoDigits(schedule.day)} ${time}`;
    case 'once': return schedule.dateTime;
    default: return `*-*-* ${time}`;
  }
}

export function nextScheduledTrigger(schedule: TriggerSchedule, localNowMs: number): number | null {
  return nextElapseOf(calendarOf(schedule), new Date(localNowMs), 'UTC')?.getTime() ?? null;
}
