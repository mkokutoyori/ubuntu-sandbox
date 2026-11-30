import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { DBA_AUDIT_STATEMENT_COLUMNS, auditTrailColumns, projectAuditEntries, projectionContext } from './_auditTrailProjection';

const STATEMENT_ACTIONS: ReadonlySet<string> = new Set([
  'CREATE USER', 'ALTER USER', 'DROP USER', 'CREATE ROLE', 'ALTER ROLE', 'DROP ROLE', 'SET ROLE',
  'CREATE PROFILE', 'ALTER PROFILE', 'DROP PROFILE', 'CREATE TABLESPACE', 'ALTER TABLESPACE', 'DROP TABLESPACE',
  'ALTER SYSTEM', 'ALTER DATABASE', 'SYSTEM AUDIT', 'SYSTEM NOAUDIT', 'AUDIT DEFAULT', 'NOAUDIT DEFAULT',
  'AUDIT OBJECT', 'NOAUDIT OBJECT', 'SYSTEM GRANT', 'SYSTEM REVOKE', 'GRANT OBJECT', 'REVOKE OBJECT',
  'GRANT ROLE', 'REVOKE ROLE',
]);

registerView({
  name: 'USER_AUDIT_STATEMENT',
  comment: 'Audit trail entries relevant to the current user',
  query({ catalog, instance, currentUser }) {
    const user = currentUser.toUpperCase();
    const trail = catalog.getAuditTrail();
    const context = projectionContext(trail, instance.getDbId(), 1);
    const entries = trail.filter(entry => (entry.username === user || entry.objOwner === user) && (STATEMENT_ACTIONS.has(entry.actionName)));
    return queryResult(auditTrailColumns(DBA_AUDIT_STATEMENT_COLUMNS), projectAuditEntries(DBA_AUDIT_STATEMENT_COLUMNS, entries, context));
  },
});
