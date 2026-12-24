import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { DBA_AUDIT_TRAIL_COLUMNS, auditTrailColumns, projectAuditEntries, projectionContext } from './_auditTrailProjection';


registerView({
  name: 'DBA_AUDIT_TRAIL',
  comment: 'Audit trail entries',
  query({ catalog, instance }) {
    const trail = catalog.getAuditTrail();
    const context = projectionContext(trail, instance.getDbId(), 1);
    const entries = trail.filter(entry => true);
    return queryResult(auditTrailColumns(DBA_AUDIT_TRAIL_COLUMNS), projectAuditEntries(DBA_AUDIT_TRAIL_COLUMNS, entries, context));
  },
});
