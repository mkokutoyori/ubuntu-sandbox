/*
 * ASA multicast, second part: the filters of show mroute and show mfib, igmp forward interface, pim old-register-checksum,
 * multicast boundary ... filter-autorp, the source specific range, on real frames.
 * Authority: ASA command reference (show mroute, show mfib ..., clear mfib counters, igmp forward interface, multicast boundary,
 * pim old-register-checksum); layouts of a 9.x box in Cisco documents 217900 and 225838, which win over the older ones of the reference;
 * the refusal of PIM beside IGMP forwarding is captured in 217900 and 115804.
 * The checksum case sends UDP: the header and the message of an ICMP echo sum to zero, so both ways of summing its register agree.
 * On the previous sources the 11 cases fall.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { synthIpv4Bytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, type IPv4Packet } from '@/network/core/types';
import { internetChecksum } from '@/network/layers/transport/L4Checksum';
import type { IgmpPacket } from '@/network/igmp/types';
import { pimPayloadBytes } from '@/network/pim/PimWire';
import type { PimPacket } from '@/network/pim/types';
import { hostBehind } from '../../../support/asaTunnelLab';
import { E0, E1, E2, delivered, packetsSentOn, seconds, startMulticastLab, type, type Cli } from '../../../support/multicastLab';

const GROUP = '239.1.1.1';
const REFUSED = /ERROR: %/;
const CONCURRENT = '%Error: PIM-SM/Bidir and IGMP forwarding are not supported concurrently';

beforeEach(startMulticastLab);

async function firewall(name: string, inside: string, outside: string, ...settings: string[]): Promise<AsaFirewall> {
  const fw = new AsaFirewall('firewall-cisco', name, 0, 0);
  await type(fw, 'enable', 'configure terminal', `interface ${E0}`, 'nameif inside', `ip address ${inside} 255.255.255.0`, 'no shutdown', `interface ${E1}`, 'nameif outside', `ip address ${outside} 255.255.255.0`, 'no shutdown', 'exit',
    'access-list IN extended permit ip any any', 'access-group IN in interface outside', 'multicast-routing', ...settings);
  return fw;
}

async function router(name: string, addresses: Readonly<Record<string, string>>, ...lines: string[]): Promise<CiscoRouter> {
  const made = new CiscoRouter(name);
  const ports = Object.entries(addresses).flatMap(([port, address]) => [`interface ${port}`, `ip address ${address}`, 'ip pim sparse-mode', 'no shutdown', 'exit']);
  await type(made, 'enable', 'configure terminal', 'ip multicast-routing', ...ports, ...lines, 'end');
  return made;
}

const tail = async (device: Cli, line: string): Promise<string> => (await type(device, line)).replace(/^[\s\S]*?(Interface state: Interface, State\n+|Interface Counts: FS Pkt Count\/PS Pkt Count\n)/, '');

describe('the views of the multicast tables', () => {
  async function served(packets = 5) {
    const fw = await firewall('HQ', '10.1.0.1', '10.2.0.1', 'pim rp-address 10.1.0.1');
    const [sender, receiver] = [await hostBehind('SND', fw.getPort(E0)!, '10.1.0'), await hostBehind('RCV', fw.getPort(E1)!, '10.2.0')];
    await seconds(1);
    receiver.getIgmpHostAgent().join('eth0', GROUP);
    await seconds(2);
    if (packets > 0) expect(await delivered(fw, E1, sender, GROUP, packets, '-s 1000')).toBe(packets);
    return { fw, sender, receiver };
  }

  it('show mroute filters by group and source, sums up, counts, and keeps the pruned entries', async () => {
    const { fw, receiver } = await served();
    const star = new RegExp(`^\\(\\*, ${GROUP}\\), 00:00:\\d\\d/never, RP 10\\.1\\.0\\.1, flags: SCJ$`);
    const source = new RegExp(`^ {2}\\(10\\.1\\.0\\.10, ${GROUP}\\), 00:00:\\d\\d/00:03:\\d\\d, flags: ST$`);
    const summary = (await tail(fw, 'show mroute summary')).split('\n');
    expect(summary).toEqual([expect.stringMatching(star), expect.stringMatching(source)]);
    expect((await tail(fw, `show mroute ${GROUP} 10.1.0.10 summary`)).split('\n')).toEqual([expect.stringMatching(source)]);
    expect(await tail(fw, `show mroute ${GROUP} 10.1.0.10`)).toMatch(/^\(10\.1\.0\.10, 239\.1\.1\.1\)[^\n]+ST\n {2}Incoming interface: inside\n {2}RPF nbr: 10\.1\.0\.10\n {2}Inherited Outgoing interface list:\n {4}outside, Forward, 00:00:\d\d\/never$/);
    expect(await type(fw, 'show mroute count')).toBe(['IP Multicast Statistics', '2 routes, 1 groups, 1.00 average sources per group', 'Forwarding Counts: Pkt Count/Pkts per second/Avg Pkt Size/Kilobits per second', 'Other counts: Total/RPF failed/Other drops(OIF-null, rate-limit etc)',
      `Group: ${GROUP}`, '  RP-tree:', '   Forwarding: 0/0/0/0, Other: 0/0/0', '  Source: 10.1.0.10,', '   Forwarding: 5/0/1028/0, Other: 0/0/0', '  Tot. shown: Source count: 1, pkt count: 0'].join('\n'));
    for (const nothing of ['show mroute pruned', 'show mroute reserved', 'show mroute 239.9.9.9']) expect(await type(fw, nothing), nothing).toBe('No mroute entries found.');
    for (const line of ['show mroute 10.1.0.10', `show mroute ${GROUP} ${GROUP}`, 'show mroute count summary', 'show mroute zorglub']) expect(await type(fw, line), line).toMatch(REFUSED);
    receiver.getIgmpHostAgent().leave('eth0', GROUP);
    await seconds(3);
    expect(await tail(fw, 'show mroute pruned')).toMatch(/^\(10\.1\.0\.10, 239\.1\.1\.1\), 00:00:\d\d\/00:03:\d\d, flags: SPT\n {2}Incoming interface: inside\n {2}RPF nbr: 10\.1\.0\.10\n {2}Immediate Outgoing interface list:$/);
  });

  it('show mroute active and show mfib active keep the sources above the rate', async () => {
    const { fw } = await served();
    const listed = /^Active IP Multicast Sources - sending >= 2 kbps\nGroup: 239\.1\.1\.1, \(\?\)\n {3}Source: 10\.1\.0\.10 \(\?\)\n {5}Rate: \d+ pps\/\d+ kbps\(1sec\), \d+ kbps\(last \d+ secs\), \d+ kbps\(life avg\)$/;
    for (const line of ['show mroute active 2', `show mroute ${GROUP} active 2`, `show mroute ${GROUP} 10.1.0.10 active 2`, 'show mfib active 2', `show mfib ${GROUP} active 2`]) expect(await type(fw, line), line).toMatch(listed);
    expect(await type(fw, 'show mfib active 900')).toBe('Active IP Multicast Sources - sending >= 900 kbps');
    expect(await type(fw, 'show mfib active')).toMatch(/^Active IP Multicast Sources - sending >= 4 kbps/);
    await type(fw, 'names', 'name 10.1.0.10 camera');
    expect(await type(fw, 'show mfib active 2')).toContain('Source: 10.1.0.10 (camera)');
  });

  it('show mfib gives each entry its interfaces and its counters, and clear mfib counters starts them again', async () => {
    const { fw } = await served();
    const entry = (forwarded: string, sent: string): string => [`(*,${GROUP}) Flags: C K`, '   Forwarding: 0/0/0/0, Other: 0/0/0', '   outside Flags: F NS', '     Pkts: 0/0', `(10.1.0.10,${GROUP}) Flags: K`, `   Forwarding: ${forwarded}, Other: 0/0/0`, '   inside Flags: A', '   outside Flags: F NS', `     Pkts: ${sent}`].join('\n');
    expect(await tail(fw, `show mfib ${GROUP}`)).toBe(entry('5/0/1028/0', '5/0'));
    expect(await tail(fw, 'show mfib')).toBe([...['224.0.1.39) Flags: S K', '224.0.1.40) Flags: S K', '232.0.0.0/8) Flags: K'].flatMap((line) => [`(*,${line}`, '   Forwarding: 0/0/0/0, Other: 0/0/0']), entry('5/0/1028/0', '5/0')].join('\n'));
    expect((await type(fw, 'show mfib count')).split('\n')[1]).toBe('8 routes, 4 groups, 0.25 average sources per group');
    expect((await type(fw, `show mfib ${GROUP} count`)).split('\n').slice(4)).toEqual([`Group: ${GROUP}`, '  RP-tree:', '   Forwarding: 0/0/0/0, Other: 0/0/0', '  Source: 10.1.0.10,', '   Forwarding: 5/0/1028/0, Other: 0/0/0', '  Tot. shown: Source count: 1, pkt count: 0']);
    await type(fw, 'clear mfib counters');
    expect(await tail(fw, `show mfib ${GROUP}`)).toBe(entry('0/0/0/0', '0/0'));
  });

  it('show mfib answers from user EXEC: status, interface, summary, reserved', async () => {
    const { fw } = await served(0);
    await type(fw, 'end', 'disable');
    const status = ['IP Multicast Forwarding (MFIB) status:', '    Configuration Status: enabled', '    Operational Status: running'];
    expect(await type(fw, 'show mfib status')).toBe(status.join('\n'));
    expect(await type(fw, 'show mfib interface outside')).toBe([...status, 'MFIB interface       status    CEF-based output', '                            [configured,available]', '             outside   up   [        no,       no]'].join('\n'));
    expect(await type(fw, 'show mfib summary')).toBe(['IPv6 MFIB summary:', '  7      total entries [0 (S,G), 4 (*,G), 3 (*,G/m)]', '  2      total MFIB interfaces'].join('\n'));
    expect(await tail(fw, 'show mfib reserved')).toBe(['(*,224.0.0.0/4) Flags: C K', '   Forwarding: 0/0/0/0, Other: 0/0/0', '(*,224.0.0.0/24) Flags: K', '   Forwarding: 0/0/0/0, Other: 0/0/0', '(*,224.0.0.1) Flags:', '   Forwarding: 0/0/0/0, Other: 0/0/0', '   inside Flags: IC', '   outside Flags: IC'].join('\n'));
    for (const line of ['show mfib cluster', 'show mfib interface nowhere', 'show mfib status zorglub', 'show mroute']) expect(await type(fw, line), line).toMatch(REFUSED);
  });

  it('keeps the source specific range out of the tables and counts what it drops', async () => {
    const { fw, sender, receiver } = await served(0);
    receiver.getIgmpHostAgent().join('eth0', '232.4.4.4');
    await seconds(2);
    expect(await delivered(fw, E1, sender, '232.4.4.4')).toBe(0);
    expect(await type(fw, 'show mroute 232.4.4.4')).toBe('No mroute entries found.');
    expect(await tail(fw, 'show mfib 232.0.0.0/8')).toMatch(REFUSED);
    expect(await tail(fw, 'show mfib')).toContain('(*,232.0.0.0/8) Flags: K\n   Forwarding: 0/0/0/0, Other: 2/0/2');
  });

  it('maps the groups as a 9.x box prints them, the learned rendezvous point before the typed one', async () => {
    const { fw } = await served(0);
    const rows = async (): Promise<string[]> => (await type(fw, 'show pim group-map')).split('\n');
    expect(await rows()).toEqual(['Group Range         Proto   Client   Groups RP address      Info', '224.0.1.39/32*      DM      static   0      0.0.0.0', '224.0.1.40/32*      DM      static   0      0.0.0.0', '224.0.0.0/24*       L-Local static   1      0.0.0.0',
      '232.0.0.0/8*        SSM     config   0      0.0.0.0', '224.0.0.0/4*        SM      config   1      10.1.0.1        RPF: Tunnel0,10.1.0.1 (us)', '224.0.0.0/4         SM      static   0      0.0.0.0         RPF: ,0.0.0.0']);
    const peer = await router('R3', { [E0]: '10.4.0.2 255.255.255.0' }, `ip pim bsr-candidate ${E0} 30 10`, `ip pim rp-candidate ${E0}`);
    new Cable('dmz').connect(fw.getPort(E2)!, peer.getPort(E0)!);
    await type(fw, 'enable', 'configure terminal', `interface ${E2}`, 'nameif dmz', 'security-level 50', 'ip address 10.4.0.1 255.255.255.0', 'no shutdown', 'exit');
    await seconds(70);
    expect((await rows()).slice(5, 7)).toEqual(['224.0.0.0/4*        SM      BSR      1      10.4.0.2        RPF: dmz,10.4.0.2', '224.0.0.0/4         SM      config   0      10.1.0.1        RPF: Tunnel0,10.1.0.1 (us)']);
  });
});

describe('igmp forward interface', () => {
  async function stub() {
    const fw = await firewall('HQ', '10.1.0.1', '10.2.0.1', 'route outside 0.0.0.0 0.0.0.0 10.2.0.2', `interface ${E1}`, 'no pim', `interface ${E0}`, 'no pim', 'igmp forward interface outside', 'exit');
    const up = await router('R1', { [E0]: '10.2.0.2 255.255.255.0', [E1]: '10.3.0.1 255.255.255.0' }, 'ip pim rp-address 10.2.0.2');
    new Cable('up').connect(fw.getPort(E1)!, up.getPort(E0)!);
    const [member, sender] = [await hostBehind('RCV', fw.getPort(E0)!, '10.1.0'), await hostBehind('SND', up.getPort(E1)!, '10.3.0')];
    await seconds(3);
    return { fw, up, member, sender };
  }

  it('repeats the reports and the leaves of the hosts upstream, with its own address, and the group comes down', async () => {
    const { fw, up, member, sender } = await stub();
    const sent = packetsSentOn(fw, E1);
    const messages = (): string[] => sent().filter(({ protocol }) => protocol === 2).map(({ sourceIP, payload }) => `${sourceIP.toString()} ${(payload as IgmpPacket).messageType} ${(payload as IgmpPacket).groupAddress}`).filter((message) => message.endsWith(GROUP));
    member.getIgmpHostAgent().join('eth0', GROUP);
    await seconds(2);
    expect(new Set(messages())).toEqual(new Set([`10.2.0.1 v2-membership-report ${GROUP}`]));
    expect(await type(up, 'show ip igmp groups')).toMatch(new RegExp(`\n${GROUP} .*10\\.2\\.0\\.1$`));
    expect(await delivered(fw, E0, sender, GROUP)).toBe(2);
    expect(await tail(fw, `show mfib ${GROUP}`)).toMatch(/^\(\*,239\.1\.1\.1\) Flags: S K\n {3}Forwarding: 0\/0\/0\/0, Other: 0\/0\/0\n {3}inside Flags: F\n {5}Pkts: 0\/0\n\(10\.3\.0\.10,239\.1\.1\.1\) Flags: K\n {3}Forwarding: 2\/\d+\/84\/\d+, Other: 0\/0\/0\n {3}outside Flags: A\n {3}inside Flags: F\n {5}Pkts: 2\/0$/);
    expect(await type(fw, 'show igmp interface inside')).toContain('\n  Cumulative IGMP activity: 1 joins, 0 leaves\n  IGMP forwarding on interface outside\n');
    member.getIgmpHostAgent().leave('eth0', GROUP);
    await seconds(3);
    expect(messages().at(-1)).toBe(`10.2.0.1 leave-group ${GROUP}`);
    expect(await delivered(fw, E0, sender, GROUP)).toBe(0);
  });

  it('is refused beside a rendezvous point, towards itself, and follows the name of the interface', async () => {
    const { fw } = await stub();
    expect(await type(fw, 'pim rp-address 10.2.0.2')).toBe(CONCURRENT);
    expect(await type(fw, 'pim bsr-candidate inside')).toBe(CONCURRENT);
    for (const line of ['igmp forward interface inside', 'igmp forward interface nowhere', 'no igmp forward interface inside']) expect(await type(fw, `interface ${E0}`, line), line).toMatch(REFUSED);
    await type(fw, `interface ${E1}`, 'nameif wan', 'exit');
    expect(await type(fw, `show running-config interface ${E0}`)).toMatch(/\n igmp forward interface wan$/m);
    await type(fw, `interface ${E0}`, 'no igmp forward interface wan', 'exit');
    expect(await type(fw, 'pim rp-address 10.2.0.2')).toBe('');
    expect(await type(fw, `interface ${E0}`, 'igmp forward interface wan')).toBe(CONCURRENT);
  });
});

describe('pim old-register-checksum', () => {
  it('sums the whole register: another ASA refuses it as soon as the two sums differ', async () => {
    const near = await firewall('NEAR', '10.1.0.1', '10.2.0.1', 'route outside 0.0.0.0 0.0.0.0 10.2.0.2', 'pim rp-address 10.2.0.2', 'pim old-register-checksum');
    const far = await firewall('FAR', '10.3.0.1', '10.2.0.2', 'route outside 0.0.0.0 0.0.0.0 10.2.0.1', 'pim rp-address 10.2.0.2');
    new Cable('mid').connect(near.getPort(E1)!, far.getPort(E1)!);
    const [sender, receiver] = [await hostBehind('SND', near.getPort(E0)!, '10.1.0'), await hostBehind('RCV', far.getPort(E0)!, '10.3.0')];
    await seconds(35);
    receiver.getIgmpHostAgent().join('eth0', GROUP);
    await seconds(2);
    const [sent, received] = [packetsSentOn(near, E1), packetsSentOn(far, E0)];
    const registers = (): number[][] => sent().map(({ payload }: IPv4Packet) => payload as PimPacket).filter((packet) => packet?.type === 'pim' && packet.register !== undefined && !packet.register.isNull).map((packet) => pimPayloadBytes(packet, synthIpv4Bytes));
    const datagram = async (): Promise<number> => {
      const before = received().length;
      sender.sendUdpDatagram({ destination: new IPAddress(GROUP), destinationPort: 5000, sourcePort: 40000, payload: 'video', payloadBytes: 5, ttl: 8 });
      await seconds(2);
      return received().slice(before).filter(({ destinationIP, protocol }) => destinationIP.toString() === GROUP && protocol === 17).length;
    };
    expect(await type(near, 'show running-config pim')).toBe('pim old-register-checksum\npim rp-address 10.2.0.2');
    expect(await datagram()).toBe(0);
    expect(registers().map((bytes) => [internetChecksum(bytes), internetChecksum(bytes.slice(0, 8)) === 0])).toEqual([[0, false]]);
    expect(await type(far, 'show pim traffic')).toMatch(/\nRegister +0 +0\n[^]*\nBad Checksums +1\n/);
    await type(near, 'no pim old-register-checksum');
    expect(await datagram()).toBe(1);
    expect(internetChecksum(registers().at(-1)!.slice(0, 8))).toBe(0);
    expect(await type(far, 'show pim traffic')).toMatch(/\nRegister +1 +0\n[^]*\nBad Checksums +1\n/);
  });
});

describe('multicast boundary ... filter-autorp', () => {
  async function between() {
    const fw = await firewall('HQ', '10.1.0.1', '10.2.0.1', 'route inside 1.1.1.1 255.255.255.255 10.1.0.2', 'route outside 2.2.2.2 255.255.255.255 10.2.0.2', 'access-list B standard deny 239.128.0.0 255.128.0.0', 'access-list B standard permit 224.0.0.0 240.0.0.0');
    const candidate = await router('R1', { Loopback0: '1.1.1.1 255.255.255.255', [E0]: '10.1.0.2 255.255.255.0' }, 'ip route 0.0.0.0 0.0.0.0 10.1.0.1', 'access-list 5 permit 239.0.0.0 0.255.255.255', 'access-list 5 permit 225.0.0.0 0.255.255.255', 'ip pim send-rp-announce Loopback0 scope 16 group-list 5');
    const agent = await router('R2', { Loopback0: '2.2.2.2 255.255.255.255', [E0]: '10.2.0.2 255.255.255.0' }, 'ip route 0.0.0.0 0.0.0.0 10.2.0.1', 'ip pim send-rp-discovery Loopback0 scope 16');
    new Cable('in').connect(fw.getPort(E0)!, candidate.getPort(E0)!);
    new Cable('out').connect(fw.getPort(E1)!, agent.getPort(E0)!);
    return { fw, candidate, agent };
  }
  const ranges = async (device: Cli): Promise<string[]> => [...(await type(device, 'show ip pim rp mapping')).matchAll(/^Group\(s\) (\S+)$/gm)].map(([, range]) => range);

  it('without the keyword every Auto-RP message crosses the ASA, whatever the list denies', async () => {
    const { fw, candidate, agent } = await between();
    await type(fw, 'access-list NONE standard deny any4', `interface ${E1}`, 'multicast boundary NONE', 'exit');
    await seconds(130);
    expect(await ranges(agent)).toEqual(['225.0.0.0/8', '239.0.0.0/8']);
    expect(await ranges(candidate)).toEqual(['225.0.0.0/8', '239.0.0.0/8']);
    expect(await type(candidate, 'show ip pim rp mapping')).toContain('  RP 1.1.1.1 (?), v2v1\n    Info source: 2.2.2.2 (?), elected via Auto-RP\n');
    expect(await tail(fw, 'show mfib 224.0.1.39')).toMatch(/^\(\*,224\.0\.1\.39\) Flags: S K\n {3}Forwarding: [1-9]\d*\/\d+\/54\/\d+, Other: 0\/0\/0\n {3}outside Flags: F\n {5}Pkts: 0\/[1-9]/);
  });

  it('with the keyword a range that the list does not wholly permit is taken out of the message', async () => {
    const { fw, candidate, agent } = await between();
    await type(fw, `interface ${E1}`, 'multicast boundary B filter-autorp', 'exit');
    expect(await type(fw, `show running-config interface ${E1}`)).toMatch(/\n multicast boundary B filter-autorp$/m);
    await seconds(130);
    expect(await ranges(agent)).toEqual(['225.0.0.0/8']);
    expect(await ranges(candidate)).toEqual(['225.0.0.0/8']);
    await type(fw, 'access-list ALL standard permit 224.0.0.0 248.0.0.0', 'access-list ALL standard permit 232.0.0.0 248.0.0.0', `interface ${E1}`, 'multicast boundary ALL filter-autorp', 'exit');
    await seconds(70);
    expect(await ranges(agent)).toEqual(['225.0.0.0/8', '239.0.0.0/8']);
    await type(fw, 'access-list NONE standard deny any4', `interface ${E1}`, 'multicast boundary NONE filter-autorp', 'exit');
    await seconds(250);
    expect(await ranges(agent)).toEqual([]);
    expect(await type(fw, `interface ${E1}`, 'no multicast boundary B')).toMatch(REFUSED);
    await type(fw, 'no multicast boundary NONE filter-autorp', 'exit');
    expect(await type(fw, `show running-config interface ${E1}`)).not.toContain('boundary');
  });
});
