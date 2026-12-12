/**
 * ALTER TABLE MODIFY of a column type measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b78-b80: a type of another family on a column holding data is ORA-01439, a shorter length than the longest value is ORA-01441, a lower precision or scale on data is ORA-01440, a column in a CHECK constraint refuses a family change even when empty (ORA-01463), a second primary key is ORA-02260 before any name clash, ORA-02270 puts the caret on the first referenced column, COMMENT ON COLUMN of a missing table puts it on the name.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (a wider VARCHAR2 on data) passes either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x',
  'create table e (n number(10,2), s varchar2(10), g number, k number check (k > 0));', "insert into e values (123.45, 'abcdef', 7, 1);", 'commit;', ...lines);

describe('19c ALTER TABLE MODIFY of a type', () => {
  it('WITNESS: a wider VARCHAR2 on data', async () => {
    expect(await lab('alter table e modify s varchar2(20);')).toContain('Table altered.');
  });
  it('another family on data', async () => {
    expect(await lab('alter table e modify s number;')).toContain('alter table e modify s number\n' + ' '.repeat(21) + '*\nERROR at line 1:\nORA-01439: column to be modified must be empty to change datatype');
  });
  it('a shorter length than the longest value', async () => {
    expect(await lab('alter table e modify s varchar2(3);')).toContain('ORA-01441: cannot decrease column length because some value is too big');
  });
  it('a lower scale on data', async () => {
    expect(await lab('alter table e modify n number(10,1);')).toContain('ORA-01440: column to be modified must be empty to decrease precision or scale');
  });
  it('a constrained NUMBER from an unconstrained one', async () => {
    expect(await lab('alter table e modify g number(1);')).toContain('ORA-01440');
  });
  it('a CHECK constraint refuses a family change', async () => {
    expect(await lab('alter table e modify k varchar2(5);')).toContain('ORA-01463: cannot modify column datatype with current constraint(s)');
  });
  it('a second primary key beats a name clash', async () => {
    const out = await lab('alter table e add constraint pk primary key (g);', 'alter table e add constraint pk primary key (s);');
    expect(out).toContain('alter table e add constraint pk primary key (s)\n' + ' '.repeat(32) + '*\nERROR at line 1:\nORA-02260: table can have only one primary key');
  });
  it('COMMENT ON COLUMN of a missing table', async () => {
    expect(await lab("comment on column nope.x is 'y';")).toContain("comment on column nope.x is 'y'\n" + ' '.repeat(18) + '*\nERROR at line 1:\nORA-00942');
  });
});
