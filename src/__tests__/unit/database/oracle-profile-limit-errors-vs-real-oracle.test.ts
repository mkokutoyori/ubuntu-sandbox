/**
 * Profile limits against Oracle Database Free 23.26.4 (docker), b122 battery: a negative limit (`FAILED_LOGIN_ATTEMPTS -1`) is read as a number and refused with ORA-02377, caret on the minus sign (the simulator stopped on the
 * sign: ORA-00900); an unknown resource (`LIMIT nosuch 5`) is ORA-02376 with the caret on its name; a limit of 0 stays ORA-02377 with the caret at column 1.
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (a zero limit) passes either way.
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

describe('profile limits', () => {
  it('WITNESS: a zero SESSIONS_PER_USER is ORA-02377, caret at column 1', async () => {
    const out = await sql('CREATE PROFILE z_p0 LIMIT sessions_per_user 0;');
    expect(out).toContain('ORA-02377: invalid profile limit SESSIONS_PER_USER');
    expect(caretLine(out, 'CREATE PROFILE z_p0 LIMIT sessions_per_user 0')).toBe('*');
  });
  it('a negative limit is ORA-02377, caret on the sign', async () => {
    const out = await sql('CREATE PROFILE z_p1 LIMIT failed_login_attempts -1;');
    expect(out).toContain('ORA-02377: invalid profile limit FAILED_LOGIN_ATTEMPTS');
    expect(caretLine(out, 'CREATE PROFILE z_p1 LIMIT failed_login_attempts -1')).toBe(`${' '.repeat(48)}*`);
  });
  it('an unknown resource is ORA-02376, caret on its name', async () => {
    const out = await sql('CREATE PROFILE z_p2 LIMIT sessions_per_user 2;', 'ALTER PROFILE z_p2 LIMIT nosuch 5;');
    expect(out).toContain('ORA-02376: invalid or redundant resource');
    expect(caretLine(out, 'ALTER PROFILE z_p2 LIMIT nosuch 5')).toBe(`${' '.repeat(25)}*`);
  });
});
