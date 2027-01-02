/**
 * A transparent firewall is a bridge: the hosts on its sides resolve each
 * other's MAC address through it.
 *
 * Measured before: two hosts on the same subnet on each side of a FortiGate
 * in `set opmode transparent`, with a policy that accepts everything, could
 * not ping each other (`Destination Host Unreachable`). The ARP request
 * stopped in the firewall: nothing forwarded it to the other ports.
 *
 * Discrimination (parent tree): 3 of the 5 cases fall before the fix. The two
 * others pass on both sides: the management address already answered
 * (witness of the lab), and a routed VDOM already kept ARP on its own side
 * (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { framesReceivedOn } from '@/__tests__/support/wireWatch';
import { resetCounters, MACAddress, type ARPPacket, type EthernetFrame } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';

const ETHERTYPE_ARP = 0x0806;
const PORTS = ['port1', 'port2', 'port3'] as const;
const HOSTS = ['192.168.1.10', '192.168.1.20', '192.168.1.30'] as const;

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
});

async function bridge(mode: 'transparent' | 'nat', accepts = true): Promise<{ fw: FortiGate; hosts: LinuxPC[] }> {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const shell = fw.getShell();
  const hosts = HOSTS.map((_, index) => new LinuxPC('linux-pc', `PC${index}`, 0, 0));
  hosts.forEach((host, index) => { new Cable(`c${index}`).connect(host.getPort('eth0')!, fw.getPort(PORTS[index])!); });
  if (mode === 'transparent') {
    for (const line of ['config system settings', 'set opmode transparent', 'set manageip 192.168.1.99 255.255.255.0', 'end']) shell.execute(line);
  }
  if (accepts) {
    for (const line of ['config firewall policy', 'edit 1', 'set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"',
      'set dstaddr "all"', 'set action accept', 'set schedule "always"', 'set service "ALL"', 'next', 'end']) shell.execute(line);
  }
  for (const [index, host] of hosts.entries()) {
    await host.executeCommand('sudo ip link set eth0 up');
    await host.executeCommand(`sudo ip addr add ${HOSTS[index]}/24 dev eth0`);
  }
  return { fw, hosts };
}

const arpFrom = (frames: readonly EthernetFrame[], sender: string): ARPPacket[] => frames
  .filter((frame) => frame.etherType === ETHERTYPE_ARP).map((frame) => frame.payload as ARPPacket)
  .filter((packet) => packet.senderIP.toString() === sender);

describe('a transparent firewall carries ARP', () => {
  it('WITNESS: the management address answers the host', async () => {
    const { hosts: [left] } = await bridge('transparent');
    expect(await left.executeCommand('ping -c 1 192.168.1.99')).toContain('1 received');
  });

  it('two hosts of the same subnet reach each other through it', async () => {
    const { hosts: [left, right] } = await bridge('transparent');
    expect(await left.executeCommand('ping -c 1 192.168.1.20')).toContain('1 received');
    expect(await left.executeCommand('ip neigh')).toContain(`192.168.1.20 dev eth0 lladdr ${right.getPort('eth0')!.getMAC().toString().toLowerCase()}`);
  });

  it('a request goes out of every other port, the answer only of the port that asked', async () => {
    const { hosts: [left, , third] } = await bridge('transparent');
    const heard = framesReceivedOn(third, 'eth0');
    await left.executeCommand('ping -c 1 192.168.1.20');
    expect(arpFrom(heard, '192.168.1.10').map((packet) => packet.operation)).toEqual(['request']);
    expect(arpFrom(heard, '192.168.1.20')).toEqual([]);
  });

  it('without a policy the address resolves and the packet is refused', async () => {
    const { hosts: [left] } = await bridge('transparent', false);
    expect(await left.executeCommand('ping -c 1 -W 1 192.168.1.20')).toContain('0 received');
    expect(await left.executeCommand('ip neigh')).toMatch(/192\.168\.1\.20 dev eth0 lladdr/);
  });

  it('a routed firewall keeps ARP on its own side', async () => {
    const { hosts: [left, right] } = await bridge('nat');
    const heard = framesReceivedOn(right, 'eth0');
    await left.executeCommand('ping -c 1 -W 1 192.168.1.20');
    expect(arpFrom(heard, '192.168.1.10')).toEqual([]);
  });
});
