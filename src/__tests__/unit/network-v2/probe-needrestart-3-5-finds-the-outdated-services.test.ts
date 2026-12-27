/*
 * needrestart 3.5-5ubuntu2.6 (the jammy package, unpacked and read: usr/sbin/needrestart, NeedRestart/UI/stdio.pm, UI/Debconf.pm, Kernel/Linux.pm, hook.d/10-dpkg, apt-pinvoke, dpkg-status) and what it reads:
 *   - /proc/PID/exe and /proc/PID/maps name the file a process was started from: fs/proc/task_mmu.c and fs/d_path.c print the inode the process holds, follow a rename and append ` (deleted)` once it is unlinked.
 *     The simulator recomputed both from the path, so a program replaced by its package looked as if it was running already.
 *   - dpkg unpacks a new file over the old one (a new inode) and calls the status-logger commands of /etc/dpkg/dpkg.cfg.d, apt runs DPkg::Post-Invoke.
 *   - the postinst of the jammy packages: most restart their unit, dbus asks for a reboot, libc6 re-executes the manager and calls notify-reboot-required.
 *   - systemctl.c 249: `status PID` answers for the unit the process belongs to, `-n 0` and `-o cat` take their value from the next word, a pid without a unit is `Failed to get unit for PID N`.
 *   - /boot of linux-image-5.15.0-130-generic and linux-modules-5.15.0-130-generic (sizes, config, links written by linux-update-symlinks); the version of the running kernel is the one in the image header.
 *   - debconf 1.5.79 without whiptail: the dialog front end refuses and the readline one asks (Element/Teletype/Multiselect.pm).
 *
 * Measured against the commit before (git stash push -- src/network): the 14 cases fall except the WITNESS (a service just started runs the file of its path).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance();
});

const NOTHING_ELSE = [
  'No containers need to be restarted.', '', 'No user sessions are running outdated binaries.', '',
  'No VM guests are running outdated hypervisor (qemu) binaries on this host.',
];

async function server(installs = true): Promise<LinuxServer> {
  const machine = new LinuxServer('linux-server', 'SRV');
  machine.powerOn();
  if (installs) await machine.executeCommand('apt-get install -y needrestart');
  return machine;
}

const pidOf = async (machine: LinuxServer, name: string): Promise<string> => (await machine.executeCommand(`pgrep -o -x ${name}`)).trim();

describe('the image a process runs', () => {
  it('WITNESS a service just started runs the file of its path', async () => {
    const machine = await server(false);
    expect(await machine.executeCommand(`readlink /proc/${await pidOf(machine, 'cron')}/exe`)).toBe('/usr/sbin/cron');
  });

  it('follows the file through a rename and says when it is gone, in exe and in maps', async () => {
    const machine = await server(false);
    const pid = await pidOf(machine, 'cron');
    await machine.executeCommand('mv /usr/sbin/cron /root/moved');
    expect(await machine.executeCommand(`readlink /proc/${pid}/exe`)).toBe('/root/moved');
    await machine.executeCommand('rm /root/moved');
    expect(await machine.executeCommand(`readlink /proc/${pid}/exe`)).toBe('/root/moved (deleted)');
    expect(await machine.executeCommand(`grep -c '/root/moved (deleted)' /proc/${pid}/maps`)).toBe('4');
  });

  it('is still readable through /proc/PID/exe once the file is deleted', async () => {
    const machine = await server(false);
    const pid = await pidOf(machine, 'cron');
    const inode = await machine.executeCommand('stat -c %i /usr/sbin/cron');
    await machine.executeCommand('rm /usr/sbin/cron');
    expect(await machine.executeCommand(`stat -L -c '%i %s' /proc/${pid}/exe`)).toMatch(new RegExp(`^${inode} \\d{5,}$`));
  });
});

describe('dpkg replaces the files', () => {
  it('an upgraded libc6 leaves the running services on the deleted library', async () => {
    const machine = await server(false);
    const pid = await pidOf(machine, 'rsyslogd');
    await machine.executeCommand('apt-get update');
    expect(await machine.executeCommand('apt-get install -y --only-upgrade libc6')).toContain('The following packages will be upgraded:\n  libc6\n1 upgraded, 0 newly installed');
    expect(await machine.executeCommand(`grep -c 'libc.so.6 (deleted)' /proc/${pid}/maps`)).toBe('2');
    expect(await machine.executeCommand('readlink /proc/1/exe')).toBe('/usr/lib/systemd/systemd');
  });

  it('a reinstalled cron is restarted by its postinst, a reinstalled dbus asks for a reboot', async () => {
    const machine = await server(false);
    const [cron, dbus] = [await pidOf(machine, 'cron'), await pidOf(machine, 'dbus-daemon')];
    const said = await machine.executeCommand('apt-get install -y --reinstall cron dbus');
    expect(said).toContain('Setting up dbus (1.12.20-2ubuntu4) ...\nA reboot is required to replace the running dbus-daemon.\nPlease reboot the system when convenient.');
    expect(await pidOf(machine, 'cron')).not.toBe(cron);
    expect(await pidOf(machine, 'dbus-daemon')).toBe(dbus);
    expect(await machine.executeCommand('cat /run/reboot-required')).toBe('*** System restart required ***');
  });
});

describe('needrestart', () => {
  it('has nothing to say on a machine that runs what it holds', async () => {
    const machine = await server();
    expect((await machine.executeCommand('needrestart')).split('\n')).toEqual([
      '', 'Running kernel seems to be up-to-date.', '', 'No services need to be restarted.', '', ...NOTHING_ELSE,
    ]);
  });

  it('lists the services whose program changed, restarts them with -r a and leaves the greylisted ones', async () => {
    const machine = await server();
    await machine.executeCommand('for f in /usr/sbin/cron /usr/sbin/rsyslogd /usr/bin/dbus-daemon; do cp $f $f.new; mv $f.new $f; done');
    expect(await machine.executeCommand('needrestart -b')).toContain('NEEDRESTART-KSTA: 1\nNEEDRESTART-SVC: cron.service\nNEEDRESTART-SVC: dbus.service\nNEEDRESTART-SVC: rsyslog.service');
    expect(await machine.executeCommand('needrestart')).toContain([
      'Services to be restarted:', ' systemctl restart cron.service', ' systemctl restart rsyslog.service', '',
      'Service restarts being deferred:', ' /etc/needrestart/restart.d/dbus.service', '', ...NOTHING_ELSE,
    ].join('\n'));
    expect(await machine.executeCommand('needrestart -r a')).toContain('Restarting services...\n systemctl restart cron.service rsyslog.service\n\nService restarts being deferred:');
    expect(await machine.executeCommand('needrestart -b')).toMatch(/KSTA: 1\nNEEDRESTART-SVC: dbus\.service$/);
  });

  it('runs after apt through DPkg::Post-Invoke, and only when a package was unpacked', async () => {
    const machine = await server();
    await machine.executeCommand('cp /usr/sbin/cron /root/c; mv /root/c /usr/sbin/cron');
    expect(await machine.executeCommand('apt-get install -y --reinstall tree')).toMatch(/Setting up tree \(\S+\) \.\.\.\n\nRunning kernel seems to be up-to-date\.\n\nServices to be restarted:\n systemctl restart cron\.service\n/);
    expect(await machine.executeCommand('apt-get purge -y tree')).not.toContain('Running kernel');
    expect(await machine.executeCommand('NEEDRESTART_SUSPEND=1 apt-get install -y --reinstall cron')).toContain('packages have been installed but needrestart is suspended');
  });

  it('obeys its configuration: conf.d, override_rc, blacklist_rc, kernelhints, and refuses a broken file', async () => {
    const machine = await server();
    await machine.executeCommand('cp /usr/sbin/cron /root/c; mv /root/c /usr/sbin/cron');
    await machine.executeCommand(`echo '$nrconf{override_rc}->{qr(^cron)} = 0;' > /etc/needrestart/conf.d/a.conf`);
    expect(await machine.executeCommand('needrestart -r a')).toContain('Service restarts being deferred:\n systemctl restart cron.service');
    await machine.executeCommand(`echo '$nrconf{blacklist_rc} = [ qr(^cron) ];' > /etc/needrestart/conf.d/a.conf`);
    expect(await machine.executeCommand('needrestart')).toContain('No services need to be restarted.');
    await machine.executeCommand(`echo '$nrconf{restart} = ' > /etc/needrestart/conf.d/a.conf`);
    expect(await machine.executeCommand('needrestart 2>&1; echo $?')).toMatch(/^Error parsing \/etc\/needrestart\/conf\.d\/a\.conf: syntax error at [\s\S]*\n255$/);
  });

  it('announces a newer kernel image and speaks the language of nagios', async () => {
    const machine = await server();
    await machine.executeCommand('fallocate -l 2M /boot/vmlinuz-5.15.0-131-generic');
    expect(await machine.executeCommand('needrestart -k')).toContain('Pending kernel upgrade!\n\nRunning kernel version:\n  5.15.0-130-generic\n\nDiagnostics:\n  The currently running kernel version is not the expected kernel version 5.15.0-131-generic.');
    expect(await machine.executeCommand('needrestart -b -k')).toContain('NEEDRESTART-KEXP: 5.15.0-131-generic\nNEEDRESTART-KSTA: 3');
    expect(await machine.executeCommand('needrestart -p; echo $?')).toBe(
      'CRIT - Kernel: 5.15.0-130-generic!=5.15.0-131-generic (!!), Services: none, Containers: none, Sessions: none|Kernel=2;0;;0;2 Services=0;;0;0 Containers=0;;0;0 Sessions=0;0;;0\n2');
  });

  it('refuses what the program refuses', async () => {
    const machine = await server();
    expect(await machine.executeCommand('needrestart -r z 2>&1; echo $?')).toBe("ERROR: Unknown restart option 'z'!\n255");
    expect(await machine.executeCommand('needrestart -Z 2>&1; echo $?')).toMatch(/^Unknown option: Z\nUsage:\n\n {2}needrestart \[-vn\][\s\S]*\n1$/);
    expect(await machine.executeCommand('needrestart -c /nowhere 2>&1')).toBe("ERROR: Could not read config file '/nowhere'!");
  });

  it('asks on a terminal through the readline front end of debconf and restarts the chosen services', async () => {
    const machine = await server();
    await machine.executeCommand('for f in /usr/sbin/cron /usr/sbin/rsyslogd; do cp $f $f.new; mv $f.new $f; done');
    const session = new LinuxTerminalSession('t', machine);
    const type = async (text: string): Promise<string> => {
      const before = session.lines.length;
      session.setInput(text);
      session.setInputBuf(text);
      session.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
      for (let turn = 0; turn < 200; turn++) await new Promise((resolve) => { setTimeout(resolve, 1); });
      return session.lines.slice(before).map((line) => line.text).join('\n');
    };
    expect(await type('sudo needrestart')).toContain([
      'Daemons using outdated libraries', '--------------------------------', '', '', '  1. cron.service  2. rsyslog.service  3. none of the above', '',
      '(Enter the items or ranges you want to select, separated by spaces.)',
    ].join('\n'));
    expect(await type('1')).toContain(' systemctl restart cron.service\nService restarts being deferred:\n systemctl restart rsyslog.service');
  });
});

describe('what it reads', () => {
  it('systemctl status takes a pid and a number of journal lines', async () => {
    const machine = await server(false);
    const status = await machine.executeCommand(`systemctl -n 0 --full status ${await pidOf(machine, 'cron')}`);
    expect(status).toMatch(/^● cron\.service - Regular background program processing daemon\n/);
    expect(status).not.toMatch(/systemd\[1\]: Started/);
    expect(await machine.executeCommand('systemctl status 99999 2>&1; echo $?')).toBe('Failed to get unit for PID 99999: PID 99999 does not belong to any loaded unit.\n1');
  });

  it('/boot holds the kernel the machine runs, its configuration and its links', async () => {
    const machine = await server(false);
    expect(await machine.executeCommand('cd /boot && stat -c "%A %s %N" *')).toBe([
      "-rw------- 6294491 'System.map-5.15.0-130-generic'", "-rw-r--r-- 262228 'config-5.15.0-130-generic'",
      "lrwxrwxrwx 29 'initrd.img' -> 'initrd.img-5.15.0-130-generic'", "-rw-r--r-- 107438592 'initrd.img-5.15.0-130-generic'",
      "lrwxrwxrwx 29 'initrd.img.old' -> 'initrd.img-5.15.0-130-generic'", "lrwxrwxrwx 26 'vmlinuz' -> 'vmlinuz-5.15.0-130-generic'",
      "-rw------- 11714408 'vmlinuz-5.15.0-130-generic'", "lrwxrwxrwx 26 'vmlinuz.old' -> 'vmlinuz-5.15.0-130-generic'",
    ].join('\n'));
    expect(await machine.executeCommand('wc -c < /boot/config-$(uname -r); md5sum < /boot/config-$(uname -r)')).toBe('262228\n3b16fad94513f6b15088b0ba35206b0c  -');
    expect(await machine.executeCommand('dpkg -S /boot/vmlinuz-$(uname -r)')).toBe('linux-image-5.15.0-130-generic: /boot/vmlinuz-5.15.0-130-generic');
  });
});
