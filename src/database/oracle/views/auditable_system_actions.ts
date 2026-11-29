import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { auditableSystemActions } from '../security/audit/unified/AuditableActions';

registerView({
  name: 'AUDITABLE_SYSTEM_ACTIONS',
  comment: 'Auditable system-wide actions',
  query() {
    const rows = auditableSystemActions().map((a, index) => [a.typeCode, a.component, index + 1, a.name]);
    return queryResult([col.num('TYPE'), col.str('COMPONENT', 64), col.num('ACTION'), col.str('NAME', 64)], rows);
  },
});
