/*
 * Measured on Oracle 19c (q292, q293): (1) an analytic-only function (LAG, LEAD, ROW_NUMBER, NTILE, FIRST_VALUE, LAST_VALUE,
 * RATIO_TO_REPORT; RANK, DENSE_RANK, CUME_DIST, PERCENT_RANK without arguments) with no OVER is ORA-30484, caret on the call;
 * (2) agg KEEP (DENSE_RANK LAST ORDER BY ...) OVER (PARTITION BY ...) keeps only the first/last-ranked rows of the partition
 * (a NULL value of the kept row gives NULL); (3) a RANGE n PRECEDING/FOLLOWING frame of a row whose order key is NULL
 * contains only its NULL-key peers.
 * 4 of 5 cases fail before; the witness (plain window sum) passes either way.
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

const e = ['create table e (id number, dept number, sal number);', 'insert into e values (1,10,100);', 'insert into e values (2,10,200);', 'insert into e values (3,20,300);', 'insert into e values (4,20,null);', 'commit;'];

describe('analytic functions', () => {
  it('witness: plain window sum', async () => {
    expect(await sql(...e, 'select sum(sal) over () from e;')).toMatch(/^\s+600$/m);
  });
  it('lag without OVER', async () => {
    expect(await sql(...e, 'select lag(sal) from e;')).toContain('ORA-30484: missing window specification for this function');
  });
  it('rank() without OVER', async () => {
    expect(await sql('select rank() from dual;')).toContain('ORA-30484');
  });
  it('KEEP over a partition', async () => {
    const out = await sql(...e, 'select max(sal) keep (dense_rank last order by id) over (partition by dept) from e order by id;');
    expect(out.split('\n').filter(l => /^\s+200$/.test(l))).toHaveLength(2);
    expect(out).not.toMatch(/^\s+300$/m);
  });
  it('RANGE frame of a NULL key', async () => {
    const out = await sql(...e, 'select id, sum(sal) over (order by sal range between 50 preceding and 50 following) from e where id = 4 or id = 3;');
    expect(out).not.toMatch(/^\s+4\s+\d+$/m);
  });
});
