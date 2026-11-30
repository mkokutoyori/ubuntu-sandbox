/**
 * Probe — `get router info bgp neighbors <ip> advertised-routes` on FortiOS
 * (official_docs/forti-cli-ref-60.txt lists the command without a layout;
 * FortiOS routing is Quagga-derived, so the layout is ported from
 * Quagga 1.2.4 bgpd/bgp_route.c: BGP_SHOW_SCODE_HEADER, BGP_SHOW_OCODE_HEADER,
 * BGP_SHOW_HEADER, route_vty_out_tmp, route_vty_out_route, show_adj_route).
 * Discriminated with `git stash push -q -- src/network`: 3 of 3 cases fall on
 * the base (the command answered a parse error). Pass either way: none.
 */
import { describe, it, expect } from 'vitest';
import { createDevice } from '@/network/devices/DeviceFactory';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Cable } from '@/network/hardware/Cable';
import { type Cli, taper } from './fortigateBatteryHarness';

async function lab() {
  const fw = createDevice('firewall-fortinet', 0, 0) as unknown as Cli;
  const peer = new CiscoRouter('PEER');
  new Cable('c').connect(fw.getPort('wan1') as never, peer.getPort('GigabitEthernet0/0')!);
  await taper(fw, ['config system interface', 'edit port1', 'set mode static', 'set ip 192.168.1.1 255.255.255.0', 'next',
    'edit wan1', 'set mode static', 'set ip 203.0.113.1 255.255.255.0', 'next', 'end']);
  await taper(peer as unknown as Cli, ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 203.0.113.2 255.255.255.0',
    'no shutdown', 'exit', 'router bgp 65002', 'neighbor 203.0.113.1 remote-as 65001', 'end']);
  await taper(fw, ['config router bgp', 'set as 65001', 'set router-id 203.0.113.1',
    'config neighbor', 'edit "203.0.113.2"', 'set remote-as 65002', 'next', 'end',
    'config network', 'edit 1', 'set prefix 192.168.1.0 255.255.255.0', 'next', 'end', 'end']);
  return { fw };
}

describe('bgp advertised-routes', () => {
  it('prints the Quagga headers and the advertised prefix', async () => {
    const { fw } = await lab();
    const out = await fw.executeCommand('get router info bgp neighbors 203.0.113.2 advertised-routes');
    expect(out).toContain('BGP table version is 0, local router ID is 203.0.113.1');
    expect(out).toContain('Origin codes: i - IGP, e - EGP, ? - incomplete');
    expect(out).toContain('   Network          Next Hop            Metric LocPrf Weight Path');
    expect(out).toMatch(/^\*> 192\.168\.1\.0\s+203\.0\.113\.1\s+0\s+0 65001 i$/m);
    expect(out).toContain('Total number of prefixes 1');
  });

  it('prepends the local AS and uses the egress address as next hop', async () => {
    const { fw } = await lab();
    const out = await fw.executeCommand('get router info bgp neighbors 203.0.113.2 advertised-routes');
    expect(out).toMatch(/203\.0\.113\.1 .*65001 i/);
  });

  it('refuses an unknown neighbour', async () => {
    const { fw } = await lab();
    expect(await fw.executeCommand('get router info bgp neighbors 198.51.100.9 advertised-routes')).toMatch(/No such neighbor/);
  });
});
