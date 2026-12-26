/**
 * `passwd -Sa` reports every account, and useradd creates a mailbox only when /etc/default/useradd asks for one. Measured before the fix:
 * `passwd -Sa` printed nothing (grouped short options were not split and -a was unknown); /etc/default/useradd was an eight-line
 * rendering that set CREATE_MAIL_SPOOL=yes, and useradd consulted an in-memory default rather than the file. shadow 4.8.1 src/passwd.c:
 * -a requires -S, no other option and no login, refuses a non-root caller ("passwd: Permission denied.") and prints print_status for
 * every getpwent entry; otherwise it prints usage(). The jammy passwd package (4.8.1-2ubuntu2, archive.ubuntu.com) ships
 * /etc/default/useradd with "# CREATE_MAIL_SPOOL=yes" commented, and useradd.c's compiled default is "no". A mailbox, when useradd or a
 * local delivery creates one, belongs to the user and the group mail, mode 0660 (useradd.c create_mail; 0600 and the user's group
 * when no mail group exists); local delivery used to write into an absent mailbox as the recipient, which /var/mail (0755 root) refuses.
 * Discriminated with git stash on src/network: 5 of the 6 cases fall. The witness (passwd -S root) passes either way.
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

const server = (): LinuxServer => new LinuxServer('linux-server', 'SRV');

describe('passwd -a and the useradd defaults', () => {
  it('WITNESS: passwd -S root', async () => {
    expect(await server().executeCommand('passwd -S root')).toMatch(/^root P \d\d\/\d\d\/\d{4} 0 99999 7 -1$/);
  });

  it('passwd -Sa reports every account of /etc/passwd, in its order', async () => {
    const machine = server();
    const names = (await machine.executeCommand('passwd -Sa')).split('\n').map((line) => line.split(' ')[0]);
    const accounts = (await machine.executeCommand('cut -d: -f1 /etc/passwd')).split('\n');
    expect(names).toEqual(accounts);
  });

  it('passwd -a without -S prints the usage', async () => {
    expect(await server().executeCommand('passwd -a')).toMatch(/^Usage: passwd \[options\] \[LOGIN\]\n\nOptions:\n {2}-a, --all {21}report password status on all accounts$/m);
  });

  it('a new account gets no mailbox while CREATE_MAIL_SPOOL stays commented', async () => {
    const machine = server();
    expect(await machine.executeCommand('grep CREATE_MAIL_SPOOL /etc/default/useradd')).toBe('# CREATE_MAIL_SPOOL=yes');
    await machine.executeCommand('useradd -m zed');
    expect(await machine.executeCommand('ls /var/mail')).toBe('');
  });

  it('CREATE_MAIL_SPOOL=yes in the file gives the next account its mailbox', async () => {
    const machine = server();
    await machine.executeCommand("sed -i 's/^# CREATE_MAIL_SPOOL=yes/CREATE_MAIL_SPOOL=yes/' /etc/default/useradd");
    await machine.executeCommand('useradd -m zed');
    expect(await machine.executeCommand('ls /var/mail')).toBe('zed');
  });
  it('local delivery creates the absent mailbox as useradd would, user:mail 0660', async () => {
    const machine = server();
    await machine.executeCommand('useradd -m zed');
    await machine.executeCommand('systemctl start postfix; echo bonjour | mail -s test zed');
    expect(await machine.executeCommand("stat -c '%U:%G %a' /var/mail/zed")).toBe('zed:mail 660');
  });
});
