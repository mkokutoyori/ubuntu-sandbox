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

type AccountGrant = readonly [name: string, adminOption: boolean];

export const MAINTAINED_ACCOUNT_GRANTS_19C: Readonly<Record<string, { readonly privileges: readonly AccountGrant[]; readonly roles: readonly AccountGrant[] }>> = {
  ANONYMOUS: {
    privileges: [['CREATE SESSION', false]],
    roles: [],
  },
  APPQOSSYS: {
    privileges: [['ADMINISTER RESOURCE MANAGER', false], ['ALTER SESSION', false], ['CREATE SESSION', false]],
    roles: [],
  },
  AUDSYS: {
    privileges: [['ALTER SESSION', false], ['ANALYZE ANY DICTIONARY', false], ['CREATE JOB', false], ['CREATE TABLE', false], ['SELECT ANY DICTIONARY', false], ['SET CONTAINER', false]],
    roles: [],
  },
  CTXSYS: {
    privileges: [['ALTER SESSION', false], ['CREATE JOB', false], ['CREATE PUBLIC SYNONYM', false], ['CREATE SESSION', false], ['CREATE SYNONYM', false], ['CREATE VIEW', false], ['DROP PUBLIC SYNONYM', false], ['INHERIT ANY PRIVILEGES', false], ['MANAGE SCHEDULER', false], ['SET CONTAINER', false], ['UNLIMITED TABLESPACE', false]],
    roles: [['CTXAPP', true], ['RESOURCE', false]],
  },
  DBSFWUSER: {
    privileges: [['CREATE SESSION', false]],
    roles: [],
  },
  DBSNMP: {
    privileges: [['CREATE PROCEDURE', false], ['CREATE TABLE', false], ['INHERIT ANY PRIVILEGES', false], ['SELECT ANY DICTIONARY', false], ['UNLIMITED TABLESPACE', false]],
    roles: [['CDB_DBA', false], ['DV_MONITOR', false], ['OEM_MONITOR', false]],
  },
  DIP: {
    privileges: [['CREATE SESSION', false]],
    roles: [],
  },
  DVF: {
    privileges: [['CREATE PROCEDURE', false]],
    roles: [],
  },
  DVSYS: {
    privileges: [['CREATE ANY CONTEXT', false], ['CREATE ROLE', false], ['DROP ANY CONTEXT', false], ['UNLIMITED TABLESPACE', false]],
    roles: [],
  },
  GGSYS: {
    privileges: [['ALTER ANY INDEX', false], ['ALTER ANY TABLE', false], ['CREATE ANY TABLE', false], ['CREATE DATABASE LINK', false], ['SELECT ANY DICTIONARY', false], ['SELECT ANY TABLE', false], ['UNLIMITED TABLESPACE', false]],
    roles: [],
  },
  GSMADMIN_INTERNAL: {
    privileges: [['ALTER ANY INDEX', false], ['ALTER ANY TABLE', false], ['ALTER DATABASE', false], ['ALTER SESSION', false], ['ALTER SYSTEM', false], ['ALTER TABLESPACE', false], ['CREATE ANY CREDENTIAL', false], ['CREATE ANY JOB', false], ['CREATE ANY TABLE', false], ['CREATE DATABASE LINK', false], ['CREATE EXTERNAL JOB', false], ['CREATE JOB', false], ['CREATE TABLESPACE', false], ['DROP TABLESPACE', false], ['GRANT ANY PRIVILEGE', false], ['GRANT ANY ROLE', false], ['INHERIT ANY PRIVILEGES', false], ['LOCK ANY TABLE', false], ['MANAGE SCHEDULER', false], ['SELECT ANY DICTIONARY', false], ['SELECT ANY TABLE', false], ['SET CONTAINER', false], ['UNLIMITED TABLESPACE', false]],
    roles: [['DATAPUMP_EXP_FULL_DATABASE', false], ['DATAPUMP_IMP_FULL_DATABASE', false]],
  },
  GSMCATUSER: {
    privileges: [['CREATE SESSION', false]],
    roles: [['AQ_ADMINISTRATOR_ROLE', false], ['GSMADMIN_ROLE', false], ['GSM_POOLADMIN_ROLE', false]],
  },
  GSMROOTUSER: {
    privileges: [],
    roles: [['GSMROOTUSER_ROLE', false]],
  },
  GSMUSER: {
    privileges: [],
    roles: [['GSMUSER_ROLE', false]],
  },
  LBACSYS: {
    privileges: [['ADMINISTER DATABASE TRIGGER', false], ['CREATE SESSION', false]],
    roles: [['LBAC_DBA', true]],
  },
  MDSYS: {
    privileges: [['ADMINISTER DATABASE TRIGGER', false], ['CREATE ANY SEQUENCE', false], ['CREATE INDEXTYPE', false], ['CREATE JOB', false], ['CREATE LIBRARY', false], ['CREATE OPERATOR', false], ['CREATE PROCEDURE', false], ['CREATE PUBLIC SYNONYM', false], ['CREATE SEQUENCE', false], ['CREATE TABLE', false], ['CREATE TRIGGER', false], ['CREATE TYPE', false], ['CREATE VIEW', false], ['DROP PUBLIC SYNONYM', false], ['EXEMPT ACCESS POLICY', false], ['INHERIT ANY PRIVILEGES', false], ['MANAGE SCHEDULER', false]],
    roles: [['AQ_ADMINISTRATOR_ROLE', false], ['CTXAPP', false]],
  },
  OJVMSYS: {
    privileges: [['UNLIMITED TABLESPACE', false]],
    roles: [],
  },
  ORACLE_OCM: {
    privileges: [['CREATE JOB', false], ['SET CONTAINER', false]],
    roles: [],
  },
  ORDDATA: {
    privileges: [['UNLIMITED TABLESPACE', false]],
    roles: [],
  },
  ORDSYS: {
    privileges: [['UNLIMITED TABLESPACE', false]],
    roles: [],
  },
  SYS$UMF: {
    privileges: [['CREATE SESSION', false]],
    roles: [['SYSUMF_ROLE', false]],
  },
  SYSBACKUP: {
    privileges: [['ALTER DATABASE', false], ['ALTER SESSION', false], ['ALTER SYSTEM', false], ['ALTER TABLESPACE', false], ['AUDIT ANY', false], ['CREATE ANY CLUSTER', false], ['CREATE ANY DIRECTORY', false], ['CREATE ANY TABLE', false], ['DROP TABLESPACE', false], ['RESUMABLE', false], ['SELECT ANY DICTIONARY', false], ['SELECT ANY TRANSACTION', false], ['UNLIMITED TABLESPACE', false]],
    roles: [['SELECT_CATALOG_ROLE', false]],
  },
  SYSDG: {
    privileges: [['ALTER DATABASE', false], ['ALTER SESSION', false], ['ALTER SYSTEM', false], ['SELECT ANY DICTIONARY', false]],
    roles: [],
  },
  SYSKM: {
    privileges: [['ADMINISTER KEY MANAGEMENT', true]],
    roles: [],
  },
  SYSRAC: {
    privileges: [['ALTER DATABASE', false], ['ALTER SESSION', false], ['ALTER SYSTEM', false]],
    roles: [['AQ_ADMINISTRATOR_ROLE', false]],
  },
  WMSYS: {
    privileges: [['ADMINISTER DATABASE TRIGGER', false], ['ALTER ANY INDEX', false], ['ALTER ANY SEQUENCE', false], ['ALTER ANY TABLE', false], ['ALTER ANY TRIGGER', false], ['ALTER SESSION', false], ['ALTER USER', false], ['CREATE ANY INDEX', false], ['CREATE ANY PROCEDURE', false], ['CREATE ANY SEQUENCE', false], ['CREATE ANY TABLE', false], ['CREATE ANY TRIGGER', false], ['CREATE ANY VIEW', false], ['CREATE USER', false], ['DELETE ANY TABLE', false], ['DROP ANY INDEX', false], ['DROP ANY PROCEDURE', false], ['DROP ANY SEQUENCE', false], ['DROP ANY TABLE', false], ['DROP ANY TRIGGER', false], ['DROP ANY VIEW', false], ['DROP USER', false], ['EXECUTE ANY PROCEDURE', false], ['EXECUTE ANY TYPE', false], ['INHERIT ANY PRIVILEGES', false], ['INSERT ANY TABLE', false], ['LOCK ANY TABLE', false], ['SELECT ANY DICTIONARY', false], ['SELECT ANY SEQUENCE', false], ['SELECT ANY TABLE', false], ['UNLIMITED TABLESPACE', false], ['UPDATE ANY TABLE', false]],
    roles: [['WM_ADMIN_ROLE', true]],
  },
  XDB: {
    privileges: [['ALTER SESSION', false], ['CREATE JOB', false], ['CREATE LIBRARY', false], ['CREATE PUBLIC SYNONYM', false], ['CREATE SESSION', false], ['CREATE VIEW', false], ['DROP PUBLIC SYNONYM', false], ['INHERIT ANY PRIVILEGES', false], ['UNLIMITED TABLESPACE', false]],
    roles: [['CTXAPP', false], ['DBFS_ROLE', false], ['RESOURCE', false], ['SODA_APP', true]],
  },
};
