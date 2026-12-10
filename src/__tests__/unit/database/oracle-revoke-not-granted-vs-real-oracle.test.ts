/**
 * REVOKE of an object privilege that was never granted, against Oracle Database Free 23.26.4 (docker): ORA-01927 reads "A privilege cannot be revoked if you did not grant it." (the catalogue text);
 * three executor sites spelled the 19c wording out by hand.
 * Discrimination (git stash -- src/database): 1 of 2 cases fail before; the witness (the first REVOKE succeeds) passes either way.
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
describe('REVOKE of a privilege not granted', () => {
  it('WITNESS: the first revoke succeeds', async () => {
    expect(await sql('CREATE USER z_rv IDENTIFIED BY z;', 'GRANT SELECT ON dba_users TO z_rv;', 'REVOKE SELECT ON dba_users FROM z_rv;')).toContain('Revoke succeeded.');
  });
  it('the second revoke answers the catalogue text', async () => {
    const out = await sql('CREATE USER z_rv IDENTIFIED BY z;', 'GRANT SELECT ON dba_users TO z_rv;', 'REVOKE SELECT ON dba_users FROM z_rv;', 'REVOKE SELECT ON dba_users FROM z_rv;');
    expect(out).toContain('ORA-01927: A privilege cannot be revoked if you did not grant it.');
  });
});
