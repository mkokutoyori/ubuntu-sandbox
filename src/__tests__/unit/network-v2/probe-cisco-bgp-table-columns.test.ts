/*
 * `show ip bgp` of an IOS router wrote its own rows: an empty LocPrf column, no
 * `i` for an internal path, no legend, and a table version fixed at 1; so did
 * `show ip bgp neighbors <peer> routes|advertised-routes`. They now come from the columns the FortiGate and the ASA already share.
 * Authority: Cisco IOS IP Routing BGP Command Reference (show ip bgp, show ip bgp
 * neighbors): the row `* i172.16.1.0/24    172.16.1.2               0    100      0 i`.
 *
 * On the previous sources both cases fall, after the reachability check they start with, which holds.
 */
import { describe, expect, it } from 'vitest';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import { AsaRoutingLab, play } from '@/__tests__/support/asaRoutingLab';

const LEGEND = [
  'Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,', '              r RIB-failure, S Stale, m multipath, b backup-path, x best-external',
  'Origin codes: i - IGP, e - EGP, ? - incomplete',
];

async function pair(remoteAs: number) {
  const lab = new AsaRoutingLab();
  const router = (name: string, host: number, asn: number, peerAs: number, ...lines: string[]): Promise<CiscoRouter> => lab.router(
    name, { 'GigabitEthernet0/0': `10.0.0.${host}`, Loopback1: `172.16.${host}.1` }, `router bgp ${asn}`, `neighbor 10.0.0.${3 - host} remote-as ${peerAs}`, ...lines);
  const one = await router('ONE', 1, 65001, remoteAs, 'network 172.16.1.0 mask 255.255.255.0');
  const two = await router('TWO', 2, remoteAs, 65001, 'network 172.16.2.0 mask 255.255.255.0');
  lab.cable(one, 'GigabitEthernet0/0', two, 'GigabitEthernet0/0');
  await lab.pass(130);
  expect(await play(one, 'end', 'show ip route')).toContain('172.16.2.0');
  return { one, two };
}

describe('the BGP table of an IOS router', () => {
  it('marks an internal path and shows its local preference', async () => {
    const { one } = await pair(65001);
    const table = (await play(one, 'show ip bgp')).split('\n');
    expect(table[0]).toMatch(/^BGP table version is ([2-9]|\d\d+), local router ID is /);
    expect(table.slice(1, 4)).toEqual(LEGEND);
    expect(table).toContain('   Network          Next Hop            Metric LocPrf Weight Path');
    expect(table).toContain('*> 172.16.1.0/24    0.0.0.0                  0         32768 i');
    expect(table).toContain('*>i172.16.2.0/24    10.0.0.2                 0    100      0 i');
  });

  it('shows the routes of a neighbor with their origin', async () => {
    const { one } = await pair(65002);
    const routes = await play(one, 'show ip bgp neighbors 10.0.0.2 routes');
    expect(routes).toContain('\n*> 172.16.2.0/24    10.0.0.2                 0             0 65002 i\n');
    expect(await play(one, 'show ip bgp neighbors 10.0.0.2 advertised-routes')).toContain('\n*> 172.16.1.0/24    0.0.0.0                  0         32768 i\n');
  });
});
