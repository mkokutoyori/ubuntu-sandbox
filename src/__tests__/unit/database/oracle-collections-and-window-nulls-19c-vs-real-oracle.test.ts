// Measured against Oracle 19.9: TABLE(SYS.ODCINUMBERLIST(...)) / ODCIVARCHAR2LIST were ORA-00904, LISTAGG ... OVER (PARTITION BY)
// was ORA-00904, and [RESPECT|IGNORE] NULLS (LAG, LEAD, FIRST_VALUE, LAST_VALUE, NTH_VALUE) and NTH_VALUE ... FROM LAST were parse errors.
// 8 of 9 cases fail before the fix; the witness (plain LAG with RESPECT NULLS omitted) passes either way.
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

const rows = (out: string) => out.split('\n').map(line => line.trim().replace(/\s+/g, ' ')).filter(line => line !== '');
const source = "(select level o, decode(level,2,null,level) x from dual connect by level<5)";

describe('collection constructors and window null treatment (19c)', () => {
  it('witness: lag without a null clause', async () => {
    expect(rows(await sql(`select x from (select lag(x) over (order by o) x from ${source}) order by 1;`))).toEqual(['1', '3']);
  });
  it('TABLE of a numeric list', async () => {
    expect(rows(await sql('select * from table(sys.odcinumberlist(1,2,3));'))).toEqual(['1', '2', '3']);
  });
  it('TABLE of a character list, unqualified, aggregated', async () => {
    expect(rows(await sql("select column_value from table(sys.odcivarchar2list('a','b'));", 'select sum(column_value) from table(odcinumberlist(5,6));'))).toEqual(['a', 'b', '11']);
  });
  it('LISTAGG over a partition', async () => {
    const out = await sql("select listagg(x,',') within group (order by x) over (partition by g) from (select 1 g, 'a' x from dual union all select 1,'b' from dual union all select 2,'c' from dual) order by 1;");
    expect(rows(out)).toEqual(['a,b', 'a,b', 'c']);
  });
  it('LAG IGNORE NULLS skips null rows', async () => {
    expect(rows(await sql(`select lag(x,1,0) ignore nulls over (order by o) from ${source} order by o;`))).toEqual(['0', '1', '1', '3']);
  });
  it('LEAD IGNORE NULLS skips null rows', async () => {
    expect(rows(await sql(`select lead(x) ignore nulls over (order by o) from ${source} order by o;`))).toEqual(['3', '3', '4']);
  });
  it('FIRST_VALUE with IGNORE NULLS inside the parentheses', async () => {
    expect(rows(await sql("select first_value(x ignore nulls) over (order by o) from (select level o, decode(level,1,null,level) x from dual connect by level<4) order by o;"))).toEqual(['2', '2']);
  });
  it('LAST_VALUE IGNORE NULLS after the parentheses', async () => {
    expect(rows(await sql("select last_value(x) ignore nulls over (order by o rows between unbounded preceding and unbounded following) from (select level o, decode(level,3,null,level) x from dual connect by level<4) order by o;"))).toEqual(['2', '2', '2']);
  });
  it('NTH_VALUE FROM LAST', async () => {
    expect(rows(await sql('select nth_value(x,2) from last over (order by x rows between unbounded preceding and unbounded following) from (select level x from dual connect by level<5) order by 1;'))).toEqual(['3', '3', '3', '3']);
  });
});
