/*
 * Circular synonyms against Oracle 19c 19.9 (batteries q267, q268): the chain
 * error is "ORA-01775: looping chain of synonyms" (the simulator carried the
 * 23ai text), and DESCRIBE of a circular synonym answers SP2-0749 with the
 * name as typed instead of recursing forever (the whole session aborted).
 * 2 of 3 cases fail before the fix; the witness (self synonym ORA-01471)
 * passes either way.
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

describe('circular synonyms 19c', () => {
  const lab = 'create user u1 identified by u1;\ncreate synonym u1.s3 for u1.s4;\ncreate synonym u1.s4 for u1.s3;\n';
  it('witness: a synonym for itself', async () => {
    expect(await sql('create user u2 identified by u2;\ncreate synonym u2.s2 for u2.s2;')).toContain('ORA-01471');
  });
  it('select through a loop', async () => {
    expect(await sql(lab + 'select count(*) from u1.s3;')).toContain('ORA-01775: looping chain of synonyms');
  });
  it('describe of a loop', async () => {
    expect(await sql(lab + 'describe u1.s4')).toContain('SP2-0749: Cannot resolve circular path of synonym "u1.s4"');
  });
});
