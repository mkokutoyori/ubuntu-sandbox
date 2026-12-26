import type { ColumnMeta } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleTimestamp } from '../../engine/catalog/DataType';
import { queryResult } from '../../engine/executor/ResultSet';
import { bequeathAuthentication } from '../security/audit/unified/UnifiedAuditSession';
import { registerView } from './registry';

type Cell = string | number | null;

const COLUMNS = [
  'AUDIT_TYPE:s64', 'SESSIONID:n', 'PROXY_SESSIONID:n', 'OS_USERNAME:s128', 'USERHOST:s128', 'TERMINAL:s30',
  'INSTANCE_ID:n', 'DBID:n', 'AUTHENTICATION_TYPE:s1024', 'DBUSERNAME:s128', 'DBPROXY_USERNAME:s128',
  'EXTERNAL_USERID:s1024', 'GLOBAL_USERID:s32', 'CLIENT_PROGRAM_NAME:s48', 'DBLINK_INFO:s4000', 'XS_USER_NAME:s128',
  'XS_SESSIONID:s66', 'ENTRY_ID:n', 'STATEMENT_ID:n', 'EVENT_TIMESTAMP:t', 'EVENT_TIMESTAMP_UTC:t', 'ACTION_NAME:s64',
  'RETURN_CODE:n', 'OS_PROCESS:s16', 'TRANSACTION_ID:s16', 'SCN:n', 'EXECUTION_ID:s64', 'OBJECT_SCHEMA:s128',
  'OBJECT_NAME:s128', 'SQL_TEXT:s4000', 'SQL_BINDS:s4000', 'APPLICATION_CONTEXTS:s4000', 'CLIENT_IDENTIFIER:s64',
  'NEW_SCHEMA:s128', 'NEW_NAME:s128', 'OBJECT_EDITION:s128', 'SYSTEM_PRIVILEGE_USED:s1024', 'SYSTEM_PRIVILEGE:s40',
  'AUDIT_OPTION:s40', 'OBJECT_PRIVILEGES:s35', 'ROLE:s128', 'TARGET_USER:s128', 'EXCLUDED_USER:s128',
  'EXCLUDED_SCHEMA:s128', 'EXCLUDED_OBJECT:s128', 'CURRENT_USER:s128', 'ADDITIONAL_INFO:s4000',
  'UNIFIED_AUDIT_POLICIES:s4000', 'FGA_POLICY_NAME:s128', 'XS_INACTIVITY_TIMEOUT:n', 'XS_ENTITY_TYPE:s32',
  'XS_TARGET_PRINCIPAL_NAME:s128', 'XS_PROXY_USER_NAME:s128', 'XS_DATASEC_POLICY_NAME:s128', 'XS_SCHEMA_NAME:s128',
  'XS_CALLBACK_EVENT_TYPE:s32', 'XS_PACKAGE_NAME:s128', 'XS_PROCEDURE_NAME:s128', 'XS_ENABLED_ROLE:s128',
  'XS_COOKIE:s1024', 'XS_NS_NAME:s128', 'XS_NS_ATTRIBUTE:s4000', 'XS_NS_ATTRIBUTE_OLD_VAL:s4000',
  'XS_NS_ATTRIBUTE_NEW_VAL:s4000', 'DV_ACTION_CODE:n', 'DV_ACTION_NAME:s30', 'DV_EXTENDED_ACTION_CODE:n',
  'DV_GRANTEE:s128', 'DV_RETURN_CODE:n', 'DV_ACTION_OBJECT_NAME:s128', 'DV_RULE_SET_NAME:s128', 'DV_COMMENT:s4000',
  'DV_FACTOR_CONTEXT:s4000', 'DV_OBJECT_STATUS:s1', 'OLS_POLICY_NAME:s128', 'OLS_GRANTEE:s1024',
  'OLS_MAX_READ_LABEL:s4000', 'OLS_MAX_WRITE_LABEL:s4000', 'OLS_MIN_WRITE_LABEL:s4000', 'OLS_PRIVILEGES_GRANTED:s128',
  'OLS_PROGRAM_UNIT_NAME:s128', 'OLS_PRIVILEGES_USED:s128', 'OLS_STRING_LABEL:s4000', 'OLS_LABEL_COMPONENT_TYPE:s12',
  'OLS_LABEL_COMPONENT_NAME:s30', 'OLS_PARENT_GROUP_NAME:s30', 'OLS_OLD_VALUE:s4000', 'OLS_NEW_VALUE:s4000',
  'RMAN_SESSION_RECID:n', 'RMAN_SESSION_STAMP:n', 'RMAN_OPERATION:s20', 'RMAN_OBJECT_TYPE:s20', 'RMAN_DEVICE_TYPE:s5',
  'DP_TEXT_PARAMETERS1:s512', 'DP_BOOLEAN_PARAMETERS1:s512', 'DIRECT_PATH_NUM_COLUMNS_LOADED:n', 'RLS_INFO:s4000',
  'KSACL_USER_NAME:s128', 'KSACL_SERVICE_NAME:s512', 'KSACL_SOURCE_LOCATION:s48', 'PROTOCOL_SESSION_ID:n',
  'PROTOCOL_RETURN_CODE:n', 'PROTOCOL_ACTION_NAME:s32', 'PROTOCOL_USERHOST:s128', 'PROTOCOL_MESSAGE:s4000', 'SOURCE:s8',
];

const META: ColumnMeta[] = COLUMNS.map(spec => {
  const [name, kind] = spec.split(':');
  if (kind === 'n') return { name, dataType: oracleNumber(38) };
  if (kind === 't') return { name, dataType: oracleTimestamp(6) };
  return { name, dataType: oracleVarchar2(Number(kind.slice(1))) };
});

registerView({
  name: 'UNIFIED_AUDIT_TRAIL',
  comment: 'Unified audit trail',
  query({ catalog, instance }) {
    const dbId = instance.getDbId();
    const localServer = bequeathAuthentication('DATABASE', instance.hostAddress());
    const rows = catalog.getUnifiedAuditTrail().map((entry): Cell[] => {
      const rman = entry.auditType === 'RMAN_AUDIT';
      const values: Readonly<Record<string, Cell | undefined>> = {
        AUDIT_TYPE: entry.auditType ?? 'Standard',
        SESSIONID: entry.sessionId,
        OS_USERNAME: entry.osUsername,
        USERHOST: entry.userhost,
        TERMINAL: entry.terminal,
        INSTANCE_ID: 1,
        DBID: dbId,
        AUTHENTICATION_TYPE: entry.authenticationType ?? localServer,
        DBUSERNAME: entry.username || null,
        CLIENT_PROGRAM_NAME: entry.programName,
        ENTRY_ID: entry.entryId,
        STATEMENT_ID: entry.statementId,
        EVENT_TIMESTAMP: entry.timestamp.toISOString(),
        EVENT_TIMESTAMP_UTC: entry.timestamp.toISOString(),
        ACTION_NAME: entry.actionName,
        RETURN_CODE: entry.returncode,
        OS_PROCESS: entry.osProcess,
        SCN: entry.scn,
        OBJECT_SCHEMA: entry.objOwner,
        OBJECT_NAME: entry.objName,
        SQL_TEXT: entry.sqlText,
        SQL_BINDS: entry.sqlBind,
        SYSTEM_PRIVILEGE_USED: entry.privUsed,
        SYSTEM_PRIVILEGE: entry.systemPrivilege,
        ROLE: entry.role,
        AUDIT_OPTION: entry.auditOption,
        OBJECT_PRIVILEGES: entry.objectPrivileges,
        TARGET_USER: entry.targetUser,
        CURRENT_USER: entry.currentUser === undefined ? entry.username || null : entry.currentUser,
        UNIFIED_AUDIT_POLICIES: entry.policies || null,
        APPLICATION_CONTEXTS: entry.applicationContexts,
        CLIENT_IDENTIFIER: entry.clientIdentifier,
        DP_TEXT_PARAMETERS1: entry.dpTextParameters,
        DP_BOOLEAN_PARAMETERS1: entry.dpBooleanParameters,
        DIRECT_PATH_NUM_COLUMNS_LOADED: entry.directPathColumns,
        RMAN_SESSION_RECID: rman ? entry.rmanSessionRecid : null,
        RMAN_SESSION_STAMP: rman ? entry.rmanSessionStamp : null,
        RMAN_OPERATION: rman ? entry.rmanOperation : null,
        RMAN_OBJECT_TYPE: rman ? entry.rmanObjectType : null,
        RMAN_DEVICE_TYPE: rman ? entry.rmanDeviceType : null,
        SOURCE: 'DATABASE',
      };
      return META.map(column => values[column.name] ?? null);
    });
    return queryResult(META, rows);
  },
});
