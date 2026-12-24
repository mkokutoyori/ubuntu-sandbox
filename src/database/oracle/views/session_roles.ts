/**
 * SESSION_ROLES — roles currently enabled for the connected session.
 *
 * Real transitive closure over the catalog role-grant registry starting
 * from the session user: a role is enabled if granted to the user
 * directly or via another enabled role.
 *
 * `SET ROLE` narrows that closure — the walk starts from the roles the
 * session has actually enabled rather than from every granted one. This
 * is the only view that consults the session's enabled set; the
 * administration views report grants, which `SET ROLE` never changes.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2 } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { rolesEnabledFor } from '../security/enabledRoles';

registerView({
  name: 'SESSION_ROLES',
  comment: 'Roles enabled in the current session',
  query({ catalog, currentUser, enabledRoles }) {
    return queryResult(
      [{ name: 'ROLE', dataType: oracleVarchar2(128) }],
      [...rolesEnabledFor(catalog, currentUser, enabledRoles)].map(r => [r])
    );
  },
});
