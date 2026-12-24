/**
 * `hwclock` did not exist, the hardware clock was a lag kept beside the system clock, /dev/rtc0 and /sys/class/rtc were
 * missing, and a `date -s` survived a power cycle. Ported from util-linux v2.37.2 (sys-utils/hwclock.c,
 * sys-utils/hwclock-rtc.c, include/optutils.h, lib/timeutils.c), the version the other util-linux tools of the machine
 * announce. A CMOS clock updates half a second after it is written, so writing it waits for the half second.
 *
 * Discriminated on the parent tree: 27 of the 28 cases fall. The one that passes either way is the witness (timedatectl sets
 * both clocks).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';

let server: LinuxServer;
const run = async (line: string): Promise<string> => (await server.executeCommand(line)).replace(/\n$/, '');
const epoch = async (line: string): Promise<number> => Date.parse((await run(line)).replace(' ', 'T'));
const ISO = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{6}[+-]\d\d:\d\d$/;
const HOUR = 3_600_000;

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'S', 0, 0);
  server.powerOn();
  await run('systemctl stop chrony systemd-timesyncd; systemctl disable chrony systemd-timesyncd');
});

describe('reading', () => {
  it('shows the time of the clock in ISO form, close to the system one', async () => {
    const shown = await run('hwclock');
    expect(shown).toMatch(ISO);
    expect(Math.abs(Date.parse(shown.replace(' ', 'T')) - Number(await run('date +%s')) * 1000)).toBeLessThan(2000);
  });

  it('prints it in the zone of the machine', async () => {
    await run('timedatectl set-timezone Asia/Tokyo');
    expect(await run('hwclock --show')).toMatch(/\+09:00$/);
  });

  it('waits for the tick of the clock, so four readings take three seconds or more', async () => {
    const before = Number(await run('date +%s%N')) / 1e9;
    await run('hwclock -r; hwclock -r; hwclock -r; hwclock -r');
    const spent = Number(await run('date +%s%N')) / 1e9 - before;
    expect(spent).toBeGreaterThanOrEqual(3);
    expect(spent).toBeLessThanOrEqual(4.5);
  });

  it('/sys and timedatectl read the same clock', async () => {
    await run('date -s "2031-05-06 07:08:09"; hwclock -w');
    expect(await run('cat /sys/class/rtc/rtc0/date')).toBe('2031-05-06');
    expect(await run("timedatectl | grep 'RTC time'")).toContain('Tue 2031-05-06 07:08:');
    expect(await run('ls -l /dev/rtc0 /dev/rtc')).toMatch(/^lrwxrwxrwx .* \/dev\/rtc -> rtc0\ncrw------- 1 root root \d+, 0 .* \/dev\/rtc0$/);
  });
});

describe('the two clocks', () => {
  it('date -s moves the system clock only, --systohc copies it, --hctosys copies it back', async () => {
    const start = await epoch('hwclock');
    await run('date -s "+5 hours"');
    expect(Math.abs((await epoch('hwclock')) - start)).toBeLessThan(60_000);
    await run('hwclock --hctosys');
    expect(Math.abs(Number(await run('date +%s')) * 1000 - start)).toBeLessThan(60_000);
    await run('date -s "+5 hours"; hwclock --systohc');
    expect(Math.abs((await epoch('hwclock')) - start - 5 * HOUR)).toBeLessThan(60_000);
  });

  it('the kernel sets the system clock from the hardware one at boot', async () => {
    const start = Number(await run('date +%s'));
    await run('date -s "+5 hours"');
    server.powerOff();
    server.powerOn();
    expect(Math.abs(Number(await run('date +%s')) - start)).toBeLessThan(600);
  });

  it('witness: a clock set with timedatectl survives the power cycle', async () => {
    await run('timedatectl set-time "2031-05-06 07:08:09"');
    server.powerOff();
    server.powerOn();
    expect(await run('date +%F')).toBe('2031-05-06');
  });

  it('--set writes the date asked for, --test does not', async () => {
    expect(await run('hwclock --set --date "2030-01-02 03:04:05" --test | tail -1')).toBe('Test mode: nothing was changed.');
    expect(await run('hwclock')).not.toMatch(/^2030/);
    await run('hwclock --set --date "2030-01-02 03:04:05"');
    expect(await run('hwclock')).toMatch(/^2030-01-02 03:04:0[5-8]\./);
  });
});

describe('/etc/adjtime', () => {
  it('is written by a calibration, with the scale of the clock', async () => {
    await run('rm -f /etc/adjtime; hwclock -w');
    expect(await run('cat /etc/adjtime')).toMatch(/^0\.000000 (\d{10}) 0\.000000\n\1\nUTC$/);
    await run('hwclock -w --localtime');
    expect(await run('tail -1 /etc/adjtime')).toBe('LOCAL');
    expect(await run('timedatectl show -p LocalRTC')).toBe('LocalRTC=yes');
    await run('rm /etc/adjtime; hwclock -w --utc --noadjfile; ls /etc/adjtime 2>/dev/null');
    expect(await run('test -e /etc/adjtime; echo $?')).toBe('1');
  });

  it('a local clock holds local time, and is read back to the same instant', async () => {
    await run('timedatectl set-timezone Asia/Tokyo; hwclock -w --localtime');
    const now = Number(await run('date +%s'));
    expect(Math.abs((await epoch('hwclock')) / 1000 - now)).toBeLessThan(4);
    expect(Math.abs(Number(await run('cat /sys/class/rtc/rtc0/since_epoch')) - now - 9 * 3600)).toBeLessThan(5);
    expect(Math.abs((await epoch('hwclock --utc')) / 1000 - now - 9 * 3600)).toBeLessThan(5);
  });

  it('the drift factor corrects --get and --predict, not --show, and --adjust writes it', async () => {
    await run('hwclock -w; printf "10.000000 $(($(date +%s) - 86400)) 0.000000\\n0\\nUTC\\n" > /etc/adjtime');
    const shown = await epoch('hwclock --show');
    const corrected = await epoch('hwclock --get');
    expect(Math.round((corrected - shown) / 1000)).toBeGreaterThanOrEqual(10);
    expect(Math.round((corrected - shown) / 1000)).toBeLessThanOrEqual(12);
    expect(await run('hwclock --adjust; hwclock --adjust')).toBe('Needed adjustment is less than one second, so not setting clock.');
    expect(await run('head -1 /etc/adjtime')).toMatch(/^10\.000000 \d{10} 0\.000000$/);
  });

  it('--update-drift measures the drift over the days since the calibration', async () => {
    await run('hwclock -w; printf "0.000000 0 0.000000\\n$(($(date +%s) - 864000))\\nUTC\\n" > /etc/adjtime; date -s "+20 seconds"; hwclock -w --update-drift');
    const factor = Number((await run('cat /etc/adjtime')).split(' ')[0]);
    expect(factor).toBeGreaterThan(1.8);
    expect(factor).toBeLessThan(2.2);
  });

  it('warns about a third line it does not know', async () => {
    expect(await run('printf "0 0 0\\n0\\nMARS\\n" > /etc/adjtime; hwclock 2>&1 >/dev/null'))
      .toBe("hwclock: Warning: unrecognized third line in adjtime file\n(Expected: `UTC' or `LOCAL' or nothing.)");
  });
});

describe('--verbose', () => {
  it('tells what it does, in the words of the source', async () => {
    await run('rm -f /etc/adjtime');
    const lines = (await run('hwclock -v')).split('\n');
    expect(lines[0]).toBe('hwclock from util-linux 2.37.2');
    expect(lines[1]).toMatch(/^System Time: \d{10}\.\d{6}$/);
    expect(lines.slice(2, 7)).toEqual([
      'Trying to open: /dev/rtc0', 'Using the rtc interface to the clock.', 'Assuming hardware clock is kept in UTC time.',
      'Waiting for clock tick...', '...got clock tick',
    ]);
    expect(lines[7]).toMatch(/^Time read from Hardware Clock: \d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d$/);
    expect(lines[8]).toMatch(/^Hw clock time : \d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d = \d{10} seconds since 1969$/);
    expect(lines[9]).toMatch(/^Time since last adjustment is \d{10} seconds$/);
    expect(lines[10]).toBe('Calculated Hardware Clock drift is 0.000000 seconds');
    expect(lines[11]).toMatch(ISO);
  });

  it('writing names the driver, the delay and the ioctl', async () => {
    const said = await run('hwclock -w -v');
    for (const line of ["RTC type: 'rtc_cmos'", 'Using delay: 0.500000 seconds', 'ioctl(RTC_SET_TIME) was successful.',
      'Not adjusting drift factor because the --update-drift option was not used.', 'New /etc/adjtime data:']) expect(said.split('\n')).toContain(line);
  });
});

describe('refusals', () => {
  it.each([
    ['--version', 'hwclock from util-linux 2.37.2', 0],
    ['-r -w', 'hwclock: mutually exclusive arguments: --adjust --show --hctosys --systohc --get --predict --set --systz', 1],
    ['-l -u', 'hwclock: mutually exclusive arguments: --localtime --utc', 1],
    ['--set', 'hwclock: --date is required for --set or --predict', 1],
    ['--set --date zorglub', "hwclock: invalid date 'zorglub'", 1],
    ['--update-drift', 'hwclock: --update-drift requires --set or --systohc', 1],
    ['--noadjfile', 'hwclock: With --noadjfile, you must specify either --utc or --localtime', 1],
    ['--delay x -w', "hwclock: invalid --delay argument: 'x'", 1],
    ['now', "hwclock: 1 too many arguments given\nTry 'hwclock --help' for more information.", 1],
    ['--zorglub', "hwclock: unrecognized option '--zorglub'\nTry 'hwclock --help' for more information.", 1],
    ['-f /etc/passwd', 'hwclock: ioctl(RTC_RD_TIME) to /etc/passwd to read the time failed: Inappropriate ioctl for device', 1],
  ])('hwclock %s', async (args, text, status) => {
    expect(await run(`hwclock ${args} 2>&1; echo $?`)).toBe(`${text}\n${status}`);
  });

  it('an ordinary user may neither read nor set the clock', async () => {
    const pc = new LinuxPC('linux-pc', 'P', 0, 0);
    pc.powerOn();
    expect((await pc.executeCommand('/usr/sbin/hwclock 2>&1; echo $?')).trimEnd()).toBe(
      'hwclock: Cannot access the Hardware Clock via any known method.\n'
      + 'hwclock: Use the --verbose option to see the details of our search for an access method.\n1');
    expect((await pc.executeCommand('/usr/sbin/hwclock --systz 2>&1; echo $?')).trimEnd())
      .toBe('hwclock: settimeofday() failed: Operation not permitted\n1');
  });

  it('a change leaves a USYS_CONFIG record in the audit log, a reading does not', async () => {
    const { auditLog } = (server as unknown as { executor: { auditLog: { record(type: string, fields: { msg: string }): void } } }).executor;
    const seen: string[] = [];
    const record = auditLog.record.bind(auditLog);
    auditLog.record = (type, fields) => { if (type === 'USYS_CONFIG') seen.push(fields.msg); record(type, fields); };
    await run('hwclock; hwclock -w');
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatch(/^op=change-system-time exe="\/usr\/sbin\/hwclock" hostname=\? addr=\? terminal=\S+ res=success$/);
  });
});
