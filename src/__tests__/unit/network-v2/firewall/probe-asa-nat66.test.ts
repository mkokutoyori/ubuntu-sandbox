/*
 * NAT66 on the ASA: static and dynamic object NAT, twice NAT, `interface ipv6`, port translation, answers to neighbour solicitations
 * for the mapped addresses, on the translator the FortiGate uses. Authority: ASA command reference (nat (object), nat (global)).
 * Before the change every rule with an IPv6 object was refused: every case falls but the witness (the untranslated ping).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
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
  const [inner, outer] = ['IN', 'OUT'].map((name) => new LinuxPC('linux-pc', name, 0, 0));
  new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, inner.getPort('eth0')!);
  new Cable('b').connect(fw.getPort('GigabitEthernet0/1')!, outer.getPort('eth0')!);
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ipv6 nd suppress-ra', 'ipv6 address 2001:db8:1::1/64', 'no shutdown',
    'interface GigabitEthernet0/1', 'nameif outside', 'ipv6 nd suppress-ra', 'ipv6 address 2001:db8:2::1/64', 'no shutdown', 'exit', ...settings);
  for (const [host, net] of [[inner, 1], [outer, 2]] as const) {
    await type(host, 'sudo ip link set eth0 up', `sudo ip -6 addr add 2001:db8:${net}::10/64 dev eth0`, `sudo ip -6 route add default via 2001:db8:${net}::1`);
  }
  return { fw, inner, outer };
}

const reaches = async (host: LinuxPC, target: string): Promise<boolean> => (await meanwhile(host.executeCommand(`ping -6 -c 1 -W 1 ${target}`))).includes(' 0% packet loss');

const HOST = ['object network SRV', 'host 2001:db8:1::10'];
const OUT = ['access-list OUT extended permit ip any6 any6', 'access-group OUT in interface outside'];
const neighbours = (host: LinuxPC): Promise<string> => type(host, 'ip -6 neigh');

describe('NAT66', () => {
  it('witness: without a rule the host is seen with its own address', async () => {
    const { inner, outer } = await lab();
    await type(outer, 'sudo ip -6 route del default');
    expect(await reaches(inner, '2001:db8:2::10')).toBe(false);
  });

  it('gives a host a mapped address of the outside network, both ways', async () => {
    const { fw, inner, outer } = await lab(...HOST, 'nat (inside,outside) static 2001:db8:2::100', 'exit', ...OUT);
    await type(outer, 'sudo ip -6 route del default');
    expect(await reaches(inner, '2001:db8:2::10')).toBe(true);
    expect(await neighbours(outer)).toContain('2001:db8:2::100');
    expect(await reaches(outer, '2001:db8:2::100')).toBe(true);
    expect(await type(fw, 'show nat detail')).toMatch(/1 \(inside\) to \(outside\) source static SRV 2001:db8:2::100 *\n {4}translate_hits = 1, untranslate_hits = \d\n {4}Source - Origin: 2001:db8:1::10\/128, Translated: 2001:db8:2::100\/128/);
    expect(await type(fw, 'show xlate')).toMatch(/NAT from inside:2001:db8:1::10 to outside:2001:db8:2::100\n {4}flags s /);
  });

  it('hides a network behind the interface', async () => {
    const { inner, outer } = await lab('object network LAN', 'subnet 2001:db8:1::/64', 'nat (inside,outside) dynamic interface ipv6', 'exit');
    await type(outer, 'sudo ip -6 route del default');
    expect(await reaches(inner, '2001:db8:2::10')).toBe(true);
    expect(await neighbours(outer)).not.toContain('2001:db8:1::10');
  });

  it('hides a network behind a range, and does not touch the answers to the outside', async () => {
    const { inner, outer } = await lab('object network POOL', 'range 2001:db8:2::200 2001:db8:2::20f', 'object network LAN', 'subnet 2001:db8:1::/64', 'nat (inside,outside) dynamic POOL', 'exit', ...OUT);
    expect(await reaches(outer, '2001:db8:1::10')).toBe(true);
    await type(outer, 'sudo ip -6 route del default');
    expect(await reaches(inner, '2001:db8:2::10')).toBe(true);
    expect(await neighbours(outer)).toContain('2001:db8:2::200');
  });

  it('maps a network onto another, host by host', async () => {
    const { inner, outer } = await lab('object network LAN', 'subnet 2001:db8:1::/64', 'nat (inside,outside) static 2001:db8:f::', 'exit', ...OUT);
    expect(await reaches(outer, '2001:db8:f::10')).toBe(true);
    expect(await reaches(inner, '2001:db8:2::10')).toBe(true);
  });

  it('publishes one port of the interface', async () => {
    const { outer } = await lab(...HOST, 'nat (inside,outside) static interface ipv6 service tcp ssh 8080', 'exit', ...OUT);
    expect(await meanwhile(outer.executeCommand('nc -6 -z -v -w 2 2001:db8:2::1 8080'))).toMatch(/succeeded|open/i);
    expect(await meanwhile(outer.executeCommand('nc -6 -z -v -w 2 2001:db8:2::1 8081'))).not.toMatch(/succeeded|open/i);
  });

  it('translates both ends with twice NAT, and exempts a destination', async () => {
    const objects = ['object network LAN', 'subnet 2001:db8:1::/64', 'object network NEW', 'host 2001:db8:2::300', 'object network PEER', 'host 2001:db8:2::10', 'object network ALIAS', 'host 2001:db8:9::9', 'exit'];
    const { fw, inner, outer } = await lab(...objects, 'nat (inside,outside) source dynamic LAN NEW destination static ALIAS PEER');
    await type(outer, 'sudo ip -6 route del default');
    expect(await reaches(inner, '2001:db8:2::10')).toBe(false);
    expect(await reaches(inner, '2001:db8:9::9')).toBe(true);
    expect(await neighbours(outer)).toContain('2001:db8:2::300');
    await type(outer, 'sudo ip -6 route add default via 2001:db8:2::1');
    await type(fw, 'nat (inside,outside) 1 source static LAN LAN destination static PEER PEER', 'nat (inside,outside) source dynamic LAN interface ipv6');
    expect(await reaches(inner, '2001:db8:2::10')).toBe(true);
    expect(await neighbours(outer)).not.toContain('2001:db8:1::10');
    expect(await type(fw, 'show nat')).toMatch(/^Manual NAT Policies \(Section 1\)\n1 \(inside\) to \(outside\) source static LAN LAN {3}destination static PEER PEER\n {4}translate_hits = 1/);
  });

  it('renders its rules, survives a save and refuses a mix of families', async () => {
    const { fw } = await lab(...HOST, 'nat (inside,outside) static interface ipv6 service tcp www 8080', 'object network LAN', 'subnet 2001:db8:1::/64', 'nat (inside,outside) dynamic interface ipv6', 'object network V4', 'host 10.0.0.1');
    const kept = async (device: AsaFirewall): Promise<string> => (await type(device, 'show running-config')).split('\n').filter((line) => line.startsWith(' nat')).join('\n');
    const text = await kept(fw);
    expect(text).toContain(' nat (inside,outside) static interface ipv6 service tcp www 8080');
    expect(text).toContain(' nat (inside,outside) dynamic interface ipv6');
    for (const line of ['nat (inside,outside) static 2001:db8::1', 'nat (inside,outside) dynamic interface ipv6', 'nat (inside,outside) static LAN']) expect(await type(fw, line), line).toMatch(REFUSED);
    const back = [...(await importTopology(JSON.parse(JSON.stringify(exportTopology('t', new Map([[fw.getId(), fw]]), []))))).deviceInstances.values()][0] as AsaFirewall;
    await type(back, 'enable');
    expect(await kept(back)).toBe(text);
  });
});
