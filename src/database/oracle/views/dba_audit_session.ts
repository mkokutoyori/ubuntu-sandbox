import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { DBA_AUDIT_SESSION_COLUMNS, auditTrailColumns, endsSession, isSessionRecord, projectAuditEntries, projectionContext } from './_auditTrailProjection';

registerView({
  name: 'DBA_AUDIT_SESSION',
  comment: 'Session-level audit trail',
  query({ catalog, instance }) {
    const trail = catalog.getAuditTrail();
    const context = projectionContext(trail, instance.getDbId(), 1);
    const entries = trail.filter(isSessionRecord);
    const rows = projectAuditEntries(DBA_AUDIT_SESSION_COLUMNS, entries, context);
    const logoffColumn = DBA_AUDIT_SESSION_COLUMNS.indexOf('LOGOFF_TIME');
    const timestampColumn = DBA_AUDIT_SESSION_COLUMNS.indexOf('TIMESTAMP');
    entries.forEach((entry, index) => {
      if (endsSession(entry)) rows[index][logoffColumn] = rows[index][timestampColumn];
    });
    return queryResult(auditTrailColumns(DBA_AUDIT_SESSION_COLUMNS), rows);
  },
});
