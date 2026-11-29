import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { oracleTimestamp } from '../../engine/catalog/DataType';
import { TRAIL_LABEL } from '../security/audit/management/AuditManagement';

registerView({
  name: 'DBA_AUDIT_MGMT_CLEAN_EVENTS',
  comment: 'Audit trail cleanup events',
  query({ catalog }) {
    const rows = (catalog.auditManagement?.cleanEvents() ?? [])
      .map(e => [TRAIL_LABEL[e.trail], 0, e.cleanupTime.toISOString(), e.deleteCount, e.wasForced ? 'YES' : 'NO']);
    return queryResult(
      [col.str('AUDIT_TRAIL', 28), col.num('RAC_INSTANCE'), { name: 'CLEANUP_TIME', dataType: oracleTimestamp(6) }, col.num('DELETE_COUNT'), col.str('WAS_FORCED', 3)],
      rows,
    );
  },
});
