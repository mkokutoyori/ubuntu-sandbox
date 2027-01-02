/**
 * Who owns /dev/ttyN: `root:tty` 0620 for a console nobody uses (udev, rules.d/50-udev-default.rules of systemd v249.11, line 20), and the user of
 * the session for the console of a session (session_prepare_vt of logind-session.c changes the owner only; login of shadow 4.8.1 applies TTYGROUP
 * and TTYPERM). `last` of util-linux 2.37.2 reads that owner (is_phantom, login-utils/last.c).
 *
 * Measured before: every /dev/ttyN was `root:root` 0666, so `last` printed `gone - no logout` for the session that `who` was showing on a linux-pc.
 * 3 of the 4 cases fall on e565af106; the console of a server passes either way (witness: login already gave it to root, 0600).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { LinuxMachine } from '@/network/devices/LinuxMachine';
import { resetCounters } from '@/network/core/types';

const ownerOf = async (machine: LinuxMachine, path: string): Promise<string> => (await machine.executeCommand(`stat -c '%U:%G %a' ${path}`)).trim();

describe('the console of a Linux machine', () => {
  beforeEach(() => resetCounters());

  it('belongs to root and the group tty while nobody uses it', async () => {
    expect(await ownerOf(new LinuxPC('linux-pc', 'pc1'), '/dev/tty2')).toBe('root:tty 620');
    expect(await ownerOf(new LinuxServer('linux-server', 'srv1'), '/dev/tty2')).toBe('root:tty 620');
  });

  it('belongs to the user of the session on a PC', async () => {
    expect(await ownerOf(new LinuxPC('linux-pc', 'pc1'), '/dev/tty1')).toBe('user:tty 620');
  });

  it('is what login made it on a server', async () => {
    expect(await ownerOf(new LinuxServer('linux-server', 'srv1'), '/dev/tty1')).toBe('root:tty 600');
  });

  it('lets last see that the session is still open, also after a reboot', async () => {
    const pc = new LinuxPC('linux-pc', 'pc1');
    const session = /^user +tty1 .* still logged in$/m;
    expect(await pc.executeCommand('last')).toMatch(session);
    await pc.executeCommand('echo admin | sudo -S reboot');
    expect(await pc.executeCommand('last')).toMatch(session);
  });
});
