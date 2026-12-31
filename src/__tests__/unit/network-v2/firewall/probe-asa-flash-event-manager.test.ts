/*
 * Flash files, saved logs and event manager applets of the ASA, on the flash and the applet engine of the routers.
 * Authority: ASA command reference (dir, cd, pwd, mkdir, rmdir, delete, more, copy, show flash, logging savelog,
 * logging flash-bufferwrap, logging flash-maximum-allocation, event manager applet, event syslog id, event timer, event none,
 * action cli command, output, show event manager) and the dir captures of ntc-templates.
 * On the previous sources every case falls.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
let clock: VirtualTimeScheduler;

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function seconds(count: number): Promise<void> {
  for (let at = 0; at < count; at++) {
    clock.advance(1000);
    for (let turn = 0; turn < 3; turn++) await new Promise((resolve) => { setImmediate(resolve); });
  }
}

async function box(...settings: string[]): Promise<AsaFirewall> {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  await type(fw, 'enable', 'clock set 10:00:00 1 jan 2030', 'configure terminal', ...settings);
  return fw;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

describe('the flash', () => {
  it('copies the configuration, reads it back and lists it', async () => {
    const fw = await box('name 10.1.1.1 srv');
    expect(await type(fw, 'copy running-config disk0:/backup.cfg')).toMatch(/^\nCryptochecksum: (?:[0-9a-f]{8} ?){4}\n\n\d+ bytes copied in /);
    expect(await type(fw, 'more backup.cfg')).toContain('name 10.1.1.1 srv');
    expect(await type(fw, 'dir')).toMatch(/^Directory of disk0:\/\n\n[\s\S]*\n\d+ +-rwx {2}\d+ +10:00:\d\d Jan 01 2030 {2}backup\.cfg\n\n1 file\(s\) total size: \d+ bytes\n\d+ bytes total \(\d+ bytes free\/\d+% free\)$/);
    expect(await type(fw, 'show flash:')).toMatch(/^-#- --length-- -----date\/time------ path\n +\d+ \d+ +Jan 01 2030 10:00:\d\d backup\.cfg/);
    await type(fw, 'no name 10.1.1.1 srv', 'copy disk0:/backup.cfg running-config');
    expect(await type(fw, 'show running-config name')).toContain('name 10.1.1.1 srv');
  });

  it('has directories, renames and deletes', async () => {
    const fw = await box();
    expect(await type(fw, 'mkdir backup')).toBe('Created dir disk0:/backup');
    await type(fw, 'copy running-config flash:/backup/a.cfg', 'cd backup');
    expect(await type(fw, 'pwd')).toBe('disk0:/backup/');
    expect(await type(fw, 'dir')).toMatch(/Directory of disk0:\/backup\/\n\n\S+ +-rwx .* a\.cfg\n/);
    expect(await type(fw, 'rmdir disk0:/backup')).toContain('Directory not empty');
    await type(fw, 'rename a.cfg b.cfg', 'delete /noconfirm *.cfg', 'cd');
    expect(await type(fw, 'rmdir backup')).toBe('');
    expect(await type(fw, 'more backup/b.cfg')).toMatch(/^%Error opening disk0:\/backup\/b\.cfg/);
    expect(await type(fw, 'copy running-config disk1:/x')).toMatch(REFUSED);
  });

  it('exchanges files with a TFTP server and comes back with the topology', async () => {
    const fw = await box('interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'exit');
    const server = new LinuxServer('linux-server', 'TFTP', 0, 0);
    new Cable('c').connect(fw.getPort('GigabitEthernet0/0')!, server.getPort('eth0')!);
    await type(server, 'sudo ip addr add 10.0.1.5/24 dev eth0', 'sudo ip link set eth0 up');
    const lost = fw.executeCommand('copy running-config tftp://10.0.1.5/hq.cfg');
    await seconds(8);
    expect(await lost).toMatch(/^%Error opening tftp:\/\/10\.0\.1\.5\/hq\.cfg \(/);
    await type(fw, 'copy running-config disk0:/kept.cfg');
    const twin = [...(await importTopology(JSON.parse(JSON.stringify(exportTopology('t', new Map([[fw.getId(), fw]]), []))))).deviceInstances.values()][0] as AsaFirewall;
    await type(twin, 'enable');
    expect(await type(twin, 'more disk0:/kept.cfg')).toBe(await type(fw, 'more disk0:/kept.cfg'));
  });

  it('saves the log buffer, on request and each time it wraps', async () => {
    const fw = await box('logging enable', 'logging buffered informational', 'show clock');
    await type(fw, 'logging savelog mylog.txt');
    expect(await type(fw, 'more mylog.txt')).toContain('%ASA-');
    await type(fw, 'logging buffer-size 4096', 'logging flash-bufferwrap', 'logging flash-maximum-allocation 9');
    for (let at = 0; at < 200; at++) { await type(fw, `name 10.9.9.${at} n${at}`); if (at % 20 === 0) await seconds(1); }
    const kept = [...(await type(fw, 'dir')).matchAll(/LOG-2030-01-01-\d{6}\.TXT/g)];
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThanOrEqual(2);
    expect(await type(fw, 'show running-config logging')).toMatch(/logging flash-bufferwrap[\s\S]*logging flash-maximum-allocation 9/);
  });
});

describe('the event manager', () => {
  it('runs an applet by hand and counts it', async () => {
    const fw = await box('event manager applet V', 'description Version', 'event none', 'action 2 cli command "show hostname"', 'action 1 cli command "show mode"', 'output console', 'exit');
    expect(await type(fw, 'event manager run V')).toBe('Security context mode: single\nHQ');
    expect(await type(fw, 'show event manager')).toMatch(/^event manager applet V, hits 1, last 2030\/01\/01 10:00:\d\d\n event none, hits \d.*\n action 1 cli command "show mode", hits 1, last .*\n action 2 cli command "show hostname", hits 1, last /);
    expect(await type(fw, 'show running-config event manager')).toBe('event manager applet V\n description Version\n event none\n action 1 cli command "show mode"\n action 2 cli command "show hostname"\n output console');
    expect(await type(fw, 'event manager run NOBODY')).toMatch(REFUSED);
  });

  it('wakes on a timer and writes its output to the flash', async () => {
    const fw = await box('event manager applet W', 'event timer watchdog time 5', 'action 0 cli command "show clock"', 'output file append disk0:/clock.log', 'exit',
      'event manager applet C', 'event timer countdown time 4', 'action 0 cli command "name 10.1.1.9 done"', 'exit',
      'event manager applet R', 'event timer watchdog time 3', 'action 0 cli command "show mode"', 'output file rotate 2', 'exit');
    await seconds(13);
    expect((await type(fw, 'more clock.log')).trim().split('\n')).toHaveLength(2);
    expect(await type(fw, 'show running-config name')).toContain('name 10.1.1.9 done');
    expect(await type(fw, 'show event manager')).toMatch(/event countdown 4 secs, left 0 secs, hits 1, last /);
    const listing = await type(fw, 'dir');
    expect(listing).toContain('eem-R-0.log');
    expect(listing).toContain('eem-R-1.log');
    expect(listing).not.toContain('eem-R-2.log');
  });

  it('wakes on a message, after its occurrences and at most once a period', async () => {
    const fw = await box('logging enable', 'event manager applet S', 'event syslog id 111008-111010 occurs 3 period 60', 'action 0 cli command "show mode"', 'output file new', 'exit');
    await seconds(61);
    const hits = async (): Promise<number> => Number(/applet S, hits (\d+)/.exec(await type(fw, 'show event manager'))![1]);
    const before = await hits();
    await type(fw, 'name 10.1.1.1 a', 'name 10.1.1.2 b', 'name 10.1.1.3 c', 'name 10.1.1.4 d');
    await seconds(1);
    expect(await hits()).toBe(before + 1);
    for (let at = 10; at < 16; at++) await type(fw, `name 10.1.1.${at} n${at}`);
    await seconds(1);
    expect(await hits()).toBe(before + 1);
    expect(await type(fw, 'dir')).toMatch(/eem-S-20300101-\d{6}\.log/);
  });

  it('wakes once a day at its hour, refuses nonsense and is cleared', async () => {
    const fw = await box('event manager applet D', 'event timer absolute time 10:00:10', 'action 0 cli command "show mode"', 'exit');
    await seconds(15);
    expect(await type(fw, 'show event manager')).toContain('applet D, hits 1,');
    await type(fw, 'event manager applet D');
    for (const line of ['event timer weekly time 5', 'event syslog id 12', 'action 0 cli command show mode', 'output file rotate 1']) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, 'exit', 'clear configure event manager');
    expect(await type(fw, 'show running-config event manager')).toBe('');
  });
});
