/*
 * Multicast routing of the ASA: IGMP, PIM sparse mode, static multicast routes, on real frames.
 * Authority: ASA command reference (multicast-routing, igmp ..., pim ..., mroute, multicast boundary, show igmp groups, show
 * igmp interface, show igmp traffic, show mroute, show pim interface, neighbor, group-map, topology, bsr-router).
 * The views are pinned on the 9.x captures of Cisco documents 217900 and 225838, which win over the older layouts of the reference.
 * On the previous sources every case falls but the witness (without multicast-routing the group does not cross).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import type { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import type { IPv4Packet } from '@/network/core/types';
import type { Equipment } from '@/network/equipment/Equipment';
import { hostBehind } from '../../../support/asaTunnelLab';
import { delivered as pinged, seconds, startMulticastLab, type } from '../../../support/multicastLab';
import { framesSentOn } from '../../../support/wireWatch';

const REFUSED = /ERROR: %/;
const GROUP = '239.1.1.1';
const [INSIDE, OUTSIDE] = ['GigabitEthernet0/0', 'GigabitEthernet0/1'];

beforeEach(startMulticastLab);

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const sender = await hostBehind('SND', fw.getPort(INSIDE)!, '10.1.0');
  const receiver = await hostBehind('RCV', fw.getPort(OUTSIDE)!, '10.2.0');
  await type(fw, 'enable', 'configure terminal', `interface ${INSIDE}`, 'nameif inside', 'ip address 10.1.0.1 255.255.255.0', 'no shutdown', `interface ${OUTSIDE}`, 'nameif outside', 'ip address 10.2.0.1 255.255.255.0', 'no shutdown', 'exit', ...settings);
  await seconds(1);
  return { fw, sender, receiver };
}

const RP = ['multicast-routing', 'pim rp-address 10.1.0.1'];

const delivered = (fw: AsaFirewall, sender: LinuxPC, group = GROUP, port = OUTSIDE): Promise<number> => pinged(fw, port, sender, group);

describe('IGMP on the ASA', () => {
  it('witness: without multicast-routing the group stays on its segment', async () => {
    const { fw, sender, receiver } = await lab();
    receiver.getIgmpHostAgent().join('eth0', GROUP);
    expect(await delivered(fw, sender)).toBe(0);
  });

  it('forwards the group to the members only, until they leave', async () => {
    const { fw, sender, receiver } = await lab(...RP);
    expect(await delivered(fw, sender)).toBe(0);
    receiver.getIgmpHostAgent().join('eth0', GROUP);
    await seconds(5);
    expect(await type(fw, 'show igmp groups')).toMatch(new RegExp(`^IGMP Connected Group Membership\nGroup Address +Interface +Uptime +Expires +Last Reporter\n${GROUP} +outside +00:00:05 +00:04:1\\d +10\\.2\\.0\\.10$`));
    expect(await delivered(fw, sender)).toBe(2);
    const routes = await type(fw, 'show mroute');
    expect(routes).toMatch(new RegExp(`\\(\\*, ${GROUP}\\), 00:00:\\d\\d/never, RP 10\\.1\\.0\\.1, flags: SCJ\n  Incoming interface: Tunnel0\n  RPF nbr: 10\\.1\\.0\\.1\n  Immediate Outgoing interface list:\n    outside, Forward, 00:00:\\d\\d/never\n\n\\(10\\.1\\.0\\.10, ${GROUP}\\), 00:00:\\d\\d/00:03:\\d\\d, flags: ST\n  Incoming interface: inside\n  RPF nbr: 10\\.1\\.0\\.10\n  Inherited Outgoing interface list:\n    outside, Forward, 00:00:\\d\\d/never$`));
    receiver.getIgmpHostAgent().leave('eth0', GROUP);
    await seconds(3);
    expect(await delivered(fw, sender)).toBe(0);
  });

  it('holds the hosts to the access group and to the limit', async () => {
    const { fw, receiver } = await lab(...RP, 'access-list JOIN standard permit host 239.1.1.1', 'access-list JOIN standard permit host 239.1.1.2', `interface ${OUTSIDE}`, 'igmp access-group JOIN', 'igmp limit 1', 'exit');
    for (const group of ['239.9.9.9', GROUP, '239.1.1.2']) receiver.getIgmpHostAgent().join('eth0', group);
    await seconds(2);
    const groups = await type(fw, 'show igmp groups');
    expect(groups).toContain(GROUP);
    expect(groups).not.toContain('239.9.9.9');
    expect(groups).not.toContain('239.1.1.2');
  });

  it('forwards a static group, joins another, and asks for the interval set', async () => {
    const { fw, sender } = await lab(...RP, `interface ${OUTSIDE}`, `igmp static-group ${GROUP}`, 'igmp join-group 239.2.2.2', 'igmp query-interval 60', 'exit');
    expect(await delivered(fw, sender)).toBe(2);
    expect(await type(fw, 'show mroute 239.2.2.2')).toContain('flags: SCLJ');
    expect(await type(fw, 'show igmp interface outside')).toBe(['outside is up, line protocol is up', '  Internet address is 10.2.0.1/24', '  IGMP is enabled on interface', '  Current IGMP version is 2', '  IGMP query interval is 60 seconds',
      '  IGMP querier timeout is 255 seconds', '  IGMP max query response time is 10 seconds', '  Last member query response interval is 1 seconds', '  Inbound IGMP access group is:', '  IGMP limit is 500, currently active joins: 0',
      '  Cumulative IGMP activity: 2 joins, 0 leaves', '  IGMP querying router is 10.2.0.1 (this system)'].join('\n'));
    await type(fw, 'clear igmp traffic');
    await seconds(180);
    expect(/\nQueries +0 +(\d+)\n/.exec(await type(fw, 'show igmp traffic'))?.[1]).toBe('5');
  });

  it('applies the access rules and the levels to the group', async () => {
    const { fw, receiver } = await lab(...RP, `interface ${INSIDE}`, `igmp static-group ${GROUP}`, 'exit');
    expect(await delivered(fw, receiver, GROUP, INSIDE)).toBe(0);
    await type(fw, `access-list IN extended permit icmp any host ${GROUP}`, 'access-group IN in interface outside');
    expect(await delivered(fw, receiver, GROUP, INSIDE)).toBe(2);
    await type(fw, 'access-list LOCAL standard deny 239.0.0.0 255.0.0.0', 'access-list LOCAL standard permit any4', `interface ${INSIDE}`, 'multicast boundary LOCAL', 'exit');
    expect(await delivered(fw, receiver, GROUP, INSIDE)).toBe(0);
  });

  it('checks the path back to the source, mroute first', async () => {
    const { fw, sender } = await lab(...RP, `interface ${OUTSIDE}`, `igmp static-group ${GROUP}`, 'exit', 'mroute 10.1.0.0 255.255.255.0 outside');
    expect(await delivered(fw, sender)).toBe(0);
    await type(fw, 'no mroute 10.1.0.0 255.255.255.0 outside', 'mroute 10.1.0.0 255.255.255.0 outside 200');
    expect(await delivered(fw, sender)).toBe(2);
  });
});

describe('PIM on the ASA', () => {
  async function withRouter(...settings: string[]) {
    const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
    const router = new CiscoRouter('R1');
    new Cable('up').connect(fw.getPort(OUTSIDE)!, router.getPort(INSIDE)!);
    const receiver = await hostBehind('RCV', fw.getPort(INSIDE)!, '10.1.0');
    const sender = await hostBehind('SND', router.getPort(OUTSIDE)!, '10.3.0');
    await type(router, 'enable', 'configure terminal', 'ip multicast-routing', `interface ${INSIDE}`, 'ip address 10.2.0.2 255.255.255.0', 'ip pim sparse-mode', 'no shutdown', `interface ${OUTSIDE}`, 'ip address 10.3.0.1 255.255.255.0', 'ip pim sparse-mode', 'no shutdown', 'exit', 'ip pim rp-address 10.2.0.2', 'end');
    await type(fw, 'enable', 'configure terminal', `interface ${INSIDE}`, 'nameif inside', 'ip address 10.1.0.1 255.255.255.0', 'no shutdown', `interface ${OUTSIDE}`, 'nameif outside', 'ip address 10.2.0.1 255.255.255.0', 'no shutdown', 'exit',
      'route outside 0.0.0.0 0.0.0.0 10.2.0.2', 'access-list IN extended permit icmp any any', 'access-group IN in interface outside', 'multicast-routing', 'pim rp-address 10.2.0.2', ...settings);
    await seconds(40);
    receiver.getIgmpHostAgent().join('eth0', GROUP);
    await seconds(5);
    return { fw, router, sender };
  }

  it('joins the shared tree of an IOS rendezvous point and receives the group', async () => {
    const { fw, router, sender } = await withRouter();
    expect(await type(fw, 'show pim neighbor outside')).toMatch(/^Neighbor Address {2}Interface {10}Uptime {4}Expires DR pri Bidir\n10\.2\.0\.2 {10}outside {12}00:00:\d\d {2}00:01:\d\d 1 \(DR\)$/);
    expect(await type(fw, 'show pim interface outside')).toMatch(/\n10\.2\.0\.1 +outside +v2\/S +2 +30 +1 +10\.2\.0\.2$/);
    expect(await type(fw, 'show mroute')).toContain('Incoming interface: outside\n  RPF nbr: 10.2.0.2');
    expect(await type(router, 'show ip mroute')).toContain(GROUP);
    expect(await type(fw, 'show pim topology')).toMatch(new RegExp(`\\(\\*,${GROUP}\\) SM Up: 00:00:\\d\\d RP: 10\\.2\\.0\\.2\nJP: Join\\(00:00:5\\d\\) RPF: outside,10\\.2\\.0\\.2 Flags: LH\n  inside +00:00:\\d\\d fwd LI LH`));
    expect(await type(fw, 'show pim group-map 239.1.1.1')).toMatch(/\n224\.0\.0\.0\/4\* +SM +config +1 +10\.2\.0\.2 +RPF: outside,10\.2\.0\.2$/);
    expect(await delivered(fw, sender, GROUP, INSIDE)).toBe(2);
  });

  it('registers its own sources with the IOS rendezvous point', async () => {
    const { fw, router } = await withRouter();
    const near = await hostBehind('NEAR', fw.getPort('GigabitEthernet0/2')!, '10.4.0');
    await type(fw, 'interface GigabitEthernet0/2', 'nameif dmz', 'security-level 50', 'ip address 10.4.0.1 255.255.255.0', 'no shutdown', 'exit');
    await type(router, 'configure terminal', 'ip route 10.4.0.0 255.255.255.0 10.2.0.1', 'end');
    await type(router, 'configure terminal', `interface ${OUTSIDE}`, `ip igmp static-group 239.7.7.7`, 'end');
    await seconds(3);
    const frames = framesSentOn(router as unknown as Equipment, OUTSIDE);
    await Promise.all([type(near, 'sudo ping -c 4 -W 1 -t 8 239.7.7.7'), seconds(7)]);
    expect(frames.filter(({ payload }) => (payload as IPv4Packet).destinationIP?.toString() === '239.7.7.7' && (payload as IPv4Packet).protocol === 1)).toHaveLength(4);
    expect(await type(fw, 'show pim traffic')).toMatch(/\nRegister +0 +[1-9]\d*\nRegister Stop +[1-9]\d* +0\n/);
    expect(await type(fw, 'show pim tunnel')).toBe('Interface          RP Address        Source Address\nTunnel0            10.2.0.2          10.2.0.1');
    expect(await type(fw, 'show mfib 239.7.7.7')).toMatch(/\n\(10\.4\.0\.10,239\.7\.7\.7\) Flags: K\n {3}Forwarding: 4\/\d+\/84\/\d+, Other: 0\/0\/0\n/);
  });

  it('accepts as a rendezvous point only the sources its filter admits', async () => {
    const { fw, router, sender } = await withRouter('no pim rp-address 10.2.0.2', 'pim rp-address 10.2.0.1', 'access-list REG extended permit ip host 10.3.0.99 any4', 'pim accept-register list REG');
    await type(router, 'configure terminal', 'no ip pim rp-address 10.2.0.2', 'ip pim rp-address 10.2.0.1', 'end');
    expect(await delivered(fw, sender, GROUP, INSIDE)).toBe(0);
    expect(await type(fw, 'show pim traffic')).toMatch(/\nRegister +1 +0\nRegister Stop +0 +1\n/);
    await type(fw, 'access-list REG extended permit ip host 10.3.0.10 any4');
    await seconds(70);
    expect(await delivered(fw, sender, GROUP, INSIDE)).toBe(2);
    await type(fw, 'no pim accept-register');
    expect(await type(fw, 'show running-config pim')).toBe('pim rp-address 10.2.0.1');
  });

  it('refuses a neighbor its filter denies, and a rendezvous point outside its groups', async () => {
    const { fw } = await withRouter('access-list NBR standard deny host 10.2.0.2', 'access-list NBR standard permit any4', `interface ${OUTSIDE}`, 'pim neighbor-filter NBR', 'exit',
      'access-list GRP standard permit 239.5.0.0 255.255.0.0', 'no pim rp-address 10.2.0.2', 'pim rp-address 10.2.0.2 GRP');
    await seconds(110);
    expect(await type(fw, 'show pim neighbor outside')).not.toContain('10.2.0.2 ');
    expect(await type(fw, 'show mroute')).toContain(`(*, ${GROUP})`);
    expect(await type(fw, 'show mroute')).toContain('RP 0.0.0.0');
  });
});

describe('multicast configuration', () => {
  it('renders, refuses, follows a renaming and is cleared', async () => {
    const { fw } = await lab(...RP, 'access-list EXT extended permit ip any any', 'pim bsr-candidate inside 30 10', 'pim spt-threshold infinity', 'mroute 10.9.0.0 255.255.0.0 outside', `interface ${OUTSIDE}`, 'no pim', 'pim dr-priority 5', 'igmp version 1', 'pim bsr-border', 'exit');
    expect((await type(fw, `show running-config interface ${OUTSIDE}`)).split('\n').filter((line) => /pim|igmp/.test(line))).toEqual([' no pim', ' igmp version 1', ' pim dr-priority 5', ' pim bsr-border']);
    expect(await type(fw, 'show running-config pim')).toBe('pim rp-address 10.1.0.1\npim bsr-candidate inside 30 10\npim spt-threshold infinity');
    expect(await type(fw, 'show pim bsr-router')).toContain('This system is a candidate BSR');
    for (const line of [`igmp join-group 10.1.1.1`, 'igmp join-group 224.0.0.5', 'pim neighbor-filter EXT', 'igmp limit 5001', 'pim hello-interval 0']) expect(await type(fw, `interface ${OUTSIDE}`, line), line).toMatch(REFUSED);
    await type(fw, `interface ${INSIDE}`, 'nameif lan', 'exit');
    expect(await type(fw, 'show running-config pim')).toContain('pim bsr-candidate lan 30 10');
    await type(fw, 'clear configure pim', 'clear configure mroute', 'no multicast-routing');
    for (const section of ['pim', 'mroute', 'multicast-routing']) expect(await type(fw, `show running-config ${section}`)).toBe('');
    expect(await type(fw, 'show mroute')).toBe('');
  });
});
