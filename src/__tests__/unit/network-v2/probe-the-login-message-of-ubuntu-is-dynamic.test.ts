/**
 * MEASURED: a login printed one frozen line, kept in an /etc/motd that Ubuntu
 * does not ship; /etc/update-motd.d held one script nobody ran; `apt update` ran no
 * hook; `apt-check` did not exist; Unattended-Upgrade::Automatic-Reboot was
 * accepted and ignored; `run-parts` lost the blank lines of its scripts;
 * `time` was dispatched as a program (no builtin, no pipeline, report on
 * stdout without its last newline).
 * AUTHORITY: the files of base-files, update-notifier-common 3.192.54.8 and
 * unattended-upgrades 2.8ubuntu1 of the official Ubuntu 22.04 image
 * (apt_check.py, unattended-upgrade); pam_motd of Linux-PAM 1.4.0; apt 2.4.5
 * (RunScripts); bash 5.1 (parse.y timespec, print_formatted_time).
 * DISCRIMINATION: 9 of the 11 cases fall before. The two that pass either way are
 * the WITNESSES: a static /etc/motd is shown, and ~/.hushlogin hides everything.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); Logger.reset();
});

async function lab(): Promise<{ login(): Promise<string>; run(command: string): Promise<string> }> {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
  new Cable('c').connect(server.getPort('eth0')!, pc.getPort('eth0')!);
  const run = async (command: string): Promise<string> => (await server.executeCommand(command)).trimEnd();
  await run('ip addr add 10.0.0.2/24 dev eth0');
  await pc.executeCommand('sudo ip addr add 10.0.0.10/24 dev eth0');
  await run('useradd -m -s /bin/bash lea; echo lea:pw | chpasswd');
  const login = async (): Promise<string> => {
    await pc.executeCommand("printf 'pw\\nexit\\n' > /tmp/typed");
    return pc.executeCommand('sshpass -p pw ssh -o StrictHostKeyChecking=accept-new lea@10.0.0.2 < /dev/null');
  };
  return { login, run };
}

describe('the message of a login', () => {
  it('is what the scripts of /etc/update-motd.d print', async () => {
    const { login, run } = await lab();
    const shown = await login();
    expect(shown).toMatch(/Welcome to Ubuntu 22\.04\.\d LTS \(GNU\/Linux 5\.15\.0-\d+-generic x86_64\)\n\n \* Documentation: {2}https:\/\/help\.ubuntu\.com\n/);
    expect(shown).toMatch(/\n\d+ updates can be applied immediately\.\n\d+ of these updates are standard security updates\.\n/);
    expect(await run('head -1 /run/motd.dynamic')).toContain('Welcome to Ubuntu');
  });

  it('loses a part whose script is no longer executable, and gains one an administrator adds', async () => {
    const { login, run } = await lab();
    await run("chmod -x /etc/update-motd.d/10-help-text; printf '#!/bin/sh\\necho Clinique des Lilas\\n' > /etc/update-motd.d/99-clinique; chmod +x /etc/update-motd.d/99-clinique");
    const shown = await login();
    expect(shown).not.toContain('Documentation:');
    expect(shown).toContain('Clinique des Lilas');
  });

  it('asks for a restart once a package has requested it', async () => {
    const { login, run } = await lab();
    await run('DPKG_MAINTSCRIPT_PACKAGE=libc6 /usr/share/update-notifier/notify-reboot-required');
    expect(await run('cat /run/reboot-required.pkgs')).toBe('libc6');
    expect(await login()).toContain('*** System restart required ***');
  });

  it('counts no update left after an upgrade, because apt ran its hook', async () => {
    const { login, run } = await lab();
    await run('apt-get -y upgrade');
    expect(await run('/usr/lib/update-notifier/apt-check')).toBe('0;0');
    expect(await login()).toContain('\n0 updates can be applied immediately.\n');
  });

  it('WITNESS: shows a static /etc/motd', async () => {
    const { login, run } = await lab();
    await run("echo 'Serveur de la clinique' > /etc/motd");
    expect(await login()).toContain('Serveur de la clinique');
  });

  it('WITNESS: is silent for an account with ~/.hushlogin', async () => {
    const { login, run } = await lab();
    await run("echo 'Serveur de la clinique' > /etc/motd; touch ~lea/.hushlogin");
    expect(await login()).not.toMatch(/Welcome to Ubuntu|Serveur de la clinique/);
  });
});

describe('the tools behind it', () => {
  it('run-parts keeps the blank lines of its scripts', async () => {
    const { run } = await lab();
    await run("mkdir /tmp/p; printf '#!/bin/sh\\necho\\necho un\\necho\\n' > /tmp/p/1; printf '#!/bin/sh\\necho\\n' > /tmp/p/2; printf '#!/bin/sh\\necho deux\\n' > /tmp/p/3; chmod +x /tmp/p/*");
    expect(await run('run-parts /tmp/p')).toBe('\nun\n\n\ndeux');
  });

  it('apt refuses to go on when a hook fails', async () => {
    const { run } = await lab();
    await run(`echo 'APT::Update::Post-Invoke-Success {"false";};' > /etc/apt/apt.conf.d/98perso`);
    expect(await run('apt-get update; echo $?')).toContain("E: Problem executing scripts APT::Update::Post-Invoke-Success 'false'\nE: Sub-process returned an error code\n100");
  });

  it('unattended-upgrade reboots only when asked to and when a restart is required', async () => {
    const { run } = await lab();
    await run(`echo 'Unattended-Upgrade::Automatic-Reboot "true"; Unattended-Upgrade::Automatic-Reboot-Time "02:00";' > /etc/apt/apt.conf.d/98perso`);
    await run('unattended-upgrade');
    expect(await run('tail -1 /var/log/unattended-upgrades/unattended-upgrades.log')).not.toContain('rebooting');
    await run('/usr/share/update-notifier/notify-reboot-required; unattended-upgrade');
    expect(await run('grep -c "WARNING Found /var/run/reboot-required, rebooting" /var/log/unattended-upgrades/unattended-upgrades.log')).toBe('1');
    expect(await run('cat /run/systemd/shutdown/scheduled')).toContain('MODE=reboot');
  });

  it('time is a word of the shell: it times a builtin or a whole pipeline, and reports on stderr', async () => {
    const { run } = await lab();
    expect(await run('{ time printf "a\\nb\\n" | wc -l; } 2>/tmp/t; cat /tmp/t')).toMatch(/^2\n\nreal\t0m0\.\d{3}s\nuser\t0m0\.\d{3}s\nsys\t0m0\.\d{3}s$/);
    expect(await run("TIMEFORMAT='%0R s'; time sleep 2; echo fin")).toBe('2 s\nfin');
    expect(await run('time -p true')).toMatch(/^real 0\.0\d\nuser 0\.00\nsys 0\.00$/);
    expect(await run('type time')).toBe('time is a shell keyword');
  });

  it('date understands a fraction of a second', async () => {
    const { run } = await lab();
    expect(await run('date -u -d "2026-01-01 00:00:10 UTC - 1.5 seconds" +%S.%3N; date -u -d @1.25 +%s.%N')).toBe('08.500\n1.250000000');
  });
});
