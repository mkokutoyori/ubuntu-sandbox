/**
 * ALTER TABLE t RENAME TO schema.y against Oracle Database Free 23.26.4 (docker): ORA-14047, where the parser stopped on the dot (ORA-00900).
 * Discrimination (git stash -- src/database): 1 of 2 cases fail before; the witness (a plain rename) passes either way.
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
describe('ALTER TABLE RENAME TO qualified name', () => {
  it('refuses a qualified new name with ORA-14047', async () => {
    const out = await sql('CREATE TABLE z_rq (a NUMBER);', 'ALTER TABLE z_rq RENAME TO sys.z_rq2;');
    expect(out).toContain('ORA-14047: ALTER TABLE|INDEX RENAME may not be combined with other operations');
  });
  it('WITNESS: a plain rename works', async () => {
    const out = await sql('CREATE TABLE z_rq (a NUMBER);', 'ALTER TABLE z_rq RENAME TO z_rq2;', 'SELECT COUNT(*) FROM z_rq2;');
    expect(out).toContain('Table altered.');
    expect(out).not.toContain('ORA-');
  });
});
