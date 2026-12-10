/**
 * Users and column widths against Oracle Database Free 23.26.4 (docker): CREATE USER ... PASSWORD EXPIRE gives DBA_USERS an EXPIRY_DATE of the moment it was typed (it was the profile lifetime later), CONNECT user/"quoted password" strips
 * the quotes, USER_SYS_PRIVS and USER_ROLE_PRIVS name their first column USERNAME, ORA-00959 raised by CREATE or ALTER USER puts its marker under the first character, a DATE column is as wide as the date format (a longer heading is
 * cut: `EXPIRY_DA`) unless COLUMN gives a heading, and a TIMESTAMP column is 75 characters wide.
 * Not closed (TODO.md): USER_TS_QUOTAS keeps a row of zeros for a tablespace whose quota was set to 0.
 * Discrimination (git stash -- src/database): 5 of 6 cases fail before (checked with git stash); the witness (a DATE column keeps the width of the format) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const lines = (text: string) => text.split('\n').map(line => line.trimEnd());

describe('users', () => {
  it('PASSWORD EXPIRE: EXPIRY_DATE is the day it was typed, the status EXPIRED', async () => {
    const out = flat(await sql('CREATE USER c##u1 IDENTIFIED BY x PASSWORD EXPIRE;', "SELECT account_status, CASE WHEN TRUNC(expiry_date) = TRUNC(SYSDATE) THEN 'SAMEDAY' ELSE 'OTHER' END expiry FROM dba_users WHERE username = 'C##U1';"));
    expect(out).toContain('EXPIRED SAMEDAY');
  });
  it('CONNECT with a quoted password, then the privileges of the user under USERNAME', async () => {
    const out = await sql('CREATE USER c##u1 IDENTIFIED BY "Xyz#98765";', 'GRANT CREATE SESSION TO c##u1;', 'CONNECT c##u1/"Xyz#98765"', 'SHOW USER', 'SET LINESIZE 400', 'SELECT * FROM user_sys_privs;');
    expect(out).toContain('USER is "C##U1"');
    expect(lines(out).some(line => line.startsWith('USERNAME') && line.includes('PRIVILEGE'))).toBe(true);
    expect(out).not.toContain('ORA-01017');
  });
  it('ORA-00959 from CREATE USER and ALTER USER puts the marker under the first character', async () => {
    const out = await sql('CREATE USER c##u3 IDENTIFIED BY x DEFAULT TABLESPACE nonexist;', 'ALTER USER sys DEFAULT TABLESPACE nonexist;');
    expect(lines(out).filter(line => /^\*$/.test(line))).toHaveLength(2);
  });
});

describe('column widths', () => {
  it('witness: a DATE column keeps the width of the date format', async () => {
    expect(lines(await sql('SELECT SYSDATE d FROM dual;'))).toContain('---------');
  });
  it('a DATE column cuts a longer heading to the width of the format', async () => {
    const out = lines(await sql('SELECT SYSDATE abcdefghijklmnop2 FROM dual;'));
    expect(out).toContain('ABCDEFGHI');
  });
  it('a TIMESTAMP column is 75 characters wide', async () => {
    expect(lines(await sql('SELECT SYSTIMESTAMP t FROM dual;'))).toContain('-'.repeat(75));
  });
});
