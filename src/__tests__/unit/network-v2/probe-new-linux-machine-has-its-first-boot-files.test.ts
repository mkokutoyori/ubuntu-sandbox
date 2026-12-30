/**
 * A machine placed on the canvas has already booted: systemd-tmpfiles-setup.service (`systemd-tmpfiles --create --remove --boot
 * --exclude-prefix=/dev`, systemd v249.11) then systemd-user-sessions.service have run. The rules are the tmpfiles.d files of the packages, already
 * on the disk (tmpfiles/TmpfilesConfiguration.ts); what they create is read from them, not listed in the code.
 *
 * Measured before: on a new linux-pc or linux-server the same command still created 22 paths and turned /run/utmp from 0644 to 0664, while a
 * machine rebooted once had them. Cost of the pass: 5 to 50 ms for a machine; put back from the first machine of the same image: 0.1 ms.
 * 6 of the 9 cases fall on e565af106. Pass either way: /run/nologin is gone and the console session is still in utmp (witnesses: the pass that
 * was missing creates the first and empties the second), what one machine deletes is not missing from the next one (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { TmpfilesRun } from '@/network/devices/linux/tmpfiles/TmpfilesRun';
import type { LinuxMachine } from '@/network/devices/LinuxMachine';
import { resetCounters } from '@/network/core/types';

const EVERY_FILE = "find / \\( -path /proc -o -path /sys -o -path /dev \\) -prune -o -printf '%p %y %m %u %g %l\\n' 2>/dev/null | sort";
const BOOT_PASS = 'systemd-tmpfiles --create --remove --boot --exclude-prefix=/dev';

const machines: ReadonlyArray<readonly [string, () => LinuxMachine]> = [
  ['linux-pc', () => new LinuxPC('linux-pc', 'pc1')],
  ['linux-server', () => new LinuxServer('linux-server', 'server1')],
];

function placed(build: () => LinuxMachine): LinuxMachine {
  const machine = build();
  machine.powerOn();
  return machine;
}

const filesOf = async (machine: LinuxMachine): Promise<string[]> => (await machine.executeCommand(EVERY_FILE)).split('\n');

describe.each(machines)('a new %s', (_type, build) => {
  beforeEach(() => resetCounters());

  it('has what systemd-tmpfiles creates at boot', async () => {
    const files = await filesOf(placed(build));
    for (const line of [
      '/tmp/.X11-unix d 1777 root root ', '/var/log/private d 700 root root ', '/var/lib/dbus/machine-id l 777 root root /etc/machine-id',
      '/run/systemd/shutdown d 755 root root ', '/run/shm l 777 root root /dev/shm', '/run/utmp f 664 root utmp ',
    ]) expect(files).toContain(line);
  });

  it('leaves the same pass nothing to create but the notice of a boot in progress', async () => {
    const machine = placed(build);
    const before = await filesOf(machine);
    await machine.executeCommand(machine instanceof LinuxPC ? `echo admin | sudo -S ${BOOT_PASS}` : BOOT_PASS);
    const created = (await filesOf(machine)).filter((line) => !before.includes(line) && !line.startsWith('/run/sudo/'));
    expect(created).toEqual(['/run/nologin f 644 root root ']);
  });

  it('has ended its boot: users may log in, and who shows the console session', async () => {
    const machine = placed(build);
    expect(await machine.executeCommand('ls /run/nologin')).toContain('No such file or directory');
    expect(await machine.executeCommand('who')).toMatch(/^\w+ +tty1 /m);
  });
});

describe('the machines of one image', () => {
  beforeEach(() => resetCounters());

  it('have the same files, and the pass runs for the first one only', async () => {
    const [first, second] = [new LinuxServer('linux-server', 'srv'), new LinuxServer('linux-server', 'srv')];
    const passes: unknown[] = [];
    const { perform } = TmpfilesRun.prototype;
    TmpfilesRun.prototype.perform = function counted(operations: number): void { passes.push(operations); perform.call(this, operations); };
    let third: LinuxServer;
    try { third = new LinuxServer('linux-server', 'srv'); } finally { TmpfilesRun.prototype.perform = perform; }
    const trees = await Promise.all([first, second, third].map(filesOf));
    expect(trees[0]).toContain('/var/lib/private d 700 root root ');
    expect(trees[1]).toEqual(trees[0]);
    expect(trees[2]).toEqual(trees[0]);
    expect(passes.length).toBeLessThanOrEqual(1);
  });

  it('do not miss what another one deleted', async () => {
    const first = new LinuxServer('linux-server', 'srv1');
    await first.executeCommand('rm -rf /var/log/private /var/log/apt');
    const files = await filesOf(new LinuxServer('linux-server', 'srv2'));
    expect(files).toContain('/var/log/apt d 755 root root ');
  });

  it('keep the same files after a reboot', async () => {
    const machine = new LinuxServer('linux-server', 'srv');
    const settled = (lines: string[]): string[] => lines.filter((line) => /^\/(tmp|var\/lib\/systemd|var\/lib\/dbus|var\/log\/private|run\/(shm|lvm|sudo|log|utmp))/.test(line));
    const before = settled(await filesOf(machine));
    await machine.executeCommand('reboot');
    expect(before).toContain('/tmp/.X11-unix d 1777 root root ');
    expect(settled(await filesOf(machine))).toEqual(before);
  });
});
