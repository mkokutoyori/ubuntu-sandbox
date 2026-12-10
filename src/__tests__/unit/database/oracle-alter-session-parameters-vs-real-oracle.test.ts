/**
 * ALTER SESSION SET against Oracle Database Free 23.26.4 (docker), b133 battery: a parameter that is not session modifiable (open_cursors) is ORA-02096 with the statement echoed and the caret on the name (the simulator
 * accepted it); CURSOR_SHARING takes SIMILAR, EXACT or FORCE (ORA-00096 otherwise, as an `ERROR:` block); an unknown NLS parameter is ORA-00922 echoed with the caret at column 1; V$PARAMETER.ISMODIFIED of a parameter
 * changed by ALTER SESSION is MODIFIED (it read FALSE).
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (a session modifiable parameter) passes either way.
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

describe('ALTER SESSION SET parameters', () => {
  it('WITNESS: a session modifiable parameter', async () => {
    expect(await sql("ALTER SESSION SET nls_date_format = 'YYYY-MM-DD';")).toContain('Session altered.');
  });
  it('a parameter that is not session modifiable is ORA-02096', async () => {
    const out = await sql('ALTER SESSION SET open_cursors = 5;');
    expect(out.replace(/\s+/g, ' ')).toContain('ORA-02096: specified initialization parameter is not modifiable with this option');
    expect(caretLine(out, 'ALTER SESSION SET open_cursors = 5')).toBe(`${' '.repeat(18)}*`);
  });
  it('CURSOR_SHARING takes SIMILAR, EXACT or FORCE', async () => {
    const out = await sql('ALTER SESSION SET cursor_sharing = bogus;', 'ALTER SESSION SET cursor_sharing = force;');
    expect(out.replace(/\s+/g, ' ')).toContain('ERROR: ORA-00096: invalid value BOGUS for parameter cursor_sharing, must be from among SIMILAR, EXACT, FORCE');
    expect(out).toContain('Session altered.');
  });
  it('an unknown NLS parameter is ORA-00922, echoed', async () => {
    const out = await sql("ALTER SESSION SET nls_nosuch = 'x';");
    expect(out).toContain('ORA-00922: missing or invalid option');
    expect(caretLine(out, "ALTER SESSION SET nls_nosuch = 'x'")).toBe('*');
  });
  it('ISMODIFIED reads MODIFIED after ALTER SESSION', async () => {
    const out = await sql("ALTER SESSION SET nls_date_format = 'YYYY-MM-DD';", "SELECT ismodified FROM v$parameter WHERE name = 'nls_date_format';");
    expect(out.replace(/\s+/g, ' ')).toMatch(/ISMODIFIED -+ MODIFIED/);
  });
});
