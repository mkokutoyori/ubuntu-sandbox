import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'AUDIT_UNIFIED_CONTEXTS',
  comment: 'Application context attributes captured in the unified audit trail',
  query({ catalog }) {
    return queryResult(
      [col.str('NAMESPACE', 128), col.str('ATTRIBUTE', 128), col.str('USER_NAME', 128)],
      catalog.unifiedPolicies.listContexts().map(c => [c.namespace, c.attribute, c.user]),
    );
  },
});
