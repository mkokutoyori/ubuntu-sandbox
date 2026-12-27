/*
 * /usr/share/zoneinfo and /etc/localtime. Authority: the package tzdata 2026f-0ubuntu0.22.04.1 (the md5 of its files below), zic.c of
 * glibc 2.35, which Ubuntu runs with -b fat over tzdata.zi, tzfile.c and tzset.c of glibc 2.35 for the reader, timedated.c and
 * timedatectl.c of systemd 249, Magdir/timezone of file 5.41. The 1341 files compiled here are byte for byte those of the package:
 * measured over the whole tree, a sample is kept below. Before, the directory did not exist, `ln -sf` to a zone changed nothing, a
 * write to /etc/timezone decided, and TZ=right/... or a path was no zone.
 *
 * On the parent commit 12 of the 14 cases fall; the two that pass set the zone with timedatectl, which worked (one of them is the WITNESS).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SimulationClock, installSimulationClock, __resetSimulationClock } from '@/events/SimulationClock';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).trimEnd();

beforeEach(() => {
  installSimulationClock(new SimulationClock({ startPump: () => () => undefined, originMs: Date.UTC(2026, 11, 27, 7, 40, 32) }));
  server = new LinuxServer('linux-server', 'SRV');
  return () => { __resetSimulationClock(); };
});

describe('/usr/share/zoneinfo', () => {
  it.each([
    ['Europe/Paris', '2e98facd2503ea92bd44081252bc90cf', 2962],
    ['right/Europe/Paris', '9469744047a14c9d45c4d328f5910280', 3196],
    ['Etc/UTC', '38bb24ba4d742dd6f50c1cba29cd966a', 114],
    ['America/Sao_Paulo', '1241c005a66e2ef65546e5300d6f1825', 1444],
    ['Africa/Casablanca', '8fb3c0fcc31c142b6188dcc8908765c2', 1188],
    ['Antarctica/Troll', 'f7afd8a0519a7225769b456ec020c1f0', 1162],
    ['America/Scoresbysund', '7f3ac51f8f4959b4bf9389b86a38abd6', 1949],
  ])('%s is the file of the package', async (zone, md5, size) => {
    expect(await run(`md5sum < /usr/share/zoneinfo/${zone}; stat -c %s /usr/share/zoneinfo/${zone}`)).toBe(`${md5}  -\n${size}`);
  });

  it('links, tables and dates are those of the package', async () => {
    expect(await run('cd /usr/share/zoneinfo; readlink UTC Pacific/Enderbury right/US/Eastern localtime posixrules')).toBe('Etc/UTC\nKanton\n../America/New_York\n/etc/localtime\nAmerica/New_York');
    expect(await run('find /usr/share/zoneinfo -type f | wc -l; find /usr/share/zoneinfo -type l | wc -l')).toBe('1346\n455');
    expect(await run("grep ^FR /usr/share/zoneinfo/zone.tab; TZ=UTC date -r /usr/share/zoneinfo/zone.tab +%F")).toBe('FR\t+4852+00220\tEurope/Paris\n2026-11-03');
  });

  it('file(1) knows them', async () => {
    expect(await run('file /usr/share/zoneinfo/Europe/Paris')).toBe('/usr/share/zoneinfo/Europe/Paris: timezone data (fat), version 2, 13 gmt time flags, 13 std time flags, no leap seconds, 184 transition times, 13 local time types, 31 abbreviation chars');
  });
});

describe('/etc/localtime decides', () => {
  it('a link typed by hand moves the clock, and /etc/timezone is only a note', async () => {
    expect(await run('readlink /etc/localtime')).toBe('../usr/share/zoneinfo/Etc/UTC');
    await run('ln -sf /usr/share/zoneinfo/Europe/Paris /etc/localtime');
    expect(await run('date; cat /etc/timezone')).toBe('Sun Dec 27 08:40:32 CET 2026\nEtc/UTC');
    expect(await run('timedatectl show -p Timezone --value')).toBe('Europe/Paris');
    await run('echo Asia/Tokyo > /etc/timezone');
    expect(await run('date +%Z')).toBe('CET');
  });

  it('no file is UTC, a copy has the hours of the zone and no name', async () => {
    await run('rm /etc/localtime');
    expect(await run('date; timedatectl | grep zone')).toBe('Sun Dec 27 07:40:32 UTC 2026\n                Time zone: UTC (UTC, +0000)');
    await run('cp /usr/share/zoneinfo/America/New_York /etc/localtime');
    expect(await run('date; date -d "2026-07-01 12:00 UTC" "+%T %Z"')).toBe('Sun Dec 27 02:40:32 EST 2026\n08:00:00 EDT');
    expect(await run('timedatectl | grep zone')).toBe('                Time zone: n/a (UTC, +0000)');
  });

  it('timedatectl set-timezone writes both', async () => {
    await run('timedatectl set-timezone Asia/Tokyo');
    expect(await run('readlink /etc/localtime; cat /etc/timezone; date +%Z')).toBe('../usr/share/zoneinfo/Asia/Tokyo\nAsia/Tokyo\nJST');
  });

  it('TZ names a file, by path, under posix/ and right/, which counts the leap seconds', async () => {
    expect(await run('TZ=:/usr/share/zoneinfo/Asia/Tokyo date +%T; TZ=posix/Asia/Tokyo date +%T; TZ=right/Asia/Tokyo date +%T; TZ=Nowhere date +%Z')).toBe('16:40:32\n16:40:32\n16:40:05\nNowhere');
    expect(await run('TZ=Europe/Paris date -d @-2208988800 "+%T %z"')).toBe('00:09:21 +0009');
  });
});

it('WITNESS timedatectl set-timezone decided before as well', async () => {
  await run('timedatectl set-timezone Asia/Tokyo');
  expect(await run('date +%T; cat /etc/timezone')).toBe('16:40:32\nAsia/Tokyo');
});
