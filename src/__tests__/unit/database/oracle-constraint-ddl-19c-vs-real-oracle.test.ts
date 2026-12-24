/**
 * Constraint DDL measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b55: ADD CONSTRAINT PRIMARY KEY on an unknown column is ORA-00904 under that column (it was accepted and created a constraint on nothing), ENABLE CONSTRAINT of an unknown
 * name is ORA-02430 and DISABLE CONSTRAINT ORA-02431, and a foreign key to a missing table puts the caret under the referenced name in ALTER TABLE too.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (a valid primary key) passes either way.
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

const lab = (...lines: string[]) => sql('set linesize 200', 'create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', 'create table t(a number, b varchar2(10));', ...lines);
const caret = (statement: string, column: number, error: string) => `${statement}\n${' '.repeat(column)}*\nERROR at line 1:\n${error}`;

describe('constraint DDL', () => {
  it('WITNESS: a valid primary key is added', async () => {
    expect(await lab('alter table t add constraint c4 primary key (a);')).toContain('Table altered.');
  });
  it('a primary key on an unknown column is ORA-00904', async () => {
    expect(await lab('alter table t add constraint c4 primary key (zz);')).toContain(caret('alter table t add constraint c4 primary key (zz)', 45, 'ORA-00904: "ZZ": invalid identifier'));
  });
  it('a unique key reports the last unknown column', async () => {
    expect(await lab('alter table t add constraint c5 unique (a, y, z);')).toContain('ORA-00904: "Z": invalid identifier');
  });
  it('ENABLE and DISABLE of an unknown constraint', async () => {
    const out = await lab('alter table t enable constraint nosuch;', 'alter table t disable constraint nosuch;');
    expect(out).toContain('ORA-02430: cannot enable constraint (NOSUCH) - no such constraint');
    expect(out).toContain('ORA-02431: cannot disable constraint (NOSUCH) - no such constraint');
  });
  it('a foreign key to a missing table points at it', async () => {
    expect(await lab('alter table t add constraint c3 foreign key (a) references nosuch(a);')).toContain(caret('alter table t add constraint c3 foreign key (a) references nosuch(a)', 59, 'ORA-00942: table or view does not exist'));
  });
});
