/*
 * Measured on Oracle 19c (q306): (1) DECODE with a character first result is a VARCHAR2 sized by its character results only
 * (decode(id,1,'a',2,3) is 1 wide); (2) ORA-01476 puts the caret on the "/" whose divisor is the zero, not on the first "/";
 * (3) DUMP(SYSDATE) is "Typ=13 Len=8" (the stored form Typ=12 is for columns) and VSIZE of a date is 7.
 * 4 of 5 cases fail before; the witness (DUMP of a DATE column) passes either way.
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

describe('expression typing and positions', () => {
  it('witness: DUMP of a stored date', async () => {
    expect(await sql("create table t (d date);", "insert into t values (date '2024-01-02');", 'select dump(d) from t;')).toContain('Typ=12 Len=7: 120,124,1,2,1,1,1');
  });
  it('DECODE column width', async () => {
    const out = await sql('set pagesize 100', 'select decode(id,1,\'a\',2,3) from (select 1 id from dual);');
    expect(out).toMatch(/^D\n-$/m);
  });
  it('division by zero caret', async () => {
    const statement = 'select 1/3, 1/0 from dual';
    const lines = (await sql(statement + ';')).split('\n');
    expect(lines[lines.indexOf(statement) + 1].indexOf('*')).toBe(statement.indexOf('1/0') + 1);
  });
  it('DUMP(SYSDATE)', async () => {
    expect(await sql('select dump(sysdate) from dual;')).toContain('Typ=13 Len=8');
  });
  it('VSIZE of a date', async () => {
    expect(await sql('select vsize(sysdate) from dual;')).toMatch(/^\s+7$/m);
  });
});
