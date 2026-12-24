/**
 * DBA_ROLES — database roles, from the catalog role registry. Mirrors
 * the 19c column set (AUTHENTICATION_TYPE / COMMON / ORACLE_MAINTAINED
 * / IMPLICIT / INHERITED / INHERITED_ROLE) so the standard DBA queries
 * parse without ORA-00904.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { ORACLE_MAINTAINED_ROLES } from '../security/OracleMaintainedAccounts';

registerView({
  name: 'DBA_ROLES',
  comment: 'Database roles',
  query({ catalog }) {
    return queryResult(
      [
        { name: 'ROLE', dataType: oracleVarchar2(128) },
        { name: 'ROLE_ID', dataType: oracleNumber(22) },
        { name: 'PASSWORD_REQUIRED', dataType: oracleVarchar2(8) },
        { name: 'AUTHENTICATION_TYPE', dataType: oracleVarchar2(11) },
        { name: 'COMMON', dataType: oracleVarchar2(3) },
        { name: 'ORACLE_MAINTAINED', dataType: oracleVarchar2(1) },
        { name: 'INHERITED', dataType: oracleVarchar2(3) },
        { name: 'IMPLICIT', dataType: oracleVarchar2(3) },
        { name: 'EXTERNAL_NAME', dataType: oracleVarchar2(4000) },
        { name: 'APPLICATION', dataType: oracleVarchar2(3) },
      ],
      catalog.getAllRoles().map((r, index) => [
        r.name,
        index + 1,
        r.authenticationType === 'EXTERNAL' ? 'EXTERNAL' : r.passwordRequired ? 'YES' : 'NO',
        r.authenticationType ?? (r.passwordRequired ? 'PASSWORD' : 'NONE'),
        ORACLE_MAINTAINED_ROLES.has(r.name) || r.name.startsWith('C##') ? 'YES' : 'NO',
        ORACLE_MAINTAINED_ROLES.has(r.name) ? 'Y' : 'N',
        'NO',
        'NO',
        null,
        'NO',
      ]),
    );
  },
});
