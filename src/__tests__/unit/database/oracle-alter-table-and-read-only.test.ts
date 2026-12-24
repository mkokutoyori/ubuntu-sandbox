/**
 * ALTER TABLE and read-only tables against Oracle Database Free 23.26.4 (docker), b179-b180 batteries: SET UNUSED and DROP UNUSED COLUMNS on a table owned by SYS are ORA-12988 like DROP COLUMN, a read-only
 * table refuses MERGE as it refuses INSERT, UPDATE and DELETE, ORA-12081 carries its caret under the table name, and ORA-02293 under the constraint name.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (a plain INSERT) passes either way.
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
const READ_ONLY = ['create table c##z_t (id number, w number);', 'alter table c##z_t read only;'];
const refusal = (statement: string, caret: number, message: string) => `${statement}\n${' '.repeat(caret)}*\nERROR at line 1:\n${message}`;
const READ_ONLY_MESSAGE = 'ORA-12081: update operation not allowed on table "SYS"."C##Z_T"';

describe('alter table and read-only tables', () => {
  it('WITNESS: a plain INSERT', async () => {
    expect(await sql('create table c##z_t (id number);', 'insert into c##z_t values (1);')).toContain('1 row created.');
  });
  it('SET UNUSED on a SYS table is ORA-12988', async () => {
    expect(await sql('create table c##z_t (id number, w number);', 'alter table c##z_t set unused (w);')).toContain(refusal('alter table c##z_t set unused (w)', 0, 'ORA-12988: cannot drop column from table owned by SYS'));
  });
  it('DROP UNUSED COLUMNS on a SYS table is ORA-12988', async () => {
    expect(await sql('create table c##z_t (id number, w number);', 'alter table c##z_t drop unused columns;')).toContain('ORA-12988: cannot drop column from table owned by SYS');
  });
  it('INSERT into a read-only table points at the table', async () => {
    expect(await sql(...READ_ONLY, 'insert into c##z_t (id) values (9);')).toContain(refusal('insert into c##z_t (id) values (9)', 12, READ_ONLY_MESSAGE));
  });
  it('UPDATE of a read-only table points at the table', async () => {
    expect(await sql(...READ_ONLY, 'update c##z_t set id = 2;')).toContain(refusal('update c##z_t set id = 2', 7, READ_ONLY_MESSAGE));
  });
  it('MERGE into a read-only table is refused', async () => {
    expect(await sql(...READ_ONLY, 'merge into c##z_t t using dual on (1=1) when matched then update set id = 3;')).toContain(refusal('merge into c##z_t t using dual on (1=1) when matched then update set id = 3', 11, READ_ONLY_MESSAGE));
  });
  it('ENABLE of a violated check constraint points at the constraint', async () => {
    const out = await sql('create table c##z_t (id number);', 'alter table c##z_t add constraint c##z_ck check (id > 0);', 'alter table c##z_t disable constraint c##z_ck;', 'insert into c##z_t values (-1);', 'alter table c##z_t enable constraint c##z_ck;');
    expect(out).toContain(refusal('alter table c##z_t enable constraint c##z_ck', 37, 'ORA-02293: cannot validate (SYS.C##Z_CK) - check constraint violated'));
  });
});
