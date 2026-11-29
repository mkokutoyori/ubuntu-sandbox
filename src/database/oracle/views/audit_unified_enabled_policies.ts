import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'AUDIT_UNIFIED_ENABLED_POLICIES',
  comment: 'Enabled unified audit policies',
  query({ catalog }) {
    const rows: (string | null)[][] = [];
    for (const policy of catalog.unifiedPolicies.list()) {
      for (const entry of policy.enabledFor) {
        const option = entry.kind === 'ALL USERS' ? 'BY USER' : entry.kind;
        rows.push([
          policy.name, option, entry.entity ?? 'ALL USERS', entry.kind === 'BY GRANTED ROLE' ? 'ROLE' : 'USER',
          entry.success ? 'YES' : 'NO', entry.failure ? 'YES' : 'NO',
        ]);
      }
    }
    return queryResult(
      [
        col.str('POLICY_NAME', 128), col.str('ENABLED_OPTION', 15), col.str('ENTITY_NAME', 128),
        col.str('ENTITY_TYPE', 7), col.str('SUCCESS', 3), col.str('FAILURE', 3),
      ],
      rows,
    );
  },
});
