/**
 * PROMPT against Oracle Database Free 23.26.4 (docker), b129/b131 batteries: the text of PROMPT goes through the substitution of defined variables like any other line (`define v1 = 'hello'` then `prompt &v1 world` prints
 * "hello world"; a COLUMN ... NEW_VALUE variable is substituted too), where the simulator printed the text as typed, with the undefined &var asked for the way a statement does.
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (a plain PROMPT) passes either way.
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
describe('PROMPT substitution', () => {
  it('WITNESS: a plain PROMPT', async () => {
    expect(await sql('PROMPT hello there')).toContain('hello there');
  });
  it('a defined variable is substituted', async () => {
    const out = await sql("DEFINE v1 = 'hello'", 'PROMPT &v1 world');
    expect(out).toContain('hello world');
    expect(out).not.toContain('&v1');
  });
  it('a COLUMN NEW_VALUE variable is substituted', async () => {
    const out = await sql('COLUMN d NEW_VALUE gd', "SELECT 'q' d FROM dual;", 'PROMPT got &gd');
    expect(out).toContain('got q');
  });
});
