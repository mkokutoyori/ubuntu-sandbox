/**
 * /etc/sudoers is the file sudo 1.9.9-1ubuntu2 (jammy) installs, its include directives decide what else is read, and `sudo -l` prints the
 * Defaults it parsed. Measured before the fix: /etc/sudoers held two rules and "#includedir" (no Defaults, no %admin, no "@includedir"), no
 * /etc/sudoers.d/README existed, /etc/sudoers.d was read whether or not a directive named it, and `sudo -l` printed a Defaults line written
 * in the executor ("env_reset, mail_badpass, secure_path=…" with bare colons, unwrapped, without use_pty). sudo 1.9.9
 * plugins/sudoers/fmtsudoers.c sudoers_format_default escapes SUDOERS_QUOTED (parse.h, ":\\,=#\"") with a backslash, parse.c
 * display_defaults joins the entries with ", " after a four-space indent, and lib/util/lbuf.c sudo_lbuf_println wraps at the last space
 * that fits 80 columns (else at the next one), indenting continuation lines by four.
 * Discriminated with git stash on src/network: 4 of the 5 cases fall. The witness (a member of sudo runs id as root) passes either way.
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

const asCam = async (setup: readonly string[] = []): Promise<(command: string) => Promise<string>> => {
  const machine = new LinuxServer('linux-server', 'SRV');
  const session = machine.openShellSession({ user: 'root' });
  for (const command of ['useradd -m -G sudo -s /bin/bash cam', 'echo cam:Secret-pass-42 | chpasswd', ...setup, 'su - cam']) {
    await machine.executeCommandInSession(command, session);
  }
  return (command) => machine.executeCommandInSession(command, session);
};

describe('sudoers as jammy ships and reads it', () => {
  it('WITNESS: a member of sudo runs id as root', async () => {
    const run = await asCam();
    expect(await run('echo Secret-pass-42 | sudo -S id -u')).toBe('[sudo] password for cam: 0');
  });

  it('/etc/sudoers is the file of the sudo package, and /etc/sudoers.d holds its README', async () => {
    const run = await asCam();
    expect(await run("echo Secret-pass-42 | sudo -S grep -Ev '^#|^$' /etc/sudoers")).toBe([
      '[sudo] password for cam: Defaults\tenv_reset', 'Defaults\tmail_badpass',
      'Defaults\tsecure_path="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin"', 'Defaults\tuse_pty',
      'root\tALL=(ALL:ALL) ALL', '%admin ALL=(ALL) ALL', '%sudo\tALL=(ALL:ALL) ALL', '@includedir /etc/sudoers.d',
    ].join('\n'));
  });

  it('visudo -c parses every file the directives name', async () => {
    const run = await asCam();
    expect(await run('echo Secret-pass-42 | sudo -S visudo -c')).toBe('[sudo] password for cam: /etc/sudoers: parsed OK\n/etc/sudoers.d/README: parsed OK');
  });

  it('sudo -l prints the parsed Defaults, escaped and wrapped as sudo does', async () => {
    const run = await asCam();
    expect(await run('echo Secret-pass-42 | sudo -S -l')).toMatch(new RegExp([
      '^\\[sudo\\] password for cam: Matching Defaults entries for cam on \\S+:',
      '    env_reset, mail_badpass,',
      '    secure_path=/usr/local/sbin\\\\:/usr/local/bin\\\\:/usr/sbin\\\\:/usr/bin\\\\:/sbin\\\\:/bin\\\\:/snap/bin,',
      '    use_pty\\n\\nUser cam may run',
    ].join('\\n')));
  });

  it('without @includedir, a rule of /etc/sudoers.d no longer applies', async () => {
    const run = await asCam(["echo 'cam ALL=(root) /usr/bin/id' > /etc/sudoers.d/cam", 'chmod 440 /etc/sudoers.d/cam',
      "sed -i 's/^@includedir.*//' /etc/sudoers", 'gpasswd -d cam sudo']);
    expect(await run('echo Secret-pass-42 | sudo -S id -u')).toMatch(/^\[sudo\] password for cam: cam is not in the sudoers file\./);
  });
});
