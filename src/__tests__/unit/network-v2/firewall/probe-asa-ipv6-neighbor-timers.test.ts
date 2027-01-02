/**
 * ASA 9.16: `ipv6 nd dad attempts`, `ipv6 nd ns-interval` and `ipv6 nd reachable-time`.
 * Command reference I to R (the three pages), syslog messages guide (325001, 325002).
 * Measured before: the three commands were stored and shown, and changed nothing: no solicitation
 * from `::`, two machines with one address, 30 s and one solicitation whatever the values, and
 * advertisements that always carried 0.
 * 8 of the 9 cases fall on the parent tree; WITNESS passes either way: it proves the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { ETHERTYPE_IPV6, type EthernetFrame, type ICMPv6Packet, type IPv6Packet, type NDPNeighborSolicitation, type NDPRouterAdvertisement } from '@/network/core/types';
import { Cable } from '@/network/hardware/Cable';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import type { LinuxPC } from '@/network/devices/LinuxPC';
import { framesReceivedOn } from '@/__tests__/support/wireWatch';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { asaBridgeLab, macOf, type AsaBridgeLab } from '@/__tests__/support/asaBridgeLab';

const INSIDE = ['interface GigabitEthernet0/0', 'nameif inside', 'no shutdown'];
const OWN = '2001:db8:0:1::1';
const HOST = '2001:db8:0:1::10';

interface Seen { readonly kind: string | undefined; readonly packet: IPv6Packet; readonly ndp: unknown }

const neighborTraffic = (frames: readonly EthernetFrame[], from: AsaBridgeLab['asa']): Seen[] => frames
  .filter(({ etherType, srcMAC }) => etherType === ETHERTYPE_IPV6 && srcMAC.equals(from.getPort('GigabitEthernet0/0')!.getMAC()))
  .map(({ payload }) => ({ kind: ((payload as IPv6Packet).payload as ICMPv6Packet).icmpType, packet: payload as IPv6Packet, ndp: ((payload as IPv6Packet).payload as ICMPv6Packet).ndp }));

const checksOf = (seen: readonly Seen[], target: string): number =>
  seen.filter(({ kind, packet, ndp }) => kind === 'neighbor-solicitation' && packet.sourceIP.isUnspecified() && (ndp as NDPNeighborSolicitation).targetAddress.withScopeId(null).toString() === target).length;

const answers6 = async (lab: AsaBridgeLab, from: LinuxPC, to: string): Promise<boolean> => /1 received/.test(await lab.on(from, `ping -6 -c 1 -W 1 ${to}`));

const holds = (lab: AsaBridgeLab, address: string): Promise<string> => lab.on(lab.inside, `sudo ip -6 addr add ${address}/64 dev eth0`);

beforeEach(() => { restoreProductionDefaults(); });

describe('ASA: duplicate address detection', () => {
  it('one solicitation per address by default, as many as `ipv6 nd dad attempts` says, every ns-interval, and none with 0', () => {
    for (const [lines, sent] of [[[], [1, 1, 1]], [['ipv6 nd dad attempts 3', 'ipv6 nd ns-interval 2000'], [1, 2, 3]], [['ipv6 nd dad attempts 0'], [0, 0, 0]]] as const) {
      const lab = asaBridgeLab('interface GigabitEthernet0/0', 'nameif inside', ...lines, 'no shutdown');
      const received = framesReceivedOn(lab.inside, 'eth0');
      lab.type('ipv6 enable', `ipv6 address ${OWN}/64`);
      const linkLocal = lab.asa.getPort('GigabitEthernet0/0')!.getMAC();
      const count = (): number => neighborTraffic(received, lab.asa).filter(({ kind, packet, ndp }) => kind === 'neighbor-solicitation' && packet.sourceIP.isUnspecified() && (ndp as NDPNeighborSolicitation).targetAddress.isLinkLocal()).length;
      const at = [count()];
      for (let step = 0; step < 2; step++) { lab.clock.advance(2_000); at.push(count()); }
      expect(at, `${lines.join()} ${linkLocal}`).toEqual(sent);
      lab.clock.advance(10_000);
      expect(checksOf(neighborTraffic(received, lab.asa), OWN)).toBe(sent[2]);
      expect(neighborTraffic(received, lab.asa).filter(({ kind, packet }) => kind === 'neighbor-solicitation' && packet.sourceIP.isUnspecified()).every(({ ndp }) => (ndp as NDPNeighborSolicitation).options.length === 0)).toBe(true);
    }
  });

  it('an address that another host holds is not used, and the ASA says so', async () => {
    const lab = asaBridgeLab(...INSIDE, 'logging enable', 'logging buffered debugging');
    await holds(lab, OWN);
    lab.type('interface GigabitEthernet0/0', `ipv6 address ${OWN}/64`, 'ipv6 address 2001:db8:0:5::1/64', 'end');
    const port = lab.asa.getPort('GigabitEthernet0/0')!;
    expect(port.getIPv6Addresses().filter(({ origin }) => origin !== 'link-local').map(({ address }) => String(address))).toEqual(['2001:db8:0:5::1']);
    expect(lab.type('show logging')).toContain(`%ASA-4-325002: Duplicate address ${OWN}/${macOf(lab.inside).toCiscoString()} on inside`);
    expect(lab.type('show ipv6 interface inside')).toContain(`    ${OWN}, subnet is 2001:db8:0:1::/64 [DUPLICATE]`);
    expect(lab.type('show running-config interface GigabitEthernet0/0')).toContain(` ipv6 address ${OWN}/64`);
    await lab.on(lab.inside, `sudo ip -6 addr del ${OWN}/64 dev eth0`);
    lab.type('configure terminal', 'interface GigabitEthernet0/0', 'shutdown', 'no shutdown', 'end');
    expect(port.hasIPv6Address(port.getIPv6Addresses()[0].address)).toBe(true);
    expect(lab.type('show ipv6 interface inside')).not.toContain('DUPLICATE');
    expect(port.getIPv6Addresses().map(({ address }) => String(address))).toContain(OWN);
  });

  it('with a duplicate link-local address the interface processes no IPv6', async () => {
    const lab = asaBridgeLab(...INSIDE, 'logging enable', 'logging buffered debugging');
    await holds(lab, 'fe80::1');
    await holds(lab, HOST);
    lab.type('interface GigabitEthernet0/0', `ipv6 address ${OWN}/64`, 'ipv6 address fe80::1 link-local', 'end');
    expect(lab.type('show logging')).toContain(`%ASA-4-325002: Duplicate address fe80::1/${macOf(lab.inside).toCiscoString()} on inside`);
    expect(lab.type('show ipv6 interface inside')).toContain('  IPv6 is enabled, link-local address is fe80::1 [DUPLICATE]');
    expect(lab.asa.getPort('GigabitEthernet0/0')!.isIPv6Enabled()).toBe(false);
    expect(await answers6(lab, lab.inside, OWN)).toBe(false);
  });

  it('the address is tentative until the last solicitation, and answers afterwards', async () => {
    const lab = asaBridgeLab('interface GigabitEthernet0/0', 'nameif inside', 'ipv6 nd dad attempts 3', 'no shutdown');
    await holds(lab, HOST);
    lab.type(`ipv6 address ${OWN}/64`);
    expect(lab.type('show ipv6 interface inside')).toMatch(/link-local address is fe80::\S+ \[TENTATIVE\]/);
    expect(lab.asa.getPort('GigabitEthernet0/0')!.getGlobalIPv6()).toBeNull();
    lab.clock.advance(5_000);
    expect(lab.type('show ipv6 interface inside')).not.toContain('TENTATIVE');
    expect(await answers6(lab, lab.inside, OWN)).toBe(true);
  });
});

describe('ASA: the neighbor timers', () => {
  const learned = async (...lines: string[]): Promise<AsaBridgeLab> => {
    const lab = asaBridgeLab('interface GigabitEthernet0/0', 'nameif inside', `ipv6 address ${OWN}/64`, ...lines, 'no shutdown', 'end');
    await holds(lab, HOST);
    expect(lab.type(`ping ${HOST}`)).toContain('!!!!!');
    return lab;
  };
  const state = (lab: AsaBridgeLab): string => new RegExp(`^${HOST} +\\d+ +\\S+ +(\\S+)`, 'm').exec(lab.type('show ipv6 neighbor'))?.[1] ?? 'absent';

  it('`ipv6 nd reachable-time` decides how long a neighbor stays reachable', async () => {
    for (const [lines, at] of [[[], ['REACH', 'STALE']], [['ipv6 nd reachable-time 120000'], ['REACH', 'REACH']]] as const) {
      const lab = await learned(...lines);
      const seen = [state(lab)];
      lab.clock.advance(31_000);
      expect([...seen, state(lab)], lines.join()).toEqual(at);
    }
  });

  it('`ipv6 nd ns-interval` spaces the solicitations for a silent neighbor', async () => {
    for (const [lines, at] of [[[], [1, 3]], [['ipv6 nd ns-interval 4000'], [1, 2]]] as const) {
      const lab = await learned(...lines, 'ipv6 nd dad attempts 0');
      const received = framesReceivedOn(lab.inside, 'eth0');
      const silent = `${OWN.slice(0, -1)}99`;
      await lab.on(lab.outside, 'sudo ip -6 addr add 2001:db8:0:9::20/64 dev eth0');
      lab.type('configure terminal', 'interface GigabitEthernet0/1', 'nameif outside', 'security-level 100', 'ipv6 address 2001:db8:0:9::1/64', 'no shutdown', 'exit', 'same-security-traffic permit inter-interface');
      await lab.on(lab.outside, 'sudo ip -6 route replace default via 2001:db8:0:9::1');
      const asked = (): number => neighborTraffic(received, lab.asa).filter(({ kind, ndp }) => kind === 'neighbor-solicitation' && (ndp as NDPNeighborSolicitation).targetAddress.toString() === silent).length;
      const ping = lab.outside.executeCommand(`ping -6 -c 1 -W 1 ${silent}`);
      await lab.clock.advanceBy(100);
      const counts = [asked()];
      await lab.clock.advanceBy(5_000);
      expect([...counts, asked()], lines.join()).toEqual(at);
      await lab.clock.advanceUntilSettled(ping);
    }
  });

  it('the router advertisements carry both values, and 0 by default', () => {
    for (const [lines, carried] of [[[], [0, 0]], [['ipv6 nd reachable-time 1700000', 'ipv6 nd ns-interval 9000'], [1_700_000, 9_000]]] as const) {
      const lab = asaBridgeLab('interface GigabitEthernet0/0', 'nameif inside', ...lines, 'no shutdown');
      const received = framesReceivedOn(lab.inside, 'eth0');
      lab.type(`ipv6 address ${OWN}/64`);
      const { reachableTime, retransTimer } = neighborTraffic(received, lab.asa).find(({ kind }) => kind === 'router-advertisement')!.ndp as NDPRouterAdvertisement;
      expect([reachableTime, retransTimer]).toEqual(carried);
    }
  });
});

describe('ASA: another router on the link', () => {
  it('a router whose advertisements contradict its own is reported, one that agrees is not', () => {
    for (const [other, reported] of [[['ipv6 nd managed-config-flag'], true], [['ipv6 nd reachable-time 9000'], true], [['ipv6 nd reachable-time 5000'], false], [[], false]] as const) {
      const lab = asaBridgeLab(...INSIDE, `ipv6 address ${OWN}/64`, 'ipv6 nd reachable-time 5000', 'logging enable', 'logging buffered debugging');
      const neighbor = new AsaFirewall('firewall-cisco', 'ASAv2', 0, 0);
      lab.clock.advance(1_000);
      lab.inside.getPort('eth0')!.getCable()!.disconnect();
      new Cable('between').connect(lab.asa.getPort('GigabitEthernet0/0')!, neighbor.getPort('GigabitEthernet0/0')!);
      for (const line of ['enable', '', 'configure terminal', ...INSIDE, ...other, 'ipv6 address 2001:db8:0:1::2/64', 'end']) neighbor.executeCommand(line);
      const address = neighbor.getPort('GigabitEthernet0/0')!.getLinkLocalIPv6()!.withScopeId(null);
      expect(lab.type('show logging').includes(`%ASA-3-325001: Router ${address} on inside has conflicting ND (Neighbor Discovery) settings`), other.join()).toBe(reported);
    }
  });
});

describe('WITNESS', () => {
  it('two hosts with different addresses are not duplicates', async () => {
    const lab = asaBridgeLab(...INSIDE, `ipv6 address ${OWN}/64`, 'end');
    await holds(lab, HOST);
    expect(await answers6(lab, lab.inside, OWN)).toBe(true);
  });
});
