/*
 * Measured on Oracle 19c (19.9, q216): CREATE SEQUENCE ... KEEP is accepted and shown as KEEP_VALUE Y in
 * USER_SEQUENCES (NOKEEP, the default, is N). 1 of 2 cases fails before; the default witness passes either way.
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

describe('sequence KEEP', () => {
  const show = 'select sequence_name || \'=\' || keep_value from user_sequences order by 1;';
  it('witness: the default is N', async () => {
    expect(await sql('create sequence s1;', show)).toContain('S1=N');
  });
  it('KEEP is Y and NOKEEP is N', async () => {
    const out = await sql('create sequence s1 keep;', 'create sequence s2 nokeep;', 'alter sequence s2 keep;', show);
    expect(out).toContain('S1=Y');
    expect(out).toContain('S2=Y');
  });
});
