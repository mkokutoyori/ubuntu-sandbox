import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const HOUR_MS = 3_600_000;

registerView({
  name: 'V$FLASHBACK_DATABASE_STAT',
  comment: 'Hourly flashback log statistics',
  query({ instance }) {
    const hours = new Map<number, number>();
    for (const image of instance.getFlashbackLogs()) {
      const hour = Math.floor(image.timeMs / HOUR_MS);
      hours.set(hour, (hours.get(hour) ?? 0) + image.bytes);
    }
    return queryResult(
      [
        col.date('BEGIN_TIME'), col.date('END_TIME'), col.num('FLASHBACK_DATA'), col.num('DB_DATA'),
        col.num('REDO_DATA'), col.num('ESTIMATED_FLASHBACK_SIZE'), col.num('CON_ID'),
      ],
      [...hours].reverse().map(([hour, bytes]) => [
        new Date(hour * HOUR_MS).toISOString(), new Date((hour + 1) * HOUR_MS).toISOString(), bytes, 0, 0, 0, 0,
      ]),
    );
  },
});
