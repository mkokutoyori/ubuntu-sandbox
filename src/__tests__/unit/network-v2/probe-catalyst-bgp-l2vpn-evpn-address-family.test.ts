/*
 * Probe: BGP on a Catalyst with the L2VPN EVPN address family (IOS XE 17.15 Catalyst 9600 command reference: router bgp,
 * address-family l2vpn [evpn|vpls], show ip bgp neighbors). The switch refused `router bgp`, `address-family l2vpn evpn`
 * and every `show bgp l2vpn evpn` view. It now hosts the one BGP engine of the repository (BGPEngine over a TCP/179 attachment
 * extracted from the router's own, BgpTcpAttachment) and the EVPN speaker (RFC 7432 route types 2, 3 and 5 on SAFI 70, codec in
 * BgpWire). A neighbor activated under `address-family l2vpn evpn` negotiates the family in OPEN over a real TCP session between
 * the two switches and the summary lists it; a neighbor that was not activated is not listed. Routes are exchanged as UPDATEs and
 * kept when an import route-target matches or `retain route-target all` is set.
 *
 * Measured before the change: all 7 cases fall (the file does not even load: the EVPN codec and speaker did not exist; the commands
 * were `% Invalid input`). The not-activated case is the witness: on commands alone it would pass either way, since a refused
 * summary names no neighbor, and it is kept to show the filter is real once the summary exists.
 *
 * Not built, recorded in TODO.md: the origination of routes (the EVPN instance, NVE and vn-segment grammar is not in the repository's
 * reference and cisco.com is unreachable from this environment), so no route type is originated and the route views are empty.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { encodeBgpMessage, BgpStreamDecoder } from '@/network/bgp/BgpWire';
import { evpnRouteKey } from '@/network/bgp/evpn/EvpnBgpSpeaker';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function cfg(sw: CiscoSwitch, lines: readonly string[]): Promise<string> {
  const out: string[] = [];
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) out.push(await sw.executeCommand(line));
  return out.join('\n');
}

async function lab(activate: boolean) {
  const a = new CiscoSwitch('switch-cisco', 'A', 4);
  const b = new CiscoSwitch('switch-cisco', 'B', 4);
  a.powerOn(); b.powerOn();
  new Cable('ab').connect(a.getPort('FastEthernet0/1') as never, b.getPort('FastEthernet0/1') as never);
  for (const [sw, own, peer] of [[a, '10.0.0.1', '10.0.0.2'], [b, '10.0.0.2', '10.0.0.1']] as const) {
    await cfg(sw, ['interface Vlan1', `ip address ${own} 255.255.255.0`, 'no shutdown', 'exit',
      'router bgp 65000', `neighbor ${peer} remote-as 65000`,
      'address-family l2vpn evpn', ...(activate ? [`neighbor ${peer} activate`] : []), 'retain route-target all']);
  }
  return { a, b };
}

describe('BGP L2VPN EVPN on a Catalyst', () => {
  it('router bgp and address-family l2vpn evpn are accepted and the summary exists', async () => {
    const { a } = await lab(true);
    expect(await a.executeCommand('show bgp l2vpn evpn summary')).toContain('local AS number 65000');
  });

  it('witness: a neighbor not activated for EVPN is not listed in the EVPN summary', async () => {
    const { a } = await lab(false);
    expect(await a.executeCommand('show bgp l2vpn evpn summary')).not.toContain('10.0.0.2');
  });

  it('an activated neighbor appears in the EVPN summary after the session comes up', async () => {
    const { a, b } = await lab(true);
    for (const sw of [a, b]) {
      const summary = await sw.executeCommand('show bgp l2vpn evpn summary');
      expect(summary).toMatch(/(10\.0\.0\.[12])\s+4\s+65000\s+\d+\s+\d+\s+\d+\s+\d+\s+\d+\s+\S+\s+0$/m);
    }
  });

  it('show ip bgp l2vpn evpn neighbors reports the L2VPN E-VPN family of the neighbor', async () => {
    const { a } = await lab(true);
    expect(await a.executeCommand('show ip bgp l2vpn evpn neighbors 10.0.0.2')).toContain('L2VPN E-VPN');
  });

  it('the route-type views exist for 2, 3 and 5', async () => {
    const { a } = await lab(true);
    for (const type of [2, 3, 5]) expect(await a.executeCommand(`show bgp l2vpn evpn route-type ${type}`)).not.toContain('% Invalid');
  });

  it('the configuration is rendered in the running-config', async () => {
    const { a } = await lab(true);
    const running = await a.executeCommand('show running-config');
    expect(running).toContain('router bgp 65000');
    expect(running).toContain(' neighbor 10.0.0.2 remote-as 65000');
    expect(running).toContain(' address-family l2vpn evpn');
    expect(running).toContain('  neighbor 10.0.0.2 activate');
    expect(running).toContain('  retain route-target all');
  });

  it('wire: the three EVPN route types survive an UPDATE round trip', () => {
    const routes = [
      { routeType: 2 as const, rd: '65000:10', esi: '00:00:00:00:00:00:00:00:00:00', ethernetTag: 0, mac: 'aa:bb:cc:00:00:01', ip: '10.0.0.9', labels: [10010, 50000] },
      { routeType: 3 as const, rd: '65000:10', ethernetTag: 0, originatorIp: '1.1.1.1' },
      { routeType: 5 as const, rd: '65000:50', esi: '00:00:00:00:00:00:00:00:00:00', ethernetTag: 0, network: '192.168.7.0', prefixLength: 24, gatewayIp: '0.0.0.0', label: 50000 },
    ];
    const update = {
      type: 'bgp' as const, message: 'update' as const, withdrawn: [], announced: [],
      evpnReach: { nextHop: '1.1.1.1', routes, attributes: { origin: 'igp' as const, asPath: [], localPref: 100, routeTargets: ['65000:10010'], routerMac: 'aa:bb:cc:00:00:99' } },
    };
    const decoded = new BgpStreamDecoder().push(encodeBgpMessage(update))[0];
    expect(decoded.message === 'update' && decoded.evpnReach?.routes.map(evpnRouteKey)).toEqual(routes.map(evpnRouteKey));
    expect(decoded.message === 'update' && decoded.evpnReach?.attributes.routerMac).toBe('aa:bb:cc:00:00:99');
    expect(decoded.message === 'update' && decoded.evpnReach?.attributes.routeTargets).toEqual(['65000:10010']);
  });
});
