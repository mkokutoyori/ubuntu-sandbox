/*
 * Measured on Oracle 19c EE 19.9 (q86): PL/SQL collection operators IS [NOT] EMPTY, MULTISET UNION/INTERSECT/EXCEPT
 * [ALL|DISTINCT], MEMBER OF, SUBMULTISET OF, collection equality, SET and CARDINALITY; BULK COLLECT INTO several
 * collections fills one column each; SQL%BULK_ROWCOUNT(i); TRIM beyond the count is ORA-06533. Before the fix 6 of 7
 * cases fail; the witness is the plain COUNT/FIRST/LAST line.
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


const lab = (...lines: string[]) => sql('create user c##z_f identified by x quota unlimited on users;', 'grant create session, create procedure, create table, create trigger to c##z_f;', 'connect c##z_f/x', ...lines);

const run = (...lines: string[]) => lab('set serveroutput on', 'declare', '  type nt is table of number;', '  a nt := nt(1,2,3);', '  r nt;', 'begin', ...lines, 'end;', '/');

describe('collection operators against 19c', () => {
  it('count first last (witness)', async () => {
    expect(await run("dbms_output.put_line(a.count||','||a.first||','||a.last);")).toContain('3,1,3');
  });
  it('is empty', async () => {
    const out = await run("a := nt(); dbms_output.put_line(case when a is empty then 'was-empty' else 'not' end);");
    expect(out).toContain('was-empty');
    expect(out).not.toContain('PLS-00103');
  });
  it('multiset operators', async () => {
    const out = await run('r := a multiset union nt(3,4); dbms_output.put_line(r.count);', 'r := a multiset except nt(2); dbms_output.put_line(r.count);', 'r := nt(1,2,3,3) multiset union distinct nt(3,4); dbms_output.put_line(r.count);', 'r := a multiset intersect nt(3,4,1); dbms_output.put_line(r.count);', 'r := set(nt(1,1,2)); dbms_output.put_line(r.count);');
    expect(out).toContain('5\n2\n4\n2\n2');
  });
  it('member of, submultiset, equality, cardinality', async () => {
    const out = await run("dbms_output.put_line(case when 2 member of a then 'mem' else 'no' end||case when nt(1,2) submultiset of a then 'sub' else 'nosub' end||case when nt(3,2,1) = a then 'eq' else 'ne' end||cardinality(a));");
    expect(out).toContain('memsubeq3');
  });
  it('bulk collect into two collections', async () => {
    const out = await lab('set serveroutput on', 'create table zt (id number, nm varchar2(10));', 'insert into zt values (1,\'a\');', 'insert into zt values (2,\'b\');', 'declare', '  type nt is table of number;', '  type tv is table of varchar2(10) index by pls_integer;', '  i nt; n tv;', 'begin', '  select id, nm bulk collect into i, n from zt order by id;', "  dbms_output.put_line(i.count||'/'||n.count||n(2));", 'end;', '/');
    expect(out).toContain('2/2b');
  });
  it('bulk_rowcount', async () => {
    const out = await lab('set serveroutput on', 'create table zt (id number);', 'insert into zt values (1);', 'declare', '  type nt is table of number;', '  i nt := nt(1,5);', 'begin', '  forall k in 1..2 delete from zt where id = i(k);', "  dbms_output.put_line(sql%bulk_rowcount(1)||':'||sql%bulk_rowcount(2));", 'end;', '/');
    expect(out).toContain('1:0');
  });
  it('trim beyond count', async () => {
    const out = await run("begin a.trim(5); exception when others then dbms_output.put_line(sqlerrm); end;");
    expect(out).toContain('ORA-06533: Subscript beyond count');
  });
});
