import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate, parseOracleType } from '../../engine/catalog/DataType';
import { hostTimestampTzText } from '../time/OracleHostClock';
import { accountLifecycle } from './accountLifecycle';
import { registerView } from './registry';

const ADMIN_PRIVS = ['SYSDBA', 'SYSOPER', 'SYSASM', 'SYSBACKUP', 'SYSDG', 'SYSKM'] as const;

registerView({
  name: 'V$PWFILE_USERS',
  comment: 'Password-file admin accounts',
  query({ catalog, instance }) {
    const rows = catalog.getPasswordFileMembers().map(entry => {
      const user = entry.profile === null ? undefined : catalog.getUser(entry.username);
      const lifecycle = user && accountLifecycle(catalog, user);
      return [
        entry.username,
        ...ADMIN_PRIVS.map(privilege => (entry.privileges.has(privilege) ? 'TRUE' : 'FALSE')),
        lifecycle?.accountStatus ?? 'OPEN', entry.profile,
        entry.lastLoginMs === null ? null : hostTimestampTzText(instance.hostClock(), entry.lastLoginMs),
        user?.lockDate?.toISOString() ?? null, lifecycle?.expiryDate?.toISOString() ?? null,
        entry.externalName, entry.authentication, 'NO', 0,
      ];
    });
    return queryResult(
      [
        { name: 'USERNAME', dataType: oracleVarchar2(128) },
        { name: 'SYSDBA', dataType: oracleVarchar2(5) },
        { name: 'SYSOPER', dataType: oracleVarchar2(5) },
        { name: 'SYSASM', dataType: oracleVarchar2(5) },
        { name: 'SYSBACKUP', dataType: oracleVarchar2(5) },
        { name: 'SYSDG', dataType: oracleVarchar2(5) },
        { name: 'SYSKM', dataType: oracleVarchar2(5) },
        { name: 'ACCOUNT_STATUS', dataType: oracleVarchar2(30) },
        { name: 'PASSWORD_PROFILE', dataType: oracleVarchar2(128) },
        { name: 'LAST_LOGIN', dataType: parseOracleType('TIMESTAMP WITH TIME ZONE', 9) },
        { name: 'LOCK_DATE', dataType: oracleDate() },
        { name: 'EXPIRY_DATE', dataType: oracleDate() },
        { name: 'EXTERNAL_NAME', dataType: oracleVarchar2(1024) },
        { name: 'AUTHENTICATION_TYPE', dataType: oracleVarchar2(8) },
        { name: 'COMMON', dataType: oracleVarchar2(3) },
        { name: 'CON_ID', dataType: oracleNumber(10) },
      ],
      rows
    );
  },
});
