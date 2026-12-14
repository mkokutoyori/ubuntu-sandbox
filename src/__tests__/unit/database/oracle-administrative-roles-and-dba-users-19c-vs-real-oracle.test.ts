/*
 * Measured on Oracle 19c (19.9). `sqlplus / as syskm` (and sysbackup, sysdg, sysrac, sysoper) left the client not connected and
 * silent (`show user` answered USER is ""); 19c answers USER is "SYSKM" (or "PUBLIC" for SYSOPER) and SESSION_PRIVS lists the
 * grants of that account plus the privilege named like the role. DBA_USERS: the accounts Oracle ships carry the USER_IDs, the
 * CREATED date (17-APR-19) and INHERITED = YES of the real image, an account with a password has PASSWORD_CHANGE_DATE and an
 * EXPIRY_DATE (change date + PASSWORD_LIFE_TIME of its profile), an account without authentication has neither. 5 of 7 fail before;
 * the witnesses are `/ as sysdba` (connected as SYS before) and the expiry of an account created by CREATE USER (already change date + 180 days).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

describe('administrative privileges and DBA_USERS vs real Oracle 19c', () => {
  const as = async (role: string) => server.executeCommand(`sqlplus -s / as ${role} <<'EOF'\nset pagesize 0\nshow user\nselect privilege from session_privs order by 1;\nEXIT\nEOF`);
  it('connects as SYSKM', async () => { expect(await as('syskm')).toMatch(/USER is "SYSKM"\s+ADMINISTER KEY MANAGEMENT\s+SYSKM/); });
  it('connects as SYSBACKUP', async () => { expect(await as('sysbackup')).toMatch(/USER is "SYSBACKUP"[\s\S]*SELECT ANY TRANSACTION[\s\S]*SYSBACKUP/); });
  it('connects as SYSOPER in the PUBLIC schema', async () => { expect(await as('sysoper')).toMatch(/USER is "PUBLIC"\s+CREATE SESSION\s+RESTRICTED SESSION\s+SYSOPER/); });
  it('refuses SYSASM without ASM', async () => { expect(await as('sysasm')).toContain('ORA-01031: insufficient privileges'); });
  it('connects as SYS with SYSDBA (witness)', async () => { expect(await as('sysdba')).toContain('USER is "SYS"'); });
  it('gives shipped accounts the ids, date and INHERITED of the real image', async () => {
    const out = await sql('select username||\'|\'||user_id||\'|\'||to_char(created,\'YYYY-MM-DD\')||\'|\'||inherited from dba_users where username in (\'SYSKM\',\'AUDSYS\',\'DVSYS\') order by 1;');
    expect(out).toContain('AUDSYS|8|2019-04-17|YES');
    expect(out).toContain('DVSYS|1279990|2019-04-17|YES');
    expect(out).toContain('SYSKM|2147483619|2019-04-17|YES');
  });
  it('gives a password account a change date and an expiry, and an account without authentication neither', async () => {
    const out = await sql('create user u1 identified by u1;', 'select username||\'|\'||(expiry_date - password_change_date) from dba_users where username in (\'U1\') ;', 'select count(*) from dba_users where authentication_type = \'NONE\' and (expiry_date is not null or password_change_date is not null);');
    expect(out).toContain('U1|180');
    expect(out).toMatch(/^\s*0$/m);
  });
  it('dates the lock of the shipped accounts', async () => {
    const out = await sql("select username||'|'||to_char(lock_date,'YYYY-MM-DD') from dba_users where username in ('ANONYMOUS','XS$NULL') order by 1;");
    expect(out).toContain('ANONYMOUS|2019-04-17');
    expect(out).toContain('XS$NULL|2019-04-17');
  });
  it('leaves PASSWORD_VERSIONS empty for the expired and locked shipped accounts, not for SYSTEM (witness)', async () => {
    const out = await sql("select username||'|'||password_versions from dba_users where username in ('ANONYMOUS','SYSTEM') order by 1;");
    expect(out).toMatch(/^ANONYMOUS\|$/m);
    expect(out).toContain('SYSTEM|11G 12C');
  });
});
