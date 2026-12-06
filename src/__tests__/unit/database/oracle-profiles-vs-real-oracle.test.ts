/**
 * Profiles against Oracle Database Free 23.26.4 (docker), one script on both sides: DROP PROFILE of a profile that users still hold was accepted and left them pointing at a profile that no longer existed
 * (Oracle: ORA-02382 without CASCADE, and CASCADE moves those users to DEFAULT; the CASCADE keyword was parsed and ignored), and ALTER PROFILE DEFAULT made every DEFAULT limit appear twice in DBA_PROFILES.
 * Discrimination (git stash of the tracked sources): 3 of 4 cases fail before the fix; the witness passes either way.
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
  await sql('CREATE PROFILE zzp_a LIMIT SESSIONS_PER_USER 2;', 'CREATE USER zzp_u IDENTIFIED BY "Pw_12345" PROFILE zzp_a;');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('DROP PROFILE', () => {
  it('witness: the user holds the profile and an unused profile drops', async () => {
    expect(flat(await sql("SELECT profile AS x FROM dba_users WHERE username = 'ZZP_U';"))).toMatch(/X -+ ZZP_A/);
    await sql('CREATE PROFILE zzp_free LIMIT SESSIONS_PER_USER 1;');
    expect(await sql('DROP PROFILE zzp_free;')).toContain('Profile dropped.');
  });
  it('refuses a profile held by a user (ORA-02382) and keeps it', async () => {
    expect(await sql('DROP PROFILE zzp_a;')).toContain('ORA-02382: profile ZZP_A has users assigned, cannot drop without CASCADE');
    expect(flat(await sql("SELECT COUNT(*) AS x FROM dba_profiles WHERE profile = 'ZZP_A';"))).not.toMatch(/X -+ 0/);
  });
  it('CASCADE moves the users to DEFAULT', async () => {
    expect(await sql('DROP PROFILE zzp_a CASCADE;')).toContain('Profile dropped.');
    expect(flat(await sql("SELECT profile AS x FROM dba_users WHERE username = 'ZZP_U';"))).toMatch(/X -+ DEFAULT/);
  });
});

describe('ALTER PROFILE DEFAULT', () => {
  it('lists each DEFAULT limit once', async () => {
    await sql('ALTER PROFILE default LIMIT FAILED_LOGIN_ATTEMPTS 5;');
    expect(flat(await sql("SELECT COUNT(*) AS x FROM dba_profiles WHERE profile = 'DEFAULT' AND resource_name = 'FAILED_LOGIN_ATTEMPTS';"))).toMatch(/X -+ 1/);
    await sql('ALTER PROFILE default LIMIT FAILED_LOGIN_ATTEMPTS 10;');
  });
});
