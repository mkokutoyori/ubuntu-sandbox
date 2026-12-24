/**
 * Caret of ORA-02443 (ALTER TABLE ... DROP CONSTRAINT of a missing constraint) and ORA-02264 (ADD CONSTRAINT with a name already used) against Oracle Database Free 23.26.4 (docker): the caret sits on the constraint name,
 * the simulator pointed at column 2 (02443) or column 1 (02264).
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (the message of ORA-02443) passes either way.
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

describe('constraint error carets', () => {
  it('WITNESS: ORA-02443 message', async () => {
    expect(await sql('CREATE TABLE z_c1 (a NUMBER);', 'ALTER TABLE z_c1 DROP CONSTRAINT z_nope;')).toContain('ORA-02443: Cannot drop constraint  - nonexistent constraint');
  });
  it('ORA-02443 caret on the constraint name', async () => {
    const out = await sql('CREATE TABLE z_c1 (a NUMBER);', 'ALTER TABLE z_c1 DROP CONSTRAINT z_nope;');
    expect(caretLine(out, 'ALTER TABLE z_c1 DROP CONSTRAINT z_nope')).toBe(`${' '.repeat(33)}*`);
  });
  it('ORA-02264 caret on the constraint name', async () => {
    const out = await sql('CREATE TABLE z_c1 (a NUMBER);', 'ALTER TABLE z_c1 ADD CONSTRAINT z_u UNIQUE (a);', 'ALTER TABLE z_c1 ADD CONSTRAINT z_u UNIQUE (a);');
    expect(caretLine(out, 'ALTER TABLE z_c1 ADD CONSTRAINT z_u UNIQUE (a)')).toBe(`${' '.repeat(32)}*`);
  });
});
