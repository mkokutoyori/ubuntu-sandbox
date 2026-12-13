/**
 * Battery b174 against Oracle Database 19c 19.9 (docker, non-CDB): SUBSTR with a length below 1 is NULL, REPLACE with an empty search string returns the string unchanged, CONCAT takes exactly two arguments (ORA-00909),
 * and SYS_CONTEXT('USERENV', x) refuses a parameter the release does not know with ORA-02003 (AUTHENTICATION_TYPE and SESSION_TIMEZONE are 23ai names; the caret of ORA-02003 moves with the cursor history, see TODO).
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (CURRENT_USER is read) passes either way.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\nset null NULL\n${lines.join('\n')}\nEXIT\nEOF`);

describe('19c string functions and USERENV', () => {
  it('WITNESS: CURRENT_USER is read', async () => {
    expect(await sql("select 'X' || sys_context('userenv', 'current_user') || 'X' from dual;")).toContain('XSYSX');
  });
  it('SUBSTR with a length of -1 is NULL', async () => {
    expect(await sql("select 'X' || nvl(substr('abcdef', 2, -1), 'NULL') || 'X' from dual;")).toContain('XNULLX');
  });
  it('SUBSTR with a length of 0 is NULL', async () => {
    expect(await sql("select 'X' || nvl(substr('abcdef', 2, 0), 'NULL') || 'X' from dual;")).toContain('XNULLX');
  });
  it('REPLACE with an empty search string leaves the string', async () => {
    expect(await sql("select 'X' || replace('abc', '', 'x') || 'X' from dual;")).toContain('XabcX');
  });
  it('CONCAT with three arguments is ORA-00909', async () => {
    expect(await sql("select concat('a', 'b', 'c') from dual;")).toContain('ORA-00909: invalid number of arguments');
  });
  it('an unknown USERENV parameter is ORA-02003', async () => {
    expect(await sql("select sys_context('userenv', 'nope') from dual;")).toContain('ORA-02003: invalid USERENV parameter');
  });
  it('AUTHENTICATION_TYPE and SESSION_TIMEZONE do not exist in 19c', async () => {
    const out = await sql("select sys_context('userenv', 'authentication_type') from dual;", "select sys_context('userenv', 'session_timezone') from dual;");
    expect(out.match(/ORA-02003/g)?.length).toBe(2);
  });
});
