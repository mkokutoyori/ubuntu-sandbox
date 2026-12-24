/*
 * Probe: the EVPN control plane of a Catalyst now drives a VXLAN DATA plane. The switch hosts the repository's one VxlanAgent (the
 * router's), fed from the EVPN state: the VNIs the NVE interface serves, the VTEPs of the type 3 routes it imported, the MACs of the type 2
 * routes. A frame of a VLAN bound to a served VNI whose destination MAC is a remote MAC is encapsulated toward its VTEP; a broadcast,
 * multicast or unknown-unicast frame is flooded locally AND replicated to every remote VTEP of the VNI (ingress replication); a VXLAN
 * datagram arriving on UDP 4789 is decapsulated and delivered into the VLAN of its VNI without being encapsulated again (split horizon).
 * The two hosts below sit in VLAN 10 on two switches whose inter-switch link carries VLAN 1 only (the underlay), so they can only talk
 * through the overlay.
 *
 * ARP suppression: the switch records the IP of each MAC it sees in an ARP packet of a served VLAN and advertises it in a MAC+IP type 2 route; an
 * ARP request for an IP that a remote type 2 route carries is answered by the switch on behalf of the host (the remote MAC), flooded nowhere.
 * Cisco's EVPN guides make this implicit; no documented knob exists, so none is invented.
 *
 * Measured before the change: 3 of 4 data-plane cases fall and both ARP-suppression cases fall; the witness (no NVE member: VLAN 10 is isolated and the ping fails) passes either way.
 *
 * MAC mobility (RFC 7432 section 15): a host that moves to another switch is advertised by its new switch with the MAC Mobility extended
 * community (type 0x06 sub-type 0x00) carrying the sequence number one above the one it heard; the old switch withdraws its advertisement when it
 * hears a higher sequence for a MAC it has not seen refreshed since, and a receiver keeps the highest sequence per MAC.
 *
 * Not built, in TODO.md: type 5 routes and symmetric IRB, per-VNI multicast underlay, the VXLAN header flags
 * beyond I, jumbo-frame accounting of the 50-byte overhead.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function cfg(sw: CiscoSwitch, lines: readonly string[]): Promise<void> {
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) await sw.executeCommand(line);
}

const fabric = (own: string, peer: string, complete: boolean): string[] => [
  'vlan 10', 'exit',
  'interface Vlan1', `ip address ${own} 255.255.255.0`, 'no shutdown', 'exit',
  'router bgp 65000', `neighbor ${peer} remote-as 65000`, 'address-family l2vpn evpn', `neighbor ${peer} activate`, 'exit-address-family', 'exit',
  'l2vpn evpn instance 101 vlan-based', 'encapsulation vxlan', 'exit',
  'vlan configuration 10', 'member evpn-instance 101 vni 10101', 'exit',
  'interface nve1', 'source-interface Vlan1', 'host-reachability protocol bgp', ...(complete ? ['member vni 10101 ingress-replication'] : []), 'exit',
  'interface FastEthernet0/2', 'switchport mode access', 'switchport access vlan 10', 'exit',
];

async function lab(complete = true) {
  const a = new CiscoSwitch('switch-cisco', 'A', 6);
  const b = new CiscoSwitch('switch-cisco', 'B', 6);
  const h1 = new LinuxPC('linux-pc', 'H1', 0, 0);
  const h2 = new LinuxPC('linux-pc', 'H2', 0, 0);
  for (const device of [a, b, h1, h2]) device.powerOn();
  new Cable('ab').connect(a.getPort('FastEthernet0/1') as never, b.getPort('FastEthernet0/1') as never);
  new Cable('h1').connect(h1.getPorts()[0], a.getPort('FastEthernet0/2') as never);
  new Cable('h2').connect(h2.getPorts()[0], b.getPort('FastEthernet0/2') as never);
  await cfg(a, fabric('10.0.0.1', '10.0.0.2', complete));
  await cfg(b, fabric('10.0.0.2', '10.0.0.1', complete));
  for (const [host, ip] of [[h1, '10.10.10.1'], [h2, '10.10.10.2']] as const) {
    await host.executeCommand('sudo ip link set eth0 up');
    await host.executeCommand(`sudo ip addr add ${ip}/24 dev eth0`);
  }
  await a.executeCommand('show bgp l2vpn evpn summary');
  await b.executeCommand('show bgp l2vpn evpn summary');
  await a.executeCommand('show bgp l2vpn evpn summary');
  return { a, b, h1, h2 };
}

const countEvents = (sw: CiscoSwitch, topic: 'vxlan.packet.encapsulated' | 'vxlan.packet.decapsulated'): { count: number } => {
  const counter = { count: 0 };
  sw.getBus().subscribe(topic, () => { counter.count += 1; });
  return counter;
};

describe('EVPN VXLAN data plane on a Catalyst', () => {
  it('witness: without the NVE member VLAN 10 is isolated and the hosts cannot talk', async () => {
    const { h1 } = await lab(false);
    expect(await h1.executeCommand('ping -c 1 -W 1 10.10.10.2')).toMatch(/0 received/);
  });

  it('two hosts in the same VLAN on two switches talk through the overlay', async () => {
    const { h1 } = await lab();
    expect(await h1.executeCommand('ping -c 2 10.10.10.2')).toMatch(/2 received/);
  });

  it('the traffic is VXLAN: frames are encapsulated on one switch and decapsulated on the other', async () => {
    const { a, b, h1 } = await lab();
    const sent = countEvents(a, 'vxlan.packet.encapsulated');
    const received = countEvents(b, 'vxlan.packet.decapsulated');
    await h1.executeCommand('ping -c 1 10.10.10.2');
    expect(sent.count).toBeGreaterThan(0);
    expect(received.count).toBeGreaterThan(0);
  });

  it('once the MACs are known an echo request costs exactly one encapsulated frame (no ARP flood)', async () => {
    const { a, h1, h2 } = await lab();
    await h1.executeCommand('ping -c 1 10.10.10.2');
    await h2.executeCommand('ping -c 1 10.10.10.1');
    const sent = countEvents(a, 'vxlan.packet.encapsulated');
    await h1.executeCommand('ping -c 1 10.10.10.2');
    expect(sent.count).toBe(1);
  });

  it('ARP suppression: a host whose MAC and IP the fabric learned is answered locally, the request never crosses the overlay', async () => {
    const { a, h1, h2 } = await lab();
    await h1.executeCommand('ping -c 1 10.10.10.2');
    await h2.executeCommand('ping -c 1 10.10.10.1');
    await a.executeCommand('show bgp l2vpn evpn summary');
    await h1.executeCommand('sudo ip neigh flush all');
    const sent = countEvents(a, 'vxlan.packet.encapsulated');
    expect(await h1.executeCommand('ping -c 1 10.10.10.2')).toMatch(/1 received/);
    expect(sent.count).toBe(1);
  });

  it('a MAC and IP type 2 route carries the host address', async () => {
    const { a, h1, h2 } = await lab();
    await h1.executeCommand('ping -c 1 10.10.10.2');
    await h2.executeCommand('ping -c 1 10.10.10.1');
    await a.executeCommand('show bgp l2vpn evpn summary');
    expect(await a.executeCommand('show bgp l2vpn evpn route-type 2')).toContain('[32][10.10.10.2]');
  });
});

describe('EVPN MAC mobility', () => {
  it('a host that moves to the other switch is advertised with a higher MAC mobility sequence and the old advertisement is withdrawn', async () => {
    const a = new CiscoSwitch('switch-cisco', 'A', 6);
    const b = new CiscoSwitch('switch-cisco', 'B', 6);
    const host = new LinuxPC('linux-pc', 'H', 0, 0);
    for (const device of [a, b, host]) device.powerOn();
    new Cable('ab').connect(a.getPort('FastEthernet0/1') as never, b.getPort('FastEthernet0/1') as never);
    const first = new Cable('h-a');
    first.connect(host.getPorts()[0], a.getPort('FastEthernet0/2') as never);
    await cfg(a, fabric('10.0.0.1', '10.0.0.2', true));
    await cfg(b, [...fabric('10.0.0.2', '10.0.0.1', true), 'interface FastEthernet0/3', 'switchport mode access', 'switchport access vlan 10']);
    await host.executeCommand('sudo ip link set eth0 up');
    await host.executeCommand('sudo ip addr add 10.10.10.1/24 dev eth0');
    await host.executeCommand('ping -c 1 10.10.10.9');
    await a.executeCommand('show bgp l2vpn evpn summary');
    await b.executeCommand('show bgp l2vpn evpn summary');
    const mac = host.getPorts()[0].getMAC().toString().toLowerCase();
    expect(await b.executeCommand('show bgp l2vpn evpn route-type 2')).toContain(mac);

    first.disconnect();
    new Cable('h-b').connect(host.getPorts()[0], b.getPort('FastEthernet0/3') as never);
    await host.executeCommand('ping -c 1 10.10.10.9');
    await b.executeCommand('show bgp l2vpn evpn summary');
    await a.executeCommand('show bgp l2vpn evpn summary');
    await b.executeCommand('show bgp l2vpn evpn summary');

    const onA = await a.executeCommand('show bgp l2vpn evpn route-type 2');
    const advertisedByA = onA.split('\n').filter((line) => line.includes(`[2][10.0.0.1:101]`) && line.includes(mac));
    const advertisedByB = onA.split('\n').filter((line) => line.includes(`[2][10.0.0.2:101]`) && line.includes(mac));
    expect(advertisedByB.length).toBeGreaterThan(0);
    expect(advertisedByA).toHaveLength(0);
    expect(a.getSwitchBgp().evpnRoutes().some((route) => route.route.routeType === 2 && route.route.mac === mac && (route.macMobilitySequence ?? 0) === 1)).toBe(true);
  });
});
