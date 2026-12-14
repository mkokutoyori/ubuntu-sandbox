/**
 * ORA-01434 on DROP SYNONYM schema.name (measured on Oracle 19c, ora19, battery b204): the caret sits under the synonym name after
 * the dot; the simulator put it under the schema. 1 of 2 cases fails before; the unqualified drop is the witness.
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

describe('DROP SYNONYM carets', () => {
  it('qualified: under the synonym name', async () => {
    await sql('CREATE USER c##z_t IDENTIFIED BY x;');
    const out = await sql('DROP SYNONYM c##z_t.nosuch;');
    expect(out).toContain('ORA-01434');
    const [caret, word] = caretUnder(out, 'DROP SYNONYM', 'nosuch');
    expect(caret).toBe(word);
  });
  it('witness: unqualified, under the synonym name', async () => {
    const out = await lab('DROP SYNONYM nosuch;');
    expect(out).toContain('ORA-01434');
    const [caret, word] = caretUnder(out, 'DROP SYNONYM nosuch', 'nosuch');
    expect(caret).toBe(word);
  });
});
