/*
 * Measured on Oracle 19c EE 19.9 (batteries b217, b218), same statements on both sides:
 * ALTER TABLE: MODIFY ... NULL on a nullable column ORA-01451 and NOT NULL on a NOT NULL one ORA-01442; duplicate
 * names in an ADD list ORA-00957 and an existing one ORA-01430 (nothing of the list is applied); DROP / SET UNUSED
 * lists are validated before any drop (the LAST unknown name is reported, duplicates ORA-00957, all columns
 * ORA-12983); RENAME COLUMN onto an existing name ORA-00957; ADD CONSTRAINT CHECK over rows whose conversion fails
 * ORA-00604 + ORA-01722; stray word after the table name ORA-01735; "add" alone ORA-00904 with an empty name.
 * Column types: precision/scale/length limits ORA-01727, 01728, 01724, 01723, 00910 with the caret under the
 * argument (after it for 0), unknown type ORA-00902, missing type ORA-02263 spelled "datatype" in 19c.
 * DML on a read only table: ORA-12081 caret under the table name after the qualifier.
 * Before the fix 14 of 16 cases fail; the witnesses are the valid MODIFY (witness) and RENAME COLUMN onto an existing name.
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


const tableOf = (...lines: string[]) => sql('create user c##z_u identified by x quota unlimited on users;', 'create table c##z_u.t (a number not null, b varchar2(5), c number, d number);', ...lines);
const caretOf = (out: string, start: string) => { const lines = out.split('\n'); const at = lines.findIndex(line => line.startsWith(start)); return lines[at + 1].indexOf('*'); };

describe('ALTER TABLE and column types against 19c', () => {
  it('valid modify (witness)', async () => {
    expect(await tableOf('alter table c##z_u.t modify (b not null);')).toContain('Table altered.');
  });
  it('NULL / NOT NULL redundancy', async () => {
    const out = await tableOf('alter table c##z_u.t modify (b null);', 'alter table c##z_u.t modify (a not null);');
    expect(out).toContain('ORA-01451: column to be modified to NULL cannot be modified to NULL');
    expect(out).toContain('ORA-01442: column to be modified to NOT NULL is already NOT NULL');
  });
  it('ADD list: duplicate and existing names, atomic', async () => {
    const duplicate = 'alter table c##z_u.t add (e number, f number, e number);';
    const out = await tableOf(duplicate, 'alter table c##z_u.t add (g number, a number);', "select count(*) n from dba_tab_columns where owner = 'C##Z_U' and column_name in ('E','F','G');");
    expect(out).toContain('ORA-00957: duplicate column name');
    expect(caretOf(out, 'alter table c##z_u.t add (e')).toBe(duplicate.lastIndexOf('e number'));
    expect(out).toContain('ORA-01430: column being added already exists in table');
    expect(out).toMatch(/\n\s*0\n/);
  });
  it('DROP lists', async () => {
    const out = await tableOf('alter table c##z_u.t drop (x1, x2);', 'alter table c##z_u.t drop (a, x2);', 'alter table c##z_u.t drop (b, b);', 'alter table c##z_u.t drop (a, b, c, d);', 'alter table c##z_u.t set unused (a, b, c, d);');
    expect(out.match(/ORA-00904: "X2": invalid identifier/g)).toHaveLength(2);
    expect(out).toContain('ORA-00957: duplicate column name');
    expect(out.match(/ORA-12983: cannot drop all columns in a table/g)).toHaveLength(2);
    expect(await sql("select count(*) n from dba_tab_columns where owner = 'C##Z_U'")).not.toContain('ORA-');
  });
  it('RENAME COLUMN onto an existing name', async () => {
    expect(await tableOf('alter table c##z_u.t rename column a to b;')).toContain('ORA-00957: duplicate column name');
  });
  it('CHECK over rows that do not convert', async () => {
    const out = await tableOf("insert into c##z_u.t values (1, 'abcde', 1, 1);", 'alter table c##z_u.t add constraint k check (b > 0);');
    expect(out).toContain('ORA-00604: error occurred at recursive SQL level 1\nORA-01722: invalid number');
  });
  it('stray word and bare ADD', async () => {
    const out = await tableOf('alter table c##z_u.t nosuchclause;', 'alter table c##z_u.t add;');
    expect(out).toContain('ORA-01735: invalid ALTER TABLE option');
    expect(out).toContain('ORA-00904: : invalid identifier');
  });
  it.each([
    ['number(0)', 'ORA-01727', 8],
    ['number(39)', 'ORA-01727', 7],
    ['number(5,200)', 'ORA-01728', 9],
    ['float(200)', 'ORA-01724', 6],
    ['varchar2(0)', 'ORA-01723', 10],
    ['varchar2(4001)', 'ORA-00910', 9],
    ['raw(2001)', 'ORA-00910', 4],
  ])('column type %s', async (type, code, offset) => {
    const statement = `alter table c##z_u.t add (x ${type});`;
    const out = await tableOf(statement);
    expect(out).toContain(code);
    expect(caretOf(out, 'alter table c##z_u.t add (x')).toBe('alter table c##z_u.t add (x '.length + offset);
  });
  it('unknown type and missing type', async () => {
    const out = await tableOf('create table c##z_u.t2 (x nosuchtype);', 'create table c##z_u.t3 (x);');
    expect(out).toContain('ORA-00902: invalid datatype');
    expect(out).toContain('ORA-02263: need to specify the datatype for this column');
  });
  it('read only table', async () => {
    const statement = 'insert into c##z_u.t(a) values (2);';
    const out = await tableOf('alter table c##z_u.t read only;', statement);
    expect(caretOf(out, 'insert into c##z_u.t')).toBe(statement.indexOf('t(a)'));
  });
});
