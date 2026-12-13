/**
 * Battery b166 against Oracle Database 19c 19.9 (docker, non-CDB): RENAME answers "Table renamed." for a view (which becomes INVALID) and a private synonym, as for a table and a sequence;
 * the new name is refused with ORA-00955 for ANY object of the schema (caret under the new name); USER_COL_COMMENTS lists the columns of a view.
 * Discrimination (git stash -- src/database): 5 of 7 cases fail before; the witnesses (table rename, unknown object) pass either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create view, create synonym, create sequence to c##z_t;', 'connect c##z_t/x',
  'create table a (id number primary key, n varchar2(10));', 'create view v1 as select id, n from a;', 'create synonym s1 for a;', 'create sequence sq1;', ...lines);

describe('19c RENAME of every object kind', () => {
  it('WITNESS: a table is renamed', async () => {
    expect(await lab('rename a to a2;')).toContain('Table renamed.');
  });
  it('WITNESS: an unknown object is ORA-04043', async () => {
    expect(await lab('rename zz to zz2;')).toContain('ORA-04043: object ZZ does not exist');
  });
  it('a view is renamed and becomes INVALID', async () => {
    const out = await lab('rename v1 to v2;', "select object_name || '|' || status from user_objects where object_type = 'VIEW';");
    expect(out).toContain('Table renamed.');
    expect(out).toContain('V2|INVALID');
  });
  it('a synonym is renamed and still resolves', async () => {
    const out = await lab('rename s1 to s2;', 'select count(*) from s2;', "select synonym_name from user_synonyms;");
    expect(out).toContain('Table renamed.');
    expect(out).toContain('S2');
    expect(out).not.toContain('ORA-');
  });
  it('the new name used by a view is ORA-00955 with the caret under it', async () => {
    const statement = 'rename a to v1';
    expect(await lab(`${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf('v1'))}*\nERROR at line 1:\nORA-00955: name is already used by an existing object`);
  });
  it('the new name used by a synonym or a sequence is ORA-00955', async () => {
    const out = await lab('rename v1 to s1;', 'rename sq1 to a;');
    expect(out.match(/ORA-00955/g)?.length).toBe(2);
  });
  it('USER_COL_COMMENTS lists the columns of a view', async () => {
    const out = await lab("comment on column v1.id is 'vid';", "select column_name || '|' || comments from user_col_comments where table_name = 'V1' and comments is not null;");
    expect(out).toContain('ID|vid');
  });
});
