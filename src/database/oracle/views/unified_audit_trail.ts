import type { ColumnMeta } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleTimestamp } from '../../engine/catalog/DataType';
import { queryResult } from '../../engine/executor/ResultSet';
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

const INDEX: ReadonlyMap<string, number> = new Map(COLUMNS.map((spec, i) => [spec.split(':')[0], i]));

interface Fields {
  auditType: string;
  sessionId: number;
  osUsername: string | null;
  userhost: string | null;
  terminal: string | null;
  user: string;
  action: string;
  returncode: number;
  sqlText: string | null;
  objectSchema: string | null;
  objectName: string | null;
  privilegesUsed: string | null;
  policies: string | null;
  fgaPolicy?: string | null;
  scn?: number | null;
  dvAction?: string;
  dvRuleSet?: string | null;
  dvComment?: string | null;
  applicationContexts?: string | null;
  dpText?: string | null;
  dpBoolean?: string | null;
  directPathColumns?: number | null;
  rman?: { recid: number | null; stamp: number | null; operation: string | null; objectType: string | null; deviceType: string | null };
}

registerView({
  name: 'UNIFIED_AUDIT_TRAIL',
  comment: 'Unified audit trail',
  query({ catalog, instance }) {
    const rows: Cell[][] = [];
    let entryId = 1;
    const dbId = instance.getDbId();
    const push = (f: Fields, when: Date): void => {
      const row: Cell[] = new Array(COLUMNS.length).fill(null);
      const set = (name: string, value: Cell): void => { row[INDEX.get(name)!] = value; };
      set('AUDIT_TYPE', f.auditType);
      set('SESSIONID', f.sessionId);
      set('OS_USERNAME', f.osUsername);
      set('USERHOST', f.userhost);
      set('TERMINAL', f.terminal);
      set('INSTANCE_ID', 1);
      set('DBID', dbId);
      set('AUTHENTICATION_TYPE', '(TYPE=(DATABASE));(CLIENT ADDRESS=((PROTOCOL=beq)(HOST=localhost)(PORT=0)));');
      set('DBUSERNAME', f.user === '' ? null : f.user);
      set('ENTRY_ID', entryId++);
      set('STATEMENT_ID', entryId - 1);
      set('EVENT_TIMESTAMP', when.toISOString());
      set('EVENT_TIMESTAMP_UTC', when.toISOString());
      set('ACTION_NAME', f.action);
      set('RETURN_CODE', f.returncode);
      set('SCN', f.scn ?? null);
      set('OBJECT_SCHEMA', f.objectSchema);
      set('OBJECT_NAME', f.objectName);
      set('SQL_TEXT', f.sqlText);
      set('SYSTEM_PRIVILEGE_USED', f.privilegesUsed);
      set('CURRENT_USER', f.user === '' ? null : f.user);
      set('UNIFIED_AUDIT_POLICIES', f.policies);
      set('FGA_POLICY_NAME', f.fgaPolicy ?? null);
      set('DV_ACTION_NAME', f.dvAction ?? null);
      set('DV_RULE_SET_NAME', f.dvRuleSet ?? null);
      set('DV_COMMENT', f.dvComment ?? null);
      set('APPLICATION_CONTEXTS', f.applicationContexts ?? null);
      set('DP_TEXT_PARAMETERS1', f.dpText ?? null);
      set('DP_BOOLEAN_PARAMETERS1', f.dpBoolean ?? null);
      set('DIRECT_PATH_NUM_COLUMNS_LOADED', f.directPathColumns ?? null);
      set('RMAN_SESSION_RECID', f.rman?.recid ?? null);
      set('RMAN_SESSION_STAMP', f.rman?.stamp ?? null);
      set('RMAN_OPERATION', f.rman?.operation ?? null);
      set('RMAN_OBJECT_TYPE', f.rman?.objectType ?? null);
      set('RMAN_DEVICE_TYPE', f.rman?.deviceType ?? null);
      set('SOURCE', 'DATABASE');
      rows.push(row);
    };

    for (const u of catalog.getUnifiedAuditTrail()) {
      push({
        auditType: u.auditType ?? 'Standard', applicationContexts: u.applicationContexts, dpText: u.dpTextParameters, dpBoolean: u.dpBooleanParameters,
        directPathColumns: u.directPathColumns,
        rman: u.auditType === 'RMAN_AUDIT' ? { recid: u.rmanSessionRecid ?? null, stamp: u.rmanSessionStamp ?? null, operation: u.rmanOperation ?? null, objectType: u.rmanObjectType ?? null, deviceType: u.rmanDeviceType ?? null } : undefined,
        sessionId: u.sessionId, osUsername: u.osUsername, userhost: u.userhost, terminal: u.terminal,
        user: u.username, action: u.actionName, returncode: u.returncode, sqlText: u.sqlText,
        objectSchema: u.objOwner, objectName: u.objName, privilegesUsed: u.privUsed,
        policies: u.policies === '' ? null : u.policies,
      }, u.timestamp);
    }

    for (const f of catalog.getFgaTrail()) {
      push({
        auditType: 'FineGrainedAudit', sessionId: f.sessionId, osUsername: f.osUser, userhost: 'localhost', terminal: 'pts/0',
        user: f.dbUser, action: f.statementType, returncode: 0, sqlText: f.sqlText, objectSchema: f.objectSchema,
        objectName: f.objectName, privilegesUsed: null, policies: null, fgaPolicy: f.policyName,
      }, f.timestamp);
    }

    const journal = instance.getAuditJournal();
    for (const a of journal.getSensitiveAccessRecords()) {
      push({
        auditType: 'FineGrainedAudit', sessionId: a.sessionId, osUsername: 'oracle', userhost: 'localhost', terminal: 'pts/0',
        user: a.username, action: a.action, returncode: 0, sqlText: a.sqlText, objectSchema: a.objectSchema,
        objectName: a.objectName, privilegesUsed: null, policies: null, fgaPolicy: `ORA_SIM_${a.classification}`,
      }, a.timestamp);
    }
    for (const v of journal.getSodViolations()) {
      push({
        auditType: 'Database Vault', sessionId: v.sessionId, osUsername: 'oracle', userhost: 'localhost', terminal: 'pts/0',
        user: v.username, action: 'POLICY VIOLATION', returncode: 20000, sqlText: v.description, objectSchema: null,
        objectName: null, privilegesUsed: null, policies: null, dvAction: 'RULE SET FAILED', dvRuleSet: v.policyName,
        dvComment: v.description,
      }, v.timestamp);
    }

    return queryResult(META, rows);
  },
});
