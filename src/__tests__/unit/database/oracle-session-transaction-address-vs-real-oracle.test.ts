/**
 * V$SESSION.TADDR against Oracle Database Free 23.26.4 (docker): while the session has an open transaction TADDR is not null and equals V$TRANSACTION.ADDR; after COMMIT it is null again (the column was always null).
 * Discrimination (git stash -- src/database): 1 of 3 cases fails before (the address of an open transaction); the witness (no transaction, TADDR null) and COMMIT clearing it pass either way (the column was always null).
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
const MINE = "SELECT CASE WHEN taddr IS NULL THEN 'NONE' WHEN taddr = (SELECT addr FROM v$transaction WHERE ROWNUM = 1) THEN 'SAME' ELSE 'OTHER' END s FROM v$session WHERE sid = (SELECT sid FROM v$mystat WHERE ROWNUM = 1);";

describe('V$SESSION.TADDR', () => {
  it('WITNESS: no transaction, no address', async () => {
    expect(flat(await sql('CREATE TABLE z_l (id NUMBER);', MINE))).toContain('NONE');
  });
  it('an open transaction gives the address of V$TRANSACTION', async () => {
    expect(flat(await sql('CREATE TABLE z_l (id NUMBER);', 'INSERT INTO z_l VALUES (1);', MINE))).toContain('SAME');
  });
  it('COMMIT clears it', async () => {
    expect(flat(await sql('CREATE TABLE z_l (id NUMBER);', 'INSERT INTO z_l VALUES (1);', 'COMMIT;', MINE))).toContain('NONE');
  });
});
