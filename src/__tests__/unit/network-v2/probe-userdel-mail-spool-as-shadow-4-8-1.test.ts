/**
 * userdel and the mail spool, ported from shadow-utils 4.8.1 src/userdel.c (remove_mailbox, and the home check that follows it in main).
 * Measured on the simulator before the fix: `userdel -r bob` printed "userdel: bob mail spool (/var/mail/bob) not found" on STDOUT and every
 * time, even when /var/mail/bob existed and was removed, so `2>/dev/null` could not silence it; and `userdel` without -r removed the mailbox
 * anyway. Upstream: remove_mailbox runs only under -r; it writes "%s: %s mail spool (%s) not found" to stderr when access(2) answers ENOENT,
 * otherwise unlinks the file silently; then a missing home writes "%s: %s home directory (%s) not found" to stderr.
 * Discriminated with git stash on src/network: 4 of the 5 cases fall. The witness passes either way: the account itself is deleted.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const withBob = async (): Promise<LinuxServer> => {
  const machine = new LinuxServer('linux-server', 'SRV');
  await machine.executeCommand('useradd -m bob');
  return machine;
};

describe('userdel -r and the mail spool, as shadow 4.8.1 removes it', () => {
  it('WITNESS: the account is deleted', async () => {
    const machine = await withBob();
    await machine.executeCommand('userdel -r bob');
    expect(await machine.executeCommand('id bob')).toBe('id: \u2018bob\u2019: no such user');
  });

  it('an existing mailbox is removed without a word', async () => {
    const machine = await withBob();
    expect(await machine.executeCommand('ls /var/mail/bob')).toBe('/var/mail/bob');
    expect(await machine.executeCommand('userdel -r bob')).toBe('');
    expect(await machine.executeCommand('ls /var/mail/bob')).toMatch(/No such file or directory/);
  });

  it('a missing mailbox is reported on stderr, which 2>/dev/null silences', async () => {
    const machine = await withBob();
    await machine.executeCommand('rm /var/mail/bob');
    expect(await machine.executeCommand('userdel -r bob 2>/dev/null')).toBe('');
    await machine.executeCommand('useradd -m bob');
    await machine.executeCommand('rm /var/mail/bob');
    expect(await machine.executeCommand('userdel -r bob 2>&1 >/dev/null')).toBe('userdel: bob mail spool (/var/mail/bob) not found');
  });

  it('a missing home is reported after the mailbox', async () => {
    const machine = await withBob();
    await machine.executeCommand('rm -r /var/mail/bob /home/bob');
    expect(await machine.executeCommand('userdel -r bob')).toBe([
      'userdel: bob mail spool (/var/mail/bob) not found',
      'userdel: bob home directory (/home/bob) not found',
    ].join('\n'));
  });

  it('without -r the mailbox stays', async () => {
    const machine = await withBob();
    await machine.executeCommand('userdel bob');
    expect(await machine.executeCommand('ls /var/mail/bob')).toBe('/var/mail/bob');
  });
});
