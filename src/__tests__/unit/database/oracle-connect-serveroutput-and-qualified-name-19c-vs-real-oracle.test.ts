/*
 * Measured on Oracle 19c (19.9, q205, q207): CONNECT resets SERVEROUTPUT to OFF (a block run after a CONNECT
 * prints nothing until SET SERVEROUTPUT ON is typed again), and DBMS_ASSERT.QUALIFIED_SQL_NAME accepts dotted
 * and quoted names with an optional @link, refusing a space, a leading digit, a trailing dot and NULL with
 * ORA-44004. 2 of 4 cases fail before; the witnesses (a block before any CONNECT, and after SET SERVEROUTPUT ON retyped) pass either way.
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

describe('connect resets serveroutput', () => {
  const block = ['begin dbms_output.put_line(\'hello\'); end;', '/'];
  it('witness: the block prints before a CONNECT', async () => {
    expect(await sql('set serveroutput on', ...block)).toContain('hello');
  });
  it('prints nothing after a CONNECT', async () => {
    expect(await sql('set serveroutput on', 'connect / as sysdba', ...block)).not.toContain('hello');
  });
  it('prints again once SET SERVEROUTPUT ON is retyped', async () => {
    expect(await sql('set serveroutput on', 'connect / as sysdba', 'set serveroutput on', ...block)).toContain('hello');
  });
});

describe('DBMS_ASSERT.QUALIFIED_SQL_NAME', () => {
  it('accepts dotted and quoted names and refuses the rest', async () => {
    const out = await sql("select dbms_assert.qualified_sql_name('\"x y\".z@d') from dual;", "select dbms_assert.qualified_sql_name('a b') from dual;", "select dbms_assert.qualified_sql_name('a.') from dual;", "select dbms_assert.qualified_sql_name(null) from dual;");
    expect(out).toContain('"x y".z@d');
    expect(out.match(/ORA-44004: invalid qualified SQL name/g)).toHaveLength(3);
  });
});
