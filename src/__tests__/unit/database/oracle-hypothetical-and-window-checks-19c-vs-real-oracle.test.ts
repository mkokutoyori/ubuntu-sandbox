/*
 * Measured on Oracle 19c EE 19.9: hypothetical-set RANK/DENSE_RANK/PERCENT_RANK/CUME_DIST(x) WITHIN GROUP, APPROX_MEDIAN,
 * analytic functions in a FROM DUAL select (LAG, NTILE, NTH_VALUE went through a pipeline without windows),
 * ORA-01428 for NTILE(0) and NTH_VALUE(x,0), ORA-30485 before ORA-30486, and ORA-30486 for a RANGE offset with two keys.
 * Before the fix 9 of 10 cases fail; the witness is a plain SUM(...) OVER on DUAL.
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


const T = 'with t as (select level n from dual connect by level<=5) ';

describe('hypothetical aggregates and window checks against 19c', () => {
  it('sum over on dual (witness)', async () => {
    expect(await sql('select sum(1) over () from dual;')).toContain('1');
  });
  it('rank within group', async () => {
    expect(await sql(`${T}select rank(3) within group (order by n) from t;`)).toMatch(/^\s*3\s*$/m);
  });
  it('percent_rank and cume_dist within group', async () => {
    const out = await sql(`${T}select percent_rank(3) within group (order by n), cume_dist(3) within group (order by n) from t;`);
    expect(out).toContain('.4');
    expect(out).toContain('.666666');
  });
  it('dense_rank descending', async () => {
    expect(await sql(`${T}select dense_rank(4) within group (order by n desc) from t;`)).toMatch(/^\s*2\s*$/m);
  });
  it('approx_median', async () => {
    expect(await sql(`${T}select approx_median(n) from t;`)).toMatch(/^\s*3\s*$/m);
  });
  it('lag over () on dual', async () => {
    expect(await sql('select lag(1) over () from dual;')).toContain('ORA-30485');
  });
  it('ntile(0)', async () => {
    expect(await sql('select ntile(0) over (order by 1) from dual;')).toContain("ORA-01428: argument '0' is out of range");
  });
  it('nth_value(1,0)', async () => {
    expect(await sql('select nth_value(1,0) over (order by 1) from dual;')).toContain("ORA-01428: argument '0' is out of range");
  });
  it('rows frame without order by', async () => {
    expect(await sql('select sum(1) over (rows between current row and 1 preceding) from dual;')).toContain('ORA-30485');
  });
  it('range offset with two order keys', async () => {
    expect(await sql('select sum(1) over (order by 1,2 range between 1 preceding and current row) from dual;')).toContain('ORA-30486');
  });
});
