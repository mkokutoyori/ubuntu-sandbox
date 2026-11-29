import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { AUDIT_ACTIONS } from '../security/audit/classic/AuditActionCatalog';

registerView({
  name: 'AUDIT_ACTIONS',
  comment: 'Audit trail action type codes',
  query() {
    return queryResult([col.num('ACTION'), col.str('NAME', 28)], AUDIT_ACTIONS.map(([action, name]) => [action, name]));
  },
});
