/**
 * The definition of a foreign key against Oracle Database Free 23.26.4 (docker, batteries b102-b104): the referencing and referenced column lists must have the same length (ORA-02256), their types must be of the same family
 * (ORA-02267, checked before the key), the referenced columns must be a PRIMARY KEY or a UNIQUE key of the parent (ORA-02270), `references parent` without a list takes the parent's primary key (and enforces it), an unknown column of
 * either table is ORA-00904, an ADD CONSTRAINT identical to an existing foreign key is ORA-02275; the SYS_C names of the inline constraints of CREATE TABLE are allocated NOT NULL first, then CHECK, PRIMARY KEY, UNIQUE, FOREIGN KEY, each in column
 * order (which decides the order of `order by constraint_name` in USER_CONSTRAINTS).
 * Not closed (TODO.md): the real box reports ORA-02256 before ORA-00955 for a CREATE TABLE of an existing name with a bad foreign key, ORA-12988 for DROP COLUMN / SET UNUSED on a table owned by SYS, a foreign key to another schema's table
 * (the constraint keeps the table name only).
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (a valid foreign key) passes either way.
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

const PARENT = 'create table c##f1 (id number primary key, code varchar2(3) unique, nk number, w varchar2(5), x number(5));';
const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset pagesize 0 linesize 200\n${PARENT}\n${lines.join('\n')}\nEXIT\nEOF`);
const tagged = (out: string, tag: string) => out.split('\n').map(line => line.trimEnd()).filter(line => line.startsWith(`${tag}:`)).map(line => line.slice(tag.length + 1));

describe('foreign key definition', () => {
  it('witness: a valid foreign key, to a primary key and to a unique key', async () => {
    const out = await sql('create table c##f2 (a number references c##f1(id), b varchar2(3) references c##f1(code));');
    expect(out).toContain('Table created.');
    expect(out).not.toMatch(/ORA-/);
  });
  it('a referenced column that is neither primary nor unique is ORA-02270', async () => {
    expect(await sql('create table c##f2 (a number references c##f1(nk));')).toContain('ORA-02270: no matching unique or primary key for this column-list');
  });
  it('a type of another family is ORA-02267, before the key check', async () => {
    expect(await sql('create table c##f2 (a number references c##f1(w));')).toContain('ORA-02267: column type incompatible with referenced column type');
    expect(await sql('create table c##f2 (a varchar2(3) references c##f1(id));')).toContain('ORA-02267');
  });
  it('a different number of columns is ORA-02256', async () => {
    expect(await sql('create table c##f2 (a number, b number, foreign key (a, b) references c##f1(id));')).toContain('ORA-02256: number of referencing columns must match referenced columns');
  });
  it('an unknown column is ORA-00904, on either side', async () => {
    expect(await sql('create table c##f2 (a number references c##f1(zz));')).toContain('ORA-00904: "ZZ": invalid identifier');
    expect(await sql('create table c##f2 (a number);', 'alter table c##f2 add foreign key (b) references c##f1;')).toContain('ORA-00904: "B": invalid identifier');
  });
  it('references parent without a list takes the primary key and enforces it', async () => {
    const out = await sql('create table c##f2 (a number references c##f1);', 'insert into c##f2 values (2);');
    expect(out).toContain('ORA-02291');
  });
  it('ALTER TABLE ADD CONSTRAINT applies the same checks and refuses a duplicate', async () => {
    const out = await sql('create table c##f2 (a number);', 'alter table c##f2 add constraint f2fk foreign key (a) references c##f1(code);', 'alter table c##f2 add constraint f2fk2 foreign key (a) references c##f1(nk);', 'alter table c##f2 add constraint f2fk3 foreign key (a) references c##f1(id);', 'alter table c##f2 add constraint f2fk4 foreign key (a) references c##f1(id);');
    expect(out).toContain('ORA-02267');
    expect(out).toContain('ORA-02270');
    expect(out).toContain('ORA-02275: such a referential constraint already exists in the table');
  });
  it('the generated names follow NOT NULL, CHECK, PRIMARY KEY, UNIQUE, FOREIGN KEY', async () => {
    const out = await sql(
      'create table c##f2 (a number unique, b number references c##f1(id), c number not null, d number check (d > 0), e number primary key, f number not null, g number check (g > 1), h number references c##f1(id), i number unique);',
      "select 'n:' || constraint_type || ':' || nvl(search_condition_vc, 'x') from user_constraints where table_name = 'C##F2' and generated = 'GENERATED NAME' order by constraint_name;");
    expect(tagged(out, 'n')).toEqual(['C:"C" IS NOT NULL', 'C:"F" IS NOT NULL', 'C:d > 0', 'C:g > 1', 'P:x', 'U:x', 'U:x', 'R:x', 'R:x']);
  });
});
