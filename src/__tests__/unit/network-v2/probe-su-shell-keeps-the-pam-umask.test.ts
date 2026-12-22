/**
 * The shell that `su -` opens keeps the umask its PAM session set. Measured before the fix: `su - jul -c umask` printed 0002 (pam_umask with
 * USERGROUPS_ENAB lowers the group bits for a user whose primary group bears its name, as Linux-PAM modules/pam_umask/pam_umask.c does),
 * but `su - jul` then `umask` in the same shell printed 0022, and the files jul created were 644: the executor restored the caller's umask
 * after every command that does not run in the current shell, su included, although an interactive su leaves a new shell open.
 * Discriminated with git stash on src/network: 1 of the 3 cases falls. Two pass either way: the witness (`su - jul -c umask` is 0002) and
 * the non-regression of exit, which restored the caller's umask from the su frame before the fix too.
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

const rootShell = async (): Promise<{ machine: LinuxServer; run: (command: string) => Promise<string>; exit: () => Promise<string> }> => {
  const machine = new LinuxServer('linux-server', 'SRV');
  const session = machine.openShellSession({ user: 'root' });
  await machine.executeCommandInSession('useradd -m -s /bin/bash jul', session);
  return { machine, run: (command) => machine.executeCommandInSession(command, session), exit: () => machine.executeCommandInSession('exit', session) };
};

describe('the shell su opens keeps the PAM umask', () => {
  it('WITNESS: su - jul -c umask is 0002', async () => {
    const { run } = await rootShell();
    expect(await run('su - jul -c umask')).toBe('0002');
  });

  it('su - jul then umask is 0002, and new files are 664', async () => {
    const { run } = await rootShell();
    await run('su - jul');
    expect(await run('umask')).toBe('0002');
    await run('touch /home/jul/f');
    expect(await run('stat -c %a /home/jul/f')).toBe('664');
  });

  it('exit gives root its 0022 back', async () => {
    const { run, exit } = await rootShell();
    await run('su - jul');
    await run('umask 0077');
    await exit();
    expect(await run('umask')).toBe('0022');
    expect(await run('whoami')).toBe('root');
  });
});
