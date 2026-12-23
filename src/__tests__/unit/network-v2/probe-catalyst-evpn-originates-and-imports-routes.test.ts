/*
 * Probe: EVPN on a Catalyst now ORIGINATES and IMPORTS routes. The configuration follows the Cisco IOS XE EVPN VXLAN configuration
 * guides for the Catalyst 9300 (17.6, Layer 2 overlay: `l2vpn evpn instance N vlan-based` + `encapsulation vxlan`, `vlan configuration V` +
 * `member evpn-instance N vni VNI`, `interface nve1` + `source-interface`, `host-reachability protocol bgp`, `member vni VNI
 * ingress-replication`) and the header of `show nve vni` of the 16.11 guide (Interface VNI Multicast-group VNI state Mode VLAN cfg vrf);
 * both read through a search engine because cisco.com is unreachable from this environment, so the exact column widths are not
 * captured (documentation HTML collapses whitespace) and the guides were not read in full.
 *
 * A VLAN bound to an EVPN instance and a VNI that the NVE interface serves (host-reachability bgp, member vni) makes the switch
 * advertise an inclusive-multicast route (type 3) with its VTEP address and, for each MAC it learns on that VLAN, a MAC/IP route (type 2)
 * whose label is the VNI. The route target of an instance is asn:evi (auto); a received route is imported when its route target
 * matches an instance, and the peer's VTEP then appears in `show nve peers`. Nothing is advertised until the NVE is complete.
 *
 * `show nve interface [nve1] [detail]` follows the sample of Cisco support document 200791 (Configure VXLAN on IOS XE: `Interface: nve1,
 * State: Admin Up, Oper Up`, `Encapsulation: Vxlan`, `source-interface: Loopback1 (primary:10.1.1.1 vrf:0)`, a packet and byte table); a later guide shows
 * another layout, so the text is release-dependent. The counters are zero because no frame is encapsulated.
 *
 * Measured before the change: 6 of 7 cases fall (none of the commands existed); the witness (a switch with the EVPN instance but no
 * NVE member advertises nothing) passes either way, since a refused command advertises nothing.
 *
 * Not built, in TODO.md: the VXLAN data plane (no frame is encapsulated: a MAC learned through BGP is not forwarded to its VTEP),
 * type 5 routes and symmetric IRB, ARP suppression, MAC mobility, `show nve interface ... detail`, and the layout of `show nve peers`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function cfg(sw: CiscoSwitch, lines: readonly string[]): Promise<string> {
  const out: string[] = [];
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) out.push(await sw.executeCommand(line));
  return out.join('\n');
}

const fabricLines = (own: string, peer: string, complete: boolean): string[] => [
  'vlan 10', 'exit',
  'interface Vlan1', `ip address ${own} 255.255.255.0`, 'no shutdown', 'exit',
  'router bgp 65000', `neighbor ${peer} remote-as 65000`, 'address-family l2vpn evpn', `neighbor ${peer} activate`, 'exit-address-family', 'exit',
  'l2vpn evpn instance 101 vlan-based', 'encapsulation vxlan', 'exit',
  'vlan configuration 10', 'member evpn-instance 101 vni 10101', 'exit',
  'interface nve1', 'source-interface Vlan1', 'host-reachability protocol bgp', ...(complete ? ['member vni 10101 ingress-replication'] : []), 'exit',
];

async function lab(complete = true) {
  const a = new CiscoSwitch('switch-cisco', 'A', 6);
  const b = new CiscoSwitch('switch-cisco', 'B', 6);
  const host = new LinuxPC('linux-pc', 'H', 0, 0);
  for (const device of [a, b, host]) device.powerOn();
  new Cable('ab').connect(a.getPort('FastEthernet0/1') as never, b.getPort('FastEthernet0/1') as never);
  new Cable('hb').connect(host.getPorts()[0], b.getPort('FastEthernet0/2') as never);
  await cfg(a, fabricLines('10.0.0.1', '10.0.0.2', complete));
  await cfg(b, [...fabricLines('10.0.0.2', '10.0.0.1', complete), 'interface FastEthernet0/2', 'switchport mode access', 'switchport access vlan 10']);
  return { a, b, host };
}

describe('EVPN on a Catalyst originates and imports routes', () => {
  it('witness: without the NVE member nothing is advertised', async () => {
    const { a, b } = await lab(false);
    expect(await a.executeCommand('show bgp l2vpn evpn route-type 3')).not.toContain('[3]');
    expect(await b.executeCommand('show bgp l2vpn evpn route-type 3')).not.toContain('[3]');
  });

  it('show nve vni lists the served VNI with its VLAN', async () => {
    const { a } = await lab();
    const view = await a.executeCommand('show nve vni');
    expect(view).toContain('Interface');
    expect(view).toMatch(/nve1\s+10101\s+N\/A\s+Up\s+L2CP\s+10\s+CLI\s+N\/A/);
  });

  it('show nve interface nve1 detail reports the source interface with its address, from the layout of Cisco support document 200791', async () => {
    const { a } = await lab();
    const view = await a.executeCommand('show nve interface nve1 detail');
    expect(view).toContain('Interface: nve1, State: Admin Up, Oper Up');
    expect(view).toContain('Encapsulation: Vxlan');
    expect(view).toContain('source-interface: Vlan1 (primary:10.0.0.1 vrf:0)');
  });

  it('a type 3 route is originated and the peer imports it', async () => {
    const { a, b } = await lab();
    const own = await a.executeCommand('show bgp l2vpn evpn route-type 3');
    expect(own).toContain('[3][10.0.0.1:101][0][32][10.0.0.1]');
    expect(await b.executeCommand('show bgp l2vpn evpn route-type 3')).toContain('[3][10.0.0.1:101][0][32][10.0.0.1]');
  });

  it('show nve peers lists the VTEP learned through BGP', async () => {
    const { a } = await lab();
    expect(await a.executeCommand('show nve peers')).toMatch(/nve1\s+10101\s+L2CP\s+10\.0\.0\.2/);
  });

  it('a MAC learned on the bound VLAN is advertised as a type 2 route labelled with the VNI and imported by the peer', async () => {
    const { a, host } = await lab();
    await host.executeCommand('sudo ip link set eth0 up');
    await host.executeCommand('sudo ip addr add 10.10.10.5/24 dev eth0');
    await host.executeCommand('ping -c 1 10.10.10.6');
    await a.executeCommand('show bgp l2vpn evpn summary');
    const mac = host.getPorts()[0].getMAC().toString().toLowerCase().replace(/[-.]/g, ':');
    const seen = await a.executeCommand('show bgp l2vpn evpn route-type 2');
    expect(seen).toContain(`[2][10.0.0.2:101]`);
    expect(seen).toContain(mac);
  });

  it('the configuration is rendered in the running-config', async () => {
    const { a } = await lab();
    const running = await a.executeCommand('show running-config');
    for (const line of ['l2vpn evpn instance 101 vlan-based', ' encapsulation vxlan', 'vlan configuration 10', ' member evpn-instance 101 vni 10101',
      'interface nve1', ' source-interface Vlan1', ' host-reachability protocol bgp', ' member vni 10101 ingress-replication']) {
      expect(running).toContain(line);
    }
  });
});
