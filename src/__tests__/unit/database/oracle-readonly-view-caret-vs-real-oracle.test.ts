/**
 * Carets of ORA-42399 (DML on a read-only view) and ORA-01418 (ALTER INDEX of a missing index) against Oracle Database Free 23.26.4 (docker), b99/b100 batteries: DELETE points at the view name, UPDATE at the first
 * column after SET, INSERT at column 1; ALTER INDEX points at column 1 (the simulator pointed at column 2).
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness passes either way: the ORA-42399 message and the INSERT caret.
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
const flat = (text: string) => text.replace(/\s+/g, ' ');
const caretLine = (out: string, echoed: string) => { const lines = out.split('\n'); return lines[lines.indexOf(echoed) + 1]; };
const VIEW = ['CREATE TABLE z_ra (a NUMBER);', 'CREATE VIEW z_rv AS SELECT a FROM z_ra WITH READ ONLY;'];

describe('read-only view DML and missing index carets', () => {
  it('WITNESS: message and INSERT caret', async () => {
    const out = await sql(...VIEW, 'INSERT INTO z_rv VALUES (1);');
    expect(out).toContain('ORA-42399: cannot perform a DML operation on a read-only view');
    expect(caretLine(out, 'INSERT INTO z_rv VALUES (1)')).toBe('*');
  });
  it('DELETE caret on the view name', async () => {
    const out = await sql(...VIEW, 'DELETE FROM z_rv;');
    expect(caretLine(out, 'DELETE FROM z_rv')).toBe(`${' '.repeat(12)}*`);
  });
  it('UPDATE caret on the SET column', async () => {
    const out = await sql(...VIEW, 'UPDATE z_rv SET a = 1;');
    expect(caretLine(out, 'UPDATE z_rv SET a = 1')).toBe(`${' '.repeat(16)}*`);
  });
  it('ALTER INDEX caret at column 1', async () => {
    const out = await sql('ALTER INDEX z_noidx REBUILD;');
    expect(caretLine(out, 'ALTER INDEX z_noidx REBUILD')).toBe('*');
  });
});
