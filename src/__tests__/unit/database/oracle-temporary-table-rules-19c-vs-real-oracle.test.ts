/**
 * Temporary tables and IOT primary keys against a real Oracle 19.9 (non-CDB ORCLCDB): ALTER TABLE of a global temporary table that holds
 * rows in the session is ORA-14450 (caret at the statement start); a foreign key REFERENCING a temporary table is ORA-14454 at the parent
 * name, and a foreign key ON a temporary table (CREATE or ADD CONSTRAINT) is ORA-14455; the unnamed primary key of an index-organized
 * table is named after its SYS_IOT_TOP_n index; DROP COLUMN of a column that does not exist is ORA-00904 even for SYS (ORA-12988 only
 * once the column exists). 6 of 8 fail before; ALTER of an empty temporary table and a named IOT key are witnesses.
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
const setup = 'create user c##z_t identified by x quota unlimited on users;\ngrant create session, create table to c##z_t;\nconnect c##z_t/x\ncreate global temporary table g (id number primary key, n varchar2(5)) on commit preserve rows;\ncreate table t (a number primary key);';

describe('temporary tables and IOT keys as 19c', () => {
  it('witness: ALTER of an empty temporary table works', async () => {
    expect(await sql(setup, 'alter table g add (x number);')).toContain('Table altered.');
  });
  it('ALTER of a temporary table holding rows is ORA-14450 at the statement start', async () => {
    const out = await sql(setup, "insert into g values (1, 'a');", 'alter table g add (x number);');
    expect(out).toContain('ORA-14450');
    const lines = out.split('\n');
    expect(lines[lines.findIndex(l => l.startsWith('alter table g add')) + 1].indexOf('*')).toBe(0);
  });
  it('a foreign key referencing a temporary table is ORA-14454 at the parent name', async () => {
    const out = await sql(setup, 'create table f (a number references g(id));');
    expect(out).toContain('ORA-14454');
    const lines = out.split('\n');
    expect(lines[lines.findIndex(l => l.startsWith('create table f')) + 1].indexOf('*')).toBe('create table f (a number references '.length);
  });
  it('a foreign key on a temporary table at CREATE is ORA-14455', async () => {
    expect(await sql(setup, 'create global temporary table g2 (a number references t(a));')).toContain('ORA-14455');
  });
  it('a foreign key added to a temporary table is ORA-14455', async () => {
    expect(await sql(setup, 'create global temporary table g3 (a number);', 'alter table g3 add constraint fk3 foreign key (a) references t(a);')).toContain('ORA-14455');
  });
  it('the unnamed primary key of an IOT is named after the SYS_IOT_TOP index', async () => {
    const out = await sql(setup, 'create table i (id number primary key, v number) organization index;', "select case when constraint_name = index_name then 'SAMENAME' else 'DIFFERENT' end from user_constraints where table_name = 'I' and constraint_type = 'P';");
    expect(out).toContain('SAMENAME');
  });
  it('witness: a named IOT key keeps its name', async () => {
    const out = await sql(setup, 'create table j (id number, constraint pk_j primary key (id)) organization index;', "select constraint_name from user_constraints where table_name = 'J';");
    expect(out).toContain('PK_J');
  });
  it('DROP COLUMN of a missing column on SYS is ORA-00904', async () => {
    const out = await server.executeCommand("sqlplus -s / as sysdba <<'EOF'\ncreate table c##z_s (a number);\nalter table c##z_s drop column nope;\nEXIT\nEOF");
    expect(out).toContain('ORA-00904');
  });
});
