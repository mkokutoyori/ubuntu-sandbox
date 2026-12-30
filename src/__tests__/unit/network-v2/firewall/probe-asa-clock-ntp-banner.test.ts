/*
 * Clock, NTP client and banners of the ASA.
 * Authority: ASA command reference (clock set, clock timezone, clock summer-time, show clock, the ntp pages, show ntp
 * status, show ntp associations, banner). The engine is the NTP agent of the simulator, over the cable.
 * On the previous sources 13 of the 14 cases fall: none of the commands existed. The last banner case is a non-regression.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { InteractionPlanRunner } from '@/shell/interaction/InteractionPlanRunner';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
let clock: VirtualTimeScheduler;

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const asa = async (...lines: string[]): Promise<AsaFirewall> => {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  await type(fw, 'enable', 'configure terminal', ...lines);
  return fw;
};

describe('the clock', () => {
  it('the example of the reference: summer time in the mountains', async () => {
    const fw = await asa('clock timezone MST -7', 'clock summer-time MDT recurring', 'exit', 'clock set 13:15:0 jul 27 2004');
    expect(await type(fw, 'show clock')).toMatch(/^13:15:00\.\d{3} MDT Tue Jul 27 2004$/);
  });

  it('the time set in UTC follows the zone typed afterwards', async () => {
    const fw = await asa('exit', 'clock set 20:15:0 27 jul 2004', 'configure terminal', 'clock timezone MST -7', 'clock summer-time MDT recurring');
    expect(await type(fw, 'show clock')).toMatch(/^14:15:00\.\d{3} MDT Tue Jul 27 2004$/);
  });

  it('the detail names the source and the summer time', async () => {
    const fw = await asa('clock timezone EST -5', 'clock summer-time EDT recurring 1 Sun Apr 2:00 last Sun Oct 2:00', 'exit', 'clock set 12:35:45 jul 27 2004');
    expect((await type(fw, 'show clock detail')).split('\n').slice(1)).toEqual([
      'Time source is user configuration', 'Summer time starts 02:00:00 EST Sun Apr 4 2004', 'Summer time ends 02:00:00 EDT Sun Oct 31 2004',
    ]);
  });

  it('the default range is the one of 9.16: March and November', async () => {
    const fw = await asa('clock summer-time EDT recurring', 'exit', 'clock set 12:00:00 jan 1 2025');
    expect(await type(fw, 'show clock detail')).toContain('Summer time starts 02:00:00 UTC Sun Mar 9 2025\nSummer time ends 02:00:00 EDT Sun Nov 2 2025');
  });

  it('the log and the other views read the same clock', async () => {
    const fw = await asa('clock timezone CET 1', 'exit', 'clock set 10:00:00 jan 5 2026', 'configure terminal', 'logging enable', 'logging buffered debugging', 'logging timestamp', 'names');
    expect(await type(fw, 'show logging')).toMatch(/^Jan 05 2026 10:00:0\d: %ASA-5-111008: User 'enable_15' executed the 'names' command\.$/m);
  });

  it('refuses a date that does not exist and an offset out of range', async () => {
    const fw = await asa();
    expect(await type(fw, 'clock timezone X 24')).toMatch(REFUSED);
    expect(await type(fw, 'clock summer-time X weekly')).toMatch(REFUSED);
    await type(fw, 'exit');
    for (const line of ['clock set 25:00:00 jan 1 2025', 'clock set 10:00:00 feb 30 2025', 'clock set 10:00:00 jan 1 1980']) expect(await type(fw, line), line).toMatch(REFUSED);
  });
});

describe('NTP', () => {
  async function lab(...lines: string[]) {
    const fw = await asa('interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'exit', ...lines);
    const server = new CiscoRouter('NTP');
    new Cable('c').connect(fw.getPort('GigabitEthernet0/0')!, server.getPort('GigabitEthernet0/0')!);
    await type(server, 'enable', 'clock set 10:00:00 5 January 2030', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.1.2 255.255.255.0', 'no shutdown', 'exit',
      'ntp master 3', 'ntp authentication-key 1 md5 aNiceKey', 'ntp trusted-key 1', 'end');
    return { fw, server };
  }

  it('sets the clock from the server, and the views say it', async () => {
    const { fw } = await lab('ntp server 10.0.1.2 prefer');
    clock.advance(600_000);
    expect(await type(fw, 'show ntp status')).toMatch(/^Clock is synchronized, stratum 4, reference is 10\.0\.1\.2\n/);
    expect(await type(fw, 'show ntp associations')).toMatch(/\*~10\.0\.1\.2 .*\n\* master \(synced\), # master \(unsynced\), \+ selected, - candidate, ~ configured$/);
    expect(await type(fw, 'show clock detail')).toMatch(/Jan 5 2030\nTime source is NTP/);
  });

  it('witness: without a server the clock does not move to 2030', async () => {
    const { fw } = await lab();
    clock.advance(600_000);
    expect(await type(fw, 'show ntp status')).toMatch(/^Clock is unsynchronized/);
    expect(await type(fw, 'show clock')).not.toContain('2030');
  });

  it('a wrong key is not a time source, the right one is', async () => {
    const wrong = await lab('ntp authenticate', 'ntp trusted-key 1', 'ntp authentication-key 1 md5 other', 'ntp server 10.0.1.2 key 1');
    clock.advance(600_000);
    expect(await type(wrong.fw, 'show ntp status')).toMatch(/^Clock is unsynchronized/);
    const right = await lab('ntp authenticate', 'ntp trusted-key 1', 'ntp authentication-key 1 md5 aNiceKey', 'ntp server 10.0.1.2 key 1');
    clock.advance(600_000);
    expect(await type(right.fw, 'show ntp status')).toMatch(/^Clock is synchronized/);
  });

  it('the configuration comes back, keys hidden, and can be cleared', async () => {
    const LINES = ['ntp authentication-key 1 md5 *****', 'ntp authentication-key 2 sha512 *****', 'ntp authentication-key 3 cmac *****', 'ntp authenticate', 'ntp trusted-key 1', 'ntp server 10.0.1.2 key 1 source inside prefer'];
    const { fw } = await lab(...LINES.map((line) => line.replace('*****', 'aNiceKey')));
    expect((await type(fw, 'show running-config ntp')).split('\n')).toEqual(LINES);
    await type(fw, 'interface GigabitEthernet0/0', 'nameif lan', 'exit');
    expect(await type(fw, 'show running-config ntp')).toContain('source lan prefer');
    await type(fw, 'clear configure ntp');
    expect(await type(fw, 'show running-config ntp')).toBe('');
  });
});

describe('the banners', () => {
  const BANNERS = ['banner motd Welcome to $(hostname)', 'banner motd second line', 'banner login Authorized users only', 'banner exec Be careful'];

  it('come back line by line and are removed whole', async () => {
    const fw = await asa(...BANNERS);
    expect((await type(fw, 'show running-config banner')).split('\n')).toEqual(['banner exec Be careful', 'banner login Authorized users only', 'banner motd Welcome to $(hostname)', 'banner motd second line']);
    await type(fw, 'no banner motd');
    expect(await type(fw, 'show running-config banner motd')).toBe('');
    expect(await type(fw, `banner exec ${'x'.repeat(236)}`)).toMatch(REFUSED);
    expect(await type(fw, `banner exec ${'x '.repeat(32)}`)).toMatch(REFUSED);
  });

  it('telnet shows motd and login before the password, exec after', async () => {
    const fw = await asa(...BANNERS, 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'exit', 'passwd Line2026', 'telnet 10.0.1.0 255.255.255.0 inside');
    const dialect = (fw as unknown as { managementDialect(): { preLogin(): string[]; greeting(user: string, transport: string): string } }).managementDialect();
    expect(dialect.preLogin()).toEqual(['Welcome to HQ', 'second line', 'Authorized users only']);
    expect(dialect.greeting('', 'telnet').split('\n').at(-1)).toBe('Be careful');
    expect(dialect.greeting('bob', 'ssh').split('\n')).toEqual(['Welcome to HQ', 'second line', 'User bob logged in to HQ', "Type help or '?' for a list of available commands.", 'Be careful']);
  });

  it('the serial console shows them around its login', async () => {
    const fw = await asa(...BANNERS, 'username bob password Bob2026!', 'aaa authentication serial console LOCAL');
    const runner = new InteractionPlanRunner(fw.getShell().serialLoginPlan()!, async () => '');
    expect((await runner.start()).lines).toEqual(['Welcome to HQ', 'second line', 'Authorized users only']);
    await runner.provide('bob');
    expect((await runner.provide('Bob2026!')).lines).toEqual(['Be careful']);
  });

  it('ssh carries them for real', async () => {
    const fw = await asa(...BANNERS, 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'exit', 'username bob password Bob2026!', 'aaa authentication ssh console LOCAL', 'ssh 10.0.1.0 255.255.255.0 inside');
    const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
    new Cable('c').connect(fw.getPort('GigabitEthernet0/0')!, pc.getPort('eth0')!);
    await type(pc, 'sudo ip addr add 10.0.1.10/24 dev eth0', 'sudo ip link set eth0 up');
    expect(await pc.executeCommand('ssh bob@10.0.1.1 "show curpriv"', 'Bob2026!\n')).toContain('Username : bob');
  });
});
