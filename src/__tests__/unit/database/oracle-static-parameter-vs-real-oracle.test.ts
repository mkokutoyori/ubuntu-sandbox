/**
 * ALTER SYSTEM SET of a static parameter against Oracle Database Free 23.26.4 (docker), b137/b139 battery (the statements fail on the real server, nothing is changed): PROCESSES answers the pair ORA-02097 +
 * ORA-02095 with the caret at column 1, whatever the SCOPE; DB_BLOCK_SIZE answers ORA-02095 alone with the caret on the name. ORA-02095 and ORA-02097 now come from the catalogue.
 * Discrimination (git stash -- src/database): 1 of 2 cases fail before; the witness (DB_BLOCK_SIZE) passes either way.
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

describe('static parameters', () => {
  it('WITNESS: DB_BLOCK_SIZE is ORA-02095 alone, caret on the name', async () => {
    const out = await sql('ALTER SYSTEM SET db_block_size = 8192;');
    expect(out).toContain('ORA-02095: specified initialization parameter cannot be modified');
    expect(out).not.toContain('ORA-02097');
    expect(caretLine(out, 'ALTER SYSTEM SET db_block_size = 8192')).toBe(`${' '.repeat(17)}*`);
  });
  it('PROCESSES is the pair ORA-02097 + ORA-02095, caret at column 1', async () => {
    for (const statement of ['ALTER SYSTEM SET processes = 200;', 'ALTER SYSTEM SET processes = 200 SCOPE = MEMORY;']) {
      const out = await sql(statement);
      expect(out.replace(/\s+/g, ' ')).toContain('ORA-02097: parameter cannot be modified because specified value is invalid ORA-02095: specified initialization parameter cannot be modified');
      expect(caretLine(out, statement.replace(/;$/, ''))).toBe('*');
    }
  });
});
