import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const SHIPPED_BASELINE_ID = 0;

registerView({
  name: 'DBA_HIST_BASELINE',
  comment: 'AWR baselines',
  query({ instance }) {
    const manager = instance.awrManager;
    const endOf = (snapId: number): string | null => manager.getSnapshot(snapId)?.endInterval.toISOString() ?? null;
    const ids = manager.getSnapshots().map(snapshot => snapshot.snapId);
    const [first, last] = ids.length === 0 ? [null, null] : [Math.min(...ids), Math.max(...ids)];
    return queryResult(
      [
        col.num('DBID'), col.num('BASELINE_ID'), col.str('BASELINE_NAME', 64), col.str('BASELINE_TYPE', 13),
        col.num('START_SNAP_ID'), col.date('START_SNAP_TIME'), col.num('END_SNAP_ID'), col.date('END_SNAP_TIME'), col.num('MOVING_WINDOW_SIZE'), col.date('CREATION_TIME'),
      ],
      [
        ...manager.getBaselines().map(({ id, name, startSnapId, endSnapId, createdAt }) => [
          instance.getDbId(), id, name, 'STATIC', startSnapId, endOf(startSnapId), endSnapId, endOf(endSnapId), null, createdAt.toISOString(),
        ]),
        [
          instance.getDbId(), SHIPPED_BASELINE_ID, 'SYSTEM_MOVING_WINDOW', 'MOVING_WINDOW', first, first === null ? null : endOf(first), last, last === null ? null : endOf(last),
          manager.getSettings().retentionMinutes / (24 * 60), null,
        ],
      ],
    );
  },
});
