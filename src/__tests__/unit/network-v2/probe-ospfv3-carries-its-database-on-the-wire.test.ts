/**
 * OSPFv3 (RFC 5340) exchanges its database on the wire, with the engine of OSPFv2.
 *
 * Measured before: only Hellos left the router; adjacency jumped from ExStart to Full, the routes were copied from the
 * neighbours' tables by walking the cables, a tunnel formed nothing, two cabled routers each elected themselves DR, the IPsec
 * key was not compared, and the configuration was not rendered. OSPFv2 shared three gaps: a database of more than 73 LSAs
 * left the adjacency in EXCHANGE for ever, an external route stopped at the area border, and virtual links and stub defaults
 * were fabricated from the peers' objects.
 *
 * Discrimination on 0576fe8af: 27 of the 28 cases fall, four of them (the signatures) because no LSA encoder existed.
 * The one that passes either way is `and the packets follow them, both ways`: non-regression of the data plane.
 *
 * Authorities: RFC 5340 and RFC 2328; the four checksums and lengths, the interface view and the Router and Net columns come
 * from the IOS XE captures of CiscoTestAutomation/genieparser (ShowOspfv3DatabaseExternal, ShowOspfv3Interface,
 * ShowIpv6OspfDatabase).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import type { Router } from '@/network/devices/Router';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { computeOSPFv3LSAChecksum, ospfv3LsaLength, ospfv3PacketBytes } from '@/network/ospf/Ospf3Wire';
import type { OSPFPacket, OSPFv3ExternalLSA } from '@/network/ospf/types';
import { ospf6Text } from '@/network/devices/linux/network/tcpdump/TcpdumpOspf6';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const IP_PROTO_OSPF = 89;
const GI0 = 'GigabitEthernet0/0';
const GI1 = 'GigabitEthernet0/1';

let clock: VirtualTimeScheduler;

beforeEach(() => {
  restoreProductionDefaults();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function type(device: Router, lines: string): Promise<string> {
  let last = '';
  for (const line of lines.split('\n').map((text) => text.trim()).filter(Boolean)) {
    const pending = device.executeCommand(line);
    let settled = false;
    void pending.finally(() => { settled = true; });
    for (let step = 0; step < 60 && !settled; step++) {
      await Promise.resolve();
      if (!settled && /^(ping|traceroute)/.test(line)) clock.advance(500);
    }
    last = await pending;
  }
  return last;
}

function link(a: Router, portA: string, b: Router, portB: string): Cable {
  const cable = new Cable(`${a.getName()}-${b.getName()}`);
  cable.connect(a.getPort(portA)!, b.getPort(portB)!);
  return cable;
}

interface Carried { packet: OSPFPacket; source: string; destination: string; hopLimit: number }

function carriedOn(device: Router, portName: string): Carried[] {
  const seen: Carried[] = [];
  device.getPort(portName)!.attachTap(({ frame }: { frame: { payload: unknown } }) => {
    const ip = frame.payload as {
      type?: string; nextHeader?: number; hopLimit: number; payload: OSPFPacket;
      sourceIP: { toString(): string }; destinationIP: { toString(): string };
    };
    if (ip?.type !== 'ipv6' || ip.nextHeader !== IP_PROTO_OSPF) return;
    seen.push({ packet: ip.payload, source: ip.sourceIP.toString(), destination: ip.destinationIP.toString(), hopLimit: ip.hopLimit });
  });
  return seen;
}

const process = (id: string, extra = '') => `enable\nconfigure terminal\nipv6 unicast-routing\nipv6 router ospf 1\nrouter-id ${id}\n${extra}\nexit\n`;
const attached = (port: string, address: string, area: string | number, extra = '') =>
  `interface ${port}\nipv6 address ${address}\n${/^Loop|^Tun/.test(port) ? '' : 'no shutdown'}\n${extra}\nipv6 ospf 1 area ${area}\nexit\n`;

const engineOf = (router: Router) => router._getOSPFv3EngineInternal()!;
const statesOf = (router: Router) => engineOf(router).getNeighbors().map((n) => `${n.routerId} ${n.state}`).sort();

async function chain(): Promise<{ r1: CiscoRouter; r2: CiscoRouter; r3: CiscoRouter }> {
  const [r1, r2, r3] = ['R1', 'R2', 'R3'].map((name) => new CiscoRouter(name));
  link(r1, GI0, r2, GI0);
  link(r2, GI1, r3, GI0);
  await type(r1, `${process('1.1.1.1')}${attached('Loopback0', '2001:db8:1::1/128', 0)}${attached(GI0, '2001:db8:12::1/64', 0)}end`);
  await type(r2, `${process('2.2.2.2')}${attached(GI0, '2001:db8:12::2/64', 0)}${attached(GI1, '2001:db8:23::2/64', 0)}end`);
  await type(r3, `${process('3.3.3.3')}${attached('Loopback0', '2001:db8:3::3/128', 0)}${attached(GI0, '2001:db8:23::3/64', 0)}end`);
  return { r1, r2, r3 };
}

async function borderLab(r2Process = '', r3Process = '', r3Area = 1): Promise<{ r1: CiscoRouter; r2: CiscoRouter; r3: CiscoRouter }> {
  const [r1, r2, r3] = ['R1', 'R2', 'R3'].map((name) => new CiscoRouter(name));
  link(r1, GI0, r2, GI0);
  link(r2, GI1, r3, GI0);
  await type(r1, `${process('1.1.1.1', 'redistribute static metric 50 metric-type 1')}ipv6 route 2001:db8:99::/48 2001:db8:12::9\n`
    + `${attached('Loopback0', '2001:db8:1::1/128', 0)}${attached(GI0, '2001:db8:12::1/64', 0)}end`);
  await type(r2, `${process('2.2.2.2', r2Process)}${attached(GI0, '2001:db8:12::2/64', 0)}${attached(GI1, '2001:db8:23::2/64', r3Area)}end`);
  await type(r3, `${process('3.3.3.3', r3Process)}${attached('Loopback0', '2001:db8:3::3/128', r3Area)}`
    + `${attached(GI0, '2001:db8:23::3/64', r3Area)}end`);
  return { r1, r2, r3 };
}

const captured = (prefix: string, prefixLen: number, linkStateId: string, metric: number, metricType: 1 | 2, tag = 0, prefixOptions = 0): OSPFv3ExternalLSA => ({
  lsAge: 62, options: 0, lsType: 0x4005, linkStateId, advertisingRouter: '2.2.2.2', lsSequenceNumber: 0x80000001, checksum: 0, length: 0,
  metricType, metric, prefix, prefixLen, prefixOptions, forwardingAddress: '::', externalRouteTag: tag,
});

describe('the LSA bytes are the ones a real router signs', () => {
  const REAL: ReadonlyArray<readonly [OSPFv3ExternalLSA, number, number]> = [
    [captured('2001:db8:1200::1', 128, '0', 20, 2), 0xef82, 44],
    [captured('2001:db8:400::1', 128, '1', 20, 2, 3300), 0x4e3b, 48],
    [captured('2001:db8:600::', 64, '2', 33, 1), 0x7d3f, 36],
    [captured('2001:db8:1100::1', 128, '3', 1, 2, 65001, 0x10), 0x0b7b, 48],
  ];

  it.each(REAL)('IOS XE capture: %o', (lsa, checksum, length) => {
    expect(computeOSPFv3LSAChecksum(lsa).toString(16)).toBe(checksum.toString(16));
    expect(ospfv3LsaLength(lsa)).toBe(length);
  });
});

describe('the database crosses the link', () => {
  it('Hello, DD, LS Request, LS Update and LS Ack are all sent, and tcpdump reads their bytes', async () => {
    const r1 = new CiscoRouter('R1');
    const r2 = new CiscoRouter('R2');
    const seen = carriedOn(r1, GI0);
    link(r1, GI0, r2, GI0);
    await type(r1, `${process('1.1.1.1')}${attached(GI0, '2001:db8:12::1/64', 0)}end`);
    await type(r2, `${process('2.2.2.2')}${attached(GI0, '2001:db8:12::2/64', 0)}end`);
    expect([...new Set(seen.map(({ packet }) => packet.packetType))].sort()).toEqual([1, 2, 3, 4, 5]);
    expect(seen.every(({ hopLimit, source }) => hopLimit === 1 && source.startsWith('fe80'))).toBe(true);
    const texts = seen.map(({ packet, source, destination }) => {
      const bytes = ospfv3PacketBytes(packet, source, destination);
      return ospf6Text(bytes, bytes.length, 0, String);
    });
    for (const name of ['Hello', 'Database Description', 'LS-Request', 'LS-Update', 'LS-Ack']) {
      expect(texts.some((text) => text.startsWith(`OSPFv3, ${name}`)), name).toBe(true);
    }
  });

  it('every router holds the same area database, signed instance by instance', async () => {
    const { r1, r2, r3 } = await chain();
    const databaseOf = (router: Router) => [...engineOf(router).getLSDB().areas.get('0')!.values()]
      .map((lsa) => `${lsa.lsType}/${lsa.linkStateId}/${lsa.advertisingRouter}/${lsa.lsSequenceNumber}/${lsa.checksum}`).sort();
    expect(databaseOf(r1).length).toBeGreaterThanOrEqual(9);
    expect(databaseOf(r2)).toEqual(databaseOf(r1));
    expect(databaseOf(r3)).toEqual(databaseOf(r1));
    const held = [...engineOf(r3).getLSDB().areas.get('0')!.values()].filter((lsa) => lsa.advertisingRouter === '1.1.1.1');
    const origin = [...engineOf(r1).getLSDB().areas.get('0')!.values()];
    expect(held.some((lsa) => origin.includes(lsa))).toBe(false);
  });

  it('a Link-LSA stays on its link', async () => {
    const { r1, r3 } = await chain();
    const links = (router: Router) => [...engineOf(router).getLSDB().links!.values()].map((lsa) => lsa.advertisingRouter).sort();
    expect(links(r1)).toEqual(['1.1.1.1', '2.2.2.2']);
    expect(links(r3)).toEqual(['2.2.2.2', '3.3.3.3']);
  });

  it('the route costs are summed from the advertised metrics', async () => {
    const { r1, r2 } = await chain();
    const metricOf = () => r1.getIPv6RoutingTable().find((route) => `${route.prefix}` === '2001:db8:3::3')?.metric;
    expect(metricOf()).toBe(2);
    await type(r2, `configure terminal\ninterface ${GI1}\nipv6 ospf cost 40\nend`);
    clock.advance(20_000);
    expect(metricOf()).toBe(41);
  });

  it('and the packets follow them, both ways', async () => {
    const { r1 } = await chain();
    expect(await type(r1, 'ping ipv6 2001:db8:3::3')).toContain('Success rate is 100 percent');
  });
});

describe('the segment elects one pair', () => {
  it('three routers behind a switch agree on DR and BDR, by priority then Router ID', async () => {
    const routers = ['1.1.1.1', '2.2.2.2', '3.3.3.3'].map((id) => ({ id, router: new CiscoRouter(`R${id[0]}`) }));
    const sw = new GenericSwitch('switch-generic', 'SW');
    for (const [index, { id, router }] of routers.entries()) {
      await type(router, `${process(id)}${attached(GI0, `2001:db8:9::${index + 1}/64`, 0, index === 0 ? 'ipv6 ospf priority 50' : '')}end`);
      new Cable(`c${index}`).connect(router.getPort(GI0)!, sw.getPorts()[index]);
    }
    clock.advance(200_000);
    const pairs = routers.map(({ router }) => { const { dr, bdr } = engineOf(router).getInterface(GI0)!; return `${dr} ${bdr}`; });
    expect(new Set(pairs).size).toBe(1);
    expect(routers.map(({ router }) => engineOf(router).getInterface(GI0)!.state).sort()).toEqual(['Backup', 'DR', 'DROther']);
    const network = [...engineOf(routers[2].router).getLSDB().areas.get('0')!.values()].filter((lsa) => lsa.lsType === 0x2002);
    expect(network).toHaveLength(1);
    expect([...(network[0] as unknown as { attachedRouters: string[] }).attachedRouters].sort()).toEqual(['1.1.1.1', '2.2.2.2', '3.3.3.3']);
  });

  it('two routers on one cable do not both call themselves DR', async () => {
    const { r1, r2 } = await chain();
    expect(engineOf(r1).getInterface(GI0)!.dr).toBe(engineOf(r2).getInterface(GI0)!.dr);
  });
});

describe('areas', () => {
  it('a border router turns prefixes into Inter-Area-Prefix-LSAs and names the ASBR', async () => {
    const { r3 } = await borderLab();
    const table = await type(r3, 'show ipv6 route');
    expect(table).toContain('OI  2001:DB8:1::1/128 [110/2]');
    expect(table).toContain('OE1 2001:DB8:99::/48 [110/52]');
    const types = [...engineOf(r3).getLSDB().areas.get('1')!.values()].map((lsa) => lsa.lsType);
    expect(types).toContain(0x2003);
    expect(types).toContain(0x2004);
    expect(await type(r3, 'ping ipv6 2001:db8:1::1')).toContain('Success rate is 100 percent');
  });

  it('a stub area receives a default route and no external LSA', async () => {
    const { r3 } = await borderLab('area 1 stub', 'area 1 stub');
    const table = await type(r3, 'show ipv6 route');
    expect(table).toContain('OI  ::/0 [110/2]');
    expect(table).toContain('OI  2001:DB8:1::1/128');
    expect(table).not.toContain('2001:DB8:99::');
    expect(engineOf(r3).getLSDB().external.size).toBe(0);
  });

  it('`stub no-summary` leaves only the default', async () => {
    const { r3 } = await borderLab('area 1 stub no-summary\narea 1 default-cost 7', 'area 1 stub');
    const table = await type(r3, 'show ipv6 route');
    expect(table).toContain('OI  ::/0 [110/8]');
    expect(table).not.toContain('2001:DB8:1::1');
  });

  it('two routers that disagree on the stub flag do not become neighbours', async () => {
    const { r2, r3 } = await borderLab('area 1 stub', '');
    expect(statesOf(r2)).toEqual(['1.1.1.1 Full']);
    expect(statesOf(r3)).toEqual([]);
  });

  it('`area range` replaces the components, and withdrawing it brings them back', async () => {
    const { r1, r2 } = await borderLab('area 1 range 2001:db8:3::/48');
    const table = () => type(r1, 'show ipv6 route');
    expect(await table()).toContain('OI  2001:DB8:3::/48');
    expect(await table()).not.toContain('2001:DB8:3::3/128');
    await type(r2, 'configure terminal\nipv6 router ospf 1\nno area 1 range 2001:db8:3::/48\nend');
    clock.advance(20_000);
    expect(await table()).toContain('OI  2001:DB8:3::3/128');
    expect(await table()).not.toContain('2001:DB8:3::/48');
  });

  it('a virtual link carries unicast packets across the transit area', async () => {
    const [r1, r2, r3, r4] = ['R1', 'R2', 'R3', 'R4'].map((name) => new CiscoRouter(name));
    link(r1, GI0, r2, GI0);
    link(r2, GI1, r3, GI0);
    link(r3, GI1, r4, GI0);
    const seen = carriedOn(r3, GI0);
    await type(r1, `${process('1.1.1.1')}${attached(GI0, '2001:db8:12::1/64', 0)}end`);
    await type(r2, `${process('2.2.2.2', 'area 1 virtual-link 4.4.4.4')}${attached(GI0, '2001:db8:12::2/64', 0)}${attached(GI1, '2001:db8:23::2/64', 1)}end`);
    await type(r3, `${process('3.3.3.3')}${attached(GI0, '2001:db8:23::3/64', 1)}${attached(GI1, '2001:db8:34::3/64', 1)}end`);
    await type(r4, `${process('4.4.4.4', 'area 1 virtual-link 2.2.2.2')}${attached(GI0, '2001:db8:34::4/64', 1)}${attached('Loopback0', '2001:db8:4::4/128', 0)}end`);
    clock.advance(60_000);
    const virtual = seen.filter(({ destination }) => destination === '2001:db8:34::4' || destination === '2001:db8:23::2');
    expect(virtual.length).toBeGreaterThan(0);
    expect(virtual.every(({ hopLimit, packet }) => hopLimit > 1 && /^0(\.0\.0\.0)?$/.test(packet.areaId))).toBe(true);
    expect(await type(r1, 'show ipv6 route')).toContain('O   2001:DB8:4::4/128 [110/3]');
    expect(await type(r1, 'ping ipv6 2001:db8:4::4')).toContain('Success rate is 100 percent');
  });
});

describe('what happens to the link happens to the routes', () => {
  it('a dead cable withdraws the prefixes, a new one brings them back', async () => {
    const [r1, r2] = ['R1', 'R2'].map((name) => new CiscoRouter(name));
    const cable = link(r1, GI0, r2, GI0);
    await type(r1, `${process('1.1.1.1')}${attached(GI0, '2001:db8:12::1/64', 0)}end`);
    await type(r2, `${process('2.2.2.2')}${attached('Loopback0', '2001:db8:2::2/128', 0)}${attached(GI0, '2001:db8:12::2/64', 0)}end`);
    expect(await type(r1, 'show ipv6 route')).toContain('2001:DB8:2::2/128');
    cable.disconnect();
    clock.advance(20_000);
    expect(statesOf(r1)).toEqual([]);
    expect(await type(r1, 'show ipv6 route')).not.toContain('2001:DB8:2::2/128');
    link(r1, GI0, r2, GI0);
    clock.advance(20_000);
    expect(await type(r1, 'show ipv6 route')).toContain('2001:DB8:2::2/128');
  });

  it('two keys that differ keep the neighbours apart, the same key brings them together', async () => {
    const [r1, r2] = ['R1', 'R2'].map((name) => new CiscoRouter(name));
    link(r1, GI0, r2, GI0);
    const secured = (key: string) => `ipv6 ospf authentication ipsec spi 500 md5 ${key}`;
    await type(r1, `${process('1.1.1.1')}${attached(GI0, '2001:db8:12::1/64', 0, secured('a'.repeat(32)))}end`);
    await type(r2, `${process('2.2.2.2')}${attached(GI0, '2001:db8:12::2/64', 0, secured('b'.repeat(32)))}end`);
    clock.advance(60_000);
    expect(statesOf(r1)).toEqual([]);
    await type(r2, `configure terminal\ninterface ${GI0}\n${secured('a'.repeat(32))}\nend`);
    clock.advance(60_000);
    expect(statesOf(r1)).toEqual(['2.2.2.2 Full']);
  });
});

describe('the two versions share one engine, so what was missing in both is closed in both', () => {
  const STATICS = Array.from({ length: 100 }, (_, index) => index);

  it('a database larger than one DD packet is described to the end', async () => {
    const [r1, r2] = ['R1', 'R2'].map((name) => new CiscoRouter(name));
    const both = (id: string, host: number, extra4 = '', extra6 = '') => `enable\nconfigure terminal\nipv6 unicast-routing
      interface ${GI0}\nip address 10.0.0.${host} 255.255.255.0\nipv6 address 2001:db8::${host}/64\nno shutdown\nexit
      router ospf 1\nrouter-id ${id}\n${extra4}\nnetwork 10.0.0.0 0.0.0.255 area 0
      ipv6 router ospf 1\nrouter-id ${id}\n${extra6}\ninterface ${GI0}\nipv6 ospf 1 area 0\nexit\n`;
    await type(r1, `${both('1.1.1.1', 1, 'redistribute static subnets', 'redistribute static')}${STATICS.map((n) =>
      `ip route 172.16.${n}.0 255.255.255.0 10.0.0.9\nipv6 route 2001:db8:${n + 100}::/48 2001:db8::9`).join('\n')}\nend`);
    await type(r2, `${both('2.2.2.2', 2)}end`);
    link(r1, GI0, r2, GI0);
    clock.advance(60_000);
    expect(r2._getOSPFEngineInternal()!.getNeighbors().map((n) => n.state)).toEqual(['Full']);
    expect(statesOf(r2)).toEqual(['1.1.1.1 Full']);
    expect(r2.getRoutingTable().filter((route) => route.type === 'ospf')).toHaveLength(STATICS.length);
    expect(r2.getIPv6RoutingTable().filter((route) => route.type === 'ospf')).toHaveLength(STATICS.length);
  });

  it('OSPFv2: an AS-external route crosses an area border, and a stub area gets its default from the border router', async () => {
    const [r1, r2, r3] = ['R1', 'R2', 'R3'].map((name) => new CiscoRouter(name));
    link(r1, GI0, r2, GI0);
    link(r2, GI1, r3, GI0);
    const ipv4 = (port: string, address: string) => `interface ${port}\nip address ${address} 255.255.255.0\nno shutdown\nexit\n`;
    await type(r1, `enable\nconfigure terminal\n${ipv4(GI0, '10.0.12.1')}ip route 172.16.0.0 255.255.0.0 10.0.12.9
      router ospf 1\nrouter-id 1.1.1.1\nredistribute static subnets\nnetwork 10.0.12.0 0.0.0.255 area 0\nend`);
    await type(r2, `enable\nconfigure terminal\n${ipv4(GI0, '10.0.12.2')}${ipv4(GI1, '10.0.23.2')}
      router ospf 1\nrouter-id 2.2.2.2\nnetwork 10.0.12.0 0.0.0.255 area 0\nnetwork 10.0.23.0 0.0.0.255 area 1\nend`);
    await type(r3, `enable\nconfigure terminal\n${ipv4(GI0, '10.0.23.3')}
      router ospf 1\nrouter-id 3.3.3.3\nnetwork 10.0.23.0 0.0.0.255 area 1\nend`);
    expect(await type(r3, 'show ip route')).toMatch(/O E2 +172\.16\.0\.0/);
    for (const router of [r2, r3]) await type(router, 'configure terminal\nrouter ospf 1\narea 1 stub\nend');
    clock.advance(60_000);
    const engine = r3._getOSPFEngineInternal()!;
    const summaries = [...engine.getAreaLSDB('1')!.values()].filter((lsa) => lsa.lsType === 3 && lsa.linkStateId === '0.0.0.0');
    expect(summaries.map((lsa) => lsa.advertisingRouter)).toEqual(['2.2.2.2']);
    expect(await type(r3, 'show ip route')).toMatch(/O\*IA +0\.0\.0\.0\/0 \[110\/2\] via 10\.0\.23\.2/);
    expect(await type(r3, 'show ip route')).not.toContain('172.16.0.0');
  });

  it('OSPFv2: a virtual link is a unicast adjacency, one hop or several', async () => {
    const routers = ['R1', 'R2', 'R3', 'R4'].map((name) => new CiscoRouter(name));
    const [r1, r2, r3, r4] = routers;
    link(r1, GI0, r2, GI0);
    link(r2, GI1, r3, GI0);
    link(r3, GI1, r4, GI0);
    const ipv4 = (port: string, address: string) => `interface ${port}\nip address ${address} 255.255.255.0\n${/^Loop/.test(port) ? '' : 'no shutdown'}\nexit\n`;
    const ospf = (id: string, ...lines: string[]) => `router ospf 1\nrouter-id ${id}\n${lines.join('\n')}\nend`;
    const zero = (network: string) => `network ${network} 0.0.0.255 area 0`;
    const one = (network: string) => `network ${network} 0.0.0.255 area 1`;
    await type(r1, `enable\nconfigure terminal\n${ipv4(GI0, '10.0.12.1')}${ospf('1.1.1.1', zero('10.0.12.0'))}`);
    await type(r2, `enable\nconfigure terminal\n${ipv4(GI0, '10.0.12.2')}${ipv4(GI1, '10.0.23.2')}`
      + ospf('2.2.2.2', zero('10.0.12.0'), one('10.0.23.0'), 'area 1 virtual-link 4.4.4.4'));
    await type(r3, `enable\nconfigure terminal\n${ipv4(GI0, '10.0.23.3')}${ipv4(GI1, '10.0.34.3')}${ospf('3.3.3.3', one('10.0.23.0'), one('10.0.34.0'))}`);
    await type(r4, `enable\nconfigure terminal\n${ipv4(GI0, '10.0.34.4')}${ipv4('Loopback0', '10.9.4.1')}`
      + ospf('4.4.4.4', one('10.0.34.0'), zero('10.9.4.0'), 'area 1 virtual-link 2.2.2.2'));
    clock.advance(60_000);
    const adjacency = r2._getOSPFEngineInternal()!.getVirtualLinks().get('4.4.4.4')!.iface.neighbors.get('4.4.4.4');
    expect(adjacency?.state).toBe('Full');
    expect(await type(r1, 'show ip route')).toMatch(/O +10\.9\.4\.1\/32 \[110\/\d+\] via 10\.0\.12\.2/);
    expect(await type(r1, 'ping 10.9.4.1')).toMatch(/Success rate is (80|100) percent/);
  });

  it('the age of an LSA advances, and its owner refreshes it at LSRefreshTime', async () => {
    const { r1, r3 } = await chain();
    const held = () => [...engineOf(r3).getLSDB().areas.get('0')!.values()]
      .find((lsa) => lsa.lsType === 0x2001 && lsa.advertisingRouter === '1.1.1.1')!;
    const { lsAge, lsSequenceNumber } = held();
    clock.advance(600_000);
    expect(held().lsAge).toBeGreaterThanOrEqual(lsAge + 600);
    clock.advance(1_300_000);
    expect(held().lsSequenceNumber).toBe(lsSequenceNumber + 1);
    expect(statesOf(r1)).toEqual(['2.2.2.2 Full']);
  });
});

describe('over a tunnel', () => {
  it('OSPFv3 forms its adjacency through Tunnel0 and routes across it', async () => {
    const [r1, isp, r2] = ['R1', 'ISP', 'R2'].map((name) => new CiscoRouter(name));
    link(r1, GI0, isp, GI0);
    link(isp, GI1, r2, GI0);
    const ipv4 = (port: string, address: string) => `interface ${port}\nip address ${address} 255.255.255.0\nno shutdown\nexit\n`;
    await type(isp, `enable\nconfigure terminal\n${ipv4(GI0, '203.0.113.1')}${ipv4(GI1, '198.51.100.1')}end`);
    const spoke = async (router: CiscoRouter, id: string, own: string, gateway: string, far: string) => type(router,
      `${process(id)}${ipv4(GI0, own)}ip route 0.0.0.0 0.0.0.0 ${gateway}\n`
      + attached('Tunnel0', `2001:db8:12::${id[0]}/64`, 0, `tunnel source ${own}\ntunnel destination ${far}`)
      + `${attached('Loopback0', `2001:db8:${id[0]}::1/128`, 0)}end`);
    const underlay = carriedOn(isp, GI0);
    await spoke(r1, '1.1.1.1', '203.0.113.2', '203.0.113.1', '198.51.100.2');
    await spoke(r2, '2.2.2.2', '198.51.100.2', '198.51.100.1', '203.0.113.2');
    clock.advance(60_000);
    expect(statesOf(r1)).toEqual(['2.2.2.2 Full']);
    expect(engineOf(r1).getInterface('Tunnel0')!.state).toBe('PointToPoint');
    expect(underlay).toEqual([]);
    expect(await type(r1, 'show ipv6 route')).toMatch(/O {3}2001:DB8:2::1\/128 \[110\/1000\]\n {5}via FE80::\S+, Tunnel0/);
    expect(await type(r1, 'ping ipv6 2001:db8:2::1')).toContain('Success rate is 100 percent');
  });
});

describe('Cisco and Huawei speak the same protocol', () => {
  it('the two platforms become adjacent and exchange their prefixes', async () => {
    const cisco = new CiscoRouter('C1');
    const huawei = new HuaweiRouter('H1');
    const port = huawei.getPorts()[0].getName();
    link(cisco, GI0, huawei, port);
    await type(cisco, `${process('1.1.1.1')}${attached('Loopback0', '2001:db8:1::1/128', 0)}${attached(GI0, '2001:db8:12::1/64', 0)}end`);
    await type(huawei, `system-view\nipv6\nospfv3 1\nrouter-id 2.2.2.2\nquit\ninterface ${port}\nipv6 enable\nipv6 address 2001:db8:12::2/64\nundo shutdown\n`
      + 'ospfv3 1 area 0\nospfv3 cost 5\nquit\ninterface LoopBack0\nipv6 enable\nipv6 address 2001:db8:2::2/128\nospfv3 1 area 0\nquit');
    expect(statesOf(cisco)).toEqual(['2.2.2.2 Full']);
    expect(await type(cisco, 'show ipv6 route')).toContain('O   2001:DB8:2::2/128 [110/1]');
    expect(await type(huawei, 'display ospfv3 routing-table')).toMatch(/2001:db8:1::1\/128 {2}intra-area {2}cost 5/);
    const configuration = await type(huawei, 'display current-configuration');
    expect(configuration).toMatch(/\nospfv3 1\n router-id 2\.2\.2\.2\n/);
    expect(configuration).toContain('\n ospfv3 cost 5\n');
  });
});

describe('the views and the configuration read the engine', () => {
  it('`show ipv6 ospf database` lists what was received, column for column', async () => {
    const { r1 } = await chain();
    const database = await type(r1, 'show ipv6 ospf database');
    expect(database).toContain('ADV Router       Age         Seq#        Fragment ID  Link count  Bits');
    expect(database).toMatch(/ 2\.2\.2\.2 +0 +0x8000000\d {2}0 +2 +None/);
    expect(database).toMatch(/ADV Router {7}Age {9}Seq# {8}Link ID {4}Rtr count/);
    expect(database).toMatch(/ 3\.3\.3\.3 +0 +0x8000000\d {2}0 +0x2001/);
  });

  it('`show ipv6 ospf interface` names the pair with their link-local addresses', async () => {
    const { r1 } = await chain();
    const view = await type(r1, `show ipv6 ospf interface ${GI0}`);
    expect(view).toMatch(/Link Local Address FE80::\S+, Interface ID \d+ \(snmp-if-index\)/);
    expect(view).toContain('  Area 0, Process ID 1, Instance ID 0, Router ID 1.1.1.1');
    expect(view).toMatch(/Designated Router \(ID\) \d\.\d\.\d\.\d, local address FE80::/);
    expect(view).toMatch(/Adjacent with neighbor 2\.2\.2\.2 {2}\((Backup )?Designated Router\)/);
  });

  it('the running configuration replayed on a blank router rebuilds the same process', async () => {
    const { r2, r3 } = await borderLab('area 1 range 2001:db8:3::/48\npassive-interface GigabitEthernet0/2');
    const lines = (await type(r2, 'show running-config')).split('\n');
    expect(lines).toContain('ipv6 router ospf 1');
    expect(lines).toContain(' area 1 range 2001:db8:3::/48');
    expect(lines).toContain(' ipv6 ospf 1 area 1');
    const twin = new CiscoRouter('R2');
    await type(twin, `enable\nconfigure terminal\n${lines.slice(lines.findIndex((line) => line.startsWith('hostname'))).join('\n')}\nconfigure terminal\ninterface ${GI1}\nno shutdown\nend`);
    r2.getPort(GI1)!.getCable()!.disconnect();
    link(twin, GI1, r3, GI0);
    clock.advance(60_000);
    expect(statesOf(r3)).toEqual(['2.2.2.2 Full']);
  });
});
