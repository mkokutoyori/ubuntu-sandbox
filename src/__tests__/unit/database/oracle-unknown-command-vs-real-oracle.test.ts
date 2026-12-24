/**
 * Unknown SQL*Plus commands against Oracle Database Free 23.26.4 (docker), b118/b119/b120 batteries: a command of at most 10 characters (the semicolon does not count) is SP2-0042 with its whole text, a longer one
 * SP2-0734 with its first 10 characters ('foo bar ba...'; the simulator echoed the semicolon and always used SP2-0734); the fourth unknown command in a row is followed by the SP2-0044 hint (HELP / EXIT); DESCRIBE may be
 * truncated down to DESC (DESCRIB, DESCRI, DESCR).
 * Discrimination (git stash -- src/database): 4 of 6 cases fail before; the witnesses pass either way: a full DESCRIBE, and a long unknown command (already SP2-0734 with ten characters).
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
describe('unknown commands and truncated DESCRIBE', () => {
  it('WITNESS: a full DESCRIBE', async () => {
    expect(await sql('DESCRIBE dual')).toContain('DUMMY');
  });
  it('a short unknown command is SP2-0042 with its whole text', async () => {
    const out = await sql('foo bar;', 'foo');
    expect(out).toContain('SP2-0042: unknown command "foo bar" - rest of line ignored.');
    expect(out).toContain('SP2-0042: unknown command "foo" - rest of line ignored.');
  });
  it('a long unknown command is SP2-0734 with its first ten characters', async () => {
    expect(await sql('foo bar baz;')).toContain('SP2-0734: unknown command beginning "foo bar ba..." - rest of line ignored.');
  });
  it('the ten character limit', async () => {
    const out = await sql('abcdefghij', 'abcdefghijk');
    expect(out).toContain('SP2-0042: unknown command "abcdefghij" - rest of line ignored.');
    expect(out).toContain('SP2-0734: unknown command beginning "abcdefghij..." - rest of line ignored.');
  });
  it('the fourth unknown command in a row brings the HELP / EXIT hint, once', async () => {
    const out = await sql('foo', 'foo', 'foo', 'foo', 'foo');
    expect(out.match(/SP2-0044: For a list of known commands enter HELP\nand to leave enter EXIT\./g)).toHaveLength(1);
    expect(out.indexOf('SP2-0044')).toBeGreaterThan(out.lastIndexOf('SP2-0042', out.indexOf('SP2-0044')));
  });
  it('DESCRIBE may be truncated', async () => {
    for (const word of ['DESCRIB', 'DESCRI', 'DESCR']) expect(await sql(`${word} dual`)).toContain('DUMMY');
  });
});
