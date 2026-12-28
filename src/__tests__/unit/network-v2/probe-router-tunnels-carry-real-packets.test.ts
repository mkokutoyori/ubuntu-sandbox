/**
 * A tunnel interface of a Cisco or Huawei router carries packets.
 *
 * Measured before the change: `tunnel source` / `tunnel destination` only fed
 * the views. A ping through Tunnel0 was 0/5, the underlay saw no GRE at all,
 * the interface said `up/up` with no destination, OSPF adjacencies over it were
 * written by hand into both engines, and `keepalive`, `no ip split-horizon
 * eigrp` were stored and read by nobody.
 *
 * Authorities: RFC 2784 / 2890 (GRE), RFC 2003 (IP in IP); the
 * `show interfaces Tunnel` block is the captured text of genieparser
 * (iosxe ShowInterfaces golden outputs) and ntc-templates; the VRP block is the
 * capture of ntc-templates huawei_vrp_display_interface.
 *
 * Frames are counted on the TRANSIT router, which knows neither the overlay nor
 * the LANs: what it forwards is what really left the tunnel endpoint.
 *
 * Discrimination (sources of the parent commit): 21 of 25 cases fall. The four
 * that pass either way are the two witnesses « the underlay itself answers »
 * and « a static route through an off-link next hop forwards » (recursive
 * resolution already worked although CLAUDE.md said otherwise), and two
 * refusals that a tunnel carrying nothing satisfies too: the access list that
 * denies GRE, and the split horizon put back on the hub.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import type { Router } from '@/network/devices/Router';
import { Cable } from '@/network/hardware/Cable';
import type { IPv4Packet } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { restoreProductionDefaults } from '../../support/productionDefaults';

let clock: VirtualTimeScheduler;

beforeEach(() => {
  restoreProductionDefaults();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function type(device: Router, lines: string): Promise<string> {
  let last = '';
  for (const line of lines.split('\n').map(l => l.trim()).filter(Boolean)) {
    const pending = device.executeCommand(line);
    let settled = false;
    void pending.finally(() => { settled = true; });
    for (let step = 0; step < 400 && !settled; step++) {
      await new Promise(resolve => setImmediate(resolve));
      if (!settled && /^(ping|traceroute|tracert)/.test(line)) clock.advance(100);
    }
    last = await pending;
  }
  return last;
}

const configure = (device: Router, lines: string) =>
  type(device, `enable\nconfigure terminal\n${lines}\nend`);

function wire(a: Router, i: number, b: Router, j: number): void {
  new Cable(`${a.name}-${b.name}`).connect(a.getPorts()[i], b.getPorts()[j]);
}

interface Lab { left: Router; transit: Router; right: Router; crossed: IPv4Packet[] }

function watch(transit: Router): IPv4Packet[] {
  const crossed: IPv4Packet[] = [];
  transit.getPorts()[0].attachTap(({ direction, frame }) => {
    const packet = frame.payload as IPv4Packet;
    if (direction === 'in' && packet?.type === 'ipv4') crossed.push(packet);
  });
  return crossed;
}

const STATIC_ROUTE = 'ip route 192.168.OTHER.0 255.255.255.0 172.16.0.FAR';

async function ciscoLab(tunnel = '', { before = '', routing = STATIC_ROUTE } = {}): Promise<Lab> {
  const [left, transit, right] = ['R1', 'R2', 'R3'].map(name => new CiscoRouter(name));
  wire(left, 0, transit, 0);
  wire(transit, 1, right, 0);
  await configure(transit, `
    interface g0/0\nip address 10.0.12.2 255.255.255.0\nno shutdown
    interface g0/1\nip address 10.0.23.2 255.255.255.0\nno shutdown`);
  const side = (own: string, peer: string, gateway: string, near: number, far: number, lan: number, other: number) => `
    ${before.replace(/PEER/g, peer)}
    interface g0/0\nip address ${own} 255.255.255.0\nno shutdown
    interface loopback0\nip address 192.168.${lan}.1 255.255.255.0
    ip route ${peer.replace(/\d+$/, '0')} 255.255.255.0 ${gateway}
    interface tunnel0\nip address 172.16.0.${near} 255.255.255.252
    ipv6 address 2001:db8::${near}/64
    tunnel source g0/0\ntunnel destination ${peer}\n${tunnel}\nexit
    ${routing.replace(/OTHER/g, String(other)).replace(/FAR/g, String(far)).replace(/LAN/g, String(lan))}`;
  await configure(left, side('10.0.12.1', '10.0.23.3', '10.0.12.2', 1, 2, 1, 3));
  await configure(right, side('10.0.23.3', '10.0.12.1', '10.0.23.2', 2, 1, 3, 1));
  await type(left, 'ping 10.0.23.3');
  return { left, transit, right, crossed: watch(transit) };
}

const ALL = '100 percent (5/5)';
const NONE = '0 percent (0/5)';
const lineProtocol = async (router: Router) =>
  /line protocol is (\w+)/.exec(await type(router, 'show interfaces tunnel0'))?.[1];

describe('Cisco: the tunnel is a data plane', () => {
  it('witness: the underlay itself answers', async () => {
    const { left } = await ciscoLab();
    expect(await type(left, 'ping 10.0.23.3')).toContain(ALL);
  });

  it('witness: a static route through an off-link next hop forwards', async () => {
    const { left, right, transit } = await ciscoLab();
    await configure(right, 'interface loopback9\nip address 192.168.99.1 255.255.255.0');
    await configure(transit, 'ip route 192.168.99.0 255.255.255.0 10.0.23.3');
    await configure(left, 'ip route 192.168.99.0 255.255.255.0 10.0.23.3');
    expect(await type(left, 'ping 192.168.99.1')).toContain(ALL);
  });

  it('a LAN reaches the other LAN, and the transit router sees GRE only', async () => {
    const { left, crossed } = await ciscoLab();
    expect(await type(left, 'ping 192.168.3.1 source loopback0')).toContain(ALL);
    expect(crossed).toHaveLength(5);
    for (const outer of crossed) {
      expect([outer.protocol, outer.ttl, outer.totalLength]).toEqual([47, 255, 124]);
      expect(`${outer.sourceIP}>${outer.destinationIP}`).toBe('10.0.12.1>10.0.23.3');
      const inner = (outer.payload as { protocolType: number; payload: IPv4Packet });
      expect(inner.protocolType).toBe(0x0800);
      expect(`${inner.payload.sourceIP}>${inner.payload.destinationIP}`).toBe('192.168.1.1>192.168.3.1');
    }
  });

  it('traceroute shows the far tunnel end as the first hop', async () => {
    const { left } = await ciscoLab();
    expect(await type(left, 'traceroute 192.168.3.1')).toMatch(/^ {2}1 172\.16\.0\.2 /m);
  });

  it('an IPv6 packet crosses the same tunnel', async () => {
    const { left, crossed } = await ciscoLab('', { before: 'ipv6 unicast-routing' });
    expect(await type(left, 'ping 2001:db8::2')).toContain(ALL);
    expect(crossed.map(p => (p.payload as { protocolType: number }).protocolType)).toContain(0x86dd);
  });

  it('ipip encapsulates without a GRE header', async () => {
    const { left, crossed } = await ciscoLab('tunnel mode ipip');
    expect(await type(left, 'ping 192.168.3.1')).toContain(ALL);
    expect([...new Set(crossed.map(p => `${p.protocol}/${p.totalLength}`))]).toEqual(['4/120']);
  });

  it('a key on one side only closes the tunnel, the same key opens it', async () => {
    const { left, right } = await ciscoLab('tunnel key 7');
    expect(await type(left, 'ping 192.168.3.1')).toContain(ALL);
    await configure(right, 'interface tunnel0\ntunnel key 8');
    expect(await type(left, 'ping 192.168.3.1')).toContain(NONE);
  });

  it('an access list that denies GRE on the transit router stops it', async () => {
    const { left, transit } = await ciscoLab();
    await configure(transit, `access-list 100 deny gre any any\naccess-list 100 permit ip any any
      interface g0/0\nip access-group 100 in`);
    expect(await type(left, 'ping 192.168.3.1')).toContain(NONE);
    expect(await type(left, 'ping 10.0.23.3')).toContain(ALL);
  });
});

describe('Cisco: the state of the tunnel is evaluated', () => {
  it('without destination the line protocol falls, and no tunnel destination is a command', async () => {
    const { left } = await ciscoLab();
    expect(await lineProtocol(left)).toBe('up');
    expect(await configure(left, 'interface tunnel0\nno tunnel destination')).toBe('');
    const shown = await type(left, 'show interfaces tunnel0');
    expect(shown).toContain('Tunnel0 is up, line protocol is down');
    expect(shown).toContain('  Tunnel linestate evaluation down - no IPv4 tunnel destination address');
    expect(await type(left, 'show ip route static')).not.toContain('192.168.3.0');
  });

  it('without a route to the destination it falls with the captured reason', async () => {
    const { left } = await ciscoLab();
    await configure(left, 'no ip route 10.0.23.0 255.255.255.0 10.0.12.2');
    expect(await type(left, 'show interfaces tunnel0'))
      .toContain('  Tunnel linestate evaluation down - no output interface');
  });

  it('a destination routed through the tunnel itself disables it', async () => {
    const { left } = await ciscoLab();
    await configure(left, 'ip route 10.0.23.3 255.255.255.255 172.16.0.2');
    expect(await lineProtocol(left)).toBe('down');
    expect(await type(left, 'show logging')).toContain('%TUN-5-RECURDOWN: Tunnel0 temporarily disabled due to recursive routing');
  });

  it('prints the captured block and keeps the factory values out of the configuration', async () => {
    const { left } = await ciscoLab();
    const shown = await type(left, 'show interfaces tunnel0');
    for (const line of [
      '  MTU 17916 bytes, BW 100 Kbit/sec, DLY 50000 usec,',
      '  Encapsulation TUNNEL, loopback not set',
      '  Tunnel source 10.0.12.1 (GigabitEthernet0/0), destination 10.0.23.3',
      '          Set of tunnels with source GigabitEthernet0/0, 1 member (includes iterators), on interface <OK>',
      '  Tunnel protocol/transport GRE/IP',
      '    Key disabled, sequencing disabled',
      '  Tunnel TTL 255, Fast tunneling enabled',
      '  Tunnel transport MTU 1476 bytes',
    ]) expect(shown.split('\n')).toContain(line);
    const running = await type(left, 'show running-config interface tunnel0');
    expect(running).toContain(' tunnel source GigabitEthernet0/0');
    expect(running).not.toMatch(/ (mtu|bandwidth|delay) /);
  });

  it('keepalives pull the line protocol down when the far end stops answering', async () => {
    const { left, transit, crossed } = await ciscoLab('keepalive 5 2');
    clock.advance(5_000);
    expect(crossed.some(p => p.totalLength === 48)).toBe(true);
    expect(await lineProtocol(left)).toBe('up');
    await configure(transit, 'interface g0/1\nshutdown');
    clock.advance(20_000);
    expect(await lineProtocol(left)).toBe('down');
    await configure(transit, 'interface g0/1\nno shutdown');
    clock.advance(10_000);
    expect(await lineProtocol(left)).toBe('up');
  });

  it('path MTU discovery: 1476 passes with DF, 1477 does not, a smaller link is learned', async () => {
    const { left, transit } = await ciscoLab('tunnel path-mtu-discovery');
    expect(await type(left, 'ping 192.168.3.1 size 1476 df-bit')).toContain('!!!!!');
    expect(await type(left, 'ping 192.168.3.1 size 1477 df-bit')).toContain('MMMMM');
    await configure(transit, 'interface g0/1\nmtu 1400');
    expect(await type(left, 'ping 192.168.3.1 size 1450 df-bit')).toContain('.MMMM');
    expect(await type(left, 'ping 192.168.3.1 size 1376 df-bit')).toContain('!!!!!');
  });

  it('the size typed on the ping line is the size sent, in fragments when it must be', async () => {
    const { left, crossed } = await ciscoLab();
    await type(left, 'ping 10.0.23.3 size 3000');
    expect(crossed.slice(0, 3).map(p => p.totalLength)).toEqual([1500, 1500, 40]);
  });
});

describe('Cisco: what runs over the tunnel', () => {
  it('OSPF forms its adjacency with Hellos that crossed the wire', async () => {
    const { left, transit, crossed } = await ciscoLab('', {
      routing: 'router ospf 1\nnetwork 172.16.0.0 0.0.0.3 area 0\nnetwork 192.168.LAN.0 0.0.0.255 area 0',
    });
    expect(await type(left, 'show ip ospf neighbor')).toMatch(/192\.168\.3\.1\s+1\s+FULL\/ {2}-.*172\.16\.0\.2\s+Tunnel0/);
    expect(await type(left, 'ping 192.168.3.1 source loopback0')).toContain(ALL);
    clock.advance(10_000);
    expect(crossed.some(p => (p.payload as { payload?: IPv4Packet }).payload?.protocol === 89)).toBe(true);
    await configure(transit, 'interface g0/1\nshutdown');
    clock.advance(41_000);
    expect(await type(left, 'show ip ospf neighbor')).not.toContain('172.16.0.2');
  });

  const CRYPTO = `crypto isakmp policy 10\nencryption aes\nhash sha\nauthentication pre-share\ngroup 14
    crypto isakmp key SECRET address PEER\ncrypto ipsec transform-set TS esp-aes esp-sha-hmac\nmode tunnel
    crypto ipsec profile P\nset transform-set TS`;

  it('GRE under tunnel protection leaves as ESP that proposes protocol 47', async () => {
    const { left, crossed } = await ciscoLab('tunnel protection ipsec profile P', { before: CRYPTO });
    expect(await type(left, 'ping 192.168.3.1 source loopback0')).toContain(ALL);
    expect(crossed.filter(p => p.protocol === 47)).toHaveLength(0);
    expect(crossed.filter(p => p.protocol === 50).length).toBeGreaterThanOrEqual(5);
    expect(await type(left, 'show crypto ipsec sa')).toContain('(10.0.12.1/255.255.255.255/47/0)');
  });

  it('a VTI carries the multicast of OSPF inside ESP', async () => {
    const { left, crossed } = await ciscoLab('tunnel mode ipsec ipv4\ntunnel protection ipsec profile P', {
      before: CRYPTO,
      routing: 'router ospf 1\nnetwork 172.16.0.0 0.0.0.3 area 0\nnetwork 192.168.LAN.0 0.0.0.255 area 0',
    });
    expect(await type(left, 'show ip ospf neighbor')).toContain('FULL/');
    expect(await type(left, 'ping 192.168.3.1 source loopback0')).toContain(ALL);
    expect(crossed.every(p => p.protocol === 50 || p.protocol === 17)).toBe(true);
  });
});

describe('Cisco: multipoint GRE follows NHRP', () => {
  async function dmvpn() {
    const [hub, wan, one, two] = ['HUB', 'WAN', 'S1', 'S2'].map(name => new CiscoRouter(name));
    wire(hub, 0, wan, 0);
    wire(one, 0, wan, 1);
    wire(two, 0, wan, 2);
    await configure(wan, [0, 1, 2].map(i =>
      `interface g0/${i}\nip address 10.0.${i}.254 255.255.255.0\nno shutdown`).join('\n'));
    await configure(hub, `interface g0/0\nip address 10.0.0.1 255.255.255.0\nno shutdown
      ip route 0.0.0.0 0.0.0.0 10.0.0.254
      interface tunnel0\nip address 172.16.0.1 255.255.255.0\nip nhrp network-id 1\nip nhrp map multicast dynamic
      tunnel source g0/0\ntunnel mode gre multipoint\nno ip split-horizon eigrp 1`);
    for (const [spoke, i] of [[one, 1], [two, 2]] as const) {
      await configure(spoke, `interface g0/0\nip address 10.0.${i}.1 255.255.255.0\nno shutdown
        interface loopback0\nip address 192.168.${i}.1 255.255.255.0\nip route 0.0.0.0 0.0.0.0 10.0.${i}.254
        interface tunnel0\nip address 172.16.0.1${i} 255.255.255.0\nip nhrp network-id 1
        ip nhrp map 172.16.0.1 10.0.0.1\nip nhrp map multicast 10.0.0.1\nip nhrp nhs 172.16.0.1
        tunnel source g0/0\ntunnel mode gre multipoint\nexit
        router eigrp 1\nnetwork 172.16.0.0\nnetwork 192.168.${i}.0`);
    }
    await configure(hub, 'router eigrp 1\nnetwork 172.16.0.0');
    return { hub, one, two };
  }

  it('the hub relays one spoke to the other, then steps aside with no ip next-hop-self', async () => {
    const { hub, one } = await dmvpn();
    const route = async () => /192\.168\.2\.0\/24 \[90\/(\d+)\] via ([\d.]+)/.exec(await type(one, 'show ip route eigrp'))?.slice(1);
    expect(await route()).toEqual(['28288000', '172.16.0.1']);
    expect(await type(one, 'ping 192.168.2.1 source loopback0')).toContain(ALL);
    await configure(hub, 'interface tunnel0\nno ip next-hop-self eigrp 1');
    expect(await route()).toEqual(['28288000', '172.16.0.12']);
    expect(await type(one, 'ping 192.168.2.1 source loopback0')).toContain(ALL);
    expect(await type(one, 'show ip nhrp')).toContain('172.16.0.12/32 via 10.0.2.1');
  });

  it('a spoke that comes up before its hub registers by itself once the hub answers', async () => {
    const { hub, one } = await dmvpn();
    await configure(hub, 'interface tunnel0\nshutdown');
    await configure(one, 'interface tunnel0\nshutdown\nno shutdown');
    clock.advance(3_000);
    await configure(hub, 'interface tunnel0\nno shutdown');
    clock.advance(70_000);
    expect(one.getNhrpService().listNhsServers('Tunnel0')[0].registered).toBe(true);
    expect(await type(hub, 'show dmvpn')).toContain('172.16.0.11');
  });

  it('split horizon, once restored, hides the spokes from each other again', async () => {
    const { hub, one } = await dmvpn();
    await configure(hub, 'interface tunnel0\nip split-horizon eigrp 1');
    expect(await type(one, 'show ip route eigrp')).not.toContain('192.168.2.0');
  });
});

describe('BGP between loopbacks rides the routing table', () => {
  async function loopbackPeers(remoteAs: number, extra = '') {
    const { left, right, transit } = await ciscoLab();
    await configure(transit, 'ip route 1.1.1.1 255.255.255.255 10.0.12.1\nip route 3.3.3.3 255.255.255.255 10.0.23.3\nip route 192.168.77.0 255.255.255.0 10.0.23.3');
    const side = (own: string, peer: string, gateway: string, asn: number, peerAs: number, network: string) => `
      interface loopback5\nip address ${own} 255.255.255.255\nip route ${peer} 255.255.255.255 ${gateway}
      router bgp ${asn}\nneighbor ${peer} remote-as ${peerAs}\nneighbor ${peer} update-source loopback5
      ${extra.replace(/PEER/g, peer)}\n${network}`;
    await configure(left, side('1.1.1.1', '3.3.3.3', '10.0.12.2', 65000, remoteAs, ''));
    await configure(right, `interface loopback7\nip address 192.168.77.1 255.255.255.0
      ${side('3.3.3.3', '1.1.1.1', '10.0.23.2', remoteAs, 65000, 'network 192.168.77.0')}`);
    clock.advance(1_000);
    return left;
  }

  it('iBGP: the session opens and the learned route forwards through its off-link next hop', async () => {
    const left = await loopbackPeers(65000);
    expect(await type(left, 'show ip route bgp')).toContain('B     192.168.77.0/24 [200/0] via 3.3.3.3');
    expect(await type(left, 'ping 192.168.77.1')).toContain(ALL);
  });

  it('eBGP: an off-link neighbour needs ebgp-multihop', async () => {
    expect(await type(await loopbackPeers(65001), 'show ip route bgp')).not.toContain('192.168.77.0');
    const allowed = await loopbackPeers(65001, 'neighbor PEER ebgp-multihop 2');
    expect(await type(allowed, 'show ip route bgp')).toContain('B     192.168.77.0/24 [20/0] via 3.3.3.3');
  });
});

describe('Huawei: the same tunnel in VRP', () => {
  async function huaweiLab() {
    const [left, transit, right] = ['H1', 'H2', 'H3'].map(name => new HuaweiRouter(name));
    wire(left, 0, transit, 0);
    wire(transit, 1, right, 0);
    await type(transit, `system-view\ninterface g0/0/0\nip address 10.0.12.2 24\nquit
      interface g0/0/1\nip address 10.0.23.2 24\nquit\nquit`);
    const side = (own: string, peer: string, gateway: string, near: number, far: number, lan: number, other: number) => `
      system-view\ninterface g0/0/0\nip address ${own} 24\nquit
      interface loopback0\nip address 192.168.${lan}.1 24\nquit
      ip route-static ${peer.replace(/\d+$/, '0')} 24 ${gateway}
      interface tunnel0/0/1\nip address 172.16.0.${near} 30
      tunnel-protocol gre\nsource ${own}\ndestination ${peer}\nkeepalive period 5 retry-times 2\nquit
      ip route-static 192.168.${other}.0 24 172.16.0.${far}\nquit`;
    await type(left, side('10.0.12.1', '10.0.23.3', '10.0.12.2', 1, 2, 1, 3));
    await type(right, side('10.0.23.3', '10.0.12.1', '10.0.23.2', 2, 1, 3, 1));
    return { left, transit, right, crossed: watch(transit) };
  }

  it('carries the LANs, names itself like the capture, and falls with its peer', async () => {
    const { left, transit, crossed } = await huaweiLab();
    expect(await type(left, 'ping -a 192.168.1.1 192.168.3.1')).toContain('5 packet(s) received');
    expect(crossed.filter(p => p.protocol === 47).length).toBeGreaterThanOrEqual(5);
    const shown = (await type(left, 'display interface tunnel0/0/1')).split('\n');
    expect(shown).toContain('Line protocol current state : UP');
    expect(shown).toContain('Tunnel source 10.0.12.1, destination 10.0.23.3');
    expect(shown).toContain('Tunnel protocol/transport GRE/IP, key disabled');
    await type(transit, 'system-view\ninterface g0/0/1\nshutdown\nreturn');
    clock.advance(20_000);
    expect(await type(left, 'display interface tunnel0/0/1')).toContain('Line protocol current state : DOWN');
  });

  it('a static route relayed by another route names its real output interface', async () => {
    const { left } = await huaweiLab();
    await type(left, 'system-view\nip route-static 192.168.99.0 24 10.0.23.3\nquit');
    expect(await type(left, 'display ip routing-table'))
      .toMatch(/192\.168\.99\.0\/24\s+Static\s+60\s+0\s+RD\s+10\.0\.23\.3\s+GigabitEthernet\n0\/0\/0/);
  });
});
