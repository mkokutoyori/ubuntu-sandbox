/**
 * UNPIVOT measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b83 and b86: the columns of an IN list must share a datatype family (ORA-01790, caret under the first column that differs), and a multi-column entry without AS is labelled by its column names joined with an underscore (ID_V) while its values land in the value columns in order.
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (two numeric columns) passes either way.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x',
  'create table t (id number, n2 number, v varchar2(10), w varchar2(10));', "insert into t values (1, 2, 'a', 'b');", ...lines);

describe('19c UNPIVOT', () => {
  it('WITNESS: two numeric columns', async () => {
    expect(await lab('select * from t unpivot (val for col in (id, n2));')).toContain('ID');
  });
  it('mixed datatypes in the IN list', async () => {
    expect(await lab('select * from t unpivot (val for col in (id, v));')).toContain('select * from t unpivot (val for col in (id, v))\n' + ' '.repeat(45) + '*\nERROR at line 1:\nORA-01790: expression must have same datatype as corresponding expression');
  });
  it('mixed datatypes at the same position of two entries', async () => {
    expect(await lab('select * from t unpivot ((a, b) for col in ((id, v), (w, n2)));')).toContain('ORA-01790');
  });
  it('a multi-column entry labelled by its names', async () => {
    const out = await lab('select col, a, b from t unpivot ((a, b) for col in ((id, v), (n2, w)));');
    expect(out).toMatch(/ID_V\s+1 a\n/);
    expect(out).toMatch(/N2_W\s+2 b\n/);
  });
});
