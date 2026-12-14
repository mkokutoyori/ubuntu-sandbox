/**
 * DML on a join view against a real Oracle 19.9 (non-CDB ORCLCDB): Oracle looks at the columns in order. The first column decides: if it
 * maps to a non key-preserved table the error is ORA-01779 at that column (at the statement start for an INSERT without a column list);
 * only then does a later column of another table give ORA-01776 at that column. The simulator tested "several tables" first, so
 * (id, v) and SET n=..., v=... answered ORA-01776. 3 of 7 fail before; the four others (SET id, both ORA-01776 orders) are witnesses.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);
const setup = 'create user c##z_t identified by x quota unlimited on users;\ngrant create session, create table, create view to c##z_t;\nconnect c##z_t/x\ncreate table a (id number primary key, n varchar2(10), g number);\ncreate table b (id number primary key, a_id number references a, v number, w number);\ncreate view jv as select a.id, a.n, b.v, b.w, b.id bid from a join b on b.a_id = a.id;';

const errorOf = async (statement: string): Promise<{ code: string; caret: number }> => {
  const out = await sql(setup, `${statement};`);
  const lines = out.split('\n');
  const at = lines.findIndex(line => line.startsWith(statement));
  return { code: /ORA-\d+/.exec(out)?.[0] ?? '', caret: lines[at + 1].indexOf('*') };
};

describe('join view DML order as 19c', () => {
  it('insert (id, v): first column non key-preserved', async () => {
    expect(await errorOf('insert into jv (id, v) values (1, 1)')).toEqual({ code: 'ORA-01779', caret: 'insert into jv ('.length });
  });
  it('insert without a column list: ORA-01779 at the statement start', async () => {
    expect(await errorOf("insert into jv values (1, 'a', 1, 1, 1)")).toEqual({ code: 'ORA-01779', caret: 0 });
  });
  it('update SET n, v: first column non key-preserved', async () => {
    expect(await errorOf("update jv set n = 'w', v = 1")).toEqual({ code: 'ORA-01779', caret: 'update jv set '.length });
  });
  it('update SET id: ORA-01779', async () => {
    expect((await errorOf('update jv set id = 1')).code).toBe('ORA-01779');
  });
  it('insert (v, id): later column of another table', async () => {
    expect(await errorOf('insert into jv (v, id) values (1, 1)')).toEqual({ code: 'ORA-01776', caret: 'insert into jv (v, '.length });
  });
  it('witness: insert (v, n)', async () => {
    expect((await errorOf('insert into jv (v, n) values (1, 1)')).code).toBe('ORA-01776');
  });
  it('witness: update SET v, n', async () => {
    expect(await errorOf("update jv set v = 1, n = 'w'")).toEqual({ code: 'ORA-01776', caret: "update jv set v = 1, ".length });
  });
});
