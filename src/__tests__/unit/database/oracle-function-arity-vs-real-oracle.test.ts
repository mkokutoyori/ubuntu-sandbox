/**
 * Function argument counts and ALTER TABLE ADD against Oracle Database Free 23.26.4 (docker). Counts were probed for 70 functions with 0, 1, 2, 3, 4 and 7 arguments: a fixed-arity function
 * (UPPER, NVL, MOD, ...) answers ORA-00909 for any other count, a ranged one (SUBSTR 2..3, ROUND 1..2, DECODE 3.., COALESCE 2..) answers ORA-00938 below and ORA-00939 above, CONCAT below two is ORA-00909.
 * The simulator accepted every count (SUBSTR('a') printed a, LENGTH() printed a row). ALTER TABLE ... ADD (col) on an existing column printed "Table altered." and now raises ORA-01430.
 * Not closed (TODO.md): the count is checked when the call is evaluated, so a statement over an empty table is not refused (Oracle refuses at parse time); to_date('xx','yyyy') is ORA-01841 in Oracle, ORA-01861 here;
 * a character literal compared with a NUMBER column on an empty table raises ORA-01722 in Oracle only.
 * Discrimination (git stash -- src/database): 11 of 12 cases fail before; the witness (valid counts) passes either way.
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
const one = (expression: string) => sql(`SELECT ${expression} FROM dual;`);

describe('argument counts', () => {
  it('witness: valid counts still evaluate', async () => {
    expect(await one("SUBSTR('abc', 2)")).toContain('bc');
    expect(await one('NVL(NULL, 5)')).toContain('5');
    expect(await one('DECODE(1, 1, 7)')).toContain('7');
  });
  it.each([
    ["SUBSTR('a')", 'ORA-00938: not enough arguments for function'],
    ["SUBSTR('abc', 1, 1, 1)", 'ORA-00939: too many arguments for function'],
    ["ROUND(1, 2, 3)", 'ORA-00939: too many arguments for function'],
    ['DECODE(1, 1)', 'ORA-00938: not enough arguments for function'],
    ['COALESCE(1)', 'ORA-00938: not enough arguments for function'],
    ["TO_CHAR(1, '9', 'x', 'y')", 'ORA-00939: too many arguments for function'],
    ['LENGTH()', 'ORA-00909: invalid number of arguments'],
    ['NVL(1)', 'ORA-00909: invalid number of arguments'],
    ['MOD(1, 2, 3)', 'ORA-00909: invalid number of arguments'],
    ["CONCAT('a')", 'ORA-00909: invalid number of arguments'],
  ])('%s is refused', async (expression, error) => { expect(await one(expression)).toContain(error); });
});

describe('ALTER TABLE ADD', () => {
  it('an existing column is ORA-01430', async () => {
    const text = await sql('CREATE TABLE zadd (id NUMBER);', 'ALTER TABLE zadd ADD (id NUMBER);', 'ALTER TABLE zadd ADD (other NUMBER);');
    expect(text).toContain('ORA-01430: column being added already exists in table');
    expect(text).toContain('Table altered.');
  });
});
