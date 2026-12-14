/*
 * PURGE and FLASHBACK against Oracle 19c 19.9 (batteries q264, q265): PURGE
 * TABLE/INDEX of an object not in the recycle bin is ORA-38307 ("Table purged."
 * / "Index purged." otherwise), PURGE TABLESPACE of an unknown tablespace is
 * ORA-00959 ("Tablespace purged."); FLASHBACK TABLE ... TO TIMESTAMP needs row
 * movement (ORA-08189, caret on the table name); AS OF a time before the
 * database existed is ORA-08180. 5 of 6 cases fail before the fix; the witness
 * (PURGE TABLE of a dropped table) passes either way as far as it asserts only
 * the word "purged".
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

describe('purge and flashback 19c', () => {
  const lab = 'create user u1 identified by u1 quota unlimited on users;\ncreate table u1.t (a number);\n';
  it('witness: purge of a dropped table', async () => {
    expect(await sql(lab + 'drop table u1.t;\npurge table u1.t;')).toMatch(/purged\./);
  });
  it('purge table feedback', async () => {
    expect(await sql(lab + 'drop table u1.t;\npurge table u1.t;')).toContain('Table purged.');
  });
  it('purge of an object not in the bin', async () => {
    const out = await sql('purge table u1.nonesuch;\npurge index u1.nonesuch;');
    expect(out.match(/ORA-38307: object not in RECYCLE BIN/g)?.length).toBe(2);
  });
  it('purge tablespace', async () => {
    expect(await sql('purge tablespace nonesuch;')).toContain("ORA-00959: tablespace 'NONESUCH' does not exist");
  });
  it('flashback to timestamp needs row movement', async () => {
    const out = await sql(lab + "flashback table u1.t to timestamp (systimestamp - interval '1' minute);");
    expect(out).toContain('ORA-08189');
    expect(out).toContain(' '.repeat(19) + '*');
  });
  it('as of a time before the database existed', async () => {
    expect(await sql(lab + "select * from u1.t as of timestamp (systimestamp - interval '10' year);")).toContain('ORA-08180: no snapshot found based on specified time');
  });
});
