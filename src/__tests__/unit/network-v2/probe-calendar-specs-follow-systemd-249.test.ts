/*
 * The vectors of systemd itself: src/test/test-calendarspec.c of systemd-stable v249.11, the version of jammy (65 normal forms, 29 next elapses with their time zone, 25 refusals), and what the grammar
 * of src/shared/calendarspec.c gives them: `10-15`, `Wed *-1`, `mon-fri` ranges, a year on two digits, `*-*~01` counted from the end of the month, `@EPOCH`, fractions of a second, `9..17/2`, a
 * trailing time zone, `biannually`; intervals and steps are canonised (`20..39/5` is `20..35/5`), duplicates dropped, days sorted.
 *
 * Measured against the commit before (git stash push -- src/network): the parser knew full dates only, kept the fields as typed, ignored a time zone, and counted whole seconds. The normal forms, the
 * elapses, the refusals, systemd-analyze and the timer of a unit fall; the WITNESS (the shorthands known before) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { nextCalendarElapseUsec, normalizeCalendar, parseCalendar } from '@/network/devices/linux/systemd/CalendarSpec';
import { systemdClock } from '@/network/devices/linux/systemd/SystemdTime';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance();
});

const NORMAL_FORMS: ReadonlyArray<readonly [typed: string, normal: string]> = [
  ['Sat,Thu,Mon-Wed,Sat-Sun', 'Mon..Thu,Sat,Sun *-*-* 00:00:00'], ['Sat,Thu,Mon..Wed,Sat..Sun', 'Mon..Thu,Sat,Sun *-*-* 00:00:00'], ['Mon,Sun 12-*-* 2,1:23', 'Mon,Sun 2012-*-* 01,02:23:00'],
  ['Wed *-1', 'Wed *-*-01 00:00:00'], ['Wed-Wed,Wed *-1', 'Wed *-*-01 00:00:00'], ['Wed..Wed,Wed *-1', 'Wed *-*-01 00:00:00'],
  ['Wed, 17:48', 'Wed *-*-* 17:48:00'], ['Wednesday,', 'Wed *-*-* 00:00:00'], ['Wed-Sat,Tue 12-10-15 1:2:3', 'Tue..Sat 2012-10-15 01:02:03'],
  ['Wed..Sat,Tue 12-10-15 1:2:3', 'Tue..Sat 2012-10-15 01:02:03'], ['*-*-7 0:0:0', '*-*-07 00:00:00'], ['10-15', '*-10-15 00:00:00'],
  ['monday *-12-* 17:00', 'Mon *-12-* 17:00:00'], ['Mon,Fri *-*-3,1,2 *:30:45', 'Mon,Fri *-*-01,02,03 *:30:45'], ['12,14,13,12:20,10,30', '*-*-* 12,13,14:10,20,30:00'],
  ['mon,fri *-1/2-1,3 *:30:45', 'Mon,Fri *-01/2-01,03 *:30:45'], ['03-05 08:05:40', '*-03-05 08:05:40'], ['08:05:40', '*-*-* 08:05:40'],
  ['05:40', '*-*-* 05:40:00'], ['Sat,Sun 12-05 08:05:40', 'Sat,Sun *-12-05 08:05:40'], ['Sat,Sun 08:05:40', 'Sat,Sun *-*-* 08:05:40'],
  ['2003-03-05 05:40', '2003-03-05 05:40:00'], ['2003-03-05', '2003-03-05 00:00:00'], ['03-05', '*-03-05 00:00:00'],
  ['hourly', '*-*-* *:00:00'], ['daily', '*-*-* 00:00:00'], ['monthly', '*-*-01 00:00:00'],
  ['weekly', 'Mon *-*-* 00:00:00'], ['minutely', '*-*-* *:*:00'], ['quarterly', '*-01,04,07,10-01 00:00:00'],
  ['semi-annually', '*-01,07-01 00:00:00'], ['annually', '*-01-01 00:00:00'], ['*:2/3', '*-*-* *:02/3:00'],
  ['2015-10-25 01:00:00 uTc', '2015-10-25 01:00:00 UTC'], ['2015-10-25 01:00:00 Asia/Vladivostok', '2015-10-25 01:00:00 Asia/Vladivostok'], ['weekly Pacific/Auckland', 'Mon *-*-* 00:00:00 Pacific/Auckland'],
  ['2016-03-27 03:17:00.4200005', '2016-03-27 03:17:00.420001'], ['2016-03-27 03:17:00/0.42', '2016-03-27 03:17:00/0.420000'], ['9..11,13:00,30', '*-*-* 09..11,13:00,30:00'],
  ['1..3-1..3 1..3:1..3', '*-01..03-01..03 01..03:01..03:00'], ['00:00:1.125..2.125', '*-*-* 00:00:01.125000..02.125000'], ['00:00:1.0..3.8', '*-*-* 00:00:01..03'],
  ['00:00:01..03', '*-*-* 00:00:01..03'], ['00:00:01/2,02..03', '*-*-* 00:00:01/2,02..03'], ['*-*~1 Utc', '*-*~01 00:00:00 UTC'],
  ['*-*~05,3 ', '*-*~03,05 00:00:00'], ['*-*~* 00:00:00', '*-*-* 00:00:00'], ['Monday', 'Mon *-*-* 00:00:00'],
  ['Monday *-*-*', 'Mon *-*-* 00:00:00'], ['*-*-*', '*-*-* 00:00:00'], ['*:*:*', '*-*-* *:*:*'],
  ['*:*', '*-*-* *:*:00'], ['12:*', '*-*-* 12:*:00'], ['*:30', '*-*-* *:30:00'],
  ['93..00-*-*', '1993..2000-*-* 00:00:00'], ['00..07-*-*', '2000..2007-*-* 00:00:00'], ['*:20..39/5', '*-*-* *:20..35/5:00'],
  ['00:00:20..40/1', '*-*-* 00:00:20..40'], ['*~03/1,03..05', '*-*~03/1,03..05 00:00:00'], ['@1493187147', '2017-04-26 06:12:27 UTC'],
  ['@1493187147 UTC', '2017-04-26 06:12:27 UTC'], ['@0', '1970-01-01 00:00:00 UTC'], ['@0 UTC', '1970-01-01 00:00:00 UTC'],
  ['*:05..05', '*-*-* *:05:00'], ['*:05..10/6', '*-*-* *:05:00'],
];

const NEVER = -1;
const ELAPSES: ReadonlyArray<readonly [spec: string, zone: string, afterUsec: number, expectedUsec: number]> = [
  ['2016-03-27 03:17:00', 'UTC', 12345, 1459048620000000], ['2016-03-27 03:17:00', 'CET', 12345, 1459041420000000],
  ['2016-03-27 03:17:00', 'EET', 12345, NEVER], ['2016-03-27 03:17:00 UTC', 'UTC', 12345, 1459048620000000],
  ['2016-03-27 03:17:00 UTC', 'UTC', 12345, 1459048620000000], ['2016-03-27 03:17:00 UTC', 'CET', 12345, 1459048620000000],
  ['2016-03-27 03:17:00 UTC', 'EET', 12345, 1459048620000000], ['2016-03-27 03:17:00.420000001 UTC', 'EET', 12345, 1459048620420000],
  ['2016-03-27 03:17:00.4200005 UTC', 'EET', 12345, 1459048620420001], ['2015-11-13 09:11:23.42', 'EET', 12345, 1447398683420000],
  ['2015-11-13 09:11:23.42/1.77', 'EET', 1447398683420000, 1447398685190000], ['2015-11-13 09:11:23.42/1.77', 'EET', 1447398683419999, 1447398683420000],
  ['Sun 16:00:00', 'CET', 1456041600123456, 1456066800000000], ['*-04-31', 'UTC', 12345, NEVER],
  ['2016-02~01 UTC', 'UTC', 12345, 1456704000000000], ['Mon 2017-05~01..07 UTC', 'UTC', 12345, 1496016000000000],
  ['Mon 2017-05~07/1 UTC', 'UTC', 12345, 1496016000000000], ['2017-08-06 9,11,13,15,17:00 UTC', 'UTC', 1502029800000000, 1502031600000000],
  ['2017-08-06 9..17/2:00 UTC', 'UTC', 1502029800000000, 1502031600000000], ['2016-12-* 3..21/6:00 UTC', 'UTC', 1482613200000001, 1482634800000000],
  ['2017-09-24 03:30:00 Pacific/Auckland', 'UTC', 12345, 1506177000000000], ['2017-09-24 02:30:00 Pacific/Auckland', 'UTC', 12345, NEVER],
  ['2017-04-02 02:30:00 Pacific/Auckland', 'UTC', 12345, 1491053400000000], ['2017-04-02 02:30:00 Pacific/Auckland', 'UTC', 1491053400000000, NEVER],
  ['2017-04-02 03:30:00 Pacific/Auckland', 'UTC', 12345, 1491060600000000], ['2017-09-09 20:42:00 Pacific/Auckland', 'UTC', 12345, 1504946520000000],
  ['2017-09-09 20:42:00 Pacific/Auckland', 'EET', 12345, 1504946520000000], ['Sun *-*-* 01:00:00 Europe/Dublin', 'UTC', 1616412478000000, 1617494400000000],
  ['Sun *-*-* 01:00:00 Europe/Dublin', 'IST', 1616412478000000, 1617494400000000],
];

const REFUSED: readonly string[] = [
  'test', ' utc', '    ', '', '7', '121212:1:2',
  '2000-03-05.23 00:00:00', '2000-03-05 00:00.1:00', '00:00:00/0.00000001', '00:00:00.0..00.9', '2016~11-22', '*-*~5/5',
  'Monday.. 12:00', 'Monday..', '-00:+00/-5', '00:+00/-5', '2016- 11- 24 12: 30: 00', '*~29',
  '*~16..31', '12..1/2-*', '20/4:00', '00:00/60', '00:00:2300', '00:00:18446744073709551615',
  '@88588582097858858',
];

describe('calendarspec.c of systemd 249', () => {
  it('WITNESS the shorthands known before', () => {
    expect(['daily', 'weekly', 'monthly', 'quarterly'].map((word) => normalizeCalendar(word))).toEqual([
      '*-*-* 00:00:00', 'Mon *-*-* 00:00:00', '*-*-01 00:00:00', '*-01,04,07,10-01 00:00:00',
    ]);
  });

  it('normalizes what test-calendarspec normalizes, and the normal form is its own normal form', () => {
    for (const [typed, normal] of NORMAL_FORMS) {
      expect([typed, normalizeCalendar(typed)]).toEqual([typed, normal]);
      expect(normalizeCalendar(normal)).toBe(normal);
    }
  });

  it('finds the next elapse of test-calendarspec, in the zone of the spec or of the machine', () => {
    for (const [text, zone, after, expected] of ELAPSES) {
      const clock = systemdClock(zone);
      expect([text, zone, nextCalendarElapseUsec(parseCalendar(text, clock)!, after, clock)]).toEqual([text, zone, expected === NEVER ? null : expected]);
    }
  });

  it('refuses what test-calendarspec refuses', () => {
    expect(REFUSED.filter((text) => parseCalendar(text) !== null)).toEqual([]);
  });
});

describe('on the machine', () => {
  it('systemd-analyze calendar prints the normal form and the elapse', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    expect(await server.executeCommand('systemd-analyze calendar --base-time="2026-02-10 12:00:00 UTC" --iterations=2 "*-*~01 03:00"')).toMatch(
      /^ +Original form: \*-\*~01 03:00\s*\n *Normalized form: \*-\*~01 03:00:00\s*\n +Next elapse: Sat 2026-02-28 03:00:00 UTC\s*\n[\s\S]*Iter\. #2: Tue 2026-03-31 03:00:00 UTC/);
  });

  it('a timer unit on the last Friday of the month is armed', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    await server.executeCommand("date -s '2026-02-10 12:00:00'");
    await server.executeCommand("printf '[Service]\\nType=oneshot\\nExecStart=/bin/true\\n' > /etc/systemd/system/month.service");
    await server.executeCommand("printf '[Timer]\\nOnCalendar=Fri *-*~07/1 18:00\\n' > /etc/systemd/system/month.timer");
    await server.executeCommand('systemctl daemon-reload; systemctl start month.timer');
    expect(await server.executeCommand('systemctl list-timers month.timer')).toContain('Fri 2026-02-27 18:00:00');
  });
});
