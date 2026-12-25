import type { PolicySpec } from './UnifiedPolicyStore';
import vaultObjects from './vaultAuditPolicy19c.json';

const empty = { privileges: [], standardActions: [], objectActions: [], componentActions: [], roles: [] };

export interface PredefinedPolicy {
  spec: PolicySpec;
  enabledByDefault: { success: boolean; failure: boolean } | null;
}

const supplied = (spec: Partial<PolicySpec> & { name: string }): PolicySpec => ({ ...empty, ...spec, oracleSupplied: true });

const xs = (actions: string[]): { component: string; action: string }[] => actions.map(action => ({ component: 'XS', action }));

const VAULT_REALMS: readonly string[] = [
  'Database Vault Account Management',
  'Oracle Database Vault',
  'Oracle Default Component Protection Realm',
  'Oracle Default Schema Protection Realm',
  'Oracle Enterprise Manager',
  'Oracle System Privilege and Role Management Realm',
];

const VAULT_RULE_SETS: readonly string[] = [
  'Allow Dumping Datafile Header',
  'Allow Fine Grained Control for Alter System',
  'Allow Sessions',
  'Can Grant VPD Administration',
  'Can Maintain Accounts/Profiles',
  'Can Maintain Own Account',
  'Not allow to set AUDIT_SYS_OPERATIONS to False',
  'Not allow to set OPTIMIZER_SECURE_VIEW_MERGING to True',
  'Not allow to set OS_ROLES to True',
  'Not allow to set PLSQL_DEBUG to True',
  'Not allow to set REMOTE_OS_ROLES to True',
  'Not allow to set SQL92_SECURITY to False',
  'Not allow to turn off AUDIT_TRAIL',
];

const vault = (action: string, objectType: string, names: readonly string[]) => names.map(objectName => ({ component: 'DV', action, objectName, objectType }));

const VAULT_OBJECT_ACTIONS: PolicySpec['objectActions'] = vaultObjects.groups.flatMap(({ schema, type, actions, names }) =>
  names.flatMap(objectName => actions.map(action => ({ action, objectSchema: schema, objectName, objectType: type }))));

export const PREDEFINED_POLICIES: readonly PredefinedPolicy[] = [
  { spec: supplied({ name: 'ORA_LOGON_FAILURES', standardActions: ['LOGON'] }), enabledByDefault: { success: false, failure: true } },
  {
    spec: supplied({
      name: 'ORA_SECURECONFIG',
      privileges: [
        'ALTER ANY TABLE', 'CREATE ANY TABLE', 'DROP ANY TABLE', 'CREATE ANY PROCEDURE', 'DROP ANY PROCEDURE',
        'ALTER ANY PROCEDURE', 'GRANT ANY PRIVILEGE', 'GRANT ANY OBJECT PRIVILEGE', 'GRANT ANY ROLE', 'AUDIT SYSTEM',
        'CREATE EXTERNAL JOB', 'CREATE ANY JOB', 'CREATE ANY LIBRARY', 'EXEMPT ACCESS POLICY', 'CREATE USER',
        'DROP USER', 'ALTER DATABASE', 'ALTER SYSTEM', 'CREATE PUBLIC SYNONYM', 'DROP PUBLIC SYNONYM',
        'CREATE SQL TRANSLATION PROFILE', 'CREATE ANY SQL TRANSLATION PROFILE', 'DROP ANY SQL TRANSLATION PROFILE',
        'ALTER ANY SQL TRANSLATION PROFILE', 'TRANSLATE ANY SQL', 'EXEMPT REDACTION POLICY', 'PURGE DBA_RECYCLEBIN',
        'LOGMINING', 'ADMINISTER KEY MANAGEMENT', 'BECOME USER',
      ],
      standardActions: [
        'ALTER USER', 'CREATE ROLE', 'ALTER ROLE', 'DROP ROLE', 'SET ROLE', 'CREATE PROFILE', 'ALTER PROFILE',
        'DROP PROFILE', 'CREATE DATABASE LINK', 'ALTER DATABASE LINK', 'DROP DATABASE LINK', 'CREATE DIRECTORY',
        'DROP DIRECTORY', 'CREATE PLUGGABLE DATABASE', 'DROP PLUGGABLE DATABASE', 'ALTER PLUGGABLE DATABASE',
        'ALTER DATABASE DICTIONARY',
      ],
      objectActions: [{ action: 'EXECUTE', objectSchema: 'REMOTE_SCHEDULER_AGENT', objectName: 'ADD_AGENT_CERTIFICATE', objectType: 'PROCEDURE' }, { action: 'EXECUTE', objectSchema: 'SYS', objectName: 'DBMS_RLS' }],
    }),
    enabledByDefault: { success: true, failure: true },
  },
  { spec: supplied({ name: 'ORA_DATABASE_PARAMETER', standardActions: ['ALTER DATABASE', 'ALTER SYSTEM', 'CREATE SPFILE'] }), enabledByDefault: null },
  {
    spec: supplied({
      name: 'ORA_ACCOUNT_MGMT',
      standardActions: ['CREATE USER', 'ALTER USER', 'DROP USER', 'CREATE ROLE', 'DROP ROLE', 'ALTER ROLE', 'SET ROLE', 'GRANT', 'REVOKE'],
    }),
    enabledByDefault: null,
  },
  {
    spec: supplied({
      name: 'ORA_CIS_RECOMMENDATIONS',
      privileges: ['SELECT ANY DICTIONARY', 'ALTER SYSTEM'],
      standardActions: [
        'CREATE USER', 'ALTER USER', 'DROP USER', 'CREATE ROLE', 'DROP ROLE', 'ALTER ROLE', 'GRANT', 'REVOKE',
        'CREATE DATABASE LINK', 'ALTER DATABASE LINK', 'DROP DATABASE LINK', 'CREATE PROFILE', 'ALTER PROFILE',
        'DROP PROFILE', 'CREATE SYNONYM', 'DROP SYNONYM', 'CREATE PROCEDURE', 'DROP PROCEDURE', 'ALTER PROCEDURE',
        'ALTER SYNONYM', 'CREATE FUNCTION', 'CREATE PACKAGE', 'CREATE PACKAGE BODY', 'ALTER FUNCTION',
        'ALTER PACKAGE', 'ALTER SYSTEM', 'ALTER PACKAGE BODY', 'DROP FUNCTION', 'DROP PACKAGE', 'DROP PACKAGE BODY',
        'CREATE TRIGGER', 'ALTER TRIGGER', 'DROP TRIGGER',
      ],
    }),
    enabledByDefault: null,
  },
  {
    spec: supplied({
      name: 'ORA_RAS_POLICY_MGMT',
      componentActions: xs([
        'CREATE USER', 'UPDATE USER', 'DELETE USER', 'CREATE ROLE', 'UPDATE ROLE', 'DELETE ROLE', 'GRANT ROLE',
        'REVOKE ROLE', 'ADD PROXY', 'REMOVE PROXY', 'SET USER PASSWORD', 'SET USER VERIFIER', 'SET USER PROFILE',
        'CREATE ROLESET', 'UPDATE ROLESET', 'DELETE ROLESET', 'CREATE SECURITY CLASS', 'UPDATE SECURITY CLASS',
        'DELETE SECURITY CLASS', 'CREATE NAMESPACE TEMPLATE', 'UPDATE NAMESPACE TEMPLATE', 'DELETE NAMESPACE TEMPLATE',
        'CREATE ACL', 'UPDATE ACL', 'DELETE ACL', 'CREATE DATA SECURITY', 'UPDATE DATA SECURITY', 'DELETE DATA SECURITY',
        'ENABLE DATA SECURITY', 'DISABLE DATA SECURITY', 'ADD GLOBAL CALLBACK', 'DELETE GLOBAL CALLBACK',
        'ENABLE GLOBAL CALLBACK', 'GRANT SYSTEM PRIVILEGE', 'REVOKE SYSTEM PRIVILEGE',
      ]),
    }),
    enabledByDefault: null,
  },
  {
    spec: supplied({
      name: 'ORA_RAS_SESSION_MGMT',
      componentActions: xs([
        'CREATE SESSION', 'DESTROY SESSION', 'ENABLE ROLE', 'DISABLE ROLE', 'SET COOKIE', 'SET INACTIVE TIMEOUT',
        'SWITCH USER', 'ASSIGN USER', 'CREATE SESSION NAMESPACE', 'DELETE SESSION NAMESPACE',
        'CREATE NAMESPACE ATTRIBUTE', 'GET NAMESPACE ATTRIBUTE', 'SET NAMESPACE ATTRIBUTE', 'DELETE NAMESPACE ATTRIBUTE',
      ]),
    }),
    enabledByDefault: null,
  },
  {
    spec: supplied({
      name: 'ORA_DV_AUDPOL2',
      componentActions: [...vault('REALM VIOLATION', 'REALM', VAULT_REALMS), ...vault('RULE SET FAILURE', 'RULE_SET', VAULT_RULE_SETS)],
    }),
    enabledByDefault: null,
  },
  { spec: supplied({ name: 'ORA_DV_AUDPOL', objectActions: VAULT_OBJECT_ACTIONS }), enabledByDefault: null },
];
