import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2 } from '../../engine/catalog/DataType';
import { registerView } from './registry';

registerView({
  name: 'DBA_APPLICATION_ROLES',
  comment: 'Roles enabled only by a designated PL/SQL package',
  query({ catalog }) {
    return queryResult(
      [
        { name: 'ROLE', dataType: oracleVarchar2(128) },
        { name: 'SCHEMA', dataType: oracleVarchar2(128) },
        { name: 'PACKAGE', dataType: oracleVarchar2(128) },
      ],
      catalog.getAllRoles()
        .filter(r => r.authenticationType === 'APPLICATION')
        .map(r => [r.name, r.applicationSchema ?? '', r.applicationPackage ?? '']),
    );
  },
});
