// Measured against Oracle 19.9: TO_NUMBER/TO_DATE ... DEFAULT x ON CONVERSION ERROR and
// LISTAGG ... ON OVERFLOW TRUNCATE|ERROR were ORA-00907 in the simulator.
// 10 of 11 cases fail before the two fixes (the CAST ones are 3 of them); the witness (plain listagg under 4000 bytes) passes either way.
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

const long = "select length(x), substr(x,-12) from (select listagg(rpad('a',100,'a'),','%s) within group (order by level) x from dual connect by level<=50);";

describe('conversion defaults and LISTAGG overflow (19c)', () => {
  it('witness: listagg under the limit is unchanged', async () => {
    expect(await sql("select listagg(level,',') within group (order by level) from dual connect by level<4;")).toContain('1,2,3');
  });
  it('TO_NUMBER default on conversion error', async () => {
    const out = await sql("select to_number('abc' default 0 on conversion error) from dual;", "select to_number('5x' default '7' on conversion error) from dual;", "select to_number('12' default 0 on conversion error) from dual;");
    expect(out).toMatch(/\n\s+0\n/);
    expect(out).toMatch(/\n\s+7\n/);
    expect(out).toMatch(/\n\s+12\n/);
  });
  it('TO_DATE default with a format', async () => {
    expect(await sql("select to_date('x' default '2020-01-01' on conversion error,'YYYY-MM-DD') from dual;")).toContain('01-JAN-20');
  });
  it('a default that cannot convert still fails', async () => {
    expect(await sql("select to_number('5x' default 'q' on conversion error) from dual;")).toContain('ORA-01722');
  });
  it('overflow is an error by default', async () => {
    expect(await sql("select listagg(rpad('a',100,'a'),',') within group (order by level) from dual connect by level<=50;")).toContain('ORA-01489');
  });
  it('TRUNCATE keeps whole values and counts the rest', async () => {
    const out = await sql(long.replace('%s', " on overflow truncate '..' with count"));
    expect(out).toContain('3945');
    expect(out).toContain('a,..(11)');
  });
  it('TRUNCATE defaults to ... WITH COUNT', async () => {
    const out = await sql(long.replace('%s', ' on overflow truncate'));
    expect(out).toContain('3946');
    expect(out).toContain('a,...(11)');
  });
  it('TRUNCATE without count and empty indicator', async () => {
    expect(await sql(long.replace('%s', " on overflow truncate '' without count"))).toContain('3939');
  });
  it('CAST default on conversion error', async () => {
    const out = await sql("select cast('x' as number default 3 on conversion error) from dual;", "select cast('12' as number default 3 on conversion error) from dual;");
    expect(out).toMatch(/\n\s+3\n/);
    expect(out).toMatch(/\n\s+12\n/);
  });
  it('CAST default is converted with the session date format', async () => {
    expect(await sql("select cast('x' as date default '2020-02-02' on conversion error) from dual;")).toContain('ORA-01861');
  });
  it('CAST default that cannot convert still fails', async () => {
    expect(await sql("select cast('x' as number default 'q' on conversion error) from dual;")).toContain('ORA-01722');
  });
});
