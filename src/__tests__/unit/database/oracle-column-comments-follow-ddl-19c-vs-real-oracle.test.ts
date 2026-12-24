/**
 * Measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b134: a column comment follows ALTER TABLE ... RENAME COLUMN (the simulator lost it), and a dropped column takes its comment with it, so a column added again under the same name has none.
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (a comment survives RENAME TO of the table) passes either way.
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
const comments = (table: string) => `select column_name || ':' || nvl(comments,'-') from user_col_comments where table_name='${table}' order by column_name;`;
const lab = ['create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', 'create table c##z_c (id number, a number, b number);', "comment on column c##z_c.a is 'about a';", "comment on column c##z_c.b is 'about b';"];

describe('19c column comments and DDL', () => {
  it('WITNESS: a comment survives RENAME TO of the table', async () => {
    expect(await sql(...lab, 'alter table c##z_c rename to c##z_c9;', comments('C##Z_C9'))).toContain('A:about a');
  });

  it('a comment follows RENAME COLUMN', async () => {
    const out = await sql(...lab, 'alter table c##z_c rename column b to bb;', comments('C##Z_C'));
    expect(out).toContain('BB:about b');
    expect(out).toContain('ID:-');
  });

  it('a dropped column takes its comment, a column added again has none', async () => {
    const out = await sql(...lab, 'alter table c##z_c drop column a;', 'alter table c##z_c add a number;', comments('C##Z_C'));
    expect(out).toContain('A:-');
    expect(out).not.toContain('about a');
  });
});
