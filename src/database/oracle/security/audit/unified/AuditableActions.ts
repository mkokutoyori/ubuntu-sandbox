import { AUDIT_ACTIONS } from '../classic/AuditActionCatalog';

export type UnifiedActionComponent = 'Standard' | 'Datapump' | 'Direct path API' | 'Label Security' | 'XS' | 'Database Vault' | 'Protocol';

export const COMPONENT_KEYWORDS: Readonly<Record<string, UnifiedActionComponent>> = {
  DATAPUMP: 'Datapump',
  DIRECT_LOAD: 'Direct path API',
  OLS: 'Label Security',
  XS: 'XS',
  DV: 'Database Vault',
  PROTOCOL: 'Protocol',
};

export const COMPONENT_ACTIONS: Readonly<Record<UnifiedActionComponent, readonly string[]>> = {
  Standard: [],
  Datapump: ['EXPORT', 'IMPORT'],
  'Direct path API': ['LOAD'],
  'Label Security': [
    'CREATE POLICY', 'ALTER POLICY', 'DROP POLICY', 'APPLY POLICY', 'REMOVE POLICY', 'SET AUTHORIZATION',
    'PRIVILEGED ACTION', 'ENABLE POLICY', 'DISABLE POLICY', 'SUBSCRIBE OID', 'UNSUBSCRIBE OID', 'CREATE LABEL',
    'ALTER LABEL', 'DROP LABEL', 'CREATE LEVEL', 'ALTER LEVEL', 'DROP LEVEL', 'CREATE GROUP', 'ALTER GROUP',
    'DROP GROUP', 'CREATE COMPARTMENT', 'ALTER COMPARTMENT', 'DROP COMPARTMENT',
  ],
  XS: [
    'CREATE USER', 'UPDATE USER', 'DELETE USER', 'CREATE ROLE', 'UPDATE ROLE', 'DELETE ROLE', 'GRANT ROLE',
    'REVOKE ROLE', 'ADD PROXY', 'REMOVE PROXY', 'SET USER PASSWORD', 'SET USER VERIFIER', 'SET USER PROFILE',
    'CREATE ROLESET', 'UPDATE ROLESET', 'DELETE ROLESET', 'CREATE SECURITY CLASS', 'UPDATE SECURITY CLASS',
    'DELETE SECURITY CLASS', 'CREATE NAMESPACE TEMPLATE', 'UPDATE NAMESPACE TEMPLATE', 'DELETE NAMESPACE TEMPLATE',
    'CREATE ACL', 'UPDATE ACL', 'DELETE ACL', 'CREATE DATA SECURITY', 'UPDATE DATA SECURITY', 'DELETE DATA SECURITY',
    'ENABLE DATA SECURITY', 'DISABLE DATA SECURITY', 'ADD GLOBAL CALLBACK', 'DELETE GLOBAL CALLBACK',
    'ENABLE GLOBAL CALLBACK', 'CREATE SESSION', 'DESTROY SESSION', 'ENABLE ROLE', 'DISABLE ROLE', 'SET COOKIE',
    'SET INACTIVE TIMEOUT', 'SWITCH USER', 'ASSIGN USER', 'CREATE SESSION NAMESPACE', 'DELETE SESSION NAMESPACE',
    'CREATE NAMESPACE ATTRIBUTE', 'GET NAMESPACE ATTRIBUTE', 'SET NAMESPACE ATTRIBUTE', 'DELETE NAMESPACE ATTRIBUTE',
  ],
  'Database Vault': [
    'REALM VIOLATION', 'REALM AUDIT', 'RULE SET FAILED', 'RULE SET SUCCEEDED', 'RULE SET AUDIT', 'FACTOR ERROR',
    'FACTOR NULL', 'FACTOR VALIDATION ERROR', 'FACTOR VALIDATION FALSE', 'FACTOR TRUST LEVEL NULL',
    'FACTOR TRUST LEVEL NEGATIVE', 'FACTOR EVALUATION ERROR', 'FACTOR EVALUATION NULL', 'FACTOR AUDIT',
    'CREATE REALM', 'UPDATE REALM', 'DELETE REALM', 'CREATE RULE SET', 'UPDATE RULE SET', 'DELETE RULE SET',
  ],
  Protocol: ['HTTP', 'FTP', 'AUTHENTICATION'],
};

const STANDARD_ACTION_NAMES: ReadonlySet<string> = new Set([
  ...AUDIT_ACTIONS.map(([, name]) => name),
  'ADMINISTER KEY MANAGEMENT', 'ALTER AUDIT POLICY', 'ALTER ASSEMBLY', 'CHANGE PASSWORD', 'CREATE AUDIT POLICY',
  'DROP AUDIT POLICY', 'AUDIT', 'NOAUDIT', 'GRANT', 'REVOKE', 'CREATE PLUGGABLE DATABASE',
  'ALTER PLUGGABLE DATABASE', 'DROP PLUGGABLE DATABASE', 'CREATE EDITION', 'DROP EDITION', 'READ DIRECTORY',
  'WRITE DIRECTORY', 'EXECUTE DIRECTORY', 'LOGON', 'LOGOFF', 'ALL', 'CALL', 'COMMENT', 'LOCK TABLE', 'MERGE',
  'PURGE DBA RECYCLEBIN', 'PURGE RECYCLEBIN', 'PURGE TABLE', 'PURGE INDEX', 'PURGE TABLESPACE',
  'CREATE FLASHBACK ARCHIVE', 'ALTER FLASHBACK ARCHIVE', 'DROP FLASHBACK ARCHIVE', 'CREATE PFILE', 'CREATE SPFILE',
  'CREATE DISKGROUP', 'ALTER DISKGROUP', 'DROP DISKGROUP', 'RENAME', 'ALTER DATABASE LINK', 'CREATE SESSION',
]);

export function isStandardAction(name: string): boolean {
  return STANDARD_ACTION_NAMES.has(name.toUpperCase());
}

export function isComponentAction(component: UnifiedActionComponent, action: string): boolean {
  return COMPONENT_ACTIONS[component].includes(action.toUpperCase());
}

export function auditableSystemActions(): { component: UnifiedActionComponent; typeCode: number; name: string }[] {
  const typeCodes: Readonly<Record<UnifiedActionComponent, number>> = {
    Standard: 0, 'Label Security': 1, XS: 2, 'Database Vault': 3, Datapump: 4, 'Direct path API': 5, Protocol: 6,
  };
  const out: { component: UnifiedActionComponent; typeCode: number; name: string }[] = [];
  for (const name of [...STANDARD_ACTION_NAMES].sort()) out.push({ component: 'Standard', typeCode: 0, name });
  for (const component of Object.keys(COMPONENT_ACTIONS) as UnifiedActionComponent[]) {
    for (const name of COMPONENT_ACTIONS[component]) out.push({ component, typeCode: typeCodes[component], name });
  }
  return out;
}
