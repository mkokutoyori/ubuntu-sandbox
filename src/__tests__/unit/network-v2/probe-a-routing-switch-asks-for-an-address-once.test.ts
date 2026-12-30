/**
 * A switch that routes between its SVIs reads its ARP table, it does not
 * re-ask the VLAN before every packet.
 *
 * `SwitchSvi.forwardIpPacket` dropped the entry of the next hop and flooded a
 * new ARP request for each packet it routed, while everything the switch sent
 * itself (echo, UDP, ICMP error, DHCP relay) read the table first. Measured at
 * the opening of the lab 04-fin-partie-4 of the Cisco book: one ARP reply
 * released a queue of syslog datagrams, SW-COEUR re-asked for each, 451 ARP
 * frames in one cascade. The entry already ages (`arp timeout`, 4 hours by
 * default), and even the address of a permanent entry was asked for again.
 *
 * The switch also learns the address of every ARP it sees, in any VLAN, so an
 * entry is only read for the VLAN it was learned on: a host of VLAN 10 that
 * claimed an address of VLAN 20 already took what the switch itself sent there.
 *
 * Discriminated against 67019a8a9: 5 cases of 9 fall there (the two counts, the
 * permanent entry, the entry that expired, the claim read by the switch). Pass
 * either way: the ping that crosses (witness of the lab), the address that
 * nobody holds, the VLAN that loses its last port, and the claim that does not
 * divert what is routed (non-regression of a table that was never read).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { HuaweiSwitch } from '@/network/devices/HuaweiSwitch';
import type { Switch } from '@/network/devices/Switch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { ETHERTYPE_ARP, IPAddress, MACAddress, type ARPPacket, type EthernetFrame } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { pingOnSimulatedClock } from '../../support/fastPing';

let clock: VirtualTimeScheduler;
beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function type(device: { executeCommand(line: string): Promise<string> }, lines: readonly string[]): Promise<void> {
  for (const line of lines) await device.executeCommand(line);
}

interface Lab { sw: Switch; inside: LinuxPC; server: LinuxPC; serverCable: Cable }

async function between(sw: Switch, insidePort: string, serverPort: string): Promise<Lab> {
  const inside = new LinuxPC('linux-pc', 'INSIDE');
  const server = new LinuxPC('linux-pc', 'SERVER');
  new Cable('inside').connect(sw.getPort(insidePort)!, inside.getPorts()[0]);
  const serverCable = new Cable('server');
  serverCable.connect(sw.getPort(serverPort)!, server.getPorts()[0]);
  await type(inside, ['sudo ip addr add 10.0.10.2/24 dev eth0', 'sudo ip route add default via 10.0.10.1']);
  await type(server, ['sudo ip addr add 10.0.20.2/24 dev eth0', 'sudo ip route add default via 10.0.20.1']);
  return { sw, inside, server, serverCable };
}

async function catalyst(): Promise<Lab> {
  const sw = new CiscoSwitch('switch-cisco', 'CORE', 8);
  await type(sw, ['enable', 'configure terminal', 'ip routing', 'vlan 10', 'vlan 20', 'exit',
    'interface FastEthernet0/1', 'switchport mode access', 'switchport access vlan 10',
    'interface FastEthernet0/2', 'switchport mode access', 'switchport access vlan 20',
    'interface Vlan10', 'ip address 10.0.10.1 255.255.255.0', 'no shutdown',
    'interface Vlan20', 'ip address 10.0.20.1 255.255.255.0', 'no shutdown', 'end']);
  return between(sw, 'FastEthernet0/1', 'FastEthernet0/2');
}

async function sSeries(): Promise<Lab> {
  const sw = new HuaweiSwitch('switch-huawei', 'CORE', 8);
  await type(sw, ['system-view', 'vlan batch 10 20',
    'interface GigabitEthernet 0/0/1', 'port link-type access', 'port default vlan 10', 'quit',
    'interface GigabitEthernet 0/0/2', 'port link-type access', 'port default vlan 20', 'quit',
    'interface Vlanif 10', 'ip address 10.0.10.1 24', 'quit',
    'interface Vlanif 20', 'ip address 10.0.20.1 24', 'quit', 'return']);
  return between(sw, 'GigabitEthernet0/0/1', 'GigabitEthernet0/0/2');
}

function requestsReceivedBy(host: LinuxPC, target: string): () => number {
  let count = 0;
  host.getBus().subscribe('port.frame.received', (event) => {
    const { frame, deviceId } = event.payload as { frame: EthernetFrame; deviceId: string };
    const arp = frame.payload as ARPPacket;
    if (deviceId === host.getId() && frame.etherType === ETHERTYPE_ARP
      && arp.operation === 'request' && arp.targetIP.toString() === target) count++;
  });
  return () => count;
}

function claimFromInside({ sw, inside }: Lab, address: string): void {
  const senderMAC = inside.getPorts()[0].getMAC();
  const claim: ARPPacket = {
    type: 'arp', operation: 'request', senderMAC, senderIP: new IPAddress(address),
    targetMAC: MACAddress.broadcast(), targetIP: new IPAddress(address),
  };
  sw.getPort('FastEthernet0/1')!.receiveFrame({ srcMAC: senderMAC, dstMAC: MACAddress.broadcast(), etherType: ETHERTYPE_ARP, payload: claim });
}

describe('a routed packet reads the ARP table of the switch', () => {
  it('witness: the ping crosses the switch', async () => {
    const { inside } = await catalyst();
    expect(await pingOnSimulatedClock(inside, 'ping -c 2 10.0.20.2')).toContain(' 0% packet loss');
  });

  for (const [name, build] of [['Catalyst', catalyst], ['S series', sSeries]] as const) {
    it(`${name}: five packets, one request`, async () => {
      const { inside, server } = await build();
      const requests = requestsReceivedBy(server, '10.0.20.2');
      expect(await pingOnSimulatedClock(inside, 'ping -c 5 10.0.20.2')).toContain(' 0% packet loss');
      expect(requests()).toBe(1);
    });
  }

  it('a permanent entry is not asked for at all', async () => {
    const { sw, inside, server } = await catalyst();
    await type(sw, ['configure terminal', `arp 10.0.20.2 ${server.getPorts()[0].getMAC().toCiscoString()} arpa`, 'end']);
    const requests = requestsReceivedBy(server, '10.0.20.2');
    expect(await pingOnSimulatedClock(inside, 'ping -c 2 10.0.20.2')).toContain(' 0% packet loss');
    expect(requests()).toBe(0);
  });

  it('an entry that expired is asked for again, once', async () => {
    const { inside, server } = await catalyst();
    await pingOnSimulatedClock(inside, 'ping -c 1 10.0.20.2');
    clock.advance(5 * 3600 * 1000);
    const requests = requestsReceivedBy(server, '10.0.20.2');
    expect(await pingOnSimulatedClock(inside, 'ping -c 3 10.0.20.2')).toContain(' 0% packet loss');
    expect(requests()).toBe(1);
  });

  it('an address claimed in another VLAN does not divert what is routed', async () => {
    const lab = await catalyst();
    claimFromInside(lab, '10.0.20.2');
    expect(await pingOnSimulatedClock(lab.inside, 'ping -c 2 10.0.20.2')).toContain(' 0% packet loss');
  });

  it('nor what the switch itself sends', async () => {
    const lab = await catalyst();
    claimFromInside(lab, '10.0.20.2');
    expect(await clock.advanceUntilSettled(lab.sw.executeCommand('ping 10.0.20.2'))).toMatch(/Success rate is (?:80|100) percent/);
  });

  it('an address nobody holds is still answered by an unreachable', async () => {
    const { inside } = await catalyst();
    expect(await pingOnSimulatedClock(inside, 'ping -c 2 -W 1 10.0.20.99')).toContain('Destination Host Unreachable');
  });

  it('a VLAN that lost its last port is still answered by an unreachable', async () => {
    const { inside, serverCable } = await catalyst();
    await pingOnSimulatedClock(inside, 'ping -c 1 10.0.20.2');
    serverCable.disconnect();
    expect(await pingOnSimulatedClock(inside, 'ping -c 2 -W 1 10.0.20.2')).toContain('Unreachable');
  });
});
