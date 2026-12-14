/*
 * Measured on Oracle 19c EE 19.9: NATURAL [LEFT|RIGHT] JOIN keeps its direction (the simulator turned every natural join
 * into a left join) and a right-only row carries the shared column's value; OFFSET / FETCH apply on FROM DUAL;
 * (+) with an ANSI join is ORA-25156; two tables outer-joined to each other is ORA-01416 (caret on the conjunct);
 * ORDER SIBLINGS BY a pseudocolumn is ORA-00976 and without CONNECT BY is ORA-30929.
 * Before the fix 8 of 10 cases fail; the witnesses (plain natural join of a single row, valid siblings order) pass either way.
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


const A12 = "(select 1 a from dual union all select 2 from dual)";
const B13 = "(select 1 a, 'x' b from dual union all select 3,'y' from dual)";

describe('joins, FETCH on DUAL and ORDER SIBLINGS against 19c', () => {
  it('natural join of single rows (witness)', async () => {
    expect(await sql("select * from (select 1 a from dual) natural join (select 1 a, 'x' b from dual);")).toContain('1 x');
  });
  it('natural join is inner', async () => {
    const out = await sql(`select * from ${A12} natural join ${B13};`);
    expect(out).toContain('1 x');
    expect(out).not.toMatch(/\n\s+2\s*\n/);
  });
  it('natural left join keeps unmatched left rows', async () => {
    expect(await sql(`select * from ${A12} natural left join ${B13};`)).toMatch(/\n\s+2\s*\n/);
  });
  it('natural right join carries the right value', async () => {
    expect(await sql(`select * from ${A12} natural right join ${B13};`)).toContain('3 y');
  });
  it('fetch first 0 rows on dual', async () => {
    expect(await sql('select * from dual fetch first 0 rows only;')).toContain('no rows selected');
  });
  it('offset on dual', async () => {
    expect(await sql('select * from dual offset 1 rows;')).toContain('no rows selected');
  });
  it('old outer join with an ANSI join', async () => {
    expect(await sql('select * from dual d1 left join dual d2 on d1.dummy=d2.dummy where d2.dummy(+) is null;')).toContain('ORA-25156');
  });
  it('two tables outer-joined to each other', async () => {
    expect(await sql('select * from dual d1, dual d2 where d1.dummy=d2.dummy(+) and d1.dummy(+)=d2.dummy;')).toContain('ORA-01416: two tables cannot be outer-joined to each other');
  });
  it('order siblings by level', async () => {
    expect(await sql('select level from dual connect by level<=3 order siblings by level;')).toContain('ORA-00976');
  });
  it('order siblings by without connect by', async () => {
    expect(await sql('select dummy from dual order siblings by dummy;')).toContain('ORA-30929');
  });
});
