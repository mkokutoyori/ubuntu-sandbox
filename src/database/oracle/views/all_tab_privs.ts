import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { queryView, registerView } from './registry';

registerView({
  name: 'ALL_TAB_PRIVS',
  comment: 'Grants on objects for which the user or PUBLIC is the grantee, or the user is the grantor or owner',
  query(context) {
    const user = context.currentUser.toUpperCase();
    const dba = queryView('DBA_TAB_PRIVS', context);
    const rows = (dba?.rows ?? [])
      .filter(r => r[0] === user || r[0] === 'PUBLIC' || r[3] === user || r[1] === user)
      .map(r => [r[3], r[0], r[1], r[2], r[4], r[5], r[6], r[7], r[8], r[9]]);
    return queryResult(
      [
        col.str('GRANTOR', 128), col.str('GRANTEE', 128), col.str('TABLE_SCHEMA', 128), col.str('TABLE_NAME', 128),
        col.str('PRIVILEGE', 40), col.str('GRANTABLE', 3), col.str('HIERARCHY', 3), col.str('COMMON', 3),
        col.str('TYPE', 24), col.str('INHERITED', 3),
      ],
      rows,
    );
  },
});
