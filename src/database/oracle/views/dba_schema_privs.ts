import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2 } from '../../engine/catalog/DataType';
import { registerView } from './registry';

registerView({
  name: 'DBA_SCHEMA_PRIVS',
  comment: 'Schema privileges granted to users and roles',
  query({ catalog }) {
    return queryResult(
      [
        { name: 'GRANTEE', dataType: oracleVarchar2(128) },
        { name: 'PRIVILEGE', dataType: oracleVarchar2(40) },
        { name: 'SCHEMA', dataType: oracleVarchar2(128) },
        { name: 'ADMIN_OPTION', dataType: oracleVarchar2(3) },
        { name: 'COMMON', dataType: oracleVarchar2(3) },
        { name: 'INHERITED', dataType: oracleVarchar2(3) },
      ],
      catalog.getSchemaPrivileges().map(p => [p.grantee, p.privilege, p.schema, p.adminOption ? 'YES' : 'NO', 'NO', 'NO']),
    );
  },
});

registerView({
  name: 'USER_SCHEMA_PRIVS',
  comment: 'Schema privileges granted to the current user',
  query({ catalog, currentUser }) {
    const user = currentUser.toUpperCase();
    return queryResult(
      [
        { name: 'USERNAME', dataType: oracleVarchar2(128) },
        { name: 'PRIVILEGE', dataType: oracleVarchar2(40) },
        { name: 'SCHEMA', dataType: oracleVarchar2(128) },
        { name: 'ADMIN_OPTION', dataType: oracleVarchar2(3) },
        { name: 'COMMON', dataType: oracleVarchar2(3) },
        { name: 'INHERITED', dataType: oracleVarchar2(3) },
      ],
      catalog.getSchemaPrivileges().filter(p => p.grantee === user).map(p => [p.grantee, p.privilege, p.schema, p.adminOption ? 'YES' : 'NO', 'NO', 'NO']),
    );
  },
});
