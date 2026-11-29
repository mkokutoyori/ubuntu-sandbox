import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { DBA_AUDIT_EXISTS_COLUMNS, auditTrailColumns, projectAuditEntries, projectionContext } from './_auditTrailProjection';

const NOT_EXISTS_CODES: ReadonlySet<number> = new Set([942, 4043, 1418]);

registerView({
  name: 'DBA_AUDIT_EXISTS',
  comment: 'Audited statements that failed because an object does not exist',
  query({ catalog, instance }) {
    const trail = catalog.getAuditTrail();
    const context = projectionContext(trail, instance.getDbId(), 1);
    const entries = trail.filter(entry => NOT_EXISTS_CODES.has(entry.returncode));
    return queryResult(auditTrailColumns(DBA_AUDIT_EXISTS_COLUMNS), projectAuditEntries(DBA_AUDIT_EXISTS_COLUMNS, entries, context));
  },
});
