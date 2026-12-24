import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { OBJECT_ACTION_COLUMNS } from '../security/audit/classic/AuditOptionCatalog';

registerView({
  name: 'ALL_DEF_AUDIT_OPTS',
  comment: 'Default object audit options',
  query({ catalog }) {
    const defaults = catalog.getDefaultObjectAuditOptions();
    const row = OBJECT_ACTION_COLUMNS.map(({ action }) => {
      const mode = defaults.get(action);
      return mode === undefined ? '-/-' : `${mode.success}/${mode.failure}`;
    });
    return queryResult(OBJECT_ACTION_COLUMNS.map(({ column }) => col.str(column, 3)), [row]);
  },
});
