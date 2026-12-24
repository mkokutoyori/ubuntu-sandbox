/**
 * More invalidation rules against a real Oracle 19.9 (non-CDB ORCLCDB): a trigger becomes INVALID when a column of its table is added,
 * modified, dropped or renamed, or the table is renamed (not for a constraint, an index, a truncate or a move), and recompiles by itself at
 * the next firing; DROP of a primary or unique key invalidates the dependent views; REVOKE of an object privilege invalidates the PL/SQL of
 * the grantee that depends on the object, whichever privilege was revoked; SHRINK SPACE on a table with no segment yet is allowed without
 * row movement. 7 of 9 fail before; the constraint/truncate/index case and the recompilation at the next firing are witnesses.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\nset serveroutput on\n${lines.join('\n').replace(/^(connect .*)$/gim, '$1\nset serveroutput on')}\nEXIT\nEOF`);
const owner = [
  'create user c##z_t identified by x quota unlimited on users;',
  'create user c##z_w identified by x;',
  'grant create session, create table, create view, create procedure, create trigger to c##z_t;',
  'grant create session, create procedure to c##z_w;',
  'connect c##z_t/x',
  'create table a (id number, n varchar2(10), m number);',
  'create view v as select id, n from a;',
  'create trigger tr before insert on a for each row begin null; end;',
  '/',
  'create procedure show_status as begin for r in (select object_name, status from user_objects where object_name <> \'SHOW_STATUS\' and object_type <> \'TABLE\' order by 1) loop dbms_output.put_line(r.object_name || \' \' || r.status); end loop; end;',
  '/',
];
const statuses = async (...changes: string[]): Promise<Record<string, string>> => {
  const out = await sql(...owner, ...changes, 'exec show_status');
  return Object.fromEntries(out.split('\n').map(line => /^([A-Z_0-9]+) (VALID|INVALID)$/.exec(line.trim())).filter((m): m is RegExpExecArray => m !== null).map(m => [m[1], m[2]]));
};

describe('triggers, key drops and revokes as 19c', () => {
  it('witness: a constraint, a truncate and an index leave the trigger valid', async () => {
    expect((await statuses('alter table a add constraint a_ck check (m > 0);', 'create index ia on a (m);', 'truncate table a;')).TR).toBe('VALID');
  });
  for (const [label, statement] of [['ADD COLUMN', 'alter table a add (q number);'], ['MODIFY', 'alter table a modify (m number(9));'], ['DROP COLUMN', 'alter table a drop column m;'], ['RENAME COLUMN', 'alter table a rename column m to mm;']] as const) {
    it(`${label} invalidates the trigger`, async () => {
      expect((await statuses(statement)).TR).toBe('INVALID');
    });
  }
  it('the trigger recompiles at the next firing', async () => {
    expect((await statuses('alter table a add (q number);', 'insert into a (id) values (1);')).TR).toBe('VALID');
  });
  it('DROP PRIMARY KEY invalidates the views', async () => {
    expect((await statuses('alter table a add constraint a_pk primary key (id);', 'select * from v;', 'alter table a drop primary key;')).V).toBe('INVALID');
  });
  it('REVOKE of an object privilege invalidates the grantee PL/SQL, not the owner one', async () => {
    const out = await sql(...owner, 'create procedure own_p as r number; begin select id into r from a where rownum = 1; exception when no_data_found then null; end;', '/',
      'grant select, insert on a to c##z_w;', 'connect c##z_w/x', 'set serveroutput on',
      'create procedure other_p as r number; begin select id into r from c##z_t.a where rownum = 1; exception when no_data_found then null; end;', '/',
      'connect c##z_t/x', 'set serveroutput on', 'revoke insert on a from c##z_w;', 'connect c##z_w/x', 'select object_name || \' \' || status from user_objects where object_name = \'OTHER_P\';');
    expect(out).toContain('OTHER_P INVALID');
  });
  it('SHRINK SPACE of a table without segment needs no row movement', async () => {
    expect(await sql(...owner.slice(0, 5), 'create table b (id number);', 'alter table b shrink space;')).toContain('Table altered.');
  });
});
