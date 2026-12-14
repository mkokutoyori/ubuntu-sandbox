/*
 * DROP AUDIT POLICY against Oracle 19c 19.9 (battery q256): feedback is
 * "Audit Policy dropped." and a missing policy is
 * "ORA-46357: Audit policy X not found." (the 23ai wording was
 * "Unified Audit policy X was not found."). 2 of 3 cases fail before the
 * fix; the witness (policy creation feedback) passes either way.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

describe('unified audit policy wording 19c', () => {
  it('witness: create feedback', async () => {
    expect(await sql('create audit policy zzp actions select on sys.dual;')).toContain('Audit policy created.');
  });
  it('drop feedback', async () => {
    expect(await sql('create audit policy zzp actions select on sys.dual;\ndrop audit policy zzp;')).toContain('Audit Policy dropped.');
  });
  it('missing policy', async () => {
    expect(await sql('drop audit policy zznone;')).toContain('ORA-46357: Audit policy ZZNONE not found.');
  });
});
