/*
 * IPv6 inside the AnyConnect tunnel of an ASA 9.16, with openconnect 8.20.
 *
 * Authorities. ASA command reference (ipv6 local pool, ipv6-address-pool, ipv6-address-pools, ipv6-split-tunnel-policy, show ipv6 local pool, `Assigned IPv6` of
 * show vpn-sessiondb detail anyconnect); openconnect v8.20 cstp.c (X-CSTP-Address-IP6, X-CSTP-Split-Include-IP6) and main.c; vpnc-script (IPv6 routes).
 *
 * Before the change the commands were refused and no IPv6 packet entered the tunnel: every case falls but the witness.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Equipment } from '@/network/equipment/Equipment';
import { ETHERTYPE_IPV6 } from '@/network/core/types';
import { framesSentOn } from '../../../support/wireWatch';
import { connect, lab, passing, POLICY, sh, startClock, type Lab } from '../../../support/anyConnectLab';

beforeEach(startClock);

const INSIDE = '2001:db8:1::10';
const CLIENT = '2001:db8:9::10';

async function lab6(...lines: string[]): Promise<Lab> {
  const network = await lab([...POLICY]);
  network.site.run('interface GigabitEthernet0/0', 'ipv6 address 2001:db8:1::1/64', 'exit');
  for (const line of [`ip -6 addr add ${INSIDE}/64 dev eth0`, 'ip -6 route add default via 2001:db8:1::1']) await sh(network.site.host, `sudo ${line}`);
  await passing(5);
  if (lines.length > 0) network.site.run(...lines);
  return network;
}

const POOL = ['ipv6 local pool VPN6 2001:db8:9::10/64 4', 'tunnel-group RA general-attributes', 'ipv6-address-pool VPN6', 'exit'];
const SPLIT6 = [
  'access-list BOTH extended permit ip 10.1.1.0 255.255.255.0 any4', 'access-list BOTH extended permit ip 2001:db8:1::/64 any6',
  'group-policy RA attributes', 'split-tunnel-network-list value BOTH', 'split-tunnel-policy tunnelspecified', 'ipv6-split-tunnel-policy tunnelspecified', 'exit',
];

const answers = async (from: Lab['pc'], address: string): Promise<boolean> => (await sh(from, `ping -6 -c 1 -W 1 ${address}`)).includes(' 0% packet loss');

describe('IPv6 in the tunnel', () => {
  it('witness: the gateway and the inside host speak IPv6', async () => {
    const { site } = await lab6();
    expect(await answers(site.host, '2001:db8:1::1')).toBe(true);
  });

  it('gives an address, routes the split networks and carries both directions', async () => {
    const network = await lab6(...POOL, ...SPLIT6);
    const { pc, site } = network;
    const said = await connect(network, '-v');
    expect(said).toContain('X-CSTP-Address-IP6: 2001:db8:9::10/64');
    expect(said).toContain('X-CSTP-Split-Include-IP6: 2001:db8:1::/64');
    expect(said).toContain('Configured as 10.9.9.10 + 2001:db8:9::10/64, with SSL connected and DTLS established');
    expect(await sh(pc, 'ip -6 addr show tun0')).toContain('inet6 2001:db8:9::10/64 scope global');
    expect(await sh(pc, 'ip -6 route')).toMatch(/2001:db8:1::\/64 dev tun0/);
    const sent = framesSentOn(pc as unknown as Equipment, 'eth0');
    expect(await answers(pc, INSIDE)).toBe(true);
    expect(await answers(site.host, CLIENT)).toBe(true);
    expect(sent.filter(({ etherType }) => etherType === ETHERTYPE_IPV6)).toEqual([]);
    expect(await sh(pc, `ping -6 -c 3 -s 3000 ${INSIDE}`)).toContain('3 packets transmitted, 2 received');
  });

  it('takes the default route without a split policy, and removes everything at the end', async () => {
    const network = await lab6(...POOL);
    await connect(network);
    expect(await sh(network.pc, 'ip -6 route')).toContain('default dev tun0 proto static metric 1');
    expect(await answers(network.pc, INSIDE)).toBe(true);
    await sh(network.pc, 'sudo pkill openconnect');
    expect(await sh(network.pc, 'ip -6 route')).not.toContain('tun0');
  });

  it('obeys vpn-filter and sysopt connection permit-vpn', async () => {
    const network = await lab6(...POOL, 'access-list WEB6 extended permit tcp any6 any6 eq www', 'group-policy RA attributes', 'vpn-filter value WEB6', 'exit');
    await connect(network);
    expect(await answers(network.pc, INSIDE)).toBe(false);
    network.site.run('vpn-sessiondb logoff all noconfirm', 'group-policy RA attributes', 'no vpn-filter', 'exit');
    await connect(network);
    expect(await answers(network.pc, INSIDE)).toBe(true);
    network.site.run('no sysopt connection permit-vpn');
    await passing(10);
    expect(await answers(network.pc, INSIDE)).toBe(false);
  });

  it('serves a client without an IPv4 pool, and a client without IPv6', async () => {
    const network = await lab6(...POOL);
    expect(await connect(network, '--disable-ipv6')).toContain('Configured as 10.9.9.10, with');
    await sh(network.pc, 'sudo pkill openconnect');
    network.site.run('tunnel-group RA general-attributes', 'no address-pool VPN', 'exit');
    expect(await connect(network)).toContain('Configured as 2001:db8:9::10/64, with');
    expect(await sh(network.pc, 'ip route')).toContain('default via 203.0.113.1 dev eth0');
    expect(await answers(network.pc, INSIDE)).toBe(true);
  });

  it('is shown in the views, and its pool is kept while it is used', async () => {
    const network = await lab6(...POOL, 'group-policy RA attributes', 'ipv6-address-pools value VPN6', 'exit');
    const { run } = network.site;
    await connect(network);
    expect(run('show vpn-sessiondb anyconnect')).toContain('Public IP    : 203.0.113.2\nAssigned IPv6: 2001:db8:9::10\nProtocol');
    expect(run('show ipv6 route')).toContain('2001:db8:9::10/128 [1/0]\n     via ::, outside');
    expect(run('show ipv6 local pool VPN6')).toMatch(/^IPv6 Pool VPN6\nBegin Address: 2001:db8:9::10\nEnd Address: 2001:db8:9::13\nPrefix Length: 64\nPool Size: 4\nNumber of used addresses: 1\nNumber of available addresses: 3\n/);
    expect(run('show logging')).toContain('IPv4 Address <10.9.9.10> IPv6 address <2001:db8:9::10> assigned to session');
    expect(run('show running-config ipv6')).toContain('ipv6 local pool VPN6 2001:db8:9::10/64 4');
    expect(run('show running-config group-policy')).toContain(' ipv6-address-pools value VPN6');
    expect(run('no ipv6 local pool VPN6')).toMatch(/ERROR: %/);
    for (const line of ['ipv6 local pool BAD 2001:db8::1 4', 'ipv6 local pool BAD 2001:db8::1/129 4', 'ipv6 local pool BAD 2001:db8::1/64 16385']) expect(run(line), line).toMatch(/ERROR: %/);
  });
});
