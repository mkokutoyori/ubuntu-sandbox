/*
 * Measured on Oracle 19c (19.9, q208-q211): GROUP BY ROLLUP, CUBE and GROUPING SETS (()) over no row give no
 * row (the grand total needs an input), GROUP BY () is the plain aggregate (one row), a PIVOT whose source
 * has no column left to group by returns one row over no input, and PIVOT after WHERE is ORA-00933.
 * 4 of 6 cases fail before; the witness (a non-empty ROLLUP) and the PIVOT with a column left to group by pass either way.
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

const table = ['create table t (a number, b number);'];

describe('grouping over no row', () => {
  it('witness: ROLLUP over one row has a grand total', async () => {
    const out = await sql(...table, 'insert into t values (1, 1);', 'select count(*) from t group by rollup(a);');
    expect(out.match(/^\s+1$/gm)).toHaveLength(2);
  });
  it('ROLLUP, CUBE and GROUPING SETS (()) give no row', async () => {
    const out = await sql(...table, 'select count(*) from t group by rollup(a);', 'select count(*) from t group by cube(a, b);', 'select count(*) from t group by grouping sets (());');
    expect(out.match(/no rows selected/g)).toHaveLength(3);
  });
  it('GROUP BY () is a plain aggregate', async () => {
    expect(await sql(...table, 'select count(*) from t group by ();')).toMatch(/^\s+0$/m);
  });
});

describe('PIVOT over no row', () => {
  it('returns one row when no column is left to group by', async () => {
    const out = await sql(...table, 'select * from (select a, b from t) pivot (count(b) for a in (1 as d1));');
    expect(out).toMatch(/^\s+0$/m);
  });
  it('returns no row when a column is left to group by', async () => {
    expect(await sql(...table, 'select * from (select a, b from t) pivot (count(*) for a in (1 as d1));')).toContain('no rows selected');
  });
  it('PIVOT after WHERE is ORA-00933', async () => {
    expect(await sql(...table, 'select * from t where 1 = 0 pivot (sum(b) for a in (1 as d1));')).toContain('ORA-00933');
  });
});
