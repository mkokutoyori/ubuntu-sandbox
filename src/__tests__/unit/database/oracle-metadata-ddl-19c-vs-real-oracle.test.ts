/*
 * DBMS_METADATA against Oracle 19c 19.9 (battery q245): the expression of a
 * function-based index quotes its columns (UPPER("B")); a constraint-backed
 * index carries no COMPUTE STATISTICS; a view with check option prints its
 * stored text only; a unit header puts a space before its argument list;
 * an unknown object type is ORA-31600 and a missing object ORA-31603, both
 * with the DBMS_METADATA ORA-06512 trace and the fetch-time ERROR: block;
 * GET_DEPENDENT_DDL('INDEX', table) lists the indexes of the table.
 * 5 of 6 cases fail before the fix; the witness (table DDL is returned) passes
 * either way.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

describe('DBMS_METADATA 19c', () => {
  const lab = 'set long 2000\ncreate user u1 identified by u1 quota unlimited on users;\ncreate table u1.t (a number primary key, b varchar2(20));\ncreate index u1.ti on u1.t(b);\ncreate unique index u1.tu on u1.t(upper(b));\ncreate view u1.v1 as select a, b from u1.t with check option;\ncreate procedure u1.p1(n in number) is begin null; end;\n/\n';
  it('witness: table DDL is returned', async () => {
    const out = await sql(lab + "select dbms_metadata.get_ddl('TABLE','T','U1') from dual;");
    expect(out).toContain('CREATE TABLE "U1"."T"');
  });
  it('function-based index quotes its column', async () => {
    const out = await sql(lab + "select dbms_metadata.get_ddl('INDEX','TU','U1') from dual;");
    expect(out).toContain('(UPPER("B"))');
  });
  it('constraint-backed index has no COMPUTE STATISTICS', async () => {
    const out = await sql(lab + "select dbms_metadata.get_dependent_ddl('INDEX','T','U1') from dual;");
    expect(out).toMatch(/ON "U1"\."T" \("A"\)\n  PCTFREE 10 INITRANS 2 MAXTRANS 255\n/);
    expect(out).toContain('"TI" ON "U1"."T" ("B")');
  });
  it('view with check option prints stored text only', async () => {
    const out = await sql(lab + "select dbms_metadata.get_ddl('VIEW','V1','U1') from dual;");
    expect(out).not.toContain('CONSTRAINT');
  });
  it('procedure header has a space before the arguments', async () => {
    const out = await sql(lab + "select dbms_metadata.get_ddl('PROCEDURE','P1','U1') from dual;");
    expect(out).toContain('"U1"."P1" (n in number)');
  });
  it('missing object and bogus type', async () => {
    const out = await sql(lab + "select dbms_metadata.get_ddl('TABLE','NOPE','U1') from dual;\nselect dbms_metadata.get_ddl('BOGUS','T') from dual;");
    expect(out).toContain('ORA-31603: object "NOPE" of type TABLE not found in schema "U1"');
    expect(out).toContain('ORA-06512: at "SYS.DBMS_METADATA", line 9734');
    expect(out).toContain('ORA-31600: invalid input value BOGUS for parameter OBJECT_TYPE in function GET_DDL');
    expect(out).not.toContain('ERROR at line 1');
  });
});
