import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2 } from '../../engine/catalog/DataType';
import { registerView } from './registry';

registerView({
  name: 'DBA_CONNECT_ROLE_GRANTEES',
  comment: 'Users holding the CONNECT role, with the chain of grants that gives it',
  query({ catalog }) {
    const grants = catalog.getRoleGrants();
    const rows: string[][] = [];
    const walk = (role: string, path: string[], withAdmin: boolean): void => {
      for (const grant of grants.filter(g => g.role === role)) {
        if (path.includes(grant.grantee)) continue;
        const next = [...path, grant.grantee];
        const admin = withAdmin && grant.adminOption;
        if (catalog.userExists(grant.grantee)) rows.push([grant.grantee, next.join('/'), admin ? 'YES' : 'NO']);
        else walk(grant.grantee, next, admin);
      }
    };
    walk('CONNECT', ['CONNECT'], true);
    rows.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    return queryResult(
      [
        { name: 'GRANTEE', dataType: oracleVarchar2(128) },
        { name: 'PATH_OF_CONNECT_ROLE_GRANT', dataType: oracleVarchar2(4000) },
        { name: 'ADMIN_OPT', dataType: oracleVarchar2(3) },
      ],
      rows,
    );
  },
});
