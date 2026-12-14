/**
 * Two measurements on Oracle 19c (ora19): a reserved word where an expression is expected (`select for update nowait`,
 * `select update from dual`) is ORA-00936 with the caret under the word, and V$TRANSACTION lists a transaction only once it holds
 * undo (a bare SET TRANSACTION READ WRITE has no row). Before the change the first two answered ORA-00900 / ORA-00903 / ORA-00904 and
 * the view listed an empty transaction: 3 of 4 cases fail; the witness (a transaction that updated a row is listed) passes either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', ...lines);

const caretUnder = (out: string, statement: string, word: string): boolean => {
  const lines = out.split('\n');
  const at = lines.findIndex(line => line.startsWith(statement));
  return at >= 0 && lines[at + 1].indexOf('*') === lines[at].indexOf(word);
};

describe('reserved word where an expression is expected', () => {
  it('select for update nowait', async () => {
    const out = await sql('SELECT FOR UPDATE NOWAIT;');
    expect(out).toContain('ORA-00936: missing expression');
    expect(caretUnder(out, 'SELECT FOR', 'FOR')).toBe(true);
  });
  it('select update from dual', async () => {
    const out = await sql('SELECT UPDATE FROM dual;');
    expect(out).toContain('ORA-00936: missing expression');
    expect(caretUnder(out, 'SELECT UPDATE', 'UPDATE')).toBe(true);
  });
});

describe('V$TRANSACTION', () => {
  it('a transaction without undo has no row', async () => {
    const out = await sql('SET TRANSACTION READ WRITE;', 'SELECT COUNT(*) FROM v$transaction;');
    expect(out.replace(/\s+/g, ' ')).toMatch(/\b0\b/);
  });
  it('witness: a transaction that updated a row is listed', async () => {
    const out = await sql('CREATE TABLE zz_tx (id NUMBER);', 'INSERT INTO zz_tx VALUES (1);', 'SELECT COUNT(*) FROM v$transaction;');
    expect(out.replace(/\s+/g, ' ')).toMatch(/\b1\b/);
  });
});
