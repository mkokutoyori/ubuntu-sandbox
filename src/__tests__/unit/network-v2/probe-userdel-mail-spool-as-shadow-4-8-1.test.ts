/**
 * userdel and the mail spool, ported from shadow-utils 4.8.1 src/userdel.c (remove_mailbox, and the home check that follows it in main).
 * Measured on the simulator before the fix: `userdel -r zed` printed "userdel: zed mail spool (/var/mail/zed) not found" on STDOUT and every
 * time, even when /var/mail/zed existed and was removed, so `2>/dev/null` could not silence it; and `userdel` without -r removed the mailbox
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
  await machine.executeCommand("sed -i 's/^# CREATE_MAIL_SPOOL=yes/CREATE_MAIL_SPOOL=yes/' /etc/default/useradd");
  await machine.executeCommand('useradd -m zed');
  return machine;
};

describe('userdel -r and the mail spool, as shadow 4.8.1 removes it', () => {
  it('WITNESS: the account is deleted', async () => {
    const machine = await withBob();
    await machine.executeCommand('userdel -r zed');
    expect(await machine.executeCommand('id zed')).toBe('id: \u2018zed\u2019: no such user');
  });

  it('an existing mailbox is removed without a word', async () => {
    const machine = await withBob();
    expect(await machine.executeCommand('ls /var/mail/zed')).toBe('/var/mail/zed');
    expect(await machine.executeCommand('userdel -r zed')).toBe('');
    expect(await machine.executeCommand('ls /var/mail/zed')).toMatch(/No such file or directory/);
  });

  it('a missing mailbox is reported on stderr, which 2>/dev/null silences', async () => {
    const machine = await withBob();
    await machine.executeCommand('rm /var/mail/zed');
    expect(await machine.executeCommand('userdel -r zed 2>/dev/null')).toBe('');
    await machine.executeCommand('useradd -m zed');
    await machine.executeCommand('rm /var/mail/zed');
    expect(await machine.executeCommand('userdel -r zed 2>&1 >/dev/null')).toBe('userdel: zed mail spool (/var/mail/zed) not found');
  });

  it('a missing home is reported after the mailbox', async () => {
    const machine = await withBob();
    await machine.executeCommand('rm -r /var/mail/zed /home/zed');
    expect(await machine.executeCommand('userdel -r zed')).toBe([
      'userdel: zed mail spool (/var/mail/zed) not found',
      'userdel: zed home directory (/home/zed) not found',
    ].join('\n'));
  });

  it('without -r the mailbox stays', async () => {
    const machine = await withBob();
    await machine.executeCommand('userdel zed');
    expect(await machine.executeCommand('ls /var/mail/zed')).toBe('/var/mail/zed');
  });
});
