/**
 * DBA_SYS_PRIVS — system privilege grants, from the catalog registry.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2 } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import type { OracleCatalog } from '../OracleCatalog';

function systemPrivilegeRows(catalog: OracleCatalog): [string, string, string, string, string][] {
  return catalog.getSysPrivilegeGrants().map(p => [p.grantee, p.privilege, p.grantable ? 'YES' : 'NO', 'NO', 'NO']);
}

registerView({
  name: 'DBA_SYS_PRIVS',
  comment: 'System privileges',
  query({ catalog }) {
    return queryResult(
      [
        { name: 'GRANTEE', dataType: oracleVarchar2(128) },
        { name: 'PRIVILEGE', dataType: oracleVarchar2(40) },
        { name: 'ADMIN_OPTION', dataType: oracleVarchar2(3) },
        { name: 'COMMON', dataType: oracleVarchar2(3) },
        { name: 'INHERITED', dataType: oracleVarchar2(3) },
      ],
      systemPrivilegeRows(catalog),
    );
  },
});

registerView({
  name: 'DBA_SYS_PRIVS_ALL',
  comment: 'System privileges and schema privileges in one list',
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
      [
        ...systemPrivilegeRows(catalog).map(([grantee, privilege, adminOption, common, inherited]) => [grantee, privilege, null, adminOption, common, inherited]),
        ...catalog.getSchemaPrivileges().map(p => [p.grantee, p.privilege, p.schema, p.adminOption ? 'YES' : 'NO', 'NO', 'NO']),
      ],
    );
  },
});
