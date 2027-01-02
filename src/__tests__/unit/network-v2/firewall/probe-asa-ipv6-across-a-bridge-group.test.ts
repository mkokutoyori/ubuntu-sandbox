/*
 * Cisco ASA 9.16: IPv6 across a bridge group, in transparent mode and in routed mode (integrated routing and bridging).
 * Authority: official_docs/cisco/asa (ipv6 address, ipv6 enable: a global configuration command in transparent mode, ipv6 nd, ipv6 route),
 * the 9.16 interface chapter (the global address belongs to the BVI, only the members have link-local addresses), the 9.16 firewall chapter
 * (levels for unicast, an access rule for multicast, so for neighbor discovery), syslog 322004 and the reason dst-l2_lookup-fail.
 * Measured on the parent tree: 12 of the 13 cases fall. The WITNESS passes either way: the same ASA already routed IPv6 between two
 * ordinary interfaces.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { ETHERTYPE_IPV6, IPAddress, SubnetMask, type EthernetFrame, type ICMPv6Packet, type IPv6Packet } from '@/network/core/types';
import type { LinuxPC } from '@/network/devices/LinuxPC';
import { framesReceivedOn } from '@/__tests__/support/wireWatch';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { ASA_REFUSED, asaBridgeLab, BRIDGED, macOf, type AsaBridgeLab } from '@/__tests__/support/asaBridgeLab';

const BVI6 = 'ipv6 address 2001:db8:0:1::1/64';
const TRANSPARENT = ['firewall transparent', ...BRIDGED(1, '10.0.0.1')];
const ND = ['access-list ND extended permit icmp6 any6 any6', 'access-group ND in interface inside', 'access-group ND in interface outside'];
const ADDRESSES = { inside: '2001:db8:0:1::10', outside: '2001:db8:0:1::20' } as const;

async function lab6(...lines: string[]): Promise<AsaBridgeLab> {
  const lab = asaBridgeLab(...lines);
  for (const side of ['inside', 'outside'] as const) await lab.on(lab[side], `sudo ip -6 addr add ${ADDRESSES[side]}/64 dev eth0`);
  return lab;
}

const answers6 = async (lab: AsaBridgeLab, from: LinuxPC, to: string): Promise<boolean> => /1 received/.test(await lab.on(from, `ping -6 -c 1 -W 1 ${to}`));

async function knowEachOther(lab: AsaBridgeLab): Promise<void> {
  lab.type(...ND);
  expect(await answers6(lab, lab.inside, ADDRESSES.outside)).toBe(true);
  lab.type('no access-group ND in interface inside', 'no access-group ND in interface outside');
}

const packets6 = (frames: readonly EthernetFrame[]): { readonly frame: EthernetFrame; readonly packet: IPv6Packet; readonly icmp: string | undefined }[] =>
  frames.filter(({ etherType }) => etherType === ETHERTYPE_IPV6).map((frame) => ({ frame, packet: frame.payload as IPv6Packet, icmp: ((frame.payload as IPv6Packet).payload as ICMPv6Packet | undefined)?.icmpType }));

beforeEach(() => { restoreProductionDefaults(); });

describe('ASA bridge group: the IPv6 addresses', () => {
  it('a global address on the BVI gives each member its own link-local address, and the BVI none', () => {
    const lab = asaBridgeLab(...TRANSPARENT, 'interface bvi 1', BVI6, 'exit');
    const [bvi, member] = ['BVI1', 'GigabitEthernet0/0'].map((name) => lab.asa.getPort(name)!);
    expect(bvi.getLinkLocalIPv6()).toBeNull();
    expect(String(bvi.getGlobalIPv6())).toBe('2001:db8:0:1::1');
    expect(member.getLinkLocalIPv6()).not.toBeNull();
    expect(member.getGlobalIPv6()).toBeNull();
    lab.type('interface bvi 1', `no ${BVI6}`);
    expect(member.isIPv6Enabled()).toBe(false);
  });

  it('a member, the autoconfiguration and DHCP are refused, and ipv6 enable is global in transparent mode', () => {
    const lab = asaBridgeLab(...TRANSPARENT);
    lab.type('interface GigabitEthernet0/0');
    expect(lab.type('ipv6 address 2001:db8:0:1::5/64')).toContain(ASA_REFUSED);
    expect(lab.type('ipv6 address fe80::5 link-local')).toBe('');
    lab.type('interface bvi 1');
    expect(lab.type('ipv6 address autoconfig')).toContain(ASA_REFUSED);
    expect(lab.type('ipv6 address dhcp')).toContain(ASA_REFUSED);
    expect(lab.type('ipv6 address fe80::1 link-local')).toContain(ASA_REFUSED);
    lab.type('exit', 'ipv6 enable');
    expect(lab.asa.getPort('GigabitEthernet0/1')!.getLinkLocalIPv6()).not.toBeNull();
    expect(lab.type('show running-config ipv6')).toContain('ipv6 enable');
    lab.type('no ipv6 enable');
    expect(lab.asa.getPort('GigabitEthernet0/1')!.isIPv6Enabled()).toBe(false);
    expect(String(lab.asa.getPort('GigabitEthernet0/0')!.getLinkLocalIPv6())).toContain('fe80::5');
  });
});

describe('ASA bridge group: IPv6 between two members', () => {
  it('nothing crosses while the BVI has no IPv6 address, and the ASA says why', async () => {
    const lab = await lab6(...TRANSPARENT, ...ND, 'logging enable', 'logging buffered debugging');
    expect(await answers6(lab, lab.inside, ADDRESSES.outside)).toBe(false);
    expect(lab.type('show logging')).toMatch(/%ASA-6-322004: No management IP address configured for transparent firewall\. Dropping protocol icmp6 packet from inside:2001:db8:0:1::10\/0 to outside:ff02::1:ff00:20\/0/);
  });

  it('neighbor discovery crosses with an access rule only', async () => {
    const lab = await lab6(...TRANSPARENT, 'interface bvi 1', BVI6, 'exit');
    const received = framesReceivedOn(lab.outside, 'eth0');
    expect(await answers6(lab, lab.inside, ADDRESSES.outside)).toBe(false);
    expect(packets6(received).filter(({ frame }) => frame.srcMAC.equals(macOf(lab.inside)))).toEqual([]);
    lab.type(...ND);
    received.length = 0;
    expect(await answers6(lab, lab.inside, ADDRESSES.outside)).toBe(true);
    const [solicitation, request] = packets6(received).filter(({ frame }) => frame.srcMAC.equals(macOf(lab.inside)));
    expect(solicitation.icmp).toBe('neighbor-solicitation');
    expect([request.icmp, request.packet.hopLimit, request.frame.dstMAC.equals(macOf(lab.outside))]).toEqual(['echo-request', 64, true]);
  });

  it('unicast goes from the higher level to the lower one without a rule, and not the other way', async () => {
    const lab = await lab6(...TRANSPARENT, 'interface bvi 1', BVI6, 'exit');
    await knowEachOther(lab);
    expect(await answers6(lab, lab.inside, ADDRESSES.outside)).toBe(true);
    lab.clock.advance(5_000);
    expect(await answers6(lab, lab.outside, ADDRESSES.inside)).toBe(false);
    lab.type('access-list WEB extended permit ip any6 any6', 'access-group WEB in interface outside');
    expect(await answers6(lab, lab.outside, ADDRESSES.inside)).toBe(true);
  });

  it('a unicast frame to an unknown address is dropped, and the ASA looks for the neighbor', async () => {
    const lab = await lab6(...TRANSPARENT, 'interface bvi 1', BVI6, 'exit');
    await knowEachOther(lab);
    lab.type('clear mac-address-table');
    const received = framesReceivedOn(lab.outside, 'eth0');
    expect(await answers6(lab, lab.inside, ADDRESSES.outside)).toBe(false);
    expect(packets6(received).map(({ icmp, packet }) => [icmp, String(packet.sourceIP)])).toEqual([['neighbor-solicitation', '2001:db8:0:1::1']]);
    expect(lab.type('show asp drop')).toContain('(dst-l2_lookup-fail)');
    expect(await answers6(lab, lab.inside, ADDRESSES.outside)).toBe(true);
  });

  it('the ASA answers at the address of the BVI, with the MAC address of the BVI', async () => {
    const lab = await lab6(...TRANSPARENT, 'interface bvi 1', BVI6, 'exit');
    for (const host of [lab.inside, lab.outside]) {
      expect(await answers6(lab, host, '2001:db8:0:1::1')).toBe(true);
      expect((await lab.on(host, 'ip -6 neigh show 2001:db8:0:1::1')).toLowerCase()).toContain(lab.asa.getPort('BVI1')!.getMAC().toString().toLowerCase());
    }
    expect(lab.type('ping 2001:db8:0:1::20')).toContain('!!!!!');
  });
});

describe('ASA bridge group in routed mode: IPv6 through the BVI', () => {
  const ROUTED = (...bvi: string[]): string[] => [
    'interface bvi 1', BVI6, ...bvi,
    'interface GigabitEthernet0/0', 'nameif inside', 'bridge-group 1', 'no shutdown',
    'interface GigabitEthernet0/1', 'nameif outside', 'bridge-group 1', 'no shutdown',
    'interface GigabitEthernet0/2', 'nameif wan', 'ipv6 address 2001:db8:0:9::1/64', 'no shutdown', 'exit',
  ];
  const SERVER = '2001:db8:0:9::10';

  async function routed(...bvi: string[]): Promise<AsaBridgeLab> {
    const lab = await lab6(...ROUTED(...bvi));
    lab.dmz.configureInterface('eth0', new IPAddress('203.0.113.10'), new SubnetMask('255.255.255.0'));
    await lab.on(lab.dmz, `sudo ip -6 addr add ${SERVER}/64 dev eth0`);
    await lab.on(lab.dmz, 'sudo ip -6 route add default via 2001:db8:0:9::1');
    for (const host of [lab.inside, lab.outside]) await lab.on(host, 'sudo ip -6 route replace default via 2001:db8:0:1::1');
    return lab;
  }

  it('each member reaches the routed interface, and the level of the BVI decides', async () => {
    const lab = await routed('nameif lan', 'security-level 100');
    const received = framesReceivedOn(lab.dmz, 'eth0');
    expect(await answers6(lab, lab.inside, SERVER)).toBe(true);
    expect(await answers6(lab, lab.outside, SERVER)).toBe(true);
    expect(packets6(received).filter(({ icmp }) => icmp === 'echo-request').map(({ packet }) => packet.hopLimit)).toEqual([63, 63]);
    lab.clock.advance(120_000);
    expect(await answers6(lab, lab.dmz, ADDRESSES.inside)).toBe(false);
    lab.type('interface bvi 1', 'security-level 0', 'interface GigabitEthernet0/2', 'security-level 10', 'exit');
    expect(await answers6(lab, lab.inside, SERVER)).toBe(false);
    expect(await answers6(lab, lab.dmz, ADDRESSES.outside)).toBe(true);
  });

  it('a BVI without a name routes nothing', async () => {
    const lab = await routed();
    lab.type('access-list ANY extended permit ip any any', 'access-group ANY global');
    expect(await answers6(lab, lab.inside, SERVER)).toBe(false);
    expect(await answers6(lab, lab.dmz, ADDRESSES.inside)).toBe(false);
    expect(await answers6(lab, lab.inside, ADDRESSES.outside)).toBe(true);
  });

  it('the members advertise the prefix of the named BVI from their own link-local address', async () => {
    const lab = await routed('nameif lan');
    const received = framesReceivedOn(lab.inside, 'eth0');
    lab.clock.advance(210_000);
    const advertisement = packets6(received).find(({ icmp }) => icmp === 'router-advertisement')!;
    const member = lab.asa.getPort('GigabitEthernet0/0')!;
    expect(advertisement.packet.sourceIP.withScopeId(null).toString()).toBe(member.getLinkLocalIPv6()!.withScopeId(null).toString());
    const prefixes = ((advertisement.packet.payload as ICMPv6Packet).ndp as { options: { optionType: string; prefix?: unknown }[] }).options.filter(({ optionType }) => optionType === 'prefix-info');
    expect(prefixes.map(({ prefix }) => String(prefix))).toEqual(['2001:db8:0:1::']);
    lab.type('interface bvi 1', 'ipv6 nd suppress-ra', 'exit');
    received.length = 0;
    lab.clock.advance(210_000);
    expect(packets6(received).filter(({ icmp }) => icmp === 'router-advertisement')).toEqual([]);
    lab.type('interface GigabitEthernet0/0');
    expect(lab.type('ipv6 nd suppress-ra')).toContain(ASA_REFUSED);
  });

  it('a host may use the link-local address of its member as its gateway', async () => {
    const lab = await routed('nameif lan', 'security-level 100');
    const gateway = lab.asa.getPort('GigabitEthernet0/0')!.getLinkLocalIPv6()!.withScopeId(null).toString();
    await lab.on(lab.inside, `sudo ip -6 route replace default via ${gateway} dev eth0`);
    expect(await answers6(lab, lab.inside, SERVER)).toBe(true);
    expect(await answers6(lab, lab.inside, `${gateway}%eth0`)).toBe(true);
  });

  it('the static route names the BVI, never a member, and the configuration survives a reload', async () => {
    const lab = await routed('nameif lan', 'security-level 100');
    expect(lab.type('ipv6 route inside 2001:db8:5::/48 2001:db8:0:1::20')).toContain(ASA_REFUSED);
    expect(lab.type('ipv6 route lan 2001:db8:5::/48 2001:db8:0:1::20')).toBe('');
    expect(lab.type('show ipv6 route')).toMatch(/S +2001:db8:5::\/48 \[1\/0\]\n +via 2001:db8:0:1::20, lan/);
    lab.type('end', 'write memory');
    const before = lab.type('show running-config interface');
    expect(before).toContain(` ${BVI6}`);
    lab.type('reload noconfirm');
    lab.type('enable');
    expect(lab.type('show running-config interface')).toBe(before);
    expect(lab.asa.getPort('GigabitEthernet0/0')!.getLinkLocalIPv6()).not.toBeNull();
  });
});

describe('WITNESS', () => {
  it('without a bridge group the same ASA routes IPv6 between two interfaces', async () => {
    const lab = asaBridgeLab(
      'interface GigabitEthernet0/0', 'nameif inside', 'ipv6 address 2001:db8:0:1::1/64', 'no shutdown',
      'interface GigabitEthernet0/1', 'nameif outside', 'ipv6 address 2001:db8:0:9::1/64', 'no shutdown', 'exit');
    await lab.on(lab.inside, `sudo ip -6 addr add ${ADDRESSES.inside}/64 dev eth0`);
    await lab.on(lab.inside, 'sudo ip -6 route replace default via 2001:db8:0:1::1');
    await lab.on(lab.outside, 'sudo ip -6 addr add 2001:db8:0:9::10/64 dev eth0');
    await lab.on(lab.outside, 'sudo ip -6 route replace default via 2001:db8:0:9::1');
    expect(await answers6(lab, lab.inside, '2001:db8:0:9::10')).toBe(true);
  });
});
