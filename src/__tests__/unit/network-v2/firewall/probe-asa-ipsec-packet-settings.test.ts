/*
 * The IPsec settings of an ASA that change the packets themselves, read on the outside wire: the DF bit of the outer header (per interface and per
 * crypto map entry), the point of fragmentation, NAT traversal refused by an entry, the dummy packets of traffic flow confidentiality, and the
 * validation of the ICMP errors that come out of a tunnel.
 * Authority: ASA command reference (crypto ipsec df-bit, crypto ipsec fragmentation, crypto map / crypto dynamic-map set df-bit, set nat-t-disable,
 * set tfc-packets, set validate-icmp-errors); RFC 4303 section 2.6 for the dummy packets, RFC 4301 section 6 for the ICMP errors.
 * On the previous sources 9 of the 10 cases fall; the witness (the DF bit copied from the packet, the documented default) passes either way.
 */
import { describe, expect, it } from 'vitest';
import { __setDefaultScheduler, VirtualTimeScheduler } from '@/events/Scheduler';
import { createIPv4Packet, IP_PROTO_ESP, IP_PROTO_ICMP, IP_PROTO_UDP, IPAddress, type ICMPPacket, type IPv4Packet } from '@/network/core/types';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import type { Equipment } from '@/network/equipment/Equipment';
import { framesSentOn } from '../../../support/wireWatch';
import { asaSite, IKEV1, IKEV2, joinOutside, LEFT, reaches, resetLab, RIGHT, twoSites, type AsaSite } from '../../../support/asaTunnelLab';
import { forgetTunnels, OUTSIDE, type } from '../../../support/asaCertificateLab';

const REFUSED = /ERROR: %/;
const DONT_FRAGMENT = 0b010;

function outerPackets(site: AsaSite): () => IPv4Packet[] {
  const frames = framesSentOn(site.fw as unknown as Equipment, OUTSIDE);
  return () => frames.splice(0).map((frame) => frame.payload as IPv4Packet).filter((packet) => packet?.type === 'ipv4' && packet.protocol === IP_PROTO_ESP);
}

async function tunnel(...settings: string[]) {
  const lab = await twoSites();
  lab.left.run(...IKEV1(LEFT.peer), ...settings);
  lab.right.run(...IKEV1(RIGHT.peer));
  expect(await reaches(lab.left.host, '10.2.2.10')).toBe(true);
  return { ...lab, sent: outerPackets(lab.left) };
}

const ping = (site: AsaSite, discovery: 'do' | 'dont', size: number): Promise<string> => site.host.executeCommand(`ping -c 1 -W 1 -M ${discovery} -s ${size} 10.2.2.10`);

describe('the DF bit of the outer header', () => {
  it('witness: is copied from the packet', async () => {
    const { left, sent } = await tunnel();
    sent();
    await ping(left, 'do', 100);
    await ping(left, 'dont', 100);
    expect(sent().map(({ flags }) => flags & DONT_FRAGMENT)).toEqual([DONT_FRAGMENT, 0]);
  });

  it.each([['crypto ipsec df-bit set-df outside', 'do dont', [DONT_FRAGMENT, DONT_FRAGMENT]], ['crypto ipsec df-bit clear-df outside', 'do dont', [0, 0]],
    ['crypto map CMAP 10 set df-bit clear-df', 'do dont', [0, 0]]] as const)('%s decides', async (line, discoveries, expected) => {
    const { left, sent } = await tunnel(line);
    sent();
    for (const discovery of discoveries.split(' ')) await ping(left, discovery as 'do', 100);
    expect(sent().map(({ flags }) => flags & DONT_FRAGMENT)).toEqual(expected);
    expect(left.run('show running-config crypto')).toContain(line);
  });

  it('the crypto map entry prevails over the interface', async () => {
    const { left, sent } = await tunnel('crypto ipsec df-bit clear-df outside', 'crypto map CMAP 10 set df-bit set-df');
    sent();
    await ping(left, 'dont', 100);
    expect(sent().map(({ flags }) => flags & DONT_FRAGMENT)).toEqual([DONT_FRAGMENT]);
    left.run('no crypto map CMAP 10 set df-bit', 'no crypto ipsec df-bit clear-df outside');
    forgetTunnels(left);
    await reaches(left.host, '10.2.2.10');
    sent();
    await ping(left, 'do', 100);
    expect(sent().map(({ flags }) => flags & DONT_FRAGMENT)).toEqual([DONT_FRAGMENT]);
    expect(left.run('show running-config crypto')).not.toContain('df-bit');
  });
});

describe('fragmentation', () => {
  it('cuts before the encryption, or after it when asked', async () => {
    const { left, sent } = await tunnel();
    sent();
    expect(await ping(left, 'dont', 1460)).toContain(' 0% packet loss');
    const whole = sent();
    expect([whole.length, whole.filter(({ fragmentOffset, flags }) => fragmentOffset > 0 || (flags & 0b100) !== 0).length]).toEqual([2, 0]);
    left.run('crypto ipsec fragmentation after-encryption outside');
    await ping(left, 'dont', 1460);
    expect(sent().filter(({ fragmentOffset, flags }) => fragmentOffset > 0 || (flags & 0b100) !== 0)).toHaveLength(2);
    left.run('interface GigabitEthernet0/1', 'nameif wan', 'exit');
    expect(left.run('show running-config crypto')).toContain('crypto ipsec fragmentation after-encryption wan');
  });
});

describe('NAT traversal', () => {
  async function behindNat(...settings: string[]) {
    resetLab();
    const left = await asaSite('ASA1', { ...LEFT, peer: '203.0.113.2' });
    const right = await asaSite('ASA2', { ...RIGHT, outside: '198.51.100.2', peer: '198.51.100.1' });
    const router = new CiscoRouter('NAT');
    joinOutside(left.fw.getPort(OUTSIDE)!, router.getPort('GigabitEthernet0/0')!);
    joinOutside(right.fw.getPort(OUTSIDE)!, router.getPort('GigabitEthernet0/1')!);
    await type(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 203.0.113.2 255.255.255.0', 'ip nat inside', 'no shutdown', 'interface GigabitEthernet0/1', 'ip address 198.51.100.1 255.255.255.0',
      'ip nat outside', 'no shutdown', 'exit', 'access-list 1 permit 203.0.113.0 0.0.0.255', 'ip nat inside source list 1 interface GigabitEthernet0/1 overload', 'end');
    left.run(...IKEV2('198.51.100.2'), ...settings);
    right.run(...IKEV2('198.51.100.1'));
    const frames = framesSentOn(left.fw as unknown as Equipment, OUTSIDE);
    const reached = await reaches(left.host, '10.2.2.10');
    const protocols = new Set(frames.map((frame) => frame.payload as IPv4Packet).filter((packet) => packet?.type === 'ipv4' && ((packet.payload as { destinationPort?: number }).destinationPort ?? 0) !== 500).map(({ protocol }) => protocol));
    return { left, reached, protocols };
  }

  it('wraps ESP in UDP behind a translator, unless the entry refuses it', async () => {
    const wrapped = await behindNat();
    expect([wrapped.reached, [...wrapped.protocols]]).toEqual([true, [IP_PROTO_UDP]]);
    const bare = await behindNat('crypto map CMAP 10 set nat-t-disable');
    expect([bare.protocols.has(IP_PROTO_ESP), bare.left.fw.getIpsecEngine().getIPSecSAs('198.51.100.2').some(({ natT }) => natT)]).toEqual([true, false]);
    expect(bare.left.run('show running-config crypto map')).toContain('crypto map CMAP 10 set nat-t-disable');
  });
});

describe('traffic flow confidentiality', () => {
  it('sends dummy packets that the peer throws away and that keep no session alive', async () => {
    const clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
    const { left, right } = await twoSites();
    left.run(...IKEV1(LEFT.peer), 'crypto map CMAP 10 set tfc-packets burst 3 payload-size 512 timeout 10', 'group-policy DfltGrpPolicy attributes', 'vpn-idle-timeout 2', 'exit');
    right.run(...IKEV1(RIGHT.peer));
    expect(await clock.advanceUntilSettled(reaches(left.host, '10.2.2.10'))).toBe(true);
    const sent = outerPackets(left);
    const delivered = framesSentOn(right.fw as unknown as Equipment, 'GigabitEthernet0/0');
    const received = (): number => right.fw.getIpsecEngine().getIPSecSAs(RIGHT.peer)[0].pktsDecaps;
    const before = received();
    clock.advance(10_500);
    const dummies = sent();
    expect(dummies).toHaveLength(3);
    expect(dummies.every(({ totalLength }) => totalLength > 512)).toBe(true);
    expect([received() - before, delivered.filter(({ etherType }) => etherType === 0x0800).length]).toEqual([3, 0]);
    expect(left.run('show running-config crypto map')).toContain('set tfc-packets burst 3 payload-size 512 timeout 10');
    clock.advance(3 * 60_000);
    expect(left.fw.getIpsecEngine().getIPSecSAs(LEFT.peer)).toHaveLength(0);
    sent();
    clock.advance(60_000);
    expect(sent()).toHaveLength(0);
  });
});

describe('ICMP errors that come out of a tunnel', () => {
  it('are refused when they do not speak of a protected packet', async () => {
    const { left, right } = await tunnel('crypto map CMAP 10 set validate-icmp-errors');
    const [inside, outside] = [new IPAddress('10.1.1.10'), new IPAddress('10.2.2.10')];
    const error = (about: IPv4Packet): IPv4Packet => createIPv4Packet(outside, inside, IP_PROTO_ICMP, 64, { type: 'icmp', icmpType: 'destination-unreachable', code: 1, id: 0, sequence: 0, dataSize: 28, originalPacket: about } as unknown as ICMPPacket, 36);
    const engines = [left, right].map(({ fw }) => fw.getIpsecEngine());
    const opened = (about: IPv4Packet): boolean => {
      const packet = error(about);
      const [sealed] = engines[1].processOutbound(packet, OUTSIDE, engines[1].findMatchingCryptoEntry(packet, OUTSIDE)!)!;
      return engines[0].processInboundESP(sealed) !== null;
    };
    const about = (to: string): IPv4Packet => createIPv4Packet(inside, new IPAddress(to), IP_PROTO_UDP, 64, { type: 'udp' }, 8);
    expect([opened(about('10.2.2.10')), opened(about('8.8.8.8'))]).toEqual([true, false]);
    left.run('no crypto map CMAP 10 set validate-icmp-errors');
    forgetTunnels(left, right);
    await reaches(left.host, '10.2.2.10');
    expect(opened(about('8.8.8.8'))).toBe(true);
  });
});

describe('the settings in a dynamic map and their refusals', () => {
  it('serve an unknown peer, and wrong values are refused', async () => {
    const { left, right } = await twoSites();
    const lines = ['set nat-t-disable', 'set df-bit set-df', 'set tfc-packets burst auto payload-size auto timeout auto', 'set validate-icmp-errors'];
    left.run(...IKEV1('203.0.113.77').filter((line) => !line.startsWith('crypto map')), 'tunnel-group DefaultL2LGroup ipsec-attributes', 'ikev1 pre-shared-key Secret123', 'exit', 'crypto dynamic-map DYN 5 set ikev1 transform-set TS', ...lines.map((line) => `crypto dynamic-map DYN 5 ${line}`), 'crypto map CMAP 65000 ipsec-isakmp dynamic DYN', 'crypto map CMAP interface outside');
    right.run(...IKEV1(RIGHT.peer));
    expect(await reaches(right.host, '10.1.1.10')).toBe(true);
    const sent = outerPackets(left);
    await right.host.executeCommand('ping -c 1 -W 1 -M dont -s 100 10.1.1.10');
    expect(sent().map(({ flags }) => flags & DONT_FRAGMENT)).toEqual([DONT_FRAGMENT]);
    const shown = left.run('show running-config crypto dynamic-map').split('\n');
    for (const line of lines) expect(shown).toContain(`crypto dynamic-map DYN 5 ${line}`);
    for (const line of ['crypto ipsec df-bit wrong outside', 'crypto ipsec df-bit set-df nowhere', 'crypto ipsec fragmentation outside', 'crypto dynamic-map DYN 5 set df-bit wrong', 'crypto dynamic-map DYN 5 set tfc-packets burst 0', 'no crypto ipsec df-bit set-df outside']) {
      expect(left.run(line), line).toMatch(REFUSED);
    }
  });
});
