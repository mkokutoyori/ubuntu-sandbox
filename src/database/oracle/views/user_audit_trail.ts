import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { DBA_AUDIT_TRAIL_COLUMNS, auditTrailColumns, projectAuditEntries, projectionContext } from './_auditTrailProjection';


registerView({
  name: 'USER_AUDIT_TRAIL',
  comment: 'Audit trail entries relevant to the current user',
  query({ catalog, instance, currentUser }) {
    const user = currentUser.toUpperCase();
    const trail = catalog.getAuditTrail();
    const context = projectionContext(trail, instance.getDbId(), 1);
    const entries = trail.filter(entry => (entry.username === user || entry.objOwner === user) && (true));
    return queryResult(auditTrailColumns(DBA_AUDIT_TRAIL_COLUMNS), projectAuditEntries(DBA_AUDIT_TRAIL_COLUMNS, entries, context));
  },
});
