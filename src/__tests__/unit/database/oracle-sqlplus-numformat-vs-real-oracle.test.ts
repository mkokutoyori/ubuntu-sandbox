/**
 * SET NUMFORMAT, the blank line after a result and SET HEAD against Oracle Database Free 23.26.4 (docker): SET NUMFORMAT 999,999 formats every NUMBER column that has no COLUMN FORMAT, the column is one wider than the model (the sign position)
 * and a value that does not fit prints as # signs of that width; SHOW NUMFORMAT answers numformat "999,999"; a COLUMN FORMAT overrides it and takes the same sign position (FORMAT 999 prints under a 4 wide heading);
 * a result whose row count is under the FEEDBACK threshold is still followed by one blank line (none under FEEDBACK OFF); SET HEAD OFF is the abbreviation of SET HEADING OFF. The COLUMN FORMAT masks now go through formatNumberModel (the TO_CHAR engine) instead of a private mask routine.
 * Discrimination (git stash -- src/database): 4 of 6 cases fail before (SET NUMFORMAT refused with SP2-0158 in three of them, blank line missing); the witness (a plain number column) and the COLUMN FORMAT 999 case (already the right width through the old mask routine) pass either way.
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
const rows = (text: string) => text.split('\n').map(line => line.trimEnd());

describe('SET NUMFORMAT', () => {
  it('WITNESS: a plain number column keeps the NUMWIDTH layout', async () => {
    expect(rows(await sql('SELECT 12 a FROM dual;'))).toContain('        12');
  });
  it('formats a column without COLUMN FORMAT and widens it by the sign position', async () => {
    const out = rows(await sql('SET NUMFORMAT 999,999', 'SELECT 1234 b FROM dual;'));
    expect(out).toContain('       B');
    expect(out).toContain('   1,234');
  });
  it('prints # signs when the value does not fit', async () => {
    expect(rows(await sql('SET NUMFORMAT 999,999', 'SELECT 1234567 a FROM dual;'))).toContain('########');
  });
  it('SHOW NUMFORMAT and the empty model', async () => {
    const out = await sql('SET NUMFORMAT 999,999', 'SHOW NUMFORMAT', 'SET NUMFORMAT ""', 'SHOW NUMFORMAT');
    expect(out).toContain('numformat "999,999"');
    expect(out).toContain('numformat ""');
  });
  it('a COLUMN FORMAT overrides it and takes the sign position too', async () => {
    const out = rows(await sql('SET NUMFORMAT 99.9', 'COLUMN a FORMAT 999', 'SELECT 12.34 a FROM dual;'));
    expect(out).toContain('   A');
    expect(out).toContain('  12');
  });
  it('a result under the FEEDBACK threshold is followed by a blank line, SET HEAD OFF is accepted', async () => {
    const out = await sql('SELECT 1 a FROM dual;', 'PROMPT after');
    expect(out).toMatch(/-{10}\s+1\n\nafter/);
    expect(await sql('SET HEAD OFF', 'SELECT 1 a FROM dual;')).not.toContain('SP2-0158');
  });
});
