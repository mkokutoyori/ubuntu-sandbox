/**
 * Expression typing measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b57/b58: CASE and COALESCE with branches of CHAR and NUMBER are ORA-00932 "expected X got Y" with the caret under the offending branch,
 * NVL(1,'a') is ORA-01722 at the character argument, ADD_MONTHS('x',1) is ORA-01858 at the argument, a string literal added to a date is ORA-01722 at the literal, CROSS JOIN ... ON is ORA-00933 at ON, SAMPLE(200) on DUAL is ORA-30562 with the caret under the percentage.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (a CASE with branches of one type) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);

const failure = (statement: string, column: number, error: string) => `${statement}\n${' '.repeat(column)}*\nERROR at line 1:\n${error}`;

describe('19c expression typing', () => {
  it('WITNESS: a CASE of one type answers', async () => {
    expect(await sql("select case when 1=1 then 'a' else 'b' end c from dual;")).toContain('a');
  });
  it('CASE with CHAR then NUMBER', async () => {
    expect(await sql("select case when 1=1 then 'a' else 2 end from dual;")).toContain(failure("select case when 1=1 then 'a' else 2 end from dual", 35, 'ORA-00932: inconsistent datatypes: expected CHAR got NUMBER'));
  });
  it('CASE with NUMBER then CHAR', async () => {
    expect(await sql("select case when 1=1 then 1 else 'a' end from dual;")).toContain(failure("select case when 1=1 then 1 else 'a' end from dual", 33, 'ORA-00932: inconsistent datatypes: expected NUMBER got CHAR'));
  });
  it('COALESCE with NUMBER then CHAR', async () => {
    expect(await sql("select coalesce(1,'a') from dual;")).toContain(failure("select coalesce(1,'a') from dual", 18, 'ORA-00932: inconsistent datatypes: expected NUMBER got CHAR'));
  });
  it('NVL of a number and a non numeric string', async () => {
    expect(await sql("select nvl(1,'a') from dual;")).toContain(failure("select nvl(1,'a') from dual", 13, 'ORA-01722: invalid number'));
  });
  it('ADD_MONTHS of a string that is not a date', async () => {
    expect(await sql("select add_months('x',1) from dual;")).toContain(failure("select add_months('x',1) from dual", 18, 'ORA-01858: a non-numeric character was found where a numeric was expected'));
  });
  it('a date plus a string literal', async () => {
    expect(await sql("select date '2020-01-01' + 'a' from dual;")).toContain(failure("select date '2020-01-01' + 'a' from dual", 27, 'ORA-01722: invalid number'));
  });
  it('CROSS JOIN with ON and SAMPLE out of range on DUAL', async () => {
    const out = await sql('select 1 from dual a cross join dual b on (1=1);', 'select * from dual sample(200);');
    expect(out).toContain(failure('select 1 from dual a cross join dual b on (1=1)', 39, 'ORA-00933: SQL command not properly ended'));
    expect(out).toContain(failure('select * from dual sample(200)', 26, 'ORA-30562: SAMPLE percentage must be in the range [0.000001,100)'));
  });
});
