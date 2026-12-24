/**
 * REVOKE of column-level object privileges against Oracle Database Free 23.26.4 (docker), one script on both sides: REVOKE UPDATE (a) / REFERENCES (a) answers ORA-01750 (it was accepted and removed
 * the column grant), REVOKE UPDATE on the whole table removes the column grants made by GRANT UPDATE (a,b) (it answered ORA-01927 because no table-level grant existed), and REVOKE INSERT (c) answers ORA-01750 too (an
 * earlier reading that it removed the grant was wrong: re-measured with insert-only, insert+references and insert+update grants). Witness: the column grants exist before the revoke. Discrimination (git stash of the tracked sources): 2 of 4 cases fail before the fix; the witness and the INSERT (c) case pass either way (non-regression).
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

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
  await sql('CREATE USER zze IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'CREATE USER zzf IDENTIFIED BY "Pw_12345";',
    'CREATE TABLE zze.t (a NUMBER, b NUMBER, c NUMBER);',
    'GRANT UPDATE (a,b) ON zze.t TO zzf;', 'GRANT INSERT (c) ON zze.t TO zzf;');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const columnGrants = async () => (await sql(`SELECT column_name || '-' || privilege AS x FROM dba_col_privs WHERE grantee = 'ZZF' ORDER BY 1;`)).replace(/\s+/g, ' ');

describe('REVOKE with a column list', () => {
  it('witness: the column grants exist', async () => {
    const out = await columnGrants();
    expect(out).toContain('A-UPDATE');
    expect(out).toContain('C-INSERT');
  });
  it('refuses REVOKE UPDATE (a) with ORA-01750 and keeps the grant', async () => {
    expect(await sql('REVOKE UPDATE (a) ON zze.t FROM zzf;')).toContain('ORA-01750');
    expect(await columnGrants()).toContain('A-UPDATE');
  });
  it('removes every UPDATE column grant on a table-level REVOKE UPDATE', async () => {
    const out = await sql('REVOKE UPDATE ON zze.t FROM zzf;');
    expect(out).not.toContain('ORA-');
    const after = await columnGrants();
    expect(after).not.toContain('UPDATE');
    expect(after).toContain('C-INSERT');
  });
  it('refuses to revoke an INSERT column grant by column (ORA-01750, measured again on 23.26.4)', async () => {
    expect(await sql('REVOKE INSERT (c) ON zze.t FROM zzf;')).toContain('ORA-01750');
    expect(await columnGrants()).toContain('C-INSERT');
  });
});
