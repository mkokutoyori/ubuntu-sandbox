/*
 * Probe: EVPN IP prefix routes (type 5) and symmetric IRB on a Catalyst. A VRF whose layer 3 VNI is bound on the NVE interface
 * (`member vni N vrf V`) and whose BGP IPv4 address family says `advertise l2vpn evpn` originates one type 5 route per connected prefix of
 * its SVIs (label = L3 VNI, router MAC extended community, route target = the VRF's export, else asn:vni); a received type 5 route whose
 * route target matches a VRF import is a route of that VRF through the remote VTEP. A packet routed in the VRF toward such a prefix is
 * encapsulated with the L3 VNI, inner destination MAC = the remote router MAC, and the egress switch decapsulates it and routes it in
 * the same VRF (symmetric: each side routes once, the L3 VNI carries the packet). Authority, stated: the semantics come from RFC 9136
 * as implemented by FRRouting stable/9.1 (bgpd/bgp_evpn.c, zebra L3VNI handling), which could be read; the IOS XE spelling
 * (`member vni N vrf V`, `address-family ipv4 vrf V` + `advertise l2vpn evpn`) is not in the Catalyst 9600 17.15 reference of the repository and
 * is therefore UNVERIFIED against Cisco (recorded in TODO.md).
 *
 * Measured before the change: 4 of 5 cases fall (the commands are refused, nothing is advertised or routed); the witness (no L3 VNI: the
 * two VRF subnets cannot reach each other) passes either way.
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

const fabric = (own: string, peer: string, vlan: number, gateway: string, withL3: boolean): string[] => [
  `vlan ${vlan}`, 'exit',
  'vrf definition RED', 'rd 1:1', 'route-target export 65000:50001', 'route-target import 65000:50001', 'exit',
  'interface Vlan1', `ip address ${own} 255.255.255.0`, 'no shutdown', 'exit',
  `interface Vlan${vlan}`, 'vrf forwarding RED', `ip address ${gateway} 255.255.255.0`, 'no shutdown', 'exit',
  'router bgp 65000', `neighbor ${peer} remote-as 65000`, 'address-family l2vpn evpn', `neighbor ${peer} activate`, 'exit-address-family',
  ...(withL3 ? ['address-family ipv4 vrf RED', 'advertise l2vpn evpn', 'exit-address-family'] : []), 'exit',
  'interface nve1', 'source-interface Vlan1', 'host-reachability protocol bgp', ...(withL3 ? ['member vni 50001 vrf RED'] : []), 'exit',
  'interface FastEthernet0/2', 'switchport mode access', `switchport access vlan ${vlan}`, 'exit',
];

async function lab(withL3: boolean) {
  const a = new CiscoSwitch('switch-cisco', 'A', 6);
  const b = new CiscoSwitch('switch-cisco', 'B', 6);
  const h1 = new LinuxPC('linux-pc', 'H1', 0, 0);
  const h2 = new LinuxPC('linux-pc', 'H2', 0, 0);
  for (const device of [a, b, h1, h2]) device.powerOn();
  new Cable('ab').connect(a.getPort('FastEthernet0/1') as never, b.getPort('FastEthernet0/1') as never);
  new Cable('h1').connect(h1.getPorts()[0], a.getPort('FastEthernet0/2') as never);
  new Cable('h2').connect(h2.getPorts()[0], b.getPort('FastEthernet0/2') as never);
  await cfg(a, fabric('10.0.0.1', '10.0.0.2', 100, '10.100.0.1', withL3));
  await cfg(b, fabric('10.0.0.2', '10.0.0.1', 200, '10.200.0.1', withL3));
  for (const [host, ip, gw] of [[h1, '10.100.0.10', '10.100.0.1'], [h2, '10.200.0.10', '10.200.0.1']] as const) {
    await host.executeCommand('sudo ip link set eth0 up');
    await host.executeCommand(`sudo ip addr add ${ip}/24 dev eth0`);
    await host.executeCommand(`sudo ip route add default via ${gw}`);
  }
  for (const sw of [a, b, a, b]) await sw.executeCommand('show bgp l2vpn evpn summary');
  return { a, b, h1, h2 };
}

describe('EVPN type 5 and symmetric IRB', () => {
  it('witness: without the L3 VNI the two VRF subnets cannot reach each other', async () => {
    const { h1 } = await lab(false);
    expect(await h1.executeCommand('ping -c 1 -W 1 10.200.0.10')).toMatch(/\b0 received/);
  });

  it('each switch advertises its VRF prefix as a type 5 route carrying the L3 VNI and the router MAC', async () => {
    const { a, b } = await lab(true);
    const onB = await b.executeCommand('show bgp l2vpn evpn route-type 5');
    expect(onB).toContain('10.100.0.0');
    expect(b.getSwitchBgp().evpnRoutes().some((route) => route.route.routeType === 5 && route.route.label === 50001
      && route.routerMac === a.getBridgeMac().toString().toLowerCase())).toBe(true);
  });

  it('the running configuration carries the L3 VNI member and the VRF address family', async () => {
    const { a } = await lab(true);
    await a.executeCommand('enable');
    const running = await a.executeCommand('show running-config');
    expect(running).toContain('member vni 50001 vrf RED');
    expect(running).toContain('address-family ipv4 vrf RED');
    expect(running).toContain('advertise l2vpn evpn');
  });

  it('a host reaches a host of another subnet and VTEP through the L3 VNI', async () => {
    const { h1 } = await lab(true);
    await h1.executeCommand('ping -c 1 -W 2 10.200.0.10');
    expect(await h1.executeCommand('ping -c 2 -W 2 10.200.0.10')).toMatch(/\b[12] received/);
  }, 120_000);

  it('the traffic crosses the underlay as VXLAN on the L3 VNI', async () => {
    const { a, b, h1 } = await lab(true);
    let encapsulated = 0;
    a.getBus().subscribe('vxlan.packet.encapsulated', (event) => { if (event.payload.vni === 50001) encapsulated += 1; });
    let decapsulated = 0;
    b.getBus().subscribe('vxlan.packet.decapsulated', (event) => { if (event.payload.vni === 50001) decapsulated += 1; });
    await h1.executeCommand('ping -c 2 -W 2 10.200.0.10');
    expect(encapsulated).toBeGreaterThan(0);
    expect(decapsulated).toBeGreaterThan(0);
  }, 120_000);
});
