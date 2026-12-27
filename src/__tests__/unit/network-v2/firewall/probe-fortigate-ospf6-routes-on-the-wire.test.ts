/**
 * `config router ospf6` runs an OSPFv3 process: the engine of the Cisco and Huawei routers, over the FortiGate's IPv6 plane.
 *
 * Measured before: the whole branch was accepted and rendered, and nothing left the box; `get router info6 ospf …` was empty.
 *
 * Authorities: FortiOS 7.4.12 CLI reference (`config router ospf6`); captures of docs.fortinet.com (7.2.6 "Basic OSPFv3
 * example", 7.2.0 "OSPFv3 graceful restart for OSPF6") and of the Fortinet technical note 193812 for every view; log 20303
 * (FortiOS log message reference); RFC 5340, RFC 2328 §10.6 (MTU), RFC 4552 (AH and ESP), RFC 4303 (ESP layout).
 *
 * Discrimination on 0fcd12e8d (with Ospf3Reader.ts added, the probe imports it): the 28 cases fall. The witness is inside the
 * Cisco MTU case: its first assertion, two routers of equal MTU reaching FULL, holds on both trees and proves the lab.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { Cable } from '@/network/hardware/Cable';
import type { Port } from '@/network/hardware/Port';
import type { IPv6Packet } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { ospfv3PacketBytes } from '@/network/ospf/Ospf3Wire';
import { ospfv3PacketOf } from '@/network/ospf/Ospf3Reader';
import type { OSPFPacket } from '@/network/ospf/types';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

interface Typed { executeCommand(line: string): Promise<string>; getPort(name: string): Port | undefined; getName(): string }

const GI0 = 'GigabitEthernet0/0';
const NH_OSPF = 89;
const NH_ESP = 50;
const HEX_MD5 = '0123456789abcdef0123456789abcdef';

let clock: VirtualTimeScheduler;

beforeEach(() => {
  restoreProductionDefaults();
  setHintsEnabled(false);
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function type(device: Typed, script: string): Promise<string> {
  let last = '';
  for (const line of script.split('\n').map((text) => text.trim()).filter(Boolean)) last = await device.executeCommand(line);
  return last;
}

function link(a: Typed, portA: string, b: Typed, portB: string): Cable {
  const cable = new Cable(`${a.getName()}-${b.getName()}`);
  cable.connect(a.getPort(portA)!, b.getPort(portB)!);
  return cable;
}

const wait = async (seconds: number): Promise<void> => {
  for (let elapsed = 0; elapsed < seconds; elapsed++) {
    clock.advance(1000);
    await Promise.resolve();
  }
};

const fortigate = (name: string): FortiGate => new FortiGate('firewall-fortinet', name, 0, 0);

const addressed = (port: string, address: string): string =>
  `config system interface\nedit ${port}\nset mode static\nconfig ipv6\nset ip6-address ${address}\nset ip6-allowaccess ping\nend\nnext\nend\n`;

interface Speaker { port: string; area?: string; extra?: string }

const ospf6 = (id: string, speakers: readonly Speaker[], process = '', areas: Record<string, string> = {}): string => {
  const ids = new Set([...speakers.map((entry) => entry.area ?? '0.0.0.0'), ...Object.keys(areas)]);
  return `config router ospf6\nset router-id ${id}\n${process}\nconfig area\n`
    + [...ids].map((area) => `edit ${area}\n${areas[area] ?? ''}\nnext\n`).join('')
    + 'end\nconfig ospf6-interface\n'
    + speakers.map(({ port, area = '0.0.0.0', extra = '' }) =>
      `edit ${port}\nset interface ${port}\nset area-id ${area}\n${extra}\nnext\n`).join('')
    + 'end\nend\n';
};

const cisco = (id: string, address: string, area = '0', process = '', iface = ''): string =>
  `enable\nconfigure terminal\nipv6 unicast-routing\nipv6 router ospf 1\nrouter-id ${id}\n${process}\nexit\n`
  + `interface Loopback0\nipv6 address 2001:db8:3::3/128\nipv6 ospf 1 area ${area}\nexit\n`
  + `interface ${GI0}\nipv6 address ${address}\n${iface}\nno shutdown\nipv6 ospf 1 area ${area}\nend\n`;

const view = (device: Typed, words: string): Promise<string> => device.executeCommand(`get router info6 ${words}`);
const lines = (text: string): string[] => text.split('\n').map((line) => line.trimEnd()).filter((line) => line !== '');
const routes = async (device: Typed): Promise<string[]> => lines(await view(device, 'routing-table ospf'))
  .slice(1).map((line) => line.replace(/ via .*/, (via) => (via.startsWith(' via ::,') ? ' attached' : '')));

function carriedOn(device: Typed, port: string): IPv6Packet[] {
  const seen: IPv6Packet[] = [];
  device.getPort(port)!.attachTap(({ frame }: { frame: { payload: unknown } }) => {
    const packet = frame.payload as IPv6Packet;
    if (packet?.type === 'ipv6' && [NH_OSPF, NH_ESP].includes(packet.nextHeader)) seen.push(packet);
  });
  return seen;
}

async function pair(options: { a?: string; b?: string; processA?: string; processB?: string; areasA?: Record<string, string>; areasB?: Record<string, string> } = {}) {
  const [a, b] = [fortigate('FGA'), fortigate('FGB')];
  const cable = link(a, 'port1', b, 'port1');
  link(b, 'port2', fortigate('FGX'), 'port1');
  await type(a, addressed('port1', '2001:db8:12::1/64'));
  await type(b, addressed('port1', '2001:db8:12::2/64') + addressed('port2', '2001:db8:23::2/64'));
  const wire = carriedOn(a, 'port1');
  await type(a, ospf6('1.1.1.1', [{ port: 'port1', extra: options.a }], options.processA, options.areasA));
  await type(b, ospf6('2.2.2.2', [{ port: 'port1', extra: options.b }, { port: 'port2' }], options.processB, options.areasB));
  await wait(70);
  return { a, b, cable, wire };
}

async function border(options: { areaB?: string; processB?: string; processC?: string; areaType?: string } = {}) {
  const [a, b] = [fortigate('FGA'), fortigate('FGB')];
  const r = new CiscoRouter('R3');
  const cable = link(a, 'port1', b, 'port1');
  link(b, 'port2', r, GI0);
  await type(a, addressed('port1', '2001:db8:12::1/64'));
  await type(b, addressed('port1', '2001:db8:12::2/64') + addressed('port2', '2001:db8:23::2/64'));
  await type(a, ospf6('1.1.1.1', [{ port: 'port1' }]));
  await type(b, ospf6('2.2.2.2', [{ port: 'port1' }, { port: 'port2', area: '0.0.0.1' }], options.processB, { '0.0.0.1': options.areaB ?? '' }));
  await type(r, cisco('3.3.3.3', '2001:db8:23::3/64', '1', `${options.areaType ?? ''}\n${options.processC ?? ''}`));
  await wait(120);
  return { a, b, r, cable };
}

describe('the adjacency', () => {
  it('forms between two FortiGates and elects one designated router, seen by both', async () => {
    const { a, b } = await pair();
    expect(lines(await view(a, 'ospf neighbor')).slice(0, 2)).toEqual([
      'OSPFv3 Process (root)',
      'Neighbor ID     Pri   State           Dead Time   Interface  Instance ID',
    ]);
    const [mine, theirs] = [lines(await view(a, 'ospf neighbor'))[2], lines(await view(b, 'ospf neighbor'))[2]];
    expect(mine).toMatch(/^2\.2\.2\.2 {11}1 {3}Full\/(DR|Backup) +00:00:\d\d {4}port1 {6}0$/);
    expect([mine, theirs].filter((line) => line.includes('Full/DR'))).toHaveLength(1);
    expect([mine, theirs].filter((line) => line.includes('Full/Backup'))).toHaveLength(1);
  });

  it('forms with a Cisco router and with a Huawei router', async () => {
    const { b, r } = await border();
    expect(await view(b, 'ospf neighbor')).toMatch(/3\.3\.3\.3 +1 +Full/);
    expect(await r.executeCommand('show ipv6 ospf neighbor')).toMatch(/2\.2\.2\.2 +1 +FULL/);

    const [fg, huawei] = [fortigate('FGH'), new HuaweiRouter('H1')];
    link(fg, 'port1', huawei, 'GE0/0/0');
    await type(fg, addressed('port1', '2001:db8:44::1/64') + ospf6('4.4.4.4', [{ port: 'port1' }]));
    await type(huawei, 'system-view\nipv6\nospfv3 1\nrouter-id 5.5.5.5\nquit\ninterface GE0/0/0\nipv6 enable\nipv6 address 2001:db8:44::2 64\nundo shutdown\nospfv3 1 area 0\nquit');
    await wait(70);
    expect(await view(fg, 'ospf neighbor')).toMatch(/5\.5\.5\.5 +1 +Full/);
  });

  it('sends link-local packets of hop limit 1 that another OSPFv3 reader decodes byte for byte', async () => {
    const { wire } = await pair();
    const kinds = new Set(wire.map((packet) => (packet.payload as OSPFPacket).packetType));
    expect([...kinds].sort()).toEqual([1, 2, 3, 4, 5]);
    expect(wire.every((packet) => packet.hopLimit === 1 && packet.sourceIP.isLinkLocal())).toBe(true);
    for (const packet of wire) {
      const [source, destination] = [packet.sourceIP.toString(), packet.destinationIP.toString()];
      const bytes = ospfv3PacketBytes(packet.payload as OSPFPacket, source, destination);
      expect(ospfv3PacketBytes(ospfv3PacketOf(Uint8Array.from(bytes))!, source, destination)).toEqual(bytes);
    }
  });

  it('is silent on a passive interface, and `status disable` leaves the interface out', async () => {
    const passive = await pair({ processA: 'set passive-interface port1' });
    expect(lines(await view(passive.b, 'ospf neighbor'))).toHaveLength(2);
    expect(await view(passive.a, 'ospf interface')).toContain('      No Hellos (Passive interface)');
    const disabled = await pair({ a: 'set status disable' });
    expect(await view(disabled.a, 'ospf interface port1')).toBe('');
  });

  it('talks unicast to the declared neighbours of a non-broadcast network', async () => {
    const [a, b] = [fortigate('FGA'), fortigate('FGB')];
    link(a, 'port1', b, 'port1');
    await type(a, addressed('port1', '2001:db8:12::1/64'));
    await type(b, addressed('port1', '2001:db8:12::2/64'));
    const wire = carriedOn(a, 'port1');
    const far = b.getPort('port1')!.getLinkLocalIPv6()!.withScopeId(null).toString();
    await type(b, ospf6('2.2.2.2', [{ port: 'port1', extra: 'set network-type non-broadcast' }]));
    await type(a, ospf6('1.1.1.1', [{ port: 'port1', extra: `set network-type non-broadcast\nconfig neighbor\nedit ${far}\nnext\nend` }]));
    await wait(120);
    expect(await view(a, 'ospf neighbor')).toMatch(/2\.2\.2\.2 +1 +Full/);
    expect(wire.length).toBeGreaterThan(0);
    expect(wire.some((packet) => packet.destinationIP.isMulticast())).toBe(false);
  });

  it('stops at a smaller MTU, unless mtu-ignore says otherwise', async () => {
    const refused = await pair({ b: 'set mtu 1400' });
    expect(await view(refused.b, 'ospf neighbor')).toMatch(/1\.1\.1\.1 +1 +ExStart/);
    const ignored = await pair({ b: 'set mtu 1400\nset mtu-ignore enable' });
    expect(await view(ignored.b, 'ospf neighbor')).toMatch(/1\.1\.1\.1 +1 +Full/);
  });

  it('WITNESS and the same rule on two Cisco routers: `mtu` alone blocks, `ip ospf mtu-ignore` releases', async () => {
    const lab = async (shrunk: string): Promise<string> => {
      const [r1, r2] = [new CiscoRouter('R1'), new CiscoRouter('R2')];
      link(r1, GI0, r2, GI0);
      const base = (id: number) => `enable\nconfigure terminal\nrouter ospf 1\nrouter-id ${id}.${id}.${id}.${id}\nnetwork 10.0.0.0 0.0.0.255 area 0\nexit\ninterface ${GI0}\nip address 10.0.0.${id} 255.255.255.0\n${id === 2 ? shrunk : ''}\nno shutdown\nend`;
      await type(r1, base(1));
      await type(r2, base(2));
      await wait(60);
      return r2.executeCommand('show ip ospf neighbor');
    };
    expect(await lab('')).toMatch(/FULL/);
    expect(await lab('mtu 1400')).toMatch(/EXSTART/);
    expect(await lab('mtu 1400\nip ospf mtu-ignore')).toMatch(/FULL/);
  });
});

describe('the routes', () => {
  it('cross an area border, and the packets follow them', async () => {
    const { a } = await border();
    expect(await routes(a)).toEqual([
      'O IA    2001:db8:3::3/128 [110/2]',
      'O       2001:db8:12::/64 [110/1] attached',
      'O IA    2001:db8:23::/64 [110/2]',
    ]);
    const pinging = a.executeCommand('execute ping6 2001:db8:23::2');
    await wait(12);
    expect(await pinging).toContain('5 packets received');
  });

  it('leave with the link, and with the deleted interface entry', async () => {
    const { a, cable } = await border();
    cable.disconnect();
    await wait(20);
    expect(await view(a, 'routing-table ospf')).toBe('No route available');
    expect(await view(a, 'ospf neighbor')).not.toContain('2.2.2.2');

    const again = await border();
    await type(again.b, 'config router ospf6\nconfig ospf6-interface\ndelete port1\nend\nend');
    await wait(60);
    expect(await routes(again.a)).toEqual([]);
  });

  it('cost what the reference bandwidth or the declared cost says', async () => {
    const { a } = await pair({ processA: 'set auto-cost-ref-bandwidth 100000' });
    expect(await routes(a)).toContain('O       2001:db8:23::/64 [110/101]');
    const declared = await pair({ a: 'set cost 7' });
    expect(await routes(declared.a)).toContain('O       2001:db8:23::/64 [110/8]');
  });

  it('wait for the delay of spf-timers', async () => {
    const { a, b } = await pair({ processA: 'set spf-timers 30 40' });
    await wait(40);
    await type(b, 'config router ospf6\nconfig ospf6-interface\nedit port2\nset cost 50\nend\nend');
    await wait(100);
    expect(await routes(a)).toContain('O       2001:db8:23::/64 [110/51]');
    expect(await view(a, 'ospf status')).toContain(' SPF schedule delay 30 secs, Hold time between SPFs 40 secs');
  });

  it('are summarised at the area border by `config range`, or hidden by it', async () => {
    const range = (extra = '') => `config range\nedit 1\nset prefix6 2001:db8::/33\n${extra}\nnext\nend`;
    expect(await routes((await border({ areaB: range() })).a)).toContain('O IA    2001:db8::/33 [110/2]');
    expect(await routes((await border({ areaB: range('set advertise disable') })).a))
      .toEqual(['O       2001:db8:12::/64 [110/1] attached']);
  });

  it('reach the backbone from an area behind a virtual link', async () => {
    const [a, b] = [fortigate('FGA'), fortigate('FGB')];
    const r = new CiscoRouter('R3');
    link(a, 'port1', b, 'port1');
    link(b, 'port2', r, GI0);
    await type(a, addressed('port1', '2001:db8:12::1/64') + addressed('port3', '2001:db8:13::1/64'));
    await type(b, addressed('port1', '2001:db8:12::2/64') + addressed('port2', '2001:db8:23::2/64'));
    const vl = (peer: string) => `config virtual-link\nedit vl\nset peer ${peer}\nnext\nend`;
    link(a, 'port3', fortigate('FGX'), 'port1');
    await type(a, ospf6('1.1.1.1', [{ port: 'port1', area: '0.0.0.1' }, { port: 'port3' }], '', { '0.0.0.1': vl('2.2.2.2') }));
    await type(b, ospf6('2.2.2.2', [{ port: 'port1', area: '0.0.0.1' }, { port: 'port2', area: '0.0.0.2' }], '', { '0.0.0.1': vl('1.1.1.1') }));
    await type(r, cisco('3.3.3.3', '2001:db8:23::3/64', '2'));
    await wait(200);
    expect(await view(a, 'ospf neighbor')).toMatch(/2\.2\.2\.2 +0 +Full\/ - +\S+ +vl-/);
    expect(await routes(a)).toContain('O IA    2001:db8:3::3/128 [110/2]');
    expect(await r.executeCommand('show ipv6 route ospf')).toContain('2001:DB8:13::/64'.toLowerCase());
  });

  it('of a stub area without summary shrink to one default route', async () => {
    const { r } = await border({ areaB: 'set type stub\nset stub-type no-summary\nset default-cost 25', areaType: 'area 1 stub' });
    const table = await r.executeCommand('show ipv6 route ospf');
    expect(table).toMatch(/OI\s+::\/0 \[110\/26\]/);
    expect(table).not.toContain('2001:db8:12::/64');
  });

  it('of an NSSA carry the default the FortiGate originates there', async () => {
    const nssa = 'set type nssa\nset nssa-default-information-originate enable\nset nssa-default-information-originate-metric 33';
    const { r } = await border({ areaB: nssa, areaType: 'area 1 nssa' });
    expect(await r.executeCommand('show ipv6 route ospf')).toMatch(/ON2\s+::\/0 \[110\/33\]/);
  });
});

describe('the external routes', () => {
  const STATIC = (id: number, prefix: string) => `edit ${id}\nset dst ${prefix}\nset gateway 2001:db8:23::9\nset device port2\nnext\n`;

  it('follow redistribute, its metric, and withdraw with the static route', async () => {
    const { a, b } = await pair();
    await type(b, `config router static6\n${STATIC(1, '2001:db8:99::/48')}end`);
    await type(b, 'config router ospf6\nconfig redistribute static\nset status enable\nset metric 44\nend\nend');
    await wait(80);
    expect(await routes(a)).toContain('O E2    2001:db8:99::/48 [110/44]');
    expect(await view(b, 'ospf status')).toContain(' This router is an ASBR (injecting external routing information)');
    expect(await view(a, 'ospf topology')).toMatch(/^2\.2\.2\.2 {12}E {3}1 {10}2\.2\.2\.2 {14}port1$/m);
    await type(b, 'config router static6\ndelete 1\nend');
    await wait(30);
    expect((await routes(a)).join()).not.toContain('2001:db8:99::/48');
  });

  it('obey the route map and its prefix-list6', async () => {
    const { a, b } = await pair();
    await type(b, `config router static6\n${STATIC(1, '2001:db8:98::/48')}${STATIC(2, '2001:db8:99::/48')}end`);
    await type(b, 'config router prefix-list6\nedit PL\nconfig rule\nedit 1\nset prefix6 2001:db8:98::/48\nnext\nend\nnext\nend');
    await type(b, 'config router route-map\nedit RM\nconfig rule\nedit 1\nset match-ip6-address PL\nnext\nend\nnext\nend');
    await type(b, 'config router ospf6\nconfig redistribute static\nset status enable\nset routemap RM\nend\nend');
    await wait(80);
    const learned = (await routes(a)).join('\n');
    expect(learned).toContain('O E2    2001:db8:98::/48 [110/10]');
    expect(learned).not.toContain('2001:db8:99::/48');
  });

  it('are aggregated by summary-address, tag included', async () => {
    const { a, b } = await pair();
    await type(b, `config router static6\n${STATIC(1, '2001:db8:9801::/48')}${STATIC(2, '2001:db8:9802::/48')}end`);
    await type(b, 'config router ospf6\nconfig redistribute static\nset status enable\nend\nconfig summary-address\nedit 1\nset prefix6 2001:db8:9800::/40\nset tag 77\nnext\nend\nend');
    await wait(80);
    const learned = await routes(a);
    expect(learned).toContain('O E2    2001:db8:9800::/40 [110/10]');
    expect(learned.join()).not.toContain('2001:db8:9801');
    const [external] = [...a.getRouting().getOspf6().getEngine()!.getLSDB().external.values()];
    expect(external.externalRouteTag).toBe(77);
  });

  it('carry a default route: `always` without one, `enable` only with one', async () => {
    expect(await routes((await pair({ processB: 'set default-information-originate always\nset default-information-metric 5' })).a))
      .toContain('O*E2    ::/0 [110/5]');
    const { a, b } = await pair({ processB: 'set default-information-originate enable' });
    expect((await routes(a)).join()).not.toContain('::/0');
    await type(b, `config router static6\n${STATIC(1, '::/0')}end`);
    await wait(30);
    expect(await routes(a)).toContain('O*E2    ::/0 [110/10]');
  });
});

describe('the protection of the packets', () => {
  const ah = (key: string) => `set authentication ah\nconfig ipsec-keys\nedit 256\nset auth-key ${key}\nnext\nend`;
  const esp = (cipher: string, key: string) =>
    `set authentication esp\nset ipsec-auth-alg sha256\nset ipsec-enc-alg ${cipher}\nconfig ipsec-keys\nedit 300\nset auth-key secret\nset enc-key ${key}\nnext\nend`;

  it('by AH is accepted by a Cisco router holding the same key, and refused with another', async () => {
    const lab = async (key: string): Promise<string> => {
      const fg = fortigate('FGA');
      const r = new CiscoRouter('R3');
      link(fg, 'port1', r, GI0);
      await type(fg, addressed('port1', '2001:db8:12::1/64') + ospf6('1.1.1.1', [{ port: 'port1', extra: ah(HEX_MD5) }]));
      await type(r, cisco('3.3.3.3', '2001:db8:12::3/64', '0', '', `ipv6 ospf authentication ipsec spi 256 md5 ${key}`));
      await wait(70);
      return view(fg, 'ospf neighbor');
    };
    expect(await lab(HEX_MD5)).toMatch(/3\.3\.3\.3 +1 +Full/);
    expect(await lab(HEX_MD5.replace('0', 'f'))).not.toContain('3.3.3.3');
  });

  it('by ESP hides every packet, for each cipher, and a wrong key forms nothing', async () => {
    const keys: Record<string, string> = { null: '00', des: '11'.repeat(8), '3des': '22'.repeat(24), aes128: '33'.repeat(16), aes256: '44'.repeat(32) };
    for (const [cipher, key] of Object.entries(keys)) {
      const { a, wire } = await pair({ a: esp(cipher, key), b: esp(cipher, key) });
      expect(await view(a, 'ospf neighbor'), cipher).toMatch(/2\.2\.2\.2 +1 +Full/);
      expect(wire.every((packet) => packet.nextHeader === NH_ESP), cipher).toBe(true);
      expect(await routes(a), cipher).toContain('O       2001:db8:23::/64 [110/2]');
    }
    const { a } = await pair({ a: esp('aes128', '33'.repeat(16)), b: esp('aes128', '34'.repeat(16)) });
    expect(lines(await view(a, 'ospf neighbor'))).toHaveLength(2);
  });

  it('comes from the area when the interface says `area`', async () => {
    const both = { areasA: { '0.0.0.0': ah('cle') }, areasB: { '0.0.0.0': ah('cle') } };
    const { a, wire } = await pair(both);
    expect(await view(a, 'ospf neighbor')).toMatch(/2\.2\.2\.2 +1 +Full/);
    expect(wire.every((packet) => packet.authenticationHeader?.spi === 256)).toBe(true);
    expect(lines(await view((await pair({ areasA: both.areasA })).a, 'ospf neighbor'))).toHaveLength(2);
  });

  it('refuses an encryption key of the wrong length', async () => {
    const fg = fortigate('FGA');
    const typed = ospf6('1.1.1.1', [{ port: 'port1', extra: esp('aes256', 'abcd') }]);
    expect(await type(fg, typed)).toContain('enc-key of port1 must hold 64 hexadecimal digits for aes256.');
  });
});

describe('BFD and the log', () => {
  it('BFD runs over IPv6 and takes the neighbour away long before the dead interval', async () => {
    const { a, b, cable } = await pair({ processA: 'set bfd enable', processB: 'set bfd enable' });
    const sessions = a.getBfdAgent().listSessions();
    expect(sessions.map((session) => [session.neighborIp.startsWith('fe80::'), session.state])).toEqual([[true, 'up']]);
    expect(b.getBfdAgent().listSessions()[0].state).toBe('up');
    cable.setPacketLossRate(1);
    await wait(5);
    expect(await view(a, 'ospf neighbor')).not.toContain('2.2.2.2');
  });

  it('serves `bfd all-interfaces` of two Cisco routers too', async () => {
    const [r1, r2] = [new CiscoRouter('R1'), new CiscoRouter('R2')];
    const cable = link(r1, GI0, r2, GI0);
    await type(r1, cisco('1.1.1.1', '2001:db8:12::1/64', '0', 'bfd all-interfaces'));
    await type(r2, cisco('2.2.2.2', '2001:db8:12::2/64', '0', 'bfd all-interfaces').replace('2001:db8:3::3', '2001:db8:3::4'));
    await wait(5);
    expect(r1.getBfdAgent()!.listSessions().map((session) => session.state)).toEqual(['up']);
    expect(await r1.executeCommand('show ipv6 ospf neighbor')).toContain('2.2.2.2');
    cable.setPacketLossRate(1);
    await wait(5);
    expect(await r1.executeCommand('show ipv6 ospf neighbor')).not.toContain('2.2.2.2');
  });

  it('a neighbour change is the documented event 20303, unless log-neighbour-changes is off', async () => {
    const events = (fg: FortiGate) => fg.getLogStore().all().filter((record) => record.id === '0103020303');
    const { a, b } = await pair({ processB: 'set log-neighbour-changes disable' });
    expect(events(a).map((record) => record.fields.get('logdesc'))).toEqual(['OSPF6 neighbor status changed']);
    expect(events(b)).toEqual([]);
  });
});

describe('the views', () => {
  it('status reads as the captured one', async () => {
    const { b } = await pair();
    const text = lines(await view(b, 'ospf status')).map((line) => line.replace(/\d+ times/, 'N times')
      .replace(/(originated|received) \d+/, '$1 N').replace(/LSA \d+\. {2}Checksum Sum 0x[0-9A-F]+/, 'LSA N.  Checksum Sum X'));
    expect(text).toEqual([
      ' Routing Process "OSPFv3 (root)" with ID 2.2.2.2',
      ' Process uptime is 1 minute',
      ' SPF schedule delay 5 secs, Hold time between SPFs 10 secs',
      ' Minimum LSA interval 5 secs, Minimum LSA arrival 1 secs',
      ' Number of incomming current DD exchange neighbors 0/5',
      ' Number of outgoing current DD exchange neighbors 0/5',
      ' Number of external LSA 0. Checksum Sum 0x0000',
      ' Number of AS-Scoped Unknown LSA 0',
      ' Number of LSA originated N',
      ' Number of LSA received N',
      ' Number of areas in this router is 1',
      '    Area BACKBONE(0)',
      '        Number of interfaces in this area is 2(2)',
      '        SPF algorithm executed N times',
      '        Number of LSA N.  Checksum Sum X',
      '        Number of Unknown LSA 0',
    ]);
  });

  it('interface, neighbor detail, topology and route read as the captured ones', async () => {
    const { a, b } = await pair();
    const [mine, theirs] = [a, b].map((fg) => fg.getPort('port1')!.getLinkLocalIPv6()!.withScopeId(null).toString());
    const shown = lines(await view(a, 'ospf interface port1'));
    expect(shown.slice(0, 7)).toEqual([
      'port1 is up, line protocol is up',
      '  Interface ID 1',
      '  IPv6 Prefixes',
      `    ${mine}/64 (Link-Local Address)`,
      '    2001:db8:12::1/64',
      '  OSPFv3 Process (root), Area 0.0.0.0, Instance ID 0',
      '    Router ID 1.1.1.1, Network Type BROADCAST, Cost: 1',
    ]);
    expect(shown).toContain('    Timer interval configured, Hello 10, Dead 40, Wait 40, Retransmit 5');
    expect(shown.at(-1)).toBe('    Neighbor Count is 1, Adjacent neighbor count is 1');

    const detail = lines(await view(a, 'ospf neighbor 2.2.2.2'));
    expect(detail.slice(1, 3)).toEqual([` Neighbor 2.2.2.2, interface address ${theirs}`, '    In the area 0.0.0.0 via interface port1']);
    expect(detail).toContain('    Options is 0x000013 (-|R|-|-|E|V6)');

    expect(lines(await view(a, 'ospf topology')).slice(1)).toEqual([
      'OSPFv3 paths to Area (0.0.0.0) routers',
      'Router ID        Bits  Metric     Next-Hop             Interface',
      '1.1.1.1                --',
      '2.2.2.2                1          2.2.2.2              port1',
    ]);
    expect(lines(await view(a, 'ospf route')).slice(3)).toEqual([
      '   Destination                                   Metric',
      '     Next-hop',
      'C  2001:db8:12::/64                                   1',
      '     directly connected, port1, Area 0.0.0.0',
      'O  2001:db8:23::/64                                   2',
      `     via ${theirs}, port1, Area 0.0.0.0`,
    ]);
  });
});
