/**
 * Column resolution measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b47: ORA-00904 names the LAST unresolved identifier of the statement in text order (select x, a, y -> Y, select x from t where y = 1 -> Y,
 * select a from t order by x, y -> Y, insert into t(a, x, y) -> Y, update t set x = 1, y = 2 -> Y), the caret under it, and the names are resolved before any row is read (an UPDATE with an unknown column on an empty table is refused).
 * Discrimination (git stash -- src/database): 5 of 7 cases fail before; the witness and the SELECT list case (x, a, y); (the first unresolved name is also the last) pass either way.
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

const lab = (...lines: string[]) => sql('set linesize 200', 'create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', 'create table t(a number, b number);', ...lines);
const caret = (statement: string, column: number, name: string) => `${statement}\n${' '.repeat(column)}*\nERROR at line 1:\nORA-00904: "${name}": invalid identifier`;

describe('column resolution', () => {
  it('WITNESS: resolvable names run', async () => {
    expect(await lab('select a, b from t;')).toContain('no rows selected');
  });
  it('the last unresolved name of the select list is reported', async () => {
    expect(await lab('select x, a, y from t;')).toContain(caret('select x, a, y from t', 13, 'Y'));
  });
  it('WHERE comes after the select list', async () => {
    expect(await lab('select x from t where y = 1;')).toContain(caret('select x from t where y = 1', 22, 'Y'));
  });
  it('ORDER BY comes last', async () => {
    expect(await lab('select a from t order by x, y;')).toContain(caret('select a from t order by x, y', 28, 'Y'));
  });
  it('an INSERT column list reports its last unknown column', async () => {
    expect(await lab('insert into t(a, x, y) values (1, 2, 3);')).toContain(caret('insert into t(a, x, y) values (1, 2, 3)', 20, 'Y'));
  });
  it('an UPDATE assignment list reports its last unknown column', async () => {
    expect(await lab('update t set x = 1, y = 2;')).toContain(caret('update t set x = 1, y = 2', 20, 'Y'));
  });
  it('an UPDATE on an empty table still resolves its names', async () => {
    expect(await lab('update t set a = 1 where x = 1 and y = 2;')).toContain(caret('update t set a = 1 where x = 1 and y = 2', 35, 'Y'));
  });
});
