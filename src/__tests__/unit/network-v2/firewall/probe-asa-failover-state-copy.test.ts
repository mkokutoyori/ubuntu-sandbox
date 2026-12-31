/*
 * ASA failover: what the standby unit receives and how the pair watches itself. IPv6 standby addresses, the failover link in IPv6,
 * the copy of the ARP and IPv6 neighbour tables and of the IPsec tunnels, `failover replication rate`, `failover standby config-lock`,
 * `bfd-template single-hop` and `failover health-check bfd`.
 * Authority: official_docs/cisco/asa (failover ..., ipv6 address, bfd-template), the 9.16 failover chapter (unit and interface health
 * monitoring, echo and authentication of the template, IPv6 only interfaces, what stateful failover copies) and the 9.1 one for the 8341-50000 range of the replication rate;
 * show failover and show monitor-interface print `v4/link-local`. Everything is read on the wire or on the units after the active one
 * loses its power.
 * Measured on the parent tree: 18 of the 22 cases fall. The four others pass either way: the two witnesses (the pair forms, and the hold
 * time without BFD), and the two refusals (a standby address outside the prefix, a rate outside the range), which the parent tree
 * refuses too because it knows neither keyword.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { ETHERTYPE_ARP, ETHERTYPE_IPV4, ETHERTYPE_IPV6, IP_PROTO_ESP, IP_PROTO_UDP, type ARPPacket, type EthernetFrame, type IPv4Packet, type IPv6Packet, type UDPPacket } from '@/network/core/types';
import { makeFlowKey } from '@/network/devices/firewall/session/FlowKey';
import type { BfdPacket } from '@/network/bfd/types';
import type { Equipment } from '@/network/equipment/Equipment';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { framesReceivedOn, framesSentOn } from '../../../support/wireWatch';
import { asaSite, IKEV1, IKEV2, reaches, resetLab, RIGHT, type AsaSite } from '../../../support/asaTunnelLab';

const INSIDE = 'GigabitEthernet0/0';
const OUTSIDE = 'GigabitEthernet0/1';
const LINK = 'GigabitEthernet0/2';
const LINK_V4 = 'failover interface ip FOLINK 10.99.0.1 255.255.255.252 standby 10.99.0.2';
const DATA = [
  `interface ${INSIDE}`, 'nameif inside', 'ip address 10.1.1.1 255.255.255.0 standby 10.1.1.3', 'no shutdown',
  `interface ${OUTSIDE}`, 'nameif outside', 'ip address 203.0.113.1 255.255.255.0 standby 203.0.113.3', 'no shutdown', 'exit',
  'route outside 0.0.0.0 0.0.0.0 203.0.113.2', 'access-list VPN extended permit ip 10.1.1.0 255.255.255.0 10.2.2.0 255.255.255.0',
];
const DATA6 = DATA.flatMap((line) => (line.includes('10.1.1.1 ') ? [line, 'ipv6 address 2001:db8:1::1/64 standby 2001:db8:1::3'] : [line]));

let clock: VirtualTimeScheduler;

beforeEach(() => {
  resetLab();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

interface Cli { executeCommand(line: string): Promise<string> }

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) {
    last = await device.executeCommand(line);
    if (lines.length > 1 && /^ERROR|% (Invalid|Incomplete)/m.test(last)) throw new Error(`${line} -> ${last}`);
  }
  return last;
}

const link = (unit: string, address: string, extra: readonly string[]): string[] => [
  `failover lan unit ${unit}`, `failover lan interface FOLINK ${LINK}`, `failover link FOLINK ${LINK}`, address, ...extra, 'failover',
];

async function pair({ data = DATA, address = LINK_V4, before = [], extra = [] }: { data?: readonly string[]; address?: string; before?: readonly string[]; extra?: readonly string[] } = {}) {
  const one = new AsaFirewall('firewall-cisco', 'HQ-1', 0, 0);
  const two = new AsaFirewall('firewall-cisco', 'HQ-2', 0, 0);
  const lan = new GenericSwitch('switch-generic', 'LAN', 8, 0, 0);
  const wan = new GenericSwitch('switch-generic', 'WAN', 8, 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
  const wire = (a: Equipment, pa: string, b: Equipment, pb: string): Cable => {
    const cable = new Cable(`${a.getName()}:${pa}`);
    cable.connect(a.getPort(pa)!, b.getPort(pb)!);
    return cable;
  };
  const failoverCable = wire(one, LINK, two, LINK);
  wire(one, INSIDE, lan, 'eth0'); wire(two, INSIDE, lan, 'eth1'); wire(pc, 'eth0', lan, 'eth2');
  wire(one, OUTSIDE, wan, 'eth0'); wire(two, OUTSIDE, wan, 'eth1');
  await type(pc, 'sudo ip link set eth0 up', 'sudo ip addr add 10.1.1.10/24 dev eth0', 'sudo ip route add default via 10.1.1.1', 'sudo ip -6 addr add 2001:db8:1::10/64 dev eth0');
  for (const unit of [one, two]) await type(unit, 'enable', 'configure terminal');
  await type(one, ...data, ...before, ...link('primary', address, extra));
  clock.advance(20_000);
  await type(two, ...before, ...link('secondary', address, extra));
  clock.advance(12_000);
  return { one, two, pc, wan, failoverCable };
}

const passes = (from: LinuxPC, address: string): Promise<boolean> => reaches(from, address, 1);
const state = async (unit: AsaFirewall): Promise<string> => /This host: (.*)$/m.exec(await type(unit, 'show failover'))?.[1] ?? '';
const counter = async (unit: AsaFirewall, object: string): Promise<readonly number[]> => (
  (new RegExp(`^ +${object} +(\\d+) +\\d+ +(\\d+) `, 'm').exec(await type(unit, 'show failover'))?.slice(1) ?? []).map(Number));
const packets = (frames: readonly EthernetFrame[]): IPv4Packet[] => frames.filter(({ etherType }) => etherType === ETHERTYPE_IPV4).map(({ payload }) => payload as IPv4Packet);
const toPort = (frames: readonly EthernetFrame[], port: number): IPv4Packet[] => (
  packets(frames).filter(({ protocol, payload }) => protocol === IP_PROTO_UDP && (payload as UDPPacket).destinationPort === port));
const asksFor = (frames: readonly EthernetFrame[], address: string): number => frames.filter(({ etherType, payload }) => (
  etherType === ETHERTYPE_ARP && (payload as ARPPacket).operation === 'request' && (payload as ARPPacket).targetIP.toString() === address)).length;

describe('the lab', () => {
  it('witness: the pair forms and the host reaches the active and the standby address', async () => {
    const { one, two, pc } = await pair();
    expect([await state(one), await state(two)]).toEqual(['Primary - Active', 'Secondary - Standby Ready']);
    expect([await passes(pc, '10.1.1.1'), await passes(pc, '10.1.1.3')]).toEqual([true, true]);
  });
});

describe('IPv6', () => {
  it('gives each unit the IPv6 address of its role, and exchanges them at the switch', async () => {
    const { one, two, pc } = await pair({ data: DATA6 });
    const held = (unit: AsaFirewall): string[] => unit.getPort(INSIDE)!.getIPv6Addresses().map(({ address }) => address.withScopeId(null).toString()).filter((text) => text.startsWith('2001'));
    expect([held(one), held(two)]).toEqual([['2001:db8:1::1'], ['2001:db8:1::3']]);
    expect(await type(two, 'show running-config interface GigabitEthernet0/0')).toContain(' ipv6 address 2001:db8:1::1/64 standby 2001:db8:1::3');
    expect(await pc.executeCommand('ping -6 -c 1 2001:db8:1::1')).toContain(' 0% packet loss');
    expect(await pc.executeCommand('ping -6 -c 1 2001:db8:1::3')).toContain(' 0% packet loss');
    await type(two, 'failover active');
    expect([held(one), held(two)]).toEqual([['2001:db8:1::3'], ['2001:db8:1::1']]);
    const answered = framesSentOn(two as unknown as Equipment, INSIDE);
    expect(await pc.executeCommand('ping -6 -c 1 2001:db8:1::1')).toContain(' 0% packet loss');
    expect(answered.some(({ etherType, payload }) => etherType === ETHERTYPE_IPV6 && (payload as IPv6Packet).sourceIP.toString() === '2001:db8:1::1')).toBe(true);
  });

  it('takes a standby link-local address, and derives an EUI-64 address on each unit', async () => {
    const lines = ['ipv6 address fe80::1 link-local standby fe80::3', 'ipv6 address 2001:db8:5::/64 eui-64'];
    const { one, two } = await pair({ data: DATA.flatMap((line) => (line.includes('10.1.1.1 ') ? [line, ...lines] : [line])) });
    const local = (unit: AsaFirewall) => unit.getPort(INSIDE)!.getLinkLocalIPv6()!.withScopeId(null).toString();
    expect([local(one), local(two)]).toEqual(['fe80::1', 'fe80::3']);
    const derived = (unit: AsaFirewall) => unit.getPort(INSIDE)!.getIPv6Addresses().map(({ address }) => address.toString()).find((text) => text.startsWith('2001:db8:5'));
    const before = [derived(one), derived(two)];
    expect(before[0]).not.toBe(before[1]);
    await type(two, 'failover active');
    expect([derived(two), derived(one)]).toEqual(before);
  });

  it('lets the active unit alone advertise the prefix', async () => {
    const { one, two } = await pair({ data: DATA6 });
    const adverts = [one, two].map((unit) => framesSentOn(unit as unknown as Equipment, INSIDE));
    clock.advance(210_000);
    const count = (frames: readonly EthernetFrame[]): number => frames.filter(({ etherType, payload }) => (
      etherType === ETHERTYPE_IPV6 && ((payload as IPv6Packet).payload as { icmpType?: string }).icmpType === 'router-advertisement')).length;
    expect(count(adverts[0])).toBeGreaterThan(0);
    expect(count(adverts[1])).toBe(0);
  });

  it('refuses a standby address outside the prefix, or equal to the active one', async () => {
    const { one } = await pair();
    await type(one, `interface ${INSIDE}`);
    for (const line of ['ipv6 address 2001:db8:1::1/64 standby 2001:db8:2::2', 'ipv6 address 2001:db8:1::1/64 standby 2001:db8:1::1', 'ipv6 address 2001:db8:1::/64 eui-64 standby 2001:db8:1::2',
      'ipv6 address fe80::1 link-local standby 2001:db8:1::2']) expect(await type(one, line)).toContain('% Invalid input');
  });

  it('monitors an interface that has only IPv6, and shows its link-local address', async () => {
    const data = DATA.map((line) => (line.startsWith('ip address 10.1.1.1') ? 'ipv6 address 2001:db8:1::1/64 standby 2001:db8:1::3' : line));
    const { one, two } = await pair({ data });
    expect(await type(one, 'show failover')).toMatch(/Interface inside \(0\.0\.0\.0\/fe80::[0-9a-f:]+\): Normal \(Monitored\)/);
    await type(one, `interface ${INSIDE}`);
    one.getPort(INSIDE)!.setUp(false);
    clock.advance(20_000);
    expect(await state(two)).toBe('Secondary - Active');
  });

  it('forms the pair over a failover link addressed in IPv6', async () => {
    const { one, two } = await pair({ address: 'failover interface ip FOLINK 2001:a0a:b00::a0a:b70/64 standby 2001:a0a:b00::a0a:b71' });
    expect([await state(one), await state(two)]).toEqual(['Primary - Active', 'Secondary - Standby Ready']);
    expect(await type(one, 'show running-config failover')).toContain('failover interface ip FOLINK 2001:a0a:b00::a0a:b70/64 standby 2001:a0a:b00::a0a:b71');
    const wire = framesSentOn(one as unknown as Equipment, LINK);
    clock.advance(3_000);
    expect(wire.length).toBeGreaterThan(0);
    expect(new Set(wire.map(({ etherType }) => etherType))).toEqual(new Set([ETHERTYPE_IPV6]));
  });
});

describe('the neighbour tables', () => {
  it('copies the ARP table, so that the unit that takes over does not ask for a known host', async () => {
    const { one, two, pc } = await pair();
    expect(await passes(pc, '10.1.1.1')).toBe(true);
    const asked = framesSentOn(two as unknown as Equipment, INSIDE);
    clock.advance(2_000);
    expect(await type(two, 'show arp')).toContain('inside 10.1.1.10 ');
    expect((await counter(one, 'ARP tbl'))[0]).toBeGreaterThan(0);
    expect((await counter(two, 'ARP tbl'))[1]).toBeGreaterThan(0);
    await type(two, 'failover active');
    expect(await type(two, 'ping inside 10.1.1.10')).toContain('Success rate is 100 percent');
    expect(asksFor(asked, '10.1.1.10')).toBe(0);
  });

  it('copies the IPv6 neighbours, and withdraws the entry the active unit forgets', async () => {
    const { one, two, pc } = await pair({ data: DATA6 });
    const known = async (unit: AsaFirewall): Promise<string[]> => (await type(unit, 'show ipv6 neighbor')).split('\n').slice(1).map((line) => line.split(/ +/)[0]);
    expect(await pc.executeCommand('ping -6 -c 1 2001:db8:1::1')).toContain(' 0% packet loss');
    clock.advance(2_000);
    const learned = await known(one);
    expect(learned.filter((address) => address.startsWith('2001:db8:1:'))).toHaveLength(1);
    expect(await known(two)).toEqual(learned);
    expect((await counter(two, 'IPv6 ND tbl'))[1]).toBeGreaterThan(0);
    await type(one, 'clear ipv6 neighbors', 'clear arp');
    clock.advance(2_000);
    expect(await known(two)).toEqual([]);
    expect(await type(two, 'show arp')).not.toContain('inside 10.1.1.10 ');
  });
});

describe('the VPN tunnels', () => {
  async function headquarters(form: typeof IKEV1): Promise<{ one: AsaFirewall; two: AsaFirewall; pc: LinuxPC; branch: AsaSite }> {
    const lab = await pair({ data: [...DATA, ...form('203.0.113.2')] });
    const branch = await asaSite('BRANCH', { ...RIGHT });
    new Cable('branch').connect(branch.fw.getPort(OUTSIDE)!, lab.wan.getPort('eth2')!);
    branch.run(...form('203.0.113.1'));
    return { ...lab, branch };
  }
  const spis = (unit: AsaFirewall): string[] => unit.getIpsecEngine().ipsecSecurityAssociations().map(({ sa }) => `${sa.spiIn}/${sa.spiOut}`);

  it.each([['IKEv1', IKEV1], ['IKEv2', IKEV2]] as const)('keeps an %s tunnel when the active unit loses its power, without a new negotiation', async (name, form) => {
    const { one, two, pc, branch } = await headquarters(form);
    expect(await passes(pc, '10.2.2.10')).toBe(true);
    clock.advance(2_000);
    expect(spis(two)).toEqual(spis(one));
    expect((await counter(one, `VPN ${name} SA`))[0]).toBeGreaterThan(0);
    expect((await counter(two, `VPN ${name} P2`))[1]).toBeGreaterThan(0);
    const held = spis(branch.fw);
    const wire = framesReceivedOn(branch.fw as unknown as Equipment, OUTSIDE);
    one.powerOff();
    clock.advance(17_000);
    expect(await state(two)).toBe('Secondary - Active');
    expect(await passes(branch.host, '10.1.1.10')).toBe(true);
    expect(await passes(pc, '10.2.2.10')).toBe(true);
    expect(spis(branch.fw)).toEqual(held);
    expect(packets(wire).filter(({ protocol }) => protocol === IP_PROTO_ESP)).toHaveLength(2);
    expect(toPort(wire, 500).map(({ payload }) => ((payload as UDPPacket).payload as { type: string }).type)).not.toContain('ike-exchange');
    expect(await type(two, 'show vpn-sessiondb l2l')).toContain('203.0.113.2');
  });

  it('says nothing to the peer when the operator switches the units, and goes on with the same associations', async () => {
    const { one, two, pc, branch } = await headquarters(IKEV2);
    expect(await passes(pc, '10.2.2.10')).toBe(true);
    const held = spis(branch.fw);
    await type(two, 'failover active');
    expect([await state(one), spis(branch.fw)]).toEqual(['Primary - Standby Ready', held]);
    expect(await passes(pc, '10.2.2.10')).toBe(true);
    clock.advance(2_000);
    expect(spis(one)).toEqual(spis(two));
    await type(one, 'failover active');
    expect(await passes(pc, '10.2.2.10')).toBe(true);
    expect(spis(branch.fw)).toEqual(held);
  });

  it('forgets on the standby a tunnel cleared on the active unit, and the standby stays silent towards the peer', async () => {
    const { one, two, pc, branch } = await headquarters(IKEV1);
    expect(await passes(pc, '10.2.2.10')).toBe(true);
    const wire = framesReceivedOn(branch.fw as unknown as Equipment, OUTSIDE);
    clock.advance(60_000);
    expect(spis(two)).toHaveLength(1);
    expect(await type(two, 'ping inside 10.2.2.10')).toContain('Success rate is 0 percent');
    expect(packets(wire).filter(({ sourceIP, protocol }) => sourceIP.toString() === '203.0.113.3' && (protocol === IP_PROTO_UDP || protocol === IP_PROTO_ESP))).toEqual([]);
    await type(one, 'clear crypto ipsec sa peer 203.0.113.2');
    clock.advance(2_000);
    expect(spis(two)).toEqual([]);
  });
});

describe('failover standby config-lock', () => {
  it('refuses a configuration typed on the standby unit, and still takes the one of the active unit', async () => {
    const { one, two } = await pair();
    expect(await type(two, 'object network A')).toContain('Configuration Replication is NOT performed');
    await type(one, 'failover standby config-lock');
    expect(await type(two, 'show running-config failover')).toContain('failover standby config-lock');
    expect(await type(two, 'object network B')).toContain('% Invalid input');
    expect(await type(two, 'failover exec standby object network C')).toContain('% Invalid input');
    expect(await type(two, 'no failover standby config-lock')).toContain('% Invalid input');
    await type(one, 'object network D', 'host 10.1.1.9', 'exit');
    expect(await type(two, 'show running-config object')).toMatch(/^(?![\s\S]*network [BC])[\s\S]*object network D\n host 10\.1\.1\.9/);
    await type(one, 'no failover standby config-lock');
    expect(await type(two, 'object network B')).toContain('Configuration Replication is NOT performed');
  });
});

describe('failover replication rate', () => {
  it('spreads the bulk synchronisation of the connections over the seconds it needs', async () => {
    const { one, two } = await pair({ extra: ['failover replication rate 8341'] });
    const install = (count: number, network: number): void => {
      for (let at = 0; at < count; at++) {
        one.getVdom().sessions.install(makeFlowKey(`10.1.${network}.${1 + (at % 250)}`, 20_000 + Math.floor(at / 250), '203.0.113.9', 9000, 17), {
          ingressZone: 'inside', egressZone: 'outside', ingressInterface: INSIDE, egressInterface: OUTSIDE, timeoutSec: 3600, policyId: '0',
        });
      }
    };
    install(10_000, 7);
    const held = (): number => two.getVdom().sessions.view().all().length;
    clock.advance(1_000);
    expect(held()).toBe(8341);
    clock.advance(1_000);
    expect(held()).toBe(10_000);
    expect(await type(one, 'show running-config failover')).toContain('failover replication rate 8341');
    await type(one, 'no failover replication rate');
    expect(await type(two, 'show running-config failover')).not.toContain('replication rate');
  });

  it('refuses a rate outside 8341-50000', async () => {
    const { one } = await pair();
    for (const rate of ['8340', '50001', 'fast']) expect(await type(one, `failover replication rate ${rate}`)).toContain('% Invalid input');
  });
});

describe('failover health-check bfd', () => {
  const TEMPLATE = ['bfd-template single-hop failover-temp', 'bfd interval min-tx 50 min-rx 50 multiplier 3', 'exit'];
  const WATCH = ['failover health-check bfd failover-temp'];

  it('sends BFD on the failover link, and takes over long before the hold time', async () => {
    const { one, two } = await pair({ before: TEMPLATE, extra: WATCH });
    const wire = framesSentOn(two as unknown as Equipment, LINK);
    clock.advance(1_000);
    expect(toPort(wire, 3784).length).toBeGreaterThan(5);
    one.powerOff();
    clock.advance(1_000);
    expect(await state(two)).toBe('Secondary - Active');
    expect(await type(two, 'show running-config failover')).toContain('failover health-check bfd failover-temp');
    expect(await type(two, 'show running-config')).toContain('bfd-template single-hop failover-temp\n interval min-tx 50 min-rx 50 multiplier 3\n');
  });

  it('signs its packets and sends its echoes when the template says so', async () => {
    const { one, two } = await pair({ before: [...TEMPLATE.slice(0, 2), 'echo', 'authentication sha-1 0 cisco key-id 10', 'exit'], extra: WATCH });
    const wire = framesSentOn(two as unknown as Equipment, LINK);
    clock.advance(1_000);
    const control = toPort(wire, 3784);
    expect(control.length).toBeGreaterThan(0);
    expect(control.every(({ payload }) => ((payload as UDPPacket).payload as BfdPacket).authPresent)).toBe(true);
    expect(toPort(wire, 3785).length).toBeGreaterThan(5);
    one.powerOff();
    clock.advance(1_000);
    expect(await state(two)).toBe('Secondary - Active');
  });

  it('witness: without BFD the same loss waits for the hold time', async () => {
    const { one, two } = await pair();
    one.powerOff();
    clock.advance(1_000);
    expect(await state(two)).toBe('Secondary - Standby Ready');
    clock.advance(16_000);
    expect(await state(two)).toBe('Secondary - Active');
  });

  it('does not switch when only the failover link is lost: the mate answers the test on the data interfaces', async () => {
    const { one, two, failoverCable } = await pair({ before: TEMPLATE, extra: WATCH });
    failoverCable.disconnect();
    clock.advance(20_000);
    expect(await state(one)).toBe('Primary - Active');
    expect(await state(two)).toBe('Secondary - Standby Ready');
  });

  it('comes back from the saved configuration, its template being read first', async () => {
    const unit = new AsaFirewall('firewall-cisco', 'ALONE', 0, 0);
    await type(unit, 'enable', 'configure terminal', ...TEMPLATE, 'interface GigabitEthernet0/2', 'no shutdown', 'exit', 'failover lan unit primary',
      'failover lan interface FO GigabitEthernet0/2', 'failover interface ip FO 10.9.9.1 255.255.255.0 standby 10.9.9.2', ...WATCH, 'failover', 'write memory', 'reload', 'enable');
    expect(await type(unit, 'show running-config failover')).toContain('failover health-check bfd failover-temp');
  });

  it('wants an existing single-hop template, keeps it while it is used, and refuses what it cannot honour', async () => {
    const { one, two } = await pair();
    expect(await type(one, 'failover health-check bfd nothing')).toContain('% Invalid input');
    await type(one, 'bfd-template multi-hop far', 'interval min-tx 50 min-rx 50 multiplier 3', 'exit');
    expect(await type(one, 'failover health-check bfd far')).toContain('% Invalid input');
    await type(one, 'no bfd-template multi-hop far', 'bfd-template single-hop T');
    for (const line of ['interval min-tx 49 min-rx 50 multiplier 3', 'interval min-tx 50 min-rx 50 multiplier 2', 'interval microseconds both 49999']) {
      expect(await type(one, line)).toContain('% Invalid input');
    }
    await type(one, 'interval microseconds both 50500', 'exit', 'failover health-check bfd T');
    expect(await type(two, 'show running-config')).toContain('bfd-template single-hop T\n interval microseconds both 50500');
    expect(await type(one, 'no bfd-template single-hop T')).toContain('% Invalid input');
    await type(one, 'no failover health-check bfd T', 'no bfd-template single-hop T');
    expect(await type(two, 'show running-config')).not.toContain('bfd');
  });
});
