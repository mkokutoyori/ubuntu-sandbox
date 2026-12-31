/*
 * Probe: `password-policy`, `change-password` and `password-history`.
 * Authority: ASA command reference (password-policy pages, password-history, change-password) and the ASA 9.16 General
 * Operations CLI Configuration Guide, "Configure a Password Policy for Local Database Users" (texts of the refusals,
 * expiry of remote sessions only, position independent count of the changed characters).
 * On the previous sources every case falls but the witness, which only needs the local database.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

const AGAINST = 'ERROR: Password must contain:\nERROR: a value that complies with the password policy\nERROR: Username addition failed.';
const OPEN = ['username moya password crichton1 privilege 15', 'aaa authentication ssh console LOCAL', 'aaa authorization exec LOCAL auto-enable'];

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
});

function sessionOf(fw: AsaFirewall, user: string) {
  const shell = new AsaShell(fw);
  shell.openAs(user);
  return async (line: string): Promise<string> => String(await shell.execute(line));
}

async function box(...lines: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const type = async (...typed: string[]): Promise<string> => {
    let last = '';
    for (const line of typed) last = await fw.executeCommand(line);
    return last;
  };
  await type('enable', 'configure terminal', ...lines);
  const enters = async (console: 'ssh' | 'serial', user: string, password: string): Promise<boolean> => (await fw.administrators().authenticate(console, user, password, '10.0.0.9')) !== null;
  return { fw, type, enters };
}

it('witness: without a policy a short password is accepted', async () => {
  const { type, enters } = await box('username bob password abc');
  expect(await enters('ssh', 'bob', 'abc')).toBe(true);
  expect(await type('username bob password xyz')).toBe('');
});

describe('password-policy', () => {
  it.each([
    ['minimum-length 8', 'short1A', 'longer12'], ['minimum-lowercase 2', 'aBCDEF', 'abCDEF'], ['minimum-uppercase 2', 'abcdE', 'abcDE'],
    ['minimum-numeric 2', 'abcd1', 'abcd12'], ['minimum-special 1', 'abcd12', 'abcd!2'],
  ])('%s refuses %s and accepts %s', async (rule, refused, accepted) => {
    const { type, enters } = await box(`password-policy ${rule}`);
    expect(await type(`username bob password ${refused}`)).toBe(AGAINST);
    expect(await enters('ssh', 'bob', refused)).toBe(false);
    expect(await type(`username bob password ${accepted}`)).toBe('');
    expect(await enters('ssh', 'bob', accepted)).toBe(true);
  });

  it('refuses the name of any user, and a length below another minimum', async () => {
    const { type } = await box('password-policy username-check', 'username john_crichton password moya', 'password-policy minimum-length 8', 'password-policy minimum-numeric 4');
    expect(await type('username aeryn_sun password john_crichton privilege 15')).toBe(AGAINST);
    expect(await type('password-policy minimum-length 3')).not.toBe('');
    expect(await type('show running-config password-policy')).toBe('password-policy minimum-length 8\npassword-policy minimum-numeric 4\npassword-policy username-check');
  });

  it('keeps the previous passwords and refuses them', async () => {
    const { type } = await box('password-policy reuse-interval 2', 'username test password pw1', 'username test password pw2');
    expect(await type('username test password pw1')).toBe(AGAINST);
    expect(await type('username test password pw2')).toBe(AGAINST);
    await type('username test password pw3');
    expect(await type('show running-config username test')).toMatch(/^username test password \$sha512\S+ pbkdf2 privilege 2\nusername test attributes\n password-history \$sha512[^,\s]+,\$sha512[^,\s]+$/);
    await type('username test password pw4');
    expect(await type('username test password pw1')).toBe('');
  });

  it('shuts a remote user out once the lifetime is over, never the console, until the password changes', async () => {
    const { type, enters } = await box('end', 'clock set 10:00:00 1 March 2026', 'configure terminal', 'password-policy lifetime 10', 'username bob password abcdef');
    await type('end', 'clock set 23:00:00 11 March 2026');
    expect(await enters('ssh', 'bob', 'abcdef')).toBe(true);
    await type('clock set 00:01:00 12 March 2026', 'configure terminal');
    expect(await enters('ssh', 'bob', 'abcdef')).toBe(false);
    expect(await enters('serial', 'bob', 'abcdef')).toBe(true);
    await type('username bob password ghijkl');
    expect(await enters('ssh', 'bob', 'ghijkl')).toBe(true);
  });

  it('survives a save and is cleared', async () => {
    const { fw, type } = await box('password-policy lifetime 30', 'password-policy reuse-interval 3', 'password-policy authenticate enable', 'username test password pw1', 'username test password pw2');
    const policy = await type('show running-config password-policy');
    const users = await type('show running-config username');
    expect(policy).toBe('password-policy lifetime 30\npassword-policy reuse-interval 3\npassword-policy authenticate enable');
    expect(users).toContain(' password-history ');
    await type('write memory');
    fw.powerOff();
    fw.powerOn();
    await type('enable', 'configure terminal');
    expect(await type('show running-config password-policy')).toBe(policy);
    expect(await type('show running-config username')).toBe(users);
    await type('clear configure password-policy');
    expect(await type('show running-config password-policy')).toBe('');
  });
});

describe('change-password', () => {
  it('changes the password of the user, asks for the old one and applies the minimum changes', async () => {
    const { fw, enters } = await box(...OPEN, 'password-policy minimum-changes 3');
    const run = sessionOf(fw, 'moya');
    expect(await run('change-password old-password wrong new-password aerynsun')).toContain('Invalid password');
    expect(await run('change-password old-password crichton1 new-password crichton2')).toContain('a value that complies with the password policy');
    expect(await run('change-password old-password crichton1 new-password aeysun77')).toBe('');
    expect(await enters('ssh', 'moya', 'crichton1')).toBe(false);
    expect(await enters('ssh', 'moya', 'aeysun77')).toBe(true);
  });

  it('is the only way with authenticate enable', async () => {
    const { fw, enters } = await box(...OPEN, 'username bob password abcdef', 'password-policy authenticate enable');
    const run = sessionOf(fw, 'moya');
    await run('configure terminal');
    expect(await run('username moya password aerynsun')).toBe('ERROR: Changing your own password is prohibited');
    expect(await run('clear configure username')).toBe('ERROR: You cannot delete all usernames because you are not allowed to delete yourself');
    await run('no username moya');
    expect(await run('username bob password ghijkl')).toBe('');
    expect(await run('change-password old-password crichton1 new-password aerynsun')).toBe('');
    expect(await enters('ssh', 'moya', 'aerynsun')).toBe(true);
  });
});
