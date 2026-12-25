import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_TSDP_POLICY_FEATURE',
  comment: 'TSDP policy features',
  query() {
    return queryResult([col.str('POLICY_NAME', 128), col.str('SECURITY_FEATURE', 12)], [['REDACT_AUDIT', 'REDACT_AUDIT']]);
  },
});
