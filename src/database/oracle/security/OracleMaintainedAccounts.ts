import { MAINTAINED_ACCOUNTS_19C } from './maintainedAccounts19c';
import { ORACLE_MAINTAINED_ROLE_NAMES } from './oracleFreeBuiltinGrants';

export const ORACLE_MAINTAINED_USERS: ReadonlySet<string> = new Set([
  'SYS', 'SYSTEM', 'PUBLIC', 'XDB', 'OUTLN', 'DBSNMP', 'APPQOSSYS',
  'GSMADMIN_INTERNAL', 'WMSYS', 'XS$NULL', 'ORACLE_OCM', 'CTXSYS',
  'ANONYMOUS', 'AUDSYS', 'DVSYS', 'DVF', 'LBACSYS', 'OJVMSYS',
  'OLAPSYS', 'ORDDATA', 'ORDPLUGINS', 'ORDSYS', 'SI_INFORMTN_SCHEMA',
  'SYSBACKUP', 'SYSDG', 'SYSKM', 'SYSRAC', 'MDSYS', 'EXFSYS',
  ...MAINTAINED_ACCOUNTS_19C.map(account => account.username),
]);

export const ORACLE_MAINTAINED_ROLES: ReadonlySet<string> = new Set([...ORACLE_MAINTAINED_ROLE_NAMES, 'DELETE_CATALOG_ROLE', 'PUBLIC']);
