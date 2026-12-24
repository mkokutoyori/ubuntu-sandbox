/**
 * ALTER SYSTEM SET of a static parameter: PROCESSES and DB_BLOCK_SIZE both answer ORA-02095 alone with the caret on the name, whatever the SCOPE, as measured on a real Oracle 19.3.
 * The pair ORA-02097 + ORA-02095 this file used to pin for PROCESSES came from Oracle Database Free 23.26; the simulator announces 19c, so 19.3 decides.
 * Discrimination: the PROCESSES case falls with the sources of before; the witness (DB_BLOCK_SIZE) passes either way.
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
  it('PROCESSES is ORA-02095 alone too, caret on the name', async () => {
    for (const statement of ['ALTER SYSTEM SET processes = 200;', 'ALTER SYSTEM SET processes = 200 SCOPE = MEMORY;']) {
      const out = await sql(statement);
      expect(flat(out)).toContain('ORA-02095: specified initialization parameter cannot be modified');
      expect(out).not.toContain('ORA-02097');
      expect(caretLine(out, statement.replace(/;$/, ''))).toBe(`${' '.repeat(17)}*`);
    }
  });
});
