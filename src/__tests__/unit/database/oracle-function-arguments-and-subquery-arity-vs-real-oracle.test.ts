/**
 * Function arguments, subquery arity and DML carets against Oracle Database Free 23.26.4 (docker), batteries b50/b51: a non-numeric string given to a numeric argument (SUBSTR, ROUND, ABS, MOD, ...) is ORA-01722 with the caret
 * under the argument, CHR(-1) is ORA-01426, COUNT(*, 1) is ORA-00907 at the comma, a too-long argument list has its caret under the first extra argument, a tuple or a column compared with a subquery of another width is
 * ORA-00947/ORA-00913 even on an empty table (caret under SELECT), INSERT without a column list puts the ORA-00947 caret under the table (with a list: under VALUES), and ORA-12899 on UPDATE has its caret under the value.
 * Discrimination (git stash -- src/database): 9 of 10 cases fail before; the witness (numeric strings are accepted) passes either way.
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
const flat = (text: string) => text.replace(/\n+/g, '\n').replace(/virtual column\nexpression/, 'virtual column expression');


const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', 'create table t(id number primary key, n varchar2(5));', ...lines);
const caret = (statement: string, column: number, error: string) => `${statement}\n${' '.repeat(column)}*\nERROR at line 1:\n${error}`;

describe('function arguments and subquery arity', () => {
  it('WITNESS: numeric strings are accepted by numeric functions', async () => {
    const out = await lab("select abs('-3') a, substr('abcdef', '2', '3') s from dual;");
    expect(out).toMatch(/3\s+bcd/);
  });
  it('SUBSTR with a non numeric start is ORA-01722 under the argument', async () => {
    expect(await lab("select substr('abc', 'x') from dual;")).toContain(caret("select substr('abc', 'x') from dual", 21, "ORA-01722: unable to convert string value containing 'x' to a number:"));
  });
  it('ROUND and ABS of a non numeric string are ORA-01722', async () => {
    const out = await lab("select round('x') from dual;", "select abs('x') from dual;");
    expect(out).toContain(caret("select round('x') from dual", 13, "ORA-01722"));
    expect(out).toContain(caret("select abs('x') from dual", 11, "ORA-01722"));
  });
  it('CHR of a negative number is ORA-01426', async () => {
    expect(await lab('select chr(-1) from dual;')).toContain(caret('select chr(-1) from dual', 7, 'ORA-01426: numeric overflow'));
  });
  it('COUNT(*, 1) is ORA-00907 at the comma', async () => {
    expect(await lab('select count(*, 1) from dual;')).toContain(caret('select count(*, 1) from dual', 14, 'ORA-00907: missing right parenthesis'));
  });
  it('too many arguments put the caret under the first extra one', async () => {
    expect(await lab('select to_char(1,2,3,4) from dual;')).toContain(caret('select to_char(1,2,3,4) from dual', 21, 'ORA-00939: too many arguments for function'));
  });
  it('a tuple compared with a one column subquery is ORA-00947 on an empty table', async () => {
    const out = await lab('select * from t where (id,n) in (select 1 from dual);', 'select * from t where id in (select 1,2 from dual);');
    expect(out).toContain(caret('select * from t where (id,n) in (select 1 from dual)', 33, 'ORA-00947: not enough values'));
    expect(out).toContain(caret('select * from t where id in (select 1,2 from dual)', 29, 'ORA-00913: too many values'));
  });
  it('UPDATE SET column = two column subquery is ORA-00913 on an empty table', async () => {
    expect(await lab('update t set id = (select 1,2 from dual);')).toContain(caret('update t set id = (select 1,2 from dual)', 19, 'ORA-00913: too many values'));
  });
  it('INSERT arity carets: table without a list, VALUES with one', async () => {
    const out = await lab('insert into t values (1);', 'insert into t(id,n) values (1);');
    expect(out).toContain(caret('insert into t values (1)', 12, 'ORA-00947: not enough values'));
    expect(out).toContain(caret('insert into t(id,n) values (1)', 20, 'ORA-00947: not enough values'));
  });
  it('ORA-12899 on UPDATE has its caret under the value', async () => {
    const out = await lab("insert into t values (1, 'a');", "update t set n='toolongvalue';");
    expect(out).toContain(caret("update t set n='toolongvalue'", 15, 'ORA-12899'));
  });
});
