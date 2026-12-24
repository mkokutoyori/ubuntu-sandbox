/**
 * `timedatectl` and `localectl` obeyed any account, answered every error with status 0 on stdout, and lacked set-time, set-local-rtc,
 * -p, --value and RTCTimeUSec (`show` printed an invented TimezoneOffset). `hostnamectl` and `loginctl enable-linger` refused an
 * ordinary user without ever opening the polkit dialogue, and refused lingering for oneself, which the policy grants to anyone.
 * Ported from systemd v249: timedatectl.c, timedated.c, localectl.c, localed.c, logind-dbus.c (method_set_user_linger),
 * bus-print-properties.c, and the policies hostname1, locale1, timedate1, login1.
 *
 * Discriminated on the parent tree: 30 of the 31 cases fall. The one that passes either way is the witness (root is never asked).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { reinstallDefaultShells } from '@/shell';
import { ONLY_ADMINISTRATOR_IS_USER, polkitTerminal } from './_helpers/polkitTerminal';

const REQUIRED = 'Interactive authentication required.';

let pc: LinuxPC;
const run = async (line: string): Promise<string> => (await pc.executeCommand(line)).replace(/\n$/, '');

beforeEach(async () => {
  reinstallDefaultShells();
  pc = new LinuxPC('linux-pc', 'P', 0, 0);
  pc.powerOn();
  await run(`${ONLY_ADMINISTRATOR_IS_USER}; sudo systemctl start chrony`);
});

describe('without a terminal, the daemons refuse an ordinary user', () => {
  it.each([
    ['timedatectl set-timezone Europe/Paris', `Failed to set time zone: ${REQUIRED}`],
    ['timedatectl set-ntp off', `Failed to set ntp: ${REQUIRED}`],
    ['timedatectl set-local-rtc 1', `Failed to set local RTC: ${REQUIRED}`],
    ['localectl set-locale C.UTF-8', `Failed to issue method call: ${REQUIRED}`],
    ['localectl set-keymap fr', `Failed to set keymap: ${REQUIRED}`],
    ['loginctl enable-linger bob', `Could not enable linger: ${REQUIRED}`],
  ])('%s', async (line, complaint) => {
    const before = await run('timedatectl show -p Timezone -p LocalRTC -p NTP; localectl; ls /var/lib/systemd');
    expect(await run(`${line} 2>/dev/null; echo $?`)).toBe('1');
    expect(await run(line)).toBe(complaint);
    expect(await run('timedatectl show -p Timezone -p LocalRTC -p NTP; localectl; ls /var/lib/systemd')).toBe(before);
  });

  it('but anyone may linger, and asking for what is already so needs nobody', async () => {
    expect(await run('loginctl enable-linger; echo $?; ls /var/lib/systemd/linger')).toBe('0\nuser');
    expect(await run('timedatectl set-timezone Etc/UTC; localectl set-keymap us; echo $?')).toBe('0');
  });

  it('witness: root is never asked', async () => {
    expect(await run('sudo timedatectl set-timezone Europe/Paris; tail -1 /etc/timezone')).toBe('Europe/Paris');
  });
});

const asking = (action: string, message: string): string[] =>
  [`==== AUTHENTICATING FOR org.freedesktop.${action} ===`, message, 'Authenticating as: user'];

describe('on a terminal, polkit asks and the command goes on', () => {
  it.each([
    ['timedatectl set-timezone Europe/Paris', 'timedate1.set-timezone', 'Authentication is required to set the system timezone.', 'cat /etc/timezone', 'Europe/Paris'],
    ['timedatectl set-ntp 0', 'timedate1.set-ntp', 'Authentication is required to control whether network time synchronization shall be enabled.', 'systemctl is-active chrony', 'inactive'],
    ['localectl set-keymap fr', 'locale1.set-keyboard', 'Authentication is required to set the system keyboard settings.', 'grep LAYOUT /etc/default/keyboard', 'XKBLAYOUT="fr"'],
    ['hostnamectl set-hostname newname', 'hostname1.set-static-hostname', 'Authentication is required to set the statically configured local hostname, as well as the pretty hostname.', 'cat /etc/hostname', 'newname'],
    ['loginctl enable-linger bob', 'login1.set-user-linger', 'Authentication is required to run programs as a non-logged-in user.', 'ls /var/lib/systemd/linger', 'bob'],
  ])('%s', async (line, action, message, reading, expected) => {
    const before = await run(reading);
    const tty = polkitTerminal(pc);
    expect(await tty.type(line)).toEqual(asking(action, message));
    expect(await run(reading)).toBe(before);
    const out = (await tty.password('Zz9pass-1')).join('\n');
    expect(out).toContain('==== AUTHENTICATION COMPLETE ===');
    expect(out).not.toContain('AUTHENTICATING FOR');
    expect(await run(reading)).toBe(expected);
  });

  it('a wrong password is an access denied, and nothing changes', async () => {
    const tty = polkitTerminal(pc);
    await tty.type('timedatectl set-timezone Europe/Paris');
    expect((await tty.password('nope')).join('\n')).toContain('Failed to set time zone: Access denied');
    expect(await run('cat /etc/timezone')).toBe('Etc/UTC');
  });

  it('nothing is asked for a request that would be refused anyway, nor with --no-ask-password', async () => {
    const tty = polkitTerminal(pc);
    expect((await tty.type('timedatectl set-timezone Mars/Olympus')).join('\n')).toContain("Failed to set time zone: Invalid or not installed time zone 'Mars/Olympus'");
    expect((await tty.type('timedatectl set-time 12:00')).join('\n')).toContain('Failed to set time: Automatic time synchronization is enabled');
    expect((await tty.type('timedatectl --no-ask-password set-timezone Europe/Paris')).join('\n')).toContain(`Failed to set time zone: ${REQUIRED}`);
  });
});

describe('timedatectl, as root', () => {
  it('set-time moves both clocks, date -s only the system one', async () => {
    await run('sudo timedatectl set-ntp false; sudo timedatectl set-time "2031-05-06 07:08:09"');
    const both = await run('timedatectl');
    expect(both).toMatch(/Universal time: Tue 2031-05-06 07:08:\d\d UTC\n {17}RTC time: Tue 2031-05-06 07:08:/);
    expect(await run('journalctl -t systemd-timedated -o cat')).toContain('chrony.service: Disabling unit.\nSet NTP to disabled.\nChanged local time to Tue 2031-05-06 07:08:09 UTC');
    await run('sudo date -s "2032-01-01 00:00:00"');
    expect(await run('timedatectl')).toMatch(/Universal time: Thu 2032-01-01 .*\n {17}RTC time: Tue 2031-05-06/);
  });

  it('set-local-rtc writes /etc/adjtime, moves the RTC and warns', async () => {
    await run('sudo timedatectl set-ntp 0; sudo timedatectl set-timezone Asia/Tokyo; sudo timedatectl set-time "2031-05-06 07:08:09"; sudo timedatectl set-local-rtc yes');
    expect(await run('cat /etc/adjtime')).toBe('0.0 0 0\n0\nLOCAL');
    const out = await run('timedatectl');
    expect(out).toMatch(/Local time: Tue 2031-05-06 07:08:\d\d JST\n.*2031-05-05 22:08:\d\d UTC\n {17}RTC time: Tue 2031-05-06 07:08:/);
    expect(out).toContain('          RTC in local TZ: yes\n\nWarning: The system is configured to read the RTC time in the local time zone.');
    await run('sudo timedatectl set-local-rtc 0');
    expect(await run('ls /etc/adjtime')).toContain('No such file');
  });

  it('show has the seven properties of timedated, filtered by -p, bare with --value', async () => {
    const names = (await run('timedatectl show')).split('\n').map((line) => line.split('=')[0]);
    expect(names).toEqual(['Timezone', 'LocalRTC', 'CanNTP', 'NTP', 'NTPSynchronized', 'TimeUSec', 'RTCTimeUSec']);
    expect(await run('timedatectl show -p NTP -p Timezone')).toBe('Timezone=Etc/UTC\nNTP=yes');
    expect(await run('timedatectl show --property=CanNTP --value')).toBe('yes');
    expect(await run('timedatectl show -p TimeUSec --value')).toMatch(/^\w{3} \d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC$/);
  });

  it.each([
    ['timedatectl set-time zorglub', "Failed to parse time specification 'zorglub': Invalid argument"],
    ['timedatectl set-ntp maybe', "Failed to parse NTP setting 'maybe': Invalid argument"],
    ['timedatectl set-local-rtc maybe', "Failed to parse local RTC setting 'maybe': Invalid argument"],
    ['timedatectl set-timezone', 'Too few arguments.'],
    ['timedatectl set-timezone a b', 'Too many arguments.'],
    ['timedatectl set-timezon UTC', "Unknown command verb 'set-timezon', did you mean 'set-timezone'?"],
    ['timedatectl set-timezone europe/paris', "Failed to set time zone: Invalid or not installed time zone 'europe/paris'"],
    ['timedatectl timesync-status', 'Failed to query server: The name org.freedesktop.timesync1 was not provided by any .service files'],
    ['localectl set-keymap zz', 'Failed to set keymap: Keymap zz is not installed.'],
    ['localectl set-locale LC_TIME=C.UTF-8 LC_TIME=C.UTF-8', 'Failed to issue method call: Locale variable LC_TIME set twice, refusing.'],
  ])('%s', async (line, complaint) => {
    expect(await run(`sudo ${line} 2>&1 >/dev/null; sudo ${line} >/dev/null 2>&1; echo $?`)).toBe(`${complaint}\n1`);
  });

  it('set-x11-keymap writes what it was given and status shows it', async () => {
    await run('sudo localectl set-x11-keymap fr pc104 oss compose:menu');
    expect(await run('grep ^XKB /etc/default/keyboard')).toBe('XKBMODEL="pc104"\nXKBLAYOUT="fr"\nXKBVARIANT="oss"\nXKBOPTIONS="compose:menu"');
    expect(await run('localectl | tail -4')).toBe('   X11 Layout: fr\n    X11 Model: pc104\n  X11 Variant: oss\n  X11 Options: compose:menu');
    expect(await run('sudo localectl set-x11-keymap "f\'r"')).toBe('Failed to set keymap: Received invalid keyboard data');
  });

  it('localectl keeps every category it accepts, and drops one equal to LANG', async () => {
    await run('sudo localectl set-locale LC_TIME=C.UTF-8 LC_PAPER=en_US.UTF-8');
    expect(await run('cat /etc/default/locale')).toBe('LANG=en_US.UTF-8\nLC_TIME=C.UTF-8');
    expect(await run('localectl | head -2')).toBe('System Locale: LANG=en_US.UTF-8\n               LC_TIME=C.UTF-8');
    expect(await run('journalctl -t systemd-localed -o cat')).toContain('Changed locale to LANG=en_US.UTF-8, LC_TIME=C.UTF-8.');
  });
});

it('a unit asked by its full name is the unit itself, not a second copy of it', async () => {
  const { serviceMgr } = (pc as unknown as { executor: { serviceMgr: { status(name: string): unknown } } }).executor;
  expect(serviceMgr.status('chrony.service')).toBe(serviceMgr.status('chrony'));
});
