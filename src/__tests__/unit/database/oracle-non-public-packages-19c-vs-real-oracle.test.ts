/*
 * Measured on Oracle 19c (q346/q347): HEXTORAW of a non-hex string is ORA-01465 with the caret on the argument; DBMS_CRYPTO,
 * DBMS_LOCK and DBMS_FLASHBACK are not executable by PUBLIC, so a plain user calling them from SQL gets ORA-00904 until
 * EXECUTE is granted. 3 of 5 cases fail before; the witnesses (a granted user, SYS) pass either way.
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

const user = ['create user u identified by x;', 'grant create session to u;'];

describe('HEXTORAW and non-public SYS packages', () => {
  it('HEXTORAW of a non-hex string', async () => {
    const out = await sql(...user, "select hextoraw('zz') from dual;");
    expect(out).toContain('ORA-01465: invalid hex number');
  });
  it('DBMS_CRYPTO without EXECUTE', async () => {
    expect(await sql(...user, 'connect u/x', "select dbms_crypto.hash(utl_raw.cast_to_raw('abc'), 2) from dual;")).toContain('ORA-00904: "DBMS_CRYPTO"."HASH": invalid identifier');
  });
  it('DBMS_FLASHBACK without EXECUTE', async () => {
    expect(await sql(...user, 'connect u/x', 'select dbms_flashback.get_system_change_number from dual;')).toContain('ORA-00904: "DBMS_FLASHBACK"."GET_SYSTEM_CHANGE_NUMBER": invalid identifier');
  });
  it('DBMS_CRYPTO after GRANT EXECUTE', async () => {
    expect(await sql(...user, 'grant execute on dbms_crypto to u;', 'connect u/x', "select dbms_crypto.hash(utl_raw.cast_to_raw('abc'), 2) from dual;")).toContain('900150983CD24FB0D6963F7D28E17F72');
  });
  it('witness: SYS keeps access', async () => {
    expect(await sql("select dbms_crypto.hash(utl_raw.cast_to_raw('abc'), 2) from dual;")).toContain('900150983CD24FB0D6963F7D28E17F72');
  });
});
