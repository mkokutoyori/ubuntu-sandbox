/**
 * DBA_USERS — database accounts. Account status / expiry are derived
 * live from the SecurityEngine PasswordManager + ProfileManager.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { registerView } from './registry';

registerView({
  name: 'DBA_USERS',
  comment: 'Database users',
  query({ catalog, instance }) {
    const users = catalog.getAllUsers();
    const engine = catalog.getSecurityEngine();
    // Build a username → most-recent successful connection map so the
    // native DBA_USERS.LAST_LOGIN column is populated coherently with
    // DBA_CONNECTION_TRACES / UNIFIED_AUDIT_TRAIL.
    const lastLogin = new Map<string, string>();
    for (const t of instance.getAuditJournal().getConnectionTraces()) {
      if (t.outcome !== 'SUCCESS') continue;
      const existing = lastLogin.get(t.username);
      if (!existing || existing < t.timestamp.toISOString()) {
        lastLogin.set(t.username, t.timestamp.toISOString());
      }
    }
    // SYS-supplied / Oracle-maintained schemas — kept in sync with what
    // a fresh 19c install actually carries. Any other user is reported
    // as not Oracle-maintained.
    const ORACLE_MAINTAINED = new Set([
      'SYS', 'SYSTEM', 'PUBLIC', 'XDB', 'OUTLN', 'DBSNMP', 'APPQOSSYS',
      'GSMADMIN_INTERNAL', 'WMSYS', 'XS$NULL', 'ORACLE_OCM', 'CTXSYS',
      'ANONYMOUS', 'AUDSYS', 'DVSYS', 'DVF', 'LBACSYS', 'OJVMSYS',
      'OLAPSYS', 'ORDDATA', 'ORDPLUGINS', 'ORDSYS', 'SI_INFORMTN_SCHEMA',
      'SYSBACKUP', 'SYSDG', 'SYSKM', 'SYSRAC', 'MDSYS', 'EXFSYS',
    ]);
    return queryResult(
      [
        { name: 'USERNAME', dataType: oracleVarchar2(128) },
        { name: 'USER_ID', dataType: oracleNumber(10) },
        { name: 'PASSWORD', dataType: oracleVarchar2(40) },
        { name: 'ACCOUNT_STATUS', dataType: oracleVarchar2(32) },
        { name: 'LOCK_DATE', dataType: oracleDate() },
        { name: 'EXPIRY_DATE', dataType: oracleDate() },
        { name: 'DEFAULT_TABLESPACE', dataType: oracleVarchar2(30) },
        { name: 'TEMPORARY_TABLESPACE', dataType: oracleVarchar2(30) },
        { name: 'LOCAL_TEMP_TABLESPACE', dataType: oracleVarchar2(30) },
        { name: 'CREATED', dataType: oracleDate() },
        { name: 'PROFILE', dataType: oracleVarchar2(128) },
        { name: 'INITIAL_RSRC_CONSUMER_GROUP', dataType: oracleVarchar2(128) },
        { name: 'EXTERNAL_NAME', dataType: oracleVarchar2(4000) },
        { name: 'PASSWORD_VERSIONS', dataType: oracleVarchar2(17) },
        { name: 'EDITIONS_ENABLED', dataType: oracleVarchar2(1) },
        { name: 'AUTHENTICATION_TYPE', dataType: oracleVarchar2(8) },
        { name: 'PROXY_ONLY_CONNECT', dataType: oracleVarchar2(1) },
        { name: 'COMMON', dataType: oracleVarchar2(3) },
        { name: 'LAST_LOGIN', dataType: oracleDate() },
        { name: 'ORACLE_MAINTAINED', dataType: oracleVarchar2(1) },
        { name: 'INHERITED', dataType: oracleVarchar2(3) },
        { name: 'DEFAULT_COLLATION', dataType: oracleVarchar2(100) },
        { name: 'IMPLICIT', dataType: oracleVarchar2(3) },
        { name: 'ALL_SHARD', dataType: oracleVarchar2(3) },
        { name: 'EXTERNAL_SHARD', dataType: oracleVarchar2(3) },
        { name: 'PASSWORD_CHANGE_DATE', dataType: oracleDate() },
        { name: 'MANDATORY_PROFILE_VIOLATION', dataType: oracleVarchar2(3) },
        { name: 'PROTECTED', dataType: oracleVarchar2(3) },
        { name: 'READ_ONLY', dataType: oracleVarchar2(3) },
        { name: 'DICTIONARY_PROTECTED', dataType: oracleVarchar2(3) },
        { name: 'CLOUD_MAINTAINED', dataType: oracleVarchar2(3) },
        { name: 'APPLICATION', dataType: oracleVarchar2(3) },
        { name: 'MFA', dataType: oracleVarchar2(3) },
        { name: 'LOGON_CREDENTIAL_OWNER', dataType: oracleVarchar2(128) },
        { name: 'LOGON_CREDENTIAL_NAME', dataType: oracleVarchar2(128) },
      ],
      users.map(u => {
        let expiryDate: Date | null = u.expiryDate;
        let accountStatus: string = u.accountStatus;
        if (engine) {
          const lifetimeDays = engine.profiles.resolvePasswordLifetimeDays(u.profile);
          expiryDate = engine.passwords.computeExpiryDate(u.username, lifetimeDays);
          const isLocked = u.accountStatus === 'LOCKED' || u.accountStatus === 'EXPIRED & LOCKED';
          const pwStatus = engine.passwords.getPasswordStatus(
            u.username,
            lifetimeDays,
            engine.profiles.resolvePasswordGraceDays(u.profile)
          );
          const isExpired = pwStatus === 'EXPIRED' || pwStatus === 'EXPIRED(GRACE)';
          if (isLocked && isExpired) accountStatus = 'EXPIRED & LOCKED';
          else if (isLocked) accountStatus = 'LOCKED';
          else if (isExpired) accountStatus = pwStatus === 'EXPIRED(GRACE)' ? 'EXPIRED(GRACE)' : 'EXPIRED';
          else accountStatus = 'OPEN';
        }
        const oracleMaintained = ORACLE_MAINTAINED.has(u.username) ? 'Y' : 'N';
        const initialGroup = u.username === 'SYS' || u.username === 'SYSTEM' ? 'SYS_GROUP' : 'DEFAULT_CONSUMER_GROUP';
        return [
          u.username, u.userId, null, accountStatus,
          u.lockDate ? u.lockDate.toISOString() : null,
          expiryDate ? expiryDate.toISOString() : null,
          u.defaultTablespace, u.temporaryTablespace, u.temporaryTablespace,
          u.created.toISOString(), u.profile, initialGroup,
          u.externalName ?? null,
          u.authenticationType === 'PASSWORD' ? '11G 12C' : null,
          'N', u.authenticationType, 'N',
          'NO',
          lastLogin.get(u.username) ?? null,
          oracleMaintained,
          'NO', 'USING_NLS_COMP', 'NO', 'NO', 'NO',
          oracleMaintained === 'Y' ? null : u.created.toISOString(),
          'NO', 'NO', 'NO', 'NO', 'NO', 'NO', 'NO', null, null,
        ];
      })
    );
  },
});
