/**
 * DBA_POLICY_GROUPS — VPD policy groups.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_POLICY_GROUPS',
  comment: 'VPD policy groups',
  query({ catalog }) {
    const c = catalog as unknown as { getRlsPolicyGroups?: () => { objectOwner: string; objectName: string; policyGroup: string }[] };
    const groups = c.getRlsPolicyGroups ? c.getRlsPolicyGroups() : [];
    return queryResult(
      [
        col.str('OBJECT_OWNER', 128),
        col.str('OBJECT_NAME', 128),
        col.str('POLICY_GROUP', 128),
        col.str('COMMON', 3),
        col.str('INHERITED', 3),
      ],
      groups.map(g => [g.objectOwner, g.objectName, g.policyGroup, 'NO', 'NO'])
    );
  },
});
