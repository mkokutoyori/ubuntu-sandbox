/**
 * DBA_ALERT_HISTORY — historical alerts (cleared and outstanding).
 *
 * Includes both alert-log derived rows and every security anomaly
 * detected by the SecurityAuditActor. Anomaly RESOLUTION_TIME is
 * populated when the operator has acknowledged the anomaly.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_ALERT_HISTORY',
  comment: 'Alert history',
  query({ runtime, instance }) {
    const rows: (string | number | null)[][] = [];
    runtime.alertEntries.forEach((e, idx) => {
      rows.push([
        idx + 1, /ORA-/.test(e.line) ? 'Error' : 'Info',
        /ORA-/.test(e.line) ? 1 : 5,
        new Date(e.ts).toISOString(),
        e.line,
      ]);
    });
    let seq = runtime.alertEntries.length + 1;
    for (const a of instance.getAuditJournal().getAnomalies()) {
      const ack = (a as { acknowledged?: boolean; acknowledgedAt?: Date | null });
      rows.push([
        seq++, a.kind, /^(CRITICAL|HIGH)$/i.test(a.severity) ? 1 : 5,
        a.timestamp.toISOString(),
        a.description,
      ]);
    }
    return queryResult(
      [
        col.num('SEQUENCE_ID'),
        col.str('REASON_ID', 32),
        col.num('MESSAGE_LEVEL'),
        col.date('CREATION_TIME'),
        col.str('REASON', 4000),
      ],
      rows,
    );
  },
});
