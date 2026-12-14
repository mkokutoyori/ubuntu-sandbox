/**
 * Security statements (users, roles, profiles, privileges, quotas, proxies, protected accounts, unified audit policies, FGA and their
 * dictionary views) replayed
 * against outputs captured on a real Oracle Database Free 23.26.4 container (pluggable database FREEPDB1) with the same
 * statements. The fixture holds the 38 statements and the real answers; the simulator must give the same error number, the
 * same feedback line, the same columns in the same order and the same rows.
 * Measured before the change: 16 of the 38 statements differed — DBA_USERS had 21 of 35 columns, DBA_ROLES 7 of 10,
 * DBA_SYS_PRIVS 3 of 5, DBA_TAB_PRIVS 7 of 10 with GRANTOR after PRIVILEGE, DBA_COL_PRIVS 7 of 9, DBA_PROFILES 4 of 7,
 * DBA_ROLE_PRIVS carried an OS_GRANTED column Oracle does not have; unquoted select aliases kept their case (`AS foo` came back
 * `foo`, Oracle answers FOO); GRANT ... WITH GRANT OPTION to a role (ORA-01926), REVOKE of a privilege nobody granted
 * (ORA-01927) and DROP USER of a user owning objects without CASCADE (ORA-01922) were accepted, and the user was dropped
 * with its table left behind; GRANT EXECUTE ON SYS.DBMS_OUTPUT answered ORA-00942; USER_USERS listed every user; the CONNECT
 * role lacked SET CONTAINER; the grantor of a privilege granted by a DBA on another schema's object was the DBA, Oracle records
 * the owner; DBA_USERS carried LCOUNT, a column Oracle keeps in SYS.USER$ (which now exists, with the real 35 columns).
 * Three statements still differ and are NOT bugs of this change, each for a stated reason: #21 (COMMON and INHERITED are
 * YES for Oracle-supplied roles in a pluggable database, NO in a non-CDB, which is what the simulator models; #20 closed: COMMON of users is YES for Oracle-maintained and C## users),
 * #27 (INACTIVE_ACCOUNT_TIME defaults to 365 in 23ai and UNLIMITED in 19c, the version the simulator announces) and #30
 * (SESSION_ROLES of SYS after ALTER SESSION SET CONTAINER). 13 of the 38 cases fall before the change; the 25 that pass either
 * way are 21 identical statements (witnesses that the lab itself is sound) and the 4 known-difference cases.
 *
 * VPD, data redaction and network ACLs (46 statements, then 44 for DBMS_NETWORK_ACL_ADMIN alone): 29 of the first 46 fell before the change
 * (DBMS_REDACT and DBMS_NETWORK_ACL_ADMIN did not exist, DBA_HOST_ACES and DBA_NETWORK_ACL_PRIVILEGES had invented columns, REDACTION_COLUMNS
 * showed FULL where Oracle shows FULL REDACTION, V$VPD_POLICY was absent). The second battery was first replayed against the finished package
 * and still failed 17 of 43: privilege names were case-insensitive (Oracle refuses CONNECT with ORA-24245), a SELECT of
 * DBMS_NETWORK_ACL_ADMIN.CHECK_PRIVILEGE answered ORA-00904 (builtin package functions were not callable from SQL), an unknown principal in
 * APPEND_HOST_ACE must raise ORA-46215 naming the ACL it was about to generate. The witnesses are the user creation and lab SELECT statements;
 * the one known difference is a harness artefact (a NULL result line is dropped on the reference side).
 *
 * Application roles and roles granted to code (24 statements): 18 fell before the change (IDENTIFIED USING, ALTER ROLE, GRANT/REVOKE role TO/FROM
 * PACKAGE|FUNCTION|PROCEDURE did not parse, DBA_APPLICATION_ROLES and DBA_CODE_ROLE_PRIVS were absent, SET ROLE of an application role must answer
 * ORA-28201); the 6 that pass either way are the user, role and package creation statements and the final drops (witnesses).
 *
 * Security feature dictionary views (30 statements): 21 fell before the change (DBA_CONNECT_ROLE_GRANTEES, DBA_SQL_PROFILES, DBA_LOCKDOWN_PROFILES, DBA_XS_*,
 * DBA_TSDP_*, DBA_SENSITIVE_DATA, DBA_WALLET_*, DBA_MFA_USERS, DBA_AQ_AGENT_PRIVS and DBA_ACL_NAME_MAP answered ORA-00942); the 9 that pass either way
 * are the user and role creation and drop statements and the CONNECT-grantee query of a user granted directly (witnesses).
 *
 * Schema privileges, GRANT/REVOKE ... ON SCHEMA and DBA_/USER_SCHEMA_PRIVS (24 statements): 15 fell before the change (the syntax did not parse, the views were
 * absent); the 9 that pass either way are the user and table creation and the drops (witnesses).
 *
 * Resource Manager grants and the empty security views (12 statements): all 12 fell before the change (DBA_RSRC_CONSUMER_GROUP_PRIVS, DBA_RSRC_MANAGER_SYSTEM_PRIVS and 25 other
 * dictionary views of features this database has no object for answered ORA-00942); there is no witness in this battery, the lab's soundness is carried by the other batteries of the file.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { Logger } from '@/network/core/Logger';
import accessManagement from './fixtures/oracle-free-access-management.json';
import unifiedAuditAndFga from './fixtures/oracle-free-unified-audit-and-fga.json';
import usersRolesProfilesProxies from './fixtures/oracle-free-users-roles-profiles-proxies.json';
import protectedAccountsAndQuotas from './fixtures/oracle-free-protected-accounts-and-quotas.json';
import privilegeNames from './fixtures/oracle-free-privilege-names.json';
import unifiedAuditTrailRows from './fixtures/oracle-free-unified-audit-trail-rows.json';
import vpdRedactionNetworkAcl from './fixtures/oracle-free-vpd-redaction-network-acl.json';
import networkAclAdmin from './fixtures/oracle-free-network-acl-admin.json';
import applicationRoles from './fixtures/oracle-free-application-roles-and-code-grants.json';
import securityFeatureViews from './fixtures/oracle-free-security-feature-views.json';
import schemaPrivileges from './fixtures/oracle-free-schema-privileges.json';
import resourceManagerViews from './fixtures/oracle-free-resource-manager-and-empty-security-views.json';
import javaPolicyJobRolesSysPrivsAll from './fixtures/oracle-free-java-policy-job-roles-sys-privs-all.json';
import { differences, runCorpusOnSimulator, type Fixture } from './_oracleDifferential';

interface Replay { name: string; fixture: Fixture; known: Readonly<Record<number, string>> }

const TRADITIONAL_AUDIT_DESUPPORTED = 'the reference runs unified auditing only: traditional AUDIT answers ORA-46401, the simulator models 19c mixed mode';

const REPLAYS: readonly Replay[] = [
  {
    name: 'access management', fixture: accessManagement as unknown as Fixture,
    known: {
      21: 'COMMON and INHERITED are YES in a pluggable database',
      27: 'INACTIVE_ACCOUNT_TIME default is 365 in 23ai, UNLIMITED in 19c',
      26: 'PASSWORD_ROLLOVER_TIME is listed by 23ai and absent from 19.9',
      30: 'SESSION_ROLES of SYS after ALTER SESSION SET CONTAINER',
    },
  },
  {
    name: 'unified audit policies and FGA', fixture: unifiedAuditAndFga as unknown as Fixture,
    known: {
      5: TRADITIONAL_AUDIT_DESUPPORTED, 6: TRADITIONAL_AUDIT_DESUPPORTED, 7: TRADITIONAL_AUDIT_DESUPPORTED,
      8: TRADITIONAL_AUDIT_DESUPPORTED, 10: TRADITIONAL_AUDIT_DESUPPORTED, 11: TRADITIONAL_AUDIT_DESUPPORTED,
      12: TRADITIONAL_AUDIT_DESUPPORTED, 13: TRADITIONAL_AUDIT_DESUPPORTED, 14: TRADITIONAL_AUDIT_DESUPPORTED,
      15: TRADITIONAL_AUDIT_DESUPPORTED,
      23: 'the catalogue of predefined policies grows with the release (ORA_ALL_TOPLEVEL_ACTIONS, ORA_LOGIN_LOGOUT, ORA_LOGON_LOGOFF, DV and OLS ones are 21c and later or option-dependent)',
      24: 'predefined enabled policies differ between 19c (ORA_LOGON_FAILURES, ORA_SECURECONFIG) and 23ai',
      26: 'DROP AUDIT POLICY feedback wording differs between 19c and 23ai',
      37: 'the UNIFIED AUDIT TRAIL FILES rows of DBA_AUDIT_MGMT_CONFIG_PARAMS are 23ai',
      38: 'V$OPTION Unified Auditing is FALSE in 19c mixed mode, TRUE in 23ai',
      39: 'audit_trail, audit_file_dest and sec_* values are the 19c defaults, not the container ones',
    },
  },
  {
    name: 'users, roles, profiles and proxies', fixture: usersRolesProfilesProxies as unknown as Fixture,
    known: {
      44: 'IDENTIFIED GLOBALLY needs Enterprise User Security (ORA-00439), which the simulator models as available',
      46: 'follows from 44',
      53: 'follows from 44',
    },
  },
  {
    name: 'system privilege names', fixture: privilegeNames as unknown as Fixture,
    known: { 10: 'a quoted privilege name is an identifier in Oracle (ORA-01919); the parser drops the quotes' },
  },
  {
    name: 'unified audit trail rows', fixture: unifiedAuditTrailRows as unknown as Fixture,
    known: {
      12: 'DBMS_AUDIT_MGMT.FLUSH_UNIFIED_AUDIT_TRAIL does not exist in 23ai (PLS-00302)',
      13: 'the reference queues unified audit writes, so the last records are not visible yet; the simulator writes immediately',
      14: 'follows from 13',
      15: 'follows from 13',
      16: 'follows from 13',
      17: 'no logon record of the session in the reference window',
      19: 'DROP AUDIT POLICY feedback wording differs between 19c and 23ai',
      22: 'AUDSYS objects of the dictionary are not modelled',
      24: 'DBA_TAB_COLUMNS does not describe the registry views',
    },
  },
  {
    name: 'VPD, data redaction and network ACLs', fixture: vpdRedactionNetworkAcl as unknown as Fixture,
    known: {},
  },
  {
    name: 'DBMS_NETWORK_ACL_ADMIN', fixture: networkAclAdmin as unknown as Fixture,
    known: {
      15: 'the reference is 23ai: PRIVATE_TARGET is a column of its DBA_HOST_ACES, the 19c view has none',
      19: 'the harness drops the blank line of a NULL result on the reference, the simulator keeps the row',
    },
  },
  {
    name: 'application roles and roles granted to code', fixture: applicationRoles as unknown as Fixture,
    known: {},
  },
  {
    name: 'security feature dictionary views', fixture: securityFeatureViews as unknown as Fixture,
    known: { 12: 'the reference is 23ai: its DBA_XS_USERS carries columns the 19c view does not have' },
  },
  {
    name: 'schema privileges', fixture: schemaPrivileges as unknown as Fixture,
    known: {},
  },
  {
    name: 'resource manager grants and empty security views', fixture: resourceManagerViews as unknown as Fixture,
    known: {},
  },
  {
    name: 'DBA_JAVA_POLICY, DBA_SCHEDULER_JOB_ROLES and DBA_SYS_PRIVS_ALL', fixture: javaPolicyJobRolesSysPrivsAll as unknown as Fixture,
    known: {},
  },
  {
    name: 'protected accounts and quotas', fixture: protectedAccountsAndQuotas as unknown as Fixture,
    known: { 15: 'a c## common name is valid in a non-CDB, ORA-65094 only in a pluggable database' },
  },
];

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

for (const replay of REPLAYS) {
  describe(`${replay.name} against a real Oracle`, () => {
    const simulated = (() => {
      resetCounters();
      resetDeviceCounters();
      resetAllOracleInstances();
      return runCorpusOnSimulator(replay.fixture.corpus, `diff${replay.name.replace(/\W+/g, '')}`);
    })();

    for (const statement of replay.fixture.corpus) {
      const known = replay.known[statement.id];
      const title = `#${statement.id} ${statement.sql.slice(0, 80)}`;
      if (known) {
        it(`${title} (known difference: ${known})`, () => {
          expect(differences(statement, replay.fixture.real[statement.id], simulated[statement.id]).length).toBeGreaterThan(0);
        });
      } else {
        it(title, () => {
          expect(differences(statement, replay.fixture.real[statement.id], simulated[statement.id])).toEqual([]);
        });
      }
    }
  });
}
