/*
 * `ipv6 address autoconfig` on the ASA: the address, the default route and their lifetimes come from the router advertisements.
 * Authority: ASA command reference (ipv6 address, autoconfig, default trust dhcp|ignore) and RFC 4862 section 5.5.
 * Before the change the command was refused: every case falls but the witness (a host of the link configures itself).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
let clock: VirtualTimeScheduler;

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function meanwhile<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => { done = true; });
  while (!done) {
    clock.advance(500);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  return run;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const isp = new CiscoRouter('ISP');
  const lan = new GenericSwitch('switch-generic', 'LAN', 8, 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
  [fw.getPort('GigabitEthernet0/0')!, isp.getPort('GigabitEthernet0/0')!, pc.getPort('eth0')!].forEach((port, at) => new Cable(`l${at}`).connect(port, lan.getPort(`eth${at}`)!));
  await type(pc, 'sudo ip link set eth0 up');
  await type(isp, 'enable', 'configure terminal', 'ipv6 unicast-routing', 'interface Loopback0', 'ipv6 address 2001:db8:ff::1/128', 'interface GigabitEthernet0/0', 'ipv6 address 2001:db8:5::1/64', 'no shutdown', 'end');
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif outside', 'ipv6 nd suppress-ra', 'no shutdown', ...settings);
  return { fw, isp, pc };
}

const LEARNED = /2001:db8:5:[0-9a-f:]+, subnet is 2001:db8:5::\/64/i;
const addresses = (fw: AsaFirewall): Promise<string> => type(fw, 'show ipv6 interface outside');

describe('ipv6 address autoconfig', () => {
  it('witness: a host of the link takes an address from the advertisement', async () => {
    const { pc } = await lab();
    expect(await type(pc, 'ip -6 addr show dev eth0')).toContain('2001:db8:5:');
  });

  it('takes an address, and no default route unless told so', async () => {
    const { fw } = await lab('ipv6 address autoconfig');
    expect(await addresses(fw)).toMatch(LEARNED);
    expect(await type(fw, 'ping 2001:db8:5::1')).toMatch(/Success rate is (100|80) percent/);
    expect(await type(fw, 'ping 2001:db8:ff::1')).not.toMatch(/Success rate is (100|80) percent/);
  });

  it('follows the advertised router with default trust ignore', async () => {
    const { fw, isp } = await lab('ipv6 address autoconfig default trust ignore');
    expect(await type(fw, 'ping 2001:db8:ff::1')).toMatch(/Success rate is (100|80) percent/);
    await type(isp, 'configure terminal', 'interface GigabitEthernet0/0', 'shutdown', 'end');
    clock.advance(1_801_000);
    expect(await type(fw, 'show ipv6 route')).not.toMatch(/::\/0/);
    expect(await addresses(fw)).toMatch(LEARNED);
  });

  it('trusts no router with default trust dhcp, for lack of a DHCPv6 server', async () => {
    const { fw } = await lab('ipv6 address autoconfig default trust dhcp');
    expect(await addresses(fw)).toMatch(LEARNED);
    expect(await type(fw, 'show ipv6 route')).not.toMatch(/::\/0/);
  });

  it('is rendered, refused when badly typed and removed with what it learned', async () => {
    const { fw } = await lab('ipv6 address autoconfig default trust ignore');
    expect(await type(fw, 'show running-config interface GigabitEthernet0/0')).toContain(' ipv6 address autoconfig default trust ignore');
    for (const line of ['ipv6 address autoconfig default', 'ipv6 address autoconfig default trust all', 'ipv6 address autoconfig other']) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, 'no ipv6 address autoconfig');
    expect(await type(fw, 'show ipv6 interface')).not.toMatch(LEARNED);
    expect(await type(fw, 'show ipv6 route')).not.toMatch(/::\/0/);
    expect(await type(fw, 'no ipv6 address autoconfig')).toMatch(REFUSED);
  });
});
