/*
 * Probe — a Linux host announces nothing when an address is added, and a Windows host adds to its ARP cache only a neighbour that spoke
 * to it. Found while building the e2e lab of the VLAN-recovery probe: a Windows host whose switch port sat in another VLAN than its target
 * printed "Request timed out." instead of "Destination host unreachable.", because it already held the target's MAC.
 * Measured before the fix: `ip addr add` on a Linux host broadcast a gratuitous ARP request (EndHost.configureInterface sent one for every
 * address it set, whatever the machine), and a Windows host added the sender of ANY ARP frame it saw to its cache
 * (EndHost.acceptsUnsolicitedArp answered true): the gratuitous announcement of a host it never talked to, and the request two other hosts
 * exchanged. So a Windows host cabled before the VLANs were configured knew every Linux host of the LAN without having sent a frame.
 * Authorities: Linux 6.1 net/ipv4/devinet.c (inetdev_event: a gratuitous ARP leaves only on NETDEV_UP or NETDEV_CHANGEADDR when arp_notify
 * is set, or on NETDEV_NOTIFY_PEERS; adding an address runs the inetaddr chain, which sends none); RFC 826 (docs/rfc/arp/rfc826.txt, the
 * packet reception algorithm: an existing entry is updated, a new one is added only when the receiver is the target protocol address).
 * Discriminated with git stash of EndHost.ts and LinuxMachine.ts: 5 of the 8 cases fall before the fix. The three WITNESSES pass either
 * way, as RFC 826 and the old code agree on them: Windows announces the address netsh sets (proves the capture sees an announcement), the
 * sender of a request that asks for the Windows host is added (the target rule), and a gratuitous ARP updates an entry already held.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters, type ARPPacket, type EthernetFrame } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Logger } from '@/network/core/Logger';
import { framesSentOn } from '../../support/wireWatch';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
  EquipmentRegistry.getInstance().clear();
});

interface Cli { executeCommand(command: string): Promise<string> | string }

const run = async (device: Cli, command: string): Promise<string> => String(await device.executeCommand(command));

const arpRequests = (frames: EthernetFrame[]): ARPPacket[] =>
  frames.map((frame) => frame.payload as ARPPacket).filter((packet) => packet?.type === 'arp' && packet.operation === 'request');

function lan() {
  const sw = new GenericSwitch('switch-generic', 'SW');
  const [p1, p2, p3] = sw.getPorts();
  const linux = new LinuxPC('linux-pc', 'L');
  const windows = new WindowsPC('windows-pc', 'W');
  const third = new LinuxPC('linux-pc', 'M');
  new Cable('l').connect(linux.getPort('eth0')!, p1);
  new Cable('w').connect(windows.getPort('eth0')!, p2);
  new Cable('m').connect(third.getPort('eth0')!, p3);
  return { linux, windows, third };
}

async function addressed() {
  const hosts = lan();
  await run(hosts.linux, 'sudo ip addr add 10.0.0.1/24 dev eth0');
  await run(hosts.windows, 'netsh interface ip set address "Ethernet0" static 10.0.0.2 255.255.255.0');
  await run(hosts.third, 'sudo ip addr add 10.0.0.3/24 dev eth0');
  return hosts;
}

describe('adding an address', () => {
  it('Linux: ip addr add sends no ARP at all', async () => {
    const { linux } = lan();
    const sent = framesSentOn(linux, 'eth0');
    await run(linux, 'sudo ip addr add 10.0.0.1/24 dev eth0');
    expect(arpRequests(sent)).toEqual([]);
  });

  it('WITNESS: Windows announces the address netsh sets with a gratuitous ARP request', async () => {
    const { windows } = lan();
    const sent = framesSentOn(windows, 'eth0');
    await run(windows, 'netsh interface ip set address "Ethernet0" static 10.0.0.2 255.255.255.0');
    expect(arpRequests(sent).map((packet) => [packet.senderIP.toString(), packet.targetIP.toString()])).toEqual([['10.0.0.2', '10.0.0.2']]);
  });

  it('a Windows host addressed after a Linux host does not know it', async () => {
    const { windows } = await addressed();
    expect(await run(windows, 'arp -a')).not.toContain('10.0.0.1 ');
  });
});

describe('what a Windows host adds to its ARP cache', () => {
  it('not the sender of a gratuitous ARP it never talked to', async () => {
    const { linux, windows } = await addressed();
    await run(linux, 'sudo arping -U -c 1 -I eth0 10.0.0.1');
    expect(await run(windows, 'arp -a')).not.toContain('10.0.0.1 ');
  });

  it('not the two ends of a request two other hosts exchange', async () => {
    const { linux, windows } = await addressed();
    await run(linux, 'ping -c 1 -W 1 10.0.0.3');
    const table = await run(windows, 'arp -a');
    expect(table).not.toContain('10.0.0.1 ');
    expect(table).not.toContain('10.0.0.3 ');
  });

  it('WITNESS: the sender of a request that asks for the Windows host itself', async () => {
    const { linux, windows } = await addressed();
    await run(linux, 'ping -c 1 -W 1 10.0.0.2');
    expect(await run(windows, 'arp -a')).toMatch(/10\.0\.0\.1 +02-00-00-00-00-\w\w +dynamic/);
  });

  it('WITNESS: a gratuitous ARP updates an entry the host already holds', async () => {
    const { linux, windows } = await addressed();
    await run(windows, 'ping -n 1 -w 500 10.0.0.1');
    expect(await run(windows, 'arp -a')).toContain('10.0.0.1 ');
    await run(linux, 'sudo ip link set dev eth0 address 02:00:00:00:99:99');
    await run(linux, 'sudo arping -U -c 1 -I eth0 10.0.0.1');
    expect(await run(windows, 'arp -a')).toMatch(/10\.0\.0\.1 +02-00-00-00-99-99 +dynamic/);
  });
});

describe('the VLAN lab of the report, addresses configured before the VLANs', () => {
  it('a Windows host in another VLAN than its target says the destination host is unreachable', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW', 26, 100, 0);
    const target = new LinuxPC('linux-pc', 'T');
    const windows = new WindowsPC('windows-pc', 'W');
    new Cable('t').connect(target.getPort('eth0')!, sw.getPort('FastEthernet0/1')!);
    new Cable('w').connect(windows.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
    await run(target, 'sudo ip addr add 10.0.0.1/24 dev eth0');
    await run(windows, 'netsh interface ip set address "Ethernet0" static 10.0.0.2 255.255.255.0');
    for (const line of ['enable', 'configure terminal', 'vlan 10', 'exit', 'vlan 20', 'exit',
      'interface FastEthernet0/1', 'switchport mode access', 'switchport access vlan 10', 'exit',
      'interface FastEthernet0/2', 'switchport mode access', 'switchport access vlan 20', 'end']) await run(sw, line);
    const output = await run(windows, 'ping -n 1 -w 500 10.0.0.1');
    expect(output).toContain('Reply from 10.0.0.2: Destination host unreachable.');
    expect(output).not.toContain('Request timed out.');
  });
});
