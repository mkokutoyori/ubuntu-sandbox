import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { TRAIL_LABEL } from '../security/audit/management/AuditManagement';

registerView({
  name: 'DBA_AUDIT_MGMT_CLEANUP_JOBS',
  comment: 'Audit trail purge jobs',
  query({ catalog }) {
    const rows = (catalog.auditManagement?.jobRows() ?? []).map(j => [
      j.name, j.enabled ? 'ENABLED' : 'DISABLED', TRAIL_LABEL[j.trail], `FREQ=HOURLY;INTERVAL=${j.intervalHours}`,
      j.useLastArchiveTimestamp ? 'YES' : 'NO', 'CURRENT',
    ]);
    return queryResult(
      [
        col.str('JOB_NAME', 100), col.str('JOB_STATUS', 8), col.str('AUDIT_TRAIL', 28), col.str('JOB_FREQUENCY', 100),
        col.str('USE_LAST_ARCHIVE_TIMESTAMP', 3), col.str('JOB_CONTAINER', 7),
      ],
      rows,
    );
  },
});
