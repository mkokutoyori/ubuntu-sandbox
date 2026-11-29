import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { oracleTimestamp } from '../../engine/catalog/DataType';
import { TRAIL_LABEL } from '../security/audit/management/AuditManagement';

registerView({
  name: 'DBA_AUDIT_MGMT_LAST_ARCH_TS',
  comment: 'Last archive timestamps of the audit trails',
  query({ catalog }) {
    const rows = (catalog.auditManagement?.lastArchiveRows() ?? [])
      .map(r => [TRAIL_LABEL[r.trail], 0, '0', r.timestamp.toISOString()]);
    return queryResult(
      [col.str('AUDIT_TRAIL', 28), col.num('RAC_INSTANCE'), col.str('CONTAINER_GUID', 32), { name: 'LAST_ARCHIVE_TS', dataType: oracleTimestamp(6) }],
      rows,
    );
  },
});
