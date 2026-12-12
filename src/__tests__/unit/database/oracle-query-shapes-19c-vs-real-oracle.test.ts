/**
 * Query shapes measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b61: FOR UPDATE OF an unknown column is ORA-00904 (caret under the column), a set operation whose branches differ by CHAR/NUMBER is ORA-01790 (caret under the first branch's item),
 * ORDER BY a column name after a UNION of `select *` is ORA-00904, and rows of a query with an analytic function and no ORDER BY come out in the order of the (first) window.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (ORDER BY on a named column of a UNION) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', 'create table a (id number primary key, v varchar2(10));', "insert into a values (1,'a');", "insert into a values (2,'b');", 'commit;', ...lines);

describe('19c query shapes', () => {
  it('WITNESS: ORDER BY a named column of a UNION works', async () => {
    expect(await lab('select id from a union select id from a order by id;')).toContain('ID\n--');
  });
  it('FOR UPDATE OF an unknown column', async () => {
    expect(await lab('select * from a for update of nosuch;')).toContain('select * from a for update of nosuch\n                              *\nERROR at line 1:\nORA-00904: "NOSUCH": invalid identifier');
  });
  it('UNION of a NUMBER and a CHAR', async () => {
    expect(await lab('select id from a union select v from a;')).toContain('select id from a union select v from a\n       *\nERROR at line 1:\nORA-01790: expression must have same datatype as corresponding expression');
  });
  it('ORDER BY after a UNION of select *', async () => {
    expect(await lab('select * from a union select * from a order by id;')).toContain('ORA-00904: "ID": invalid identifier');
  });
  it('analytic function without ORDER BY keeps the window order', async () => {
    expect(await lab('select row_number() over (order by id desc) rn, id from a;')).toMatch(/1\s+2\n\s+2\s+1/);
  });
});
