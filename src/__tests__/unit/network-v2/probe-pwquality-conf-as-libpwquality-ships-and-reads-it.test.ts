/**
 * /etc/security/pwquality.conf is the file libpwquality 1.4.4 ships (src/pwquality.conf, tag libpwquality-1.4.4 of
 * github.com/libpwquality/libpwquality, the version Ubuntu 22.04 packages): every directive commented, the defaults living in pwqprivate.h.
 * Measured on the simulator: the seeded file was a rendering of the in-memory policy with every key set, among them
 * `enforce_for_root = false` and `local_users_only = false`; settings.c gives those two keys the type PWQ_TYPE_SET, which sets the option to 1
 * whatever follows the `=`, so the real module reads that line as enforce_for_root ON while the simulator read it as off. The simulator also
 * accepted `true`/`false` for the integer keys (gecoscheck, dictcheck, usercheck, enforcing), which settings.c refuses (PWQ_ERROR_INTEGER),
 * and defaulted gecoscheck to on where PWQ_DEFAULT_GECOS_CHECK is 0.
 * Discriminated with git stash on src/network: 4 of the 5 cases fall; the witness (an explicit `minlen = 14` line is read) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { PasswordQualityPolicy } from '@/network/devices/linux/iam/policy/PasswordQualityPolicy';
import { pwqualityCheck } from '@/network/devices/linux/iam/policy/LibPwquality';
import { readPwqualityConfig } from '@/network/devices/linux/iam/policy/PwqualityConfig';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

describe('pwquality.conf as libpwquality ships and reads it', () => {
  it('WITNESS: an explicit integer directive is read', () => {
    expect(readPwqualityConfig('minlen = 14\n').init).toMatchObject({ minLength: 14 });
  });

  it('the shipped file sets nothing: every directive is commented out', async () => {
    const content = await new LinuxServer('linux-server', 'SRV').executeCommand('apt-get install -y libpam-pwquality > /dev/null; cat /etc/security/pwquality.conf');
    expect(content).toMatch(/^# Configuration for systemwide password quality limits\n# Defaults:\n/);
    expect(content).toContain('# enforce_for_root\n');
    expect(content.split('\n').filter((line) => line.trim() !== '' && !line.startsWith('#'))).toEqual([]);
  });

  it('a flag is set by its presence, whatever value follows', () => {
    expect(readPwqualityConfig('enforce_for_root = 0\nlocal_users_only = false\n').init).toMatchObject({ enforceForRoot: true, localUsersOnly: true });
  });

  it('an integer key refuses true and false', () => {
    expect(readPwqualityConfig('gecoscheck = true\nenforcing = false\n').rejected).toEqual(['gecoscheck = true', 'enforcing = false']);
  });

  it('gecoscheck is off by default, so a word of the real name is not refused', () => {
    const verdict = pwqualityCheck(new PasswordQualityPolicy({}), 'Mercier-Lavande-2026-x', null, 'julien', 'Julien Mercier');
    expect('failure' in verdict ? verdict.failure.message : null).toBeNull();
  });
});
