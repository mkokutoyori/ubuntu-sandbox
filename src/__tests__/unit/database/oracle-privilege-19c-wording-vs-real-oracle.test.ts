/**
 * Battery b164/b165 against Oracle Database 19c 19.9 (docker, non-CDB): object privileges answer ORA-01031 (ORA-41900 is 23ai only), with the caret under the table name after the schema dot;
 * GRANT SELECT (col) is ORA-00969 with the caret at the parenthesis (only INSERT, UPDATE and REFERENCES take columns); an UPDATE or DELETE with a WHERE needs table-level SELECT.
 * Discrimination (git stash -- src/database): 5 of 7 cases fail before; the witnesses (the lab is built, update(m) alone lets an unconditional update through) pass either way.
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

const lab = (...lines: string[]) => sql('create user c##z_a identified by x quota unlimited on users;', 'create user c##z_b identified by x;', 'grant create session, create table to c##z_a;', 'grant create session to c##z_b;',
  'connect c##z_a/x', 'create table t (id number, m number);', 'insert into t values (1, 2);', 'commit;', ...lines);

describe('19c object privilege wording', () => {
  it('WITNESS: the owner reads its table', async () => {
    expect(await lab('select id from t;')).toContain('1');
  });
  it('select without privilege is ORA-01031 under the table name', async () => {
    const statement = 'select * from c##z_a.t';
    expect(await lab('grant insert on t to c##z_b;', 'connect c##z_b/x', `${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf('.t') + 1)}*\nERROR at line 1:\nORA-01031: insufficient privileges`);
  });
  it('insert and delete without privilege are ORA-01031', async () => {
    const out = await lab('grant select on t to c##z_b;', 'connect c##z_b/x', 'insert into c##z_a.t values (3, 4);', 'delete from c##z_a.t;');
    expect(out.match(/ORA-01031: insufficient privileges/g)?.length).toBe(2);
    expect(out).not.toContain('ORA-41900');
  });
  it('update of another column than the granted one is ORA-01031', async () => {
    const out = await lab('grant update (m) on t to c##z_b;', 'connect c##z_b/x', 'update c##z_a.t set id = 5;');
    expect(out).toContain('ORA-01031: insufficient privileges');
  });
  it('WITNESS: update of the granted column alone passes', async () => {
    const out = await lab('grant update (m) on t to c##z_b;', 'connect c##z_b/x', 'update c##z_a.t set m = 5;');
    expect(out).toContain('1 row updated.');
  });
  it('update with a WHERE needs table-level SELECT', async () => {
    const out = await lab('grant update on t to c##z_b;', 'connect c##z_b/x', 'update c##z_a.t set m = 5 where id = 1;', 'delete from c##z_a.t where id = 1;');
    expect(out.match(/ORA-01031: insufficient privileges/g)?.length).toBe(2);
  });
  it('a column list on SELECT is ORA-00969 with the caret at the parenthesis', async () => {
    const statement = 'grant select (id) on t to c##z_b';
    expect(await lab(`${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf('('))}*\nERROR at line 1:\nORA-00969: missing ON keyword`);
  });
});
