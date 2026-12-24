/**
 * The periodic jobs Ubuntu 22.04 ships, and the timers that start them.
 *
 * Measured before: seven timers with hand-written texts, whose services ran nothing (their programs were `#!/bin/sh` stubs);
 * no `logrotate.timer`, so no log ever rotated by itself; `RandomizedDelaySec=`, `OnStartupSec=`, `OnUnitInactiveSec=`,
 * `RemainAfterElapse=`, `OnClockChange=` and `OnTimezoneChange=` accepted and ignored; a second `OnCalendar=`
 * line replaced the first; no stamp file under `/var/lib/systemd/timers`; `flock`, `fstrim`, `systemd-tmpfiles`, `apt-config`
 * and `apt-helper` did not exist; `/tmp` survived a reboot; `SuccessExitStatus=` was ignored.
 *
 * Authorities: the official 22.04 cloud image (unit files, /etc/cron.*), dpkg 1.21.1ubuntu2, apt 2.4.5 (apt.systemd.daily,
 * cmdline/apt-config.cc), anacron 2.3-31ubuntu2, e2fsprogs 1.46.5, systemd v249 (core/timer.c, tmpfiles/tmpfiles.c),
 * util-linux v2.37.2 (flock.c, fstrim.c).
 *
 * Discriminated in a worktree at 57fbfd022: 16 of the 17 cases fall before. The WITNESS passes either
 * way: a oneshot service started by hand already ran its program.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import type { LinuxServiceManager } from '@/network/devices/linux/LinuxServiceManager';
import { Logger } from '@/network/core/Logger';

const MIDNIGHT = '2027-01-04 23:59:30';
const LOADED_RUNNER = 20_000;

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
});

function machine(): { run(command: string): Promise<string> } {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  return { run: async (command) => (await server.executeCommand(command)).trimEnd() };
}

const unitFile = (lines: readonly string[]): string => lines.join('\\n');

async function install(run: (command: string) => Promise<string>, name: string, lines: readonly string[]): Promise<void> {
  await run(`printf '${unitFile(lines)}\\n' > /etc/systemd/system/${name}; systemctl daemon-reload`);
}

describe('the timers of Ubuntu 22.04', () => {
  it('WITNESS: a oneshot service started by hand runs its program', async () => {
    const { run } = machine();
    await install(run, 'once.service', ['[Service]', 'Type=oneshot', 'ExecStart=/usr/bin/touch /tmp/once']);
    await run('systemctl start once');
    expect(await run('ls /tmp/once')).toBe('/tmp/once');
  });

  it('are the ten the packages install, with the vendor texts', async () => {
    const { run } = machine();
    expect(await run('systemctl list-timers --all | tail -1')).toBe('10 timers listed.');
    expect(await run('cat /lib/systemd/system/logrotate.timer')).toContain('OnCalendar=daily\nAccuracySec=1h\nPersistent=true');
    expect(await run('readlink /lib/systemd/system/timers.target.wants/systemd-tmpfiles-clean.timer')).toBe('../systemd-tmpfiles-clean.timer');
    expect(await run('ls /var/lib/systemd/timers | grep -c stamp-')).toBe('8');
  });

  it('logrotate runs by itself at midnight, and says so in list-timers and in its state file', async () => {
    const { run } = machine();
    await run(`date -s '${MIDNIGHT}'`);
    await run('sleep 120');
    await vi.waitFor(async () => expect(await run('head -1 /var/lib/logrotate/status')).toBe('logrotate state -- version 2'));
    expect(await run('systemctl list-timers logrotate.timer')).toMatch(/^Wed 2027-01-06 00:00:00 UTC +\S+.* left +Tue 2027-01-05 00:0\d:\d\d UTC .* ago +logrotate\.timer +logrotate\.service$/m);
  });

  it('dpkg-db-backup.timer keeps the dpkg database under /var/backups', async () => {
    const { run } = machine();
    await run('systemctl start dpkg-db-backup');
    expect(await run('ls /var/backups')).toMatch(/dpkg\.statoverride\.0/);
  });

  it('apt-daily-upgrade installs the security updates with the script of the apt package', async () => {
    const { run } = machine();
    const before = Number(await run('apt list --upgradable 2>/dev/null | grep -c jammy-security'));
    await run('systemctl start apt-daily; systemctl start apt-daily-upgrade');
    expect(before).toBeGreaterThan(0);
    expect(await run('apt list --upgradable 2>/dev/null | grep -c jammy-security')).toBe('0');
    expect(await run('ls /var/lib/apt/periodic')).toMatch(/download-upgradeable-stamp[\s\S]*upgrade-stamp/);
    expect(await run('systemctl is-failed apt-daily-upgrade')).toBe('inactive');
  }, LOADED_RUNNER);
});

describe('core/timer.c', () => {
  it('a random delay is added to the calendar, within its range', async () => {
    const { run } = machine();
    const line = await run('systemctl list-timers apt-daily-upgrade.timer | sed -n 2p');
    expect(line).not.toContain(' 06:00:00 ');
    const minutes = Number(line.slice(15, 17)) * 60 + Number(line.slice(18, 20));
    expect(minutes).toBeGreaterThanOrEqual(6 * 60);
    expect(minutes).toBeLessThan(7 * 60);
  });

  it('two OnCalendar lines are two triggers, and an empty one forgets them', async () => {
    const { run } = machine();
    await run("date -s '2027-01-05 10:00:00'");
    await install(run, 'x.service', ['[Service]', 'Type=oneshot', 'ExecStart=/bin/true']);
    await install(run, 'x.timer', ['[Timer]', 'OnCalendar=11:00', 'OnCalendar=12:00', '']);
    await run('systemctl start x.timer');
    expect(await run('systemctl list-timers x.timer | sed -n 2p')).toMatch(/^Tue 2027-01-05 11:00:00 UTC/);
    await install(run, 'y.service', ['[Service]', 'Type=oneshot', 'ExecStart=/bin/true']);
    await install(run, 'y.timer', ['[Timer]', 'OnCalendar=11:00', 'OnCalendar=', 'OnCalendar=13:00', '']);
    await run('systemctl start y.timer');
    expect(await run('systemctl list-timers y.timer | sed -n 2p')).toMatch(/^Tue 2027-01-05 13:00:00 UTC/);
  });

  it('OnUnitInactiveSec counts from the end of the last run, without waiting for the minute', async () => {
    const { run } = machine();
    await install(run, 'x.service', ['[Service]', 'Type=oneshot', 'ExecStart=/bin/sh -c "echo tour >> /tmp/tours"']);
    await install(run, 'x.timer', ['[Timer]', 'OnActiveSec=1', 'OnUnitInactiveSec=10', 'AccuracySec=1us', '']);
    await run('systemctl start x.timer; sleep 5');
    expect(await run('wc -l < /tmp/tours')).toBe('1');
    await run('sleep 10');
    expect(await run('wc -l < /tmp/tours')).toBe('2');
  });

  it('RemainAfterElapse=no unloads a timer that has nothing left to wait for', async () => {
    const { run } = machine();
    await install(run, 'x.service', ['[Service]', 'Type=oneshot', 'ExecStart=/bin/true']);
    await install(run, 'x.timer', ['[Timer]', 'OnActiveSec=1', 'AccuracySec=1us', 'RemainAfterElapse=no', '']);
    await run('systemctl start x.timer');
    expect(await run('systemctl is-active x.timer')).toBe('active');
    await run('sleep 3');
    expect(await run('systemctl is-active x.timer')).toBe('inactive');
  });

  it('a monotonic timer that fires on the very millisecond does not fire again', async () => {
    const { run } = machine();
    await install(run, 'x.service', ['[Service]', 'Type=oneshot', 'ExecStart=/bin/sh -c "echo tir >> /tmp/tirs"']);
    await install(run, 'x.timer', ['[Timer]', 'OnActiveSec=30s', 'AccuracySec=1us', '']);
    await run('systemctl start x.timer; sleep 90');
    expect(await run('cat /tmp/tirs')).toBe('tir');
  });

  it('a timer due on a fraction of a millisecond fires, and time goes on', () => {
    const at = Date.UTC(2027, 0, 1);
    let nowMs = at + 0.4;
    const waiting: { callback: () => void; dueMs: number }[] = [];
    const server = new LinuxServer('linux-server', 'SRV', 0, 0);
    const services = (server as unknown as { executor: { serviceMgr: LinuxServiceManager } }).executor.serviceMgr;
    services.setClock(() => nowMs);
    services.restart('systemd-tmpfiles-clean.timer');
    services.attachTimerWakes((callback, delayMs) => {
      const wake = { callback, dueMs: nowMs + delayMs };
      waiting.push(wake);
      return () => { waiting.splice(waiting.indexOf(wake), 1); };
    });
    let turns = 0;
    while (waiting.length > 0 && nowMs < at + 86_400_000 && turns++ < 1000) {
      const [next] = waiting.splice(0, 1);
      nowMs = Math.max(nowMs, next.dueMs);
      next.callback();
    }
    expect(nowMs).toBeGreaterThanOrEqual(at + 86_400_000);
  });

  it('OnClockChange fires when the clock is set', async () => {
    const { run } = machine();
    await install(run, 'x.service', ['[Service]', 'Type=oneshot', 'ExecStart=/usr/bin/touch /tmp/horloge']);
    await install(run, 'x.timer', ['[Timer]', 'OnClockChange=yes', '']);
    await run("systemctl start x.timer; date -s '2027-01-05 10:00:00'");
    expect(await run('ls /tmp/horloge')).toBe('/tmp/horloge');
  });

  it('systemctl status shows the trigger of a timer and the timer of a service', async () => {
    const { run } = machine();
    expect(await run('systemctl status logrotate.timer --no-pager')).toMatch(/^ {4}Trigger: \w{3} [\d-]+ 00:00:00 UTC; .* left\n {3}Triggers: ● logrotate\.service$/m);
    expect(await run('systemctl status logrotate.service --no-pager')).toMatch(/^TriggeredBy: ● logrotate\.timer$/m);
  });

  it('SuccessExitStatus makes a named status a success', async () => {
    const { run } = machine();
    await install(run, 'x.service', ['[Service]', 'Type=oneshot', 'ExecStart=/bin/sh -c "exit 73"', 'SuccessExitStatus=CANTCREAT']);
    expect(await run('systemctl start x; echo $?; systemctl is-failed x')).toBe('0\ninactive');
  });
});

describe('the programs they start', () => {
  it('flock refuses, waits and gives up as util-linux does', async () => {
    const { run } = machine();
    expect(await run('flock -n /tmp/verrou echo pris')).toBe('pris');
    await run('flock /tmp/verrou sleep 100 &');
    expect(await run('flock -n /tmp/verrou echo pris; echo $?')).toBe('1');
    expect(await run('flock -w 5 -E 9 --verbose /tmp/verrou echo pris; echo $?')).toBe('flock: timeout while waiting to get lock\n9');
    expect(await run('flock /tmp/verrou -c "echo libre"')).toMatch(/^libre\n\[1\]\+ +Done +flock \/tmp\/verrou sleep 100$/);
    expect(await run('exec 9>/tmp/m; flock -n 9; flock -n /tmp/m true; echo $?; exec 9>&-; flock -n /tmp/m true; echo $?')).toBe('1\n0');
  });

  it('systemd-tmpfiles creates, cleans by age and honours its exceptions', async () => {
    const { run } = machine();
    await run("printf 'd /srv/tmp 1777 root adm 1d\\nx /srv/tmp/sacre\\nf /srv/tmp/keep 0600 man man - bonjour\\\\n\\n' > /etc/tmpfiles.d/mon.conf");
    expect(await run('systemd-tmpfiles --create mon.conf; echo $?; stat -c "%a %U %G" /srv/tmp /srv/tmp/keep; cat /srv/tmp/keep')).toBe('0\n1777 root adm\n600 man man\nbonjour');
    await run("touch /srv/tmp/vieux /srv/tmp/sacre; date -s '+2 days'; touch /srv/tmp/neuf; systemd-tmpfiles --clean mon.conf");
    expect(await run('ls /srv/tmp')).toMatch(/^keep\s+neuf\s+sacre$/);
    expect(await run('systemd-tmpfiles; echo $?')).toBe('You need to specify at least one of --clean, --create or --remove.\n1');
  });

  it('a reboot empties /tmp and leaves /var/tmp alone', async () => {
    const { run } = machine();
    await run('touch /tmp/a /var/tmp/b; reboot');
    await vi.waitFor(async () => expect(await run('systemctl is-active systemd-tmpfiles-setup')).toBe('active'));
    expect(await run('ls /tmp /var/tmp')).toBe('/tmp:\n\n/var/tmp:\nb');
  });

  it('a boot forbids the logins, then systemd-user-sessions permits them, and utmp still lists the console', async () => {
    const { run } = machine();
    await run('reboot');
    await vi.waitFor(async () => expect(await run('systemctl is-active systemd-user-sessions')).toBe('active'));
    expect(await run('journalctl -b --no-pager -o cat | grep -E "^Finished (Create Vol|Permit)"')).toBe('Finished Create Volatile Files and Directories.\nFinished Permit User Sessions.');
    expect(await run('ls /run/nologin; who | cut -d" " -f1')).toBe("ls: cannot access '/run/nologin': No such file or directory\nroot");
    await run('systemctl stop systemd-user-sessions');
    expect(await run('cat /run/nologin')).toMatch(/^System is going down\. Unprivileged users/);
  });

  it('fstrim trims the mounted disks and refuses /proc', async () => {
    const { run } = machine();
    expect(await run('fstrim -av')).toMatch(/^\/: [\d.]+ GiB \(\d+ bytes\) trimmed on \/dev\/sda1$/m);
    expect(await run('fstrim /proc; echo $?')).toBe('fstrim: /proc: the discard operation is not supported\n1');
  });

  it('apt-config answers the shell of apt.systemd.daily', async () => {
    const { run } = machine();
    expect(await run('apt-config shell A APT::Periodic::Unattended-Upgrade D Dir::State/d N Nope')).toBe("A='1'\nD='/var/lib/apt/'");
    expect(await run('apt-config dump APT::Periodic::Unattended-Upgrade')).toBe('APT::Periodic::Unattended-Upgrade "1";');
  });
});
