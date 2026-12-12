/**
 * Column defaults and identity measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b65: a refused INSERT into a GENERATED ALWAYS identity column does not consume the sequence of another column's DEFAULT (the check precedes the defaults) and its caret is under the identity column in the list,
 * DATA_DEFAULT of a sequence default is "OWNER"."SEQ"."NEXTVAL", and a DEFAULT that names a column or an unknown name is ORA-00904 at that name.
 * Discrimination (git stash -- src/database): 3 of 5 cases fail before; the witness (a plain default) passes either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create sequence to c##z_t;', 'connect c##z_t/x', ...lines);

describe('19c defaults and identity', () => {
  it('WITNESS: a constant default applies', async () => {
    expect(await lab('create table t (a number default 7);', 'insert into t values (default);', 'select a from t;')).toContain('         7');
  });
  it('a refused identity insert does not consume the default sequence', async () => {
    const out = await lab('create sequence s;', 'create table t (id number default s.nextval, n number generated always as identity);', 'insert into t (id, n) values (1, 2);', 'insert into t (id) values (default);', 'select id from t;');
    expect(out).toContain('ORA-32795: cannot insert into a generated always identity column');
    expect(out).toMatch(/ID\n-+\n\s+1\n/);
  });
  it('the caret is under the identity column of the list', async () => {
    expect(await lab('create table t (id number, n number generated always as identity);', 'insert into t (id, n) values (1, 2);')).toContain('insert into t (id, n) values (1, 2)\n' + ' '.repeat(19) + '*');
  });
  it('DATA_DEFAULT of a sequence default', async () => {
    expect(await lab('create sequence s;', 'create table t (id number default s.nextval);', "select data_default from user_tab_columns where table_name='T';")).toContain('"C##Z_T"."S"."NEXTVAL"');
  });
  it('a DEFAULT naming a column is ORA-00904', async () => {
    expect(await lab('create table t (a number, b number default a);')).toContain('create table t (a number, b number default a)\n' + ' '.repeat(43) + '*\nERROR at line 1:\nORA-00904: "A": invalid identifier');
  });
});
