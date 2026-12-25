export interface MaintainedAccount { readonly username: string; readonly accountStatus: 'OPEN' | 'LOCKED' | 'EXPIRED & LOCKED' | 'EXPIRED'; readonly defaultTablespace: string; readonly profile: string; readonly authenticationType: 'NONE' | 'PASSWORD' | 'EXTERNAL' | 'GLOBAL'; }

export const MAINTAINED_ACCOUNTS_19C: readonly MaintainedAccount[] = [
  { username: 'AUDSYS', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'OUTLN', accountStatus: 'LOCKED', defaultTablespace: 'SYSTEM', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'GSMADMIN_INTERNAL', accountStatus: 'LOCKED', defaultTablespace: 'SYSAUX', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'GSMUSER', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'GSM_PROF', authenticationType: 'NONE' },
  { username: 'GSMROOTUSER', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'DIP', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'REMOTE_SCHEDULER_AGENT', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'DBSFWUSER', accountStatus: 'LOCKED', defaultTablespace: 'SYSAUX', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'ORACLE_OCM', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'SYS$UMF', accountStatus: 'LOCKED', defaultTablespace: 'SYSTEM', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'APPQOSSYS', accountStatus: 'LOCKED', defaultTablespace: 'SYSAUX', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'GSMCATUSER', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'GGSYS', accountStatus: 'LOCKED', defaultTablespace: 'SYSAUX', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'XDB', accountStatus: 'LOCKED', defaultTablespace: 'SYSAUX', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'ANONYMOUS', accountStatus: 'EXPIRED & LOCKED', defaultTablespace: 'SYSAUX', profile: 'DEFAULT', authenticationType: 'PASSWORD' },
  { username: 'WMSYS', accountStatus: 'LOCKED', defaultTablespace: 'SYSAUX', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'OJVMSYS', accountStatus: 'LOCKED', defaultTablespace: 'SYSTEM', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'CTXSYS', accountStatus: 'EXPIRED & LOCKED', defaultTablespace: 'SYSAUX', profile: 'DEFAULT', authenticationType: 'PASSWORD' },
  { username: 'ORDSYS', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'ORDDATA', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'ORDPLUGINS', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'SI_INFORMTN_SCHEMA', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'MDSYS', accountStatus: 'LOCKED', defaultTablespace: 'SYSAUX', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'OLAPSYS', accountStatus: 'LOCKED', defaultTablespace: 'SYSAUX', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'MDDATA', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'LBACSYS', accountStatus: 'LOCKED', defaultTablespace: 'SYSTEM', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'DVF', accountStatus: 'LOCKED', defaultTablespace: 'SYSAUX', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'DVSYS', accountStatus: 'LOCKED', defaultTablespace: 'SYSAUX', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'SYSBACKUP', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'SYSDG', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'SYSKM', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'SYSRAC', accountStatus: 'LOCKED', defaultTablespace: 'USERS', profile: 'DEFAULT', authenticationType: 'NONE' },
  { username: 'XS$NULL', accountStatus: 'EXPIRED & LOCKED', defaultTablespace: 'SYSTEM', profile: 'DEFAULT', authenticationType: 'PASSWORD' },
];

export const MAINTAINED_ACCOUNTS_CREATED_19C = new Date('2019-04-17T13:00:00.000Z');

export const MAINTAINED_USER_IDS_19C: Readonly<Record<string, number>> = {
  SYS: 0, AUDSYS: 8, SYSTEM: 9, OUTLN: 13, GSMADMIN_INTERNAL: 22, GSMUSER: 23, GSMROOTUSER: 24, DIP: 25, REMOTE_SCHEDULER_AGENT: 36,
  DBSFWUSER: 37, ORACLE_OCM: 41, SYS$UMF: 50, DBSNMP: 58, APPQOSSYS: 59, GSMCATUSER: 63, GGSYS: 64, XDB: 66, ANONYMOUS: 67, WMSYS: 76,
  OJVMSYS: 85, CTXSYS: 87, ORDSYS: 89, ORDDATA: 90, ORDPLUGINS: 91, SI_INFORMTN_SCHEMA: 92, MDSYS: 93, OLAPSYS: 96, MDDATA: 99,
  LBACSYS: 101, DVF: 103, DVSYS: 1279990, SYSBACKUP: 2147483617, SYSDG: 2147483618, SYSKM: 2147483619, SYSRAC: 2147483620, XS$NULL: 2147483638,
};

export const FIRST_CREATED_USER_ID_19C = 104;
export const RESERVED_USER_IDS_FROM = 2_000_000_000;

export const ADMINISTRATIVE_ACCOUNT_GRANTS_19C: Readonly<Record<string, { readonly privileges: readonly (readonly [string, boolean])[]; readonly roles: readonly string[] }>> = {
  SYSBACKUP: {
    privileges: [['ALTER DATABASE', false], ['ALTER SESSION', false], ['ALTER SYSTEM', false], ['ALTER TABLESPACE', false], ['AUDIT ANY', false], ['CREATE ANY CLUSTER', false], ['CREATE ANY DIRECTORY', false], ['CREATE ANY TABLE', false], ['DROP TABLESPACE', false], ['RESUMABLE', false], ['SELECT ANY DICTIONARY', false], ['SELECT ANY TRANSACTION', false], ['UNLIMITED TABLESPACE', false]],
    roles: ['SELECT_CATALOG_ROLE'],
  },
  SYSDG: { privileges: [['ALTER DATABASE', false], ['ALTER SESSION', false], ['ALTER SYSTEM', false], ['SELECT ANY DICTIONARY', false]], roles: [] },
  SYSKM: { privileges: [['ADMINISTER KEY MANAGEMENT', true]], roles: [] },
  SYSRAC: { privileges: [['ALTER DATABASE', false], ['ALTER SESSION', false], ['ALTER SYSTEM', false]], roles: ['AQ_ADMINISTRATOR_ROLE'] },
};
