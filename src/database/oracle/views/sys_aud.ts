/**
 * SYS.AUD$ — raw audit table, from the catalog audit store. Action
 * names are mapped to Oracle's numeric ACTION# codes.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { auditActionNumber } from '../security/audit/classic/AuditActionCatalog';

registerView({
  name: 'SYS.AUD$',
  comment: 'Raw audit trail table',
  query({ catalog }) {
    return queryResult(
      [
        { name: 'SESSIONID', dataType: oracleNumber(10) },
        { name: 'USERID', dataType: oracleVarchar2(128) },
        { name: 'ACTION#', dataType: oracleNumber(10) },
        { name: 'RETURNCODE', dataType: oracleNumber(10) },
        { name: 'TIMESTAMP#', dataType: oracleDate() },
        { name: 'OBJ$NAME', dataType: oracleVarchar2(128) },
        { name: 'OBJ$CREATOR', dataType: oracleVarchar2(128) },
        { name: 'SQLTEXT', dataType: oracleVarchar2(2000) },
      ],
      catalog.getAuditTrail().map(e => [
        e.sessionId,
        e.username,
        auditActionNumber(e.actionName),
        e.returncode,
        e.timestamp.toISOString(),
        e.objName,
        e.objOwner,
        e.sqlText,
      ])
    );
  },
});
