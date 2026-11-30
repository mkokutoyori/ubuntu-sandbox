import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { TRAIL_LABEL } from '../security/audit/management/AuditManagement';

registerView({
  name: 'DBA_AUDIT_MGMT_CONFIG_PARAMS',
  comment: 'DBMS_AUDIT_MGMT configuration parameters',
  query({ catalog }) {
    const rows = (catalog.auditManagement?.configRows() ?? []).map(r => [r.name, r.value, TRAIL_LABEL[r.trail]]);
    return queryResult([col.str('PARAMETER_NAME', 1024), col.str('PARAMETER_VALUE', 4000), col.str('AUDIT_TRAIL', 28)], rows);
  },
});
