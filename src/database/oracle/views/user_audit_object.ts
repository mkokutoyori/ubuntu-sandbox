import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { DBA_AUDIT_OBJECT_COLUMNS, auditTrailColumns, projectAuditEntries, projectionContext } from './_auditTrailProjection';

const OBJECT_ACTIONS: ReadonlySet<string> = new Set([
  'CREATE TABLE', 'DROP TABLE', 'ALTER TABLE', 'TRUNCATE TABLE', 'CREATE INDEX', 'DROP INDEX', 'ALTER INDEX',
  'CREATE VIEW', 'DROP VIEW', 'CREATE SEQUENCE', 'DROP SEQUENCE', 'ALTER SEQUENCE', 'CREATE PROCEDURE',
  'CREATE FUNCTION', 'CREATE PACKAGE', 'CREATE TRIGGER', 'DROP TRIGGER', 'CREATE SYNONYM', 'DROP SYNONYM',
  'CREATE DIRECTORY', 'DROP DIRECTORY', 'CREATE TYPE', 'CREATE MATERIALIZED VIEW', 'DROP MATERIALIZED VIEW',
  'COMMENT', 'LOCK', 'RENAME', 'FLASHBACK', 'GRANT OBJECT', 'REVOKE OBJECT', 'AUDIT OBJECT', 'NOAUDIT OBJECT',
  'INSERT', 'UPDATE', 'DELETE', 'SELECT', 'EXECUTE PROCEDURE', 'PL/SQL EXECUTE', 'READ DIRECTORY', 'WRITE DIRECTORY',
]);

registerView({
  name: 'USER_AUDIT_OBJECT',
  comment: 'Audit trail entries relevant to the current user',
  query({ catalog, instance, currentUser }) {
    const user = currentUser.toUpperCase();
    const trail = catalog.getAuditTrail();
    const context = projectionContext(trail, instance.getDbId(), 1);
    const entries = trail.filter(entry => (entry.username === user || entry.objOwner === user) && (entry.objName !== null && OBJECT_ACTIONS.has(entry.actionName)));
    return queryResult(auditTrailColumns(DBA_AUDIT_OBJECT_COLUMNS), projectAuditEntries(DBA_AUDIT_OBJECT_COLUMNS, entries, context));
  },
});
