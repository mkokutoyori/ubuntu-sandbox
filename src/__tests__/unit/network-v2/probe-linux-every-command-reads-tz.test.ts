/**
 * The TZ answers were recorded from the date of a machine with glibc 2.39,
 * for 2026-07-01 10:00 UTC and 2025-12-22 21:00 UTC.
 *
 * Measured before the change: POSIX rules such as XYZ-3 were read as UTC;
 * journalctl, last and printf %(...)T ignored TZ; tcpdump dated the packets
 * in the zone of the browser.
 *
 * On the parent tree 14 of the 17 cases fall. The 3 others pass either way:
 * EST5EDT (a name tzdata holds), the refusal of a rule by timedatectl and
 * the zone of the machine without TZ, which are witnesses.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const SUMMER = 1782900000;
const WINTER = 1766437200;

const MEASURED: ReadonlyArray<readonly [string, string, string]> = [
  ['XYZ-3', '2026-07-01 13:00:00 +0300 XYZ', '2025-12-23 00:00:00 +0300 XYZ'],
  ['Nowhere/City', '2026-07-01 10:00:00 +0000 Nowhere', '2025-12-22 21:00:00 +0000 Nowhere'],
  ['XYZ3ABC', '2026-07-01 08:00:00 -0200 ABC', '2025-12-22 18:00:00 -0300 XYZ'],
  ['CET-1CEST,M3.5.0,M10.5.0/3', '2026-07-01 12:00:00 +0200 CEST', '2025-12-22 22:00:00 +0100 CET'],
  ['<+0330>-3:30', '2026-07-01 13:30:00 +0330 +0330', '2025-12-23 00:30:00 +0330 +0330'],
  ['EST5EDT', '2026-07-01 06:00:00 -0400 EDT', '2025-12-22 16:00:00 -0500 EST'],
  ['EST5', '2026-07-01 05:00:00 -0500 EST', '2025-12-22 16:00:00 -0500 EST'],
  ['AB3', '2026-07-01 10:00:00 +0000 ', '2025-12-22 21:00:00 +0000 '],
  ['XYZ-3ABC,J60/0,300', '2026-07-01 14:00:00 +0400 ABC', '2025-12-23 00:00:00 +0300 XYZ'],
  ['XYZ25', '2026-06-30 10:00:00 -2400 XYZ', '2025-12-21 21:00:00 -2400 XYZ'],
  ['europe/paris', '2026-07-01 10:00:00 +0000 europe', '2025-12-22 21:00:00 +0000 europe'],
  ['/usr/share/zoneinfo/Asia/Tokyo', '2026-07-01 19:00:00 +0900 JST', '2025-12-23 06:00:00 +0900 JST'],
  ['NZST-12NZDT,M9.5.0,M4.1.0/3', '2026-07-01 22:00:00 +1200 NZST', '2025-12-23 10:00:00 +1300 NZDT'],
];

describe('every command reads the time zone of its own process', () => {
  let server: LinuxServer;
  const run = (command: string): Promise<string> => server.executeCommand(command);

  beforeEach(async () => {
    server = new LinuxServer('linux-server', 'srv');
    await run('timedatectl set-timezone Asia/Tokyo');
  });

  it.each(MEASURED)('reads TZ=%s as glibc does', async (zone, summer, winter) => {
    const out = await run(`TZ='${zone}' date -d @${SUMMER} '+%F %T %z %Z'; TZ='${zone}' date -d @${WINTER} '+%F %T %z %Z'`);
    expect(out.replace(/\n$/, '').split('\n')).toEqual([summer, winter]);
  });

  it('refuses such a rule as the zone of the machine', async () => {
    await run('TZ=XYZ-3 date');
    expect(await run('timedatectl set-timezone XYZ-3')).toContain('Failed to set time zone');
  });

  it('shows the journal, the logins and printf in the zone asked for', async () => {
    const hour = async (command: string, pattern: RegExp): Promise<number> => Number(pattern.exec(await run(command))![1]);
    const commands: ReadonlyArray<readonly [string, RegExp]> = [
      ['journalctl -n 1', /^\w{3} \d+ (\d+):/m],
      ['last -F reboot', /(\d\d):\d\d:\d\d/],
      ["printf '%(%H)T\\n' -1", /^(\d+)$/m],
    ];
    for (const [command, pattern] of commands) {
      const here = await hour(command, pattern);
      const there = await hour(`TZ=UTC ${command}`, pattern);
      expect((here - there + 24) % 24, command).toBe(9);
    }
  });

  it('dates the packets of tcpdump in the zone of the machine or of TZ', async () => {
    await run('tcpdump -i lo -c 1 -w /tmp/c.pcap & ping -c 1 127.0.0.1; wait');
    const day = async (prefix: string): Promise<string> => (await run(`${prefix}tcpdump -tttt -n -r /tmp/c.pcap 2>/dev/null`)).slice(0, 16);
    const seconds = Number(/^(\d+)\./m.exec(await run('tcpdump -tt -n -r /tmp/c.pcap 2>/dev/null'))![1]);
    expect(await day('')).toBe((await run(`date -d @${seconds} '+%F %H:%M'`)).trim());
    expect(await day('TZ=UTC ')).toBe((await run(`TZ=UTC date -d @${seconds} '+%F %H:%M'`)).trim());
    expect(await day('')).not.toBe(await day('TZ=UTC '));
  });

  it('keeps the zone of the machine without TZ', async () => {
    expect((await run(`date -d @${SUMMER} '+%T %Z'`)).trim()).toBe('19:00:00 JST');
  });
});
