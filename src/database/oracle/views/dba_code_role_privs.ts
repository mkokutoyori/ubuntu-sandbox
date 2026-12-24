import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2 } from '../../engine/catalog/DataType';
import { registerView } from './registry';

registerView({
  name: 'DBA_CODE_ROLE_PRIVS',
  comment: 'Roles granted to PL/SQL units',
  query({ catalog }) {
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(128) },
        { name: 'OBJECT_NAME', dataType: oracleVarchar2(128) },
        { name: 'OBJECT_TYPE', dataType: oracleVarchar2(9) },
        { name: 'ROLE', dataType: oracleVarchar2(128) },
      ],
      catalog.getCodeRoleGrants().map(g => [g.owner, g.name, g.type, g.role]),
    );
  },
});
