/*
 * Measured on Oracle 19c EE 19.9 (q103, q104, q105): ALTER TABLE ADD CONSTRAINT over rows that break it answers
 * ORA-02298 (foreign key), ORA-02299 (unique, even ENABLE NOVALIDATE, since the index must be built), ORA-02437
 * (primary key), ORA-01449 (primary key over a NULL column) and ORA-02293 (check) with the caret under the
 * constraint name; ENABLE NOVALIDATE and DISABLE on a check are accepted and the check is then enforced on new
 * values; MODIFY col NOT NULL over NULLs is ORA-02296 "(SYS.)", with NOVALIDATE it is accepted, leaves the column
 * nullable in USER_TAB_COLUMNS and tolerates the rows already NULL; MODIFY CONSTRAINT x VALIDATE on a missing
 * constraint is ORA-25129; the caret of ORA-02449 sits under the table name.
 * Before the fix 9 of 10 cases fail; the witnesses are a valid check added, and the NOT NULL enforced on insert.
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

const lab = (...lines: string[]) => sql('create user c##z_f identified by x quota unlimited on users;', 'grant create session, create procedure, create table, create trigger to c##z_f;', 'connect c##z_f/x', 'create table p (id number primary key);', 'create table c (id number, pid number, n number);', 'insert into c values (1,9,null);', 'insert into c values (1,9,null);', ...lines);

describe('ALTER TABLE ADD CONSTRAINT validation against 19c', () => {
  it('valid check (witness)', async () => {
    const out = await lab('alter table c add constraint ck check (id>0);', "select 'n='||count(*) from user_constraints where constraint_name='CK';");
    expect(out).toContain('n=1');
  });
  it('foreign key over orphans', async () => {
    const out = await lab('alter table c add constraint fk foreign key(pid) references p(id);');
    expect(out).toContain('ORA-02298: cannot validate (C##Z_F.FK) - parent keys not found');
    expect(out).toMatch(/\n {29}\*\n/);
  });
  it('unique over duplicates, even novalidate', async () => {
    const out = await lab('alter table c add constraint u unique(id);', 'alter table c add constraint u2 unique(id) enable novalidate;');
    expect(out.match(/ORA-02299: cannot validate \(C##Z_F\.U2?\) - duplicate keys found/g)?.length).toBe(2);
  });
  it('primary key over duplicates and NULLs', async () => {
    const out = await lab('alter table c add constraint pk primary key(id);', 'alter table c add constraint pk primary key(n);');
    expect(out).toContain('ORA-02437: cannot validate (C##Z_F.PK) - primary key violated');
    expect(out).toContain('ORA-01449: column contains NULL values; cannot alter to NOT NULL');
  });
  it('check over violating rows', async () => {
    const out = await lab('alter table c add constraint ck check (id<0);');
    expect(out).toContain('ORA-02293: cannot validate (C##Z_F.CK) - check constraint violated');
  });
  it('check novalidate is accepted and enforced on new values', async () => {
    const out = await lab('alter table c add constraint ck3 check (id<0) enable novalidate;', 'alter table c add constraint ck4 check (id<0) disable;', 'insert into c values (-1,null,1);', 'insert into c values (5,null,1);', "select 'v='||validated||':'||status from user_constraints where constraint_name='CK3';");
    expect(out).toContain('ORA-02290: check constraint (C##Z_F.CK3) violated');
    expect(out).toContain('v=NOT VALIDATED:ENABLED');
  });
  it('modify not null over NULLs', async () => {
    const out = await lab('alter table c modify n not null;');
    expect(out).toContain('ORA-02296: cannot enable (C##Z_F.) - null values found');
  });
  it('modify not null novalidate', async () => {
    const out = await lab('alter table c modify n not null novalidate;', 'update c set id=5;', 'update c set n=3;', 'insert into c values (2,null,null);', "select 'nullable='||nullable from user_tab_columns where table_name='C' and column_name='N';");
    expect(out).toContain('nullable=Y');
    expect(out).toContain('ORA-01400: cannot insert NULL into ("C##Z_F"."C"."N")');
    expect(out).toContain('2 rows updated.');
    expect(out).not.toContain('ORA-01407');
  });
  it('modify constraint validate on a missing constraint', async () => {
    const out = await lab('alter table c modify constraint nope validate;');
    expect(out).toContain('ORA-25129: cannot modify constraint (NOPE) - no such constraint');
  });
  it('drop table referenced by a foreign key', async () => {
    const out = await lab('alter table c add constraint fk foreign key(pid) references p(id) enable novalidate;', 'drop table p;');
    expect(out).toContain('ORA-02449');
    expect(out).toMatch(/\n {11}\*\nERROR at line 1:\nORA-02449/);
  });
});
