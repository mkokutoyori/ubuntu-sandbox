/**
 * DBA_USERS — database accounts. Account status / expiry are derived
 * live from the SecurityEngine PasswordManager + ProfileManager.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate, parseOracleType } from '../../engine/catalog/DataType';
import { hostTimestampTzText } from '../time/OracleHostClock';
import { registerView } from './registry';
import { ORACLE_MAINTAINED_USERS } from '../security/OracleMaintainedAccounts';

registerView({
  name: 'DBA_USERS',
  comment: 'Database users',
  query({ catalog, instance }) {
    const users = catalog.getAllUsers();
    const engine = catalog.getSecurityEngine();
    const lastLogin = (username: string): string | null => {
      const at = engine?.loginTracker.getLastSuccessfulLogin(username) ?? null;
      return at === null ? null : hostTimestampTzText(instance.hostClock(), at.getTime());
    };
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
        { name: 'LAST_LOGIN', dataType: parseOracleType('TIMESTAMP WITH TIME ZONE', 9) },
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
          const lockTimeDays = engine.profiles.resolveLockTimeDays(u.profile);
          const timedLock = isLocked && lockTimeDays !== Infinity && engine.loginTracker.isLockedByFailedLogins(u.username);
          const lockWord = timedLock ? 'LOCKED(TIMED)' : 'LOCKED';
          const pwStatus = engine.passwords.getPasswordStatus(
            u.username,
            lifetimeDays,
            engine.profiles.resolvePasswordGraceDays(u.profile)
          );
          const isExpired = pwStatus === 'EXPIRED' || pwStatus === 'EXPIRED(GRACE)' || u.accountStatus === 'EXPIRED & LOCKED';
          if (isLocked && isExpired) accountStatus = `${pwStatus === 'EXPIRED(GRACE)' ? 'EXPIRED(GRACE)' : 'EXPIRED'} & ${lockWord}`;
          else if (isLocked) accountStatus = lockWord;
          else if (isExpired) accountStatus = pwStatus === 'EXPIRED(GRACE)' ? 'EXPIRED(GRACE)' : 'EXPIRED';
          else accountStatus = 'OPEN';
        }
        const oracleMaintained = ORACLE_MAINTAINED_USERS.has(u.username) ? 'Y' : 'N';
        const hasPassword = u.authenticationType === 'PASSWORD';
        const changeDate = hasPassword ? (engine?.passwords.getChangeDate(u.username) ?? u.created) : null;
        if (engine && hasPassword && expiryDate === null && u.accountStatus !== 'EXPIRED & LOCKED') {
          const lifetimeDays = engine.profiles.resolvePasswordLifetimeDays(u.profile);
          if (lifetimeDays !== Infinity && changeDate !== null) expiryDate = new Date(changeDate.getTime() + lifetimeDays * 24 * 60 * 60 * 1000);
        }
        if (hasPassword && u.accountStatus === 'EXPIRED & LOCKED') expiryDate = changeDate;
        const initialGroup = u.username === 'SYS' || u.username === 'SYSTEM' ? 'SYS_GROUP' : 'DEFAULT_CONSUMER_GROUP';
        return [
          u.username, u.userId, null, accountStatus,
          u.lockDate ? u.lockDate.toISOString() : null,
          expiryDate ? expiryDate.toISOString() : null,
          u.defaultTablespace, u.temporaryTablespace, u.temporaryTablespace,
          u.created.toISOString(), u.profile, initialGroup,
          u.externalName ?? null,
          u.authenticationType === 'PASSWORD' && !(oracleMaintained === 'Y' && u.accountStatus === 'EXPIRED & LOCKED') ? '11G 12C' : null,
          'N', u.authenticationType, catalog.isProxyOnlyConnect(u.username) ? 'Y' : 'N',
          oracleMaintained === 'Y' || u.username.startsWith('C##') ? 'YES' : 'NO',
          lastLogin(u.username),
          oracleMaintained,
          oracleMaintained === 'Y' ? 'YES' : 'NO', 'USING_NLS_COMP', 'NO', 'NO', 'NO',
          changeDate === null ? null : changeDate.toISOString(),
          'NO', 'NO', 'NO', 'NO', 'NO', 'NO', 'NO', null, null,
        ];
      })
    );
  },
});
