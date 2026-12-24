/*
 * Measured on Oracle 19c EE 19.9 (q88, q89, q90): DML ... RETURNING ... [BULK COLLECT] INTO in PL/SQL (static and
 * EXECUTE IMMEDIATE ... RETURNING INTO), OPEN cursor FOR 'text' USING, EXECUTE IMMEDIATE of a block with an OUT
 * bind, ORA-01006 / ORA-01008 on a wrong number of binds, a failed OPEN leaving the variable to re-raise on FETCH,
 * a function returning SYS_REFCURSOR, and PRINT of a REFCURSOR bind. Before the fix 9 of 10 cases fail; the witness
 * is the row count of an EXECUTE IMMEDIATE insert.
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

const t = (...lines: string[]) => lab('set serveroutput on', 'create table zt (id number, nm varchar2(10));', "insert into zt values (1,'a');", ...lines);

const block = (...lines: string[]) => t('declare', '  s varchar2(10); i number; rc sys_refcursor;', '  type nt is table of number;', '  l nt;', 'begin', ...lines, 'end;', '/');

describe('returning, dynamic SQL and ref cursors against 19c', () => {
  it('execute immediate row count (witness)', async () => {
    expect(await block("execute immediate 'insert into zt values (2, ''b'')'; dbms_output.put_line('rc='||sql%rowcount);")).toContain('rc=1');
  });
  it('static returning into', async () => {
    const out = await block("update zt set nm = 'b' where id = 1 returning nm into s; dbms_output.put_line(s);", "insert into zt values (3,'d') returning id, nm into i, s; dbms_output.put_line(i||s||sql%rowcount);");
    expect(out).toContain('b\n3d1');
  });
  it('returning bulk collect into', async () => {
    const out = await block("delete from zt returning id bulk collect into l; dbms_output.put_line('n='||l.count);");
    expect(out).toContain('n=1');
  });
  it('execute immediate returning into', async () => {
    expect(await block("execute immediate 'update zt set nm = :1 where id = :2 returning nm into :3' using 'k', 1 returning into s; dbms_output.put_line('s='||s);")).toContain('s=k');
  });
  it('open for text using', async () => {
    expect(await block("open rc for 'select count(*) from zt where id > :1' using 0; fetch rc into i; dbms_output.put_line(\'cnt=\'||i);".replace(/\\'/g, "''"))).toContain('cnt=1');
  });
  it('execute immediate block with out bind', async () => {
    expect(await block("execute immediate 'begin :1 := 5; end;' using out i; dbms_output.put_line('i='||i);")).toContain('i=5');
  });
  it('bind count errors', async () => {
    const out = await block("begin execute immediate 'select :1 from dual' using 1, 2; exception when others then dbms_output.put_line(sqlerrm); end;", "begin execute immediate 'select :1, :2 from dual' using 1; exception when others then dbms_output.put_line(sqlerrm); end;");
    expect(out).toContain('ORA-01006: bind variable does not exist\nORA-01008: not all variables bound');
  });
  it('fetch after a failed open re-raises', async () => {
    const out = await block("begin open rc for 'select * from nonexist'; exception when others then null; end;", "begin fetch rc into i; exception when others then dbms_output.put_line(\'f:\'||sqlerrm); end;".replace(/\\'/g, "''"));
    expect(out).toContain('f:ORA-00942');
  });
  it('function returning a ref cursor', async () => {
    const out = await t('declare', '  rc sys_refcursor; v number;', '  function f return sys_refcursor is r sys_refcursor; begin open r for select id from zt; return r; end;', 'begin', '  rc := f; fetch rc into v; dbms_output.put_line(v||rc%rowcount); close rc;', 'end;', '/');
    expect(out).toContain('11');
  });
  it('print of a refcursor bind', async () => {
    const out = await t('set pagesize 50', 'var c refcursor', 'begin open :c for select id, nm from zt; end;', '/', 'print c');
    expect(out).toMatch(/ID NM\n-+ -+\n\s+1 a/);
  });
});
