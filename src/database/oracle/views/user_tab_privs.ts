import { queryResult } from '../../engine/executor/ResultSet';
import { registerView, queryView } from './registry';

registerView({
  name: 'USER_TAB_PRIVS',
  comment: 'Grants on objects for which the user is the owner, grantor or grantee',
  query(context) {
    const all = queryView('DBA_TAB_PRIVS', context);
    if (all === undefined) return queryResult([], []);
    const upper = context.currentUser.toUpperCase();
    const names = all.columns.map(column => column.name);
    const [grantee, owner, grantor] = ['GRANTEE', 'OWNER', 'GRANTOR'].map(name => names.indexOf(name));
    const columns = all.columns.filter(column => column.name !== 'CON_ID');
    const rows = all.rows
      .filter(row => [grantee, owner, grantor].some(index => String(row[index]).toUpperCase() === upper))
      .map(row => row.slice(0, columns.length));
    return queryResult(columns, rows);
  },
});
