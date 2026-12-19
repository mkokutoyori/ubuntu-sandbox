/**
 * sshd decides whether an account exists before it applies AllowUsers, and a `none` attempt leaves no "Failed none" line.
 * AUTHORITY: openssh-portable V_8_9_P1. auth.c getpwnamallow logs "Invalid user %.100s from %.100s port %d" and returns when getpwnam
 * finds nothing, before allowed_user (and its "not allowed because" lines) is reached; auth2-none.c userauth_none only goes through the
 * monitor (auth_password, MON_AUTH) when PermitEmptyPasswords and PasswordAuthentication are both on, and auth.c auth_log returns at
 * once in the unprivileged child, so the first `none` request of every client is not logged; a refused key is (monitor.c
 * mm_answer_keyallowed, auth_log).
 * Discriminated with git stash on src/network: 2 of the 3 cases fall. Passes either way: the WITNESS, an existing account outside
 * AllowUsers, refused with "not allowed because not listed in AllowUsers".
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { linuxPair } from '../../support/linuxPair';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const withAllowUsers = async () => {
  const { a, b } = linuxPair();
  await b.executeCommand("sudo useradd -m lea && echo 'AllowUsers user' | sudo tee /etc/ssh/sshd_config.d/10-local.conf && sudo systemctl reload ssh");
  const tryAs = async (account: string): Promise<string> => {
    await a.executeCommand(`ssh -o BatchMode=yes -o StrictHostKeyChecking=no ${account}@10.0.0.2 true`);
    return b.executeCommand(`sudo grep 'sshd' /var/log/auth.log | grep ' ${account}'`);
  };
  return tryAs;
};

describe('sshd logs an unknown account as getpwnamallow does', () => {
  it('WITNESS: an existing account outside AllowUsers is not allowed', async () => {
    const tryAs = await withAllowUsers();
    expect(await tryAs('lea')).toMatch(/User lea from 10\.0\.0\.1 not allowed because not listed in AllowUsers/);
  });

  it('an unknown account is an Invalid user, never not allowed', async () => {
    const tryAs = await withAllowUsers();
    const log = await tryAs('zed');
    expect(log).toMatch(/sshd\[\d+\]: Invalid user zed from 10\.0\.0\.1 port \d+$/m);
    expect(log).not.toMatch(/not allowed because/);
  });

  it('the none request of the client leaves no Failed none line', async () => {
    const tryAs = await withAllowUsers();
    expect(await tryAs('zed')).not.toMatch(/Failed none/);
    expect(await tryAs('lea')).not.toMatch(/Failed none/);
  });
});
