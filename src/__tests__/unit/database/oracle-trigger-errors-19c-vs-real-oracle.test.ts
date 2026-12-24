/**
 * Trigger errors (measured on Oracle 19c, ora19, battery b206): FOLLOWS a trigger of another timing point is ORA-25022 with the
 * caret under the new trigger's name (the simulator's second FOLLOWS parser did not accept `#` or `$` in a name, so the clause
 * was never read), an error raised by a trigger during a DML statement puts the caret under the table name, and SHOW ERRORS
 * names the unit as typed (`Errors for TRIGGER OWNER.NAME:` when the CREATE was qualified). 3 of 4 cases fail before; the
 * witness (an unqualified CREATE, shown unqualified) passes either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create view to c##z_t;', 'connect c##z_t/x', ...lines);

const caretUnder = (out: string, start: string, word: string) => {
  const lines = out.split('\n');
  const at = lines.findIndex(line => line.startsWith(start));
  return [lines[at + 1].indexOf('*'), lines[at].indexOf(word)];
};

const setup = () => sql(
  'CREATE USER c##z_t IDENTIFIED BY x;',
  'CREATE TABLE c##z_t.zt (id NUMBER);',
  'CREATE OR REPLACE TRIGGER c##z_t.ztr1 BEFORE INSERT ON c##z_t.zt FOR EACH ROW BEGIN NULL; END;',
  '/',
);

describe('trigger errors', () => {
  it('FOLLOWS a trigger of another type: ORA-25022, caret under the trigger name', async () => {
    await setup();
    const out = await sql('CREATE OR REPLACE TRIGGER c##z_t.ztr3 AFTER INSERT ON c##z_t.zt FOR EACH ROW FOLLOWS c##z_t.ztr1 BEGIN NULL; END;', '/');
    expect(out).toContain('ORA-25022');
    const [caret, word] = caretUnder(out, 'CREATE OR REPLACE TRIGGER c##z_t.ztr3', 'ztr3');
    expect(caret).toBe(word);
  });
  it('an error raised by a trigger: caret under the table name', async () => {
    await setup();
    await sql('CREATE OR REPLACE TRIGGER c##z_t.ztr4 BEFORE INSERT ON c##z_t.zt BEGIN RAISE_APPLICATION_ERROR(-20001, \'no\'); END;', '/');
    const out = await sql('INSERT INTO c##z_t.zt VALUES (5);');
    expect(out).toContain('ORA-20001');
    const [caret, word] = caretUnder(out, 'INSERT INTO', 'zt VALUES');
    expect(caret).toBe(word);
  });
  it('SHOW ERRORS names a qualified CREATE as typed', async () => {
    await setup();
    const out = await sql('CREATE OR REPLACE TRIGGER c##z_t.ztr6 BEFORE INSERT ON c##z_t.zt FOR EACH ROW BEGIN :new.nosuch := 1; END;', '/', 'SHOW ERRORS');
    expect(out).toContain('Errors for TRIGGER C##Z_T.ZTR6:');
  });
  it('witness: unqualified CREATE, shown unqualified', async () => {
    await sql('CREATE USER c##z_t IDENTIFIED BY x QUOTA UNLIMITED ON users;', 'GRANT CREATE SESSION, CREATE TABLE, CREATE TRIGGER TO c##z_t;');
    const out = await sql('CONNECT c##z_t/x', 'CREATE TABLE zt (id NUMBER);', 'CREATE OR REPLACE TRIGGER ztr7 BEFORE INSERT ON zt FOR EACH ROW BEGIN :new.nosuch := 1; END;', '/', 'SHOW ERRORS');
    expect(out).toContain('Errors for TRIGGER ZTR7:');
  });
});
