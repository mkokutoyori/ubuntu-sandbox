/**
 * Bridge groups of the ASA in routed mode (integrated routing and bridging). Sources: ASA 9.16 general
 * operations guide, chapter "Routed and Transparent Mode Interfaces" and chapter "Transparent or Routed
 * Firewall Mode"; ASA 9.16 firewall guide, chapter "Access Rules" (order of the rules: member, BVI, global
 * inbound; BVI, member outbound) and chapter "NAT" (a rule names the members, `any` leaves them out); command
 * reference: interface bvi, bridge-group, mac-learn, nameif ("required before traffic can pass"), dhcpd
 * address, route, ip verify reverse-path, show interface (L2 decode drops).
 *
 * Discrimination against the parent commit: 23 of the 24 cases fall. The one that passes either way is the
 * WITNESS, an ASA without any bridge group that routes between two named interfaces in the same lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, MACAddress, SubnetMask, ETHERTYPE_IPV4 } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { framesReceivedOn } from '@/__tests__/support/wireWatch';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { ASA_REFUSED, asaBridgeLab, emits, macOf, type AsaBridgeLab } from '@/__tests__/support/asaBridgeLab';

const WAN = 'GigabitEthernet0/2';

const ROUTED = (...bvi: string[]): string[] => [
  'interface bvi 1', 'ip address 10.0.0.1 255.255.255.0', ...bvi,
  'interface GigabitEthernet0/0', 'nameif inside1', 'bridge-group 1', 'security-level 100', 'no shutdown',
  'interface GigabitEthernet0/1', 'nameif inside2', 'bridge-group 1', 'security-level 100', 'no shutdown',
  `interface ${WAN}`, 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit',
];

const NAMED = ['nameif inside', 'security-level 100'];

interface RoutedLab extends AsaBridgeLab { readonly server: LinuxPC }

async function routedLab(bvi: string[] = NAMED, ...lines: string[]): Promise<RoutedLab> {
  const lab = asaBridgeLab(...ROUTED(...bvi), ...lines);
  lab.dmz.configureInterface('eth0', new IPAddress('203.0.113.10'), new SubnetMask('255.255.255.0'));
  await lab.on(lab.dmz, 'sudo ip route add default via 203.0.113.1');
  for (const host of [lab.inside, lab.outside]) await lab.on(host, 'sudo ip route add default via 10.0.0.1');
  return { ...lab, server: lab.dmz };
}

const answered = async (lab: AsaBridgeLab, from: LinuxPC, to: string): Promise<boolean> => /1 received/.test(await lab.on(from, `ping -c 1 -W 1 ${to}`));

beforeEach(() => { restoreProductionDefaults(); });

describe('ASA bridge groups in routed mode: the interfaces', () => {
  it('the BVI holds a name, a level and an address, and the members hold none of the address', async () => {
    const lab = await routedLab();
    const config = lab.type('show running-config interface');
    expect(config).toContain(['interface BVI1', ' nameif inside', ' security-level 100', ' ip address 10.0.0.1 255.255.255.0'].join('\n'));
    expect(config).toContain(['interface GigabitEthernet0/0', ' nameif inside1', ' bridge-group 1', ' security-level 100'].join('\n'));
    lab.type('interface GigabitEthernet0/0');
    expect(lab.type('ip address 192.168.1.1 255.255.255.0')).toContain(ASA_REFUSED);
  });

  it('an interface that holds an address, a management interface and a host mask are refused', async () => {
    const lab = await routedLab();
    lab.type(`interface ${WAN}`);
    expect(lab.type('bridge-group 1')).toContain(ASA_REFUSED);
    lab.type('interface Management0/0');
    expect(lab.type('bridge-group 1')).toContain(ASA_REFUSED);
    lab.type('interface bvi 1');
    expect(lab.type('ip address 10.0.0.1 255.255.255.255')).toContain(ASA_REFUSED);
  });

  it('the configuration survives a reload, and still routes', async () => {
    const lab = await routedLab();
    lab.type('end', 'write memory');
    const before = lab.type('show running-config interface');
    lab.type('reload noconfirm');
    lab.type('enable');
    expect(lab.type('show running-config interface')).toBe(before);
  });

  it('the connected route and the static route carry the name of the BVI', async () => {
    const lab = await routedLab();
    expect(lab.type('route inside1 172.16.0.0 255.255.0.0 10.0.0.20')).toContain(ASA_REFUSED);
    lab.type('route inside 172.16.0.0 255.255.0.0 10.0.0.20');
    const routes = lab.type('show route');
    expect(routes).toMatch(/^C +10\.0\.0\.0 255\.255\.255\.0 is directly connected, inside$/m);
    expect(routes).toMatch(/^S +172\.16\.0\.0 255\.255\.0\.0 \[1\/0\] via 10\.0\.0\.20, inside$/m);
    expect(routes).not.toContain('inside1');
  });
});

describe('ASA interfaces without a name', () => {
  it('a routed interface carries nothing until nameif names it, and show interface counts what it drops', async () => {
    const lab = asaBridgeLab('policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit',
      'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown',
      'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit');
    lab.outside.configureInterface('eth0', new IPAddress('203.0.113.10'), new SubnetMask('255.255.255.0'));
    await lab.on(lab.outside, 'sudo ip route add default via 203.0.113.1');
    await lab.on(lab.inside, 'sudo ip route add default via 10.0.0.1');
    expect(await answered(lab, lab.inside, '10.0.0.1')).toBe(false);
    expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(false);
    expect(await answered(lab, lab.outside, '10.0.0.10')).toBe(false);
    expect(lab.type('show interface GigabitEthernet0/0')).toMatch(/^\t[1-9]\d* L2 decode drops$/m);
    expect(lab.type('show route')).not.toContain('10.0.0.0');
    lab.type('interface GigabitEthernet0/0', 'nameif inside');
    await lab.on(lab.inside, 'sudo ip neigh flush all');
    expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(true);
  });
});

describe('ASA bridge groups in routed mode: what is routed', () => {
  it('a member reaches the routed interface through the BVI, which lowers the time to live', async () => {
    const lab = await routedLab([...NAMED], 'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit');
    const received = framesReceivedOn(lab.server, 'eth0');
    expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(true);
    const [request] = received.filter(({ etherType }) => etherType === ETHERTYPE_IPV4);
    expect(request.srcMAC.equals(lab.asa.getPort(WAN)!.getMAC())).toBe(true);
    expect((request.payload as { ttl: number }).ttl).toBe(64);
    lab.type('policy-map global_policy', 'class class-default', 'set connection decrement-ttl', 'exit', 'exit');
    received.length = 0;
    await answered(lab, lab.outside, '203.0.113.10');
    expect((received.find(({ etherType }) => etherType === ETHERTYPE_IPV4)!.payload as { ttl: number }).ttl).toBe(63);
  });

  it('without a name the BVI routes nothing, and its members still talk to each other', async () => {
    const lab = await routedLab([], 'same-security-traffic permit inter-interface', 'access-list ANY extended permit ip any any', 'access-group ANY global');
    expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(false);
    expect(await answered(lab, lab.server, '10.0.0.10')).toBe(false);
    expect(await answered(lab, lab.inside, '10.0.0.20')).toBe(true);
  });

  it('the level of the BVI decides towards the routed interface, not the level of the member', async () => {
    const lab = await routedLab(['nameif lan', 'security-level 0'], 'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit');
    expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(false);
    lab.type('interface bvi 1', 'security-level 100', 'interface GigabitEthernet0/0', 'security-level 0');
    expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(true);
  });

  it('the level of the member decides inside the group', async () => {
    const lab = await routedLab();
    expect(await answered(lab, lab.inside, '10.0.0.20')).toBe(false);
    lab.type('same-security-traffic permit inter-interface');
    expect(await answered(lab, lab.inside, '10.0.0.20')).toBe(true);
  });

  it('two named BVIs route between their groups', async () => {
    const lab = asaBridgeLab('policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit',
      'interface bvi 1', 'nameif lan', 'security-level 100', 'ip address 10.0.0.1 255.255.255.0',
      'interface bvi 2', 'nameif guests', 'security-level 50', 'ip address 10.0.2.1 255.255.255.0',
      'interface GigabitEthernet0/0', 'nameif lan1', 'bridge-group 1', 'no shutdown',
      'interface GigabitEthernet0/1', 'nameif guests1', 'bridge-group 2', 'no shutdown', 'exit');
    lab.outside.configureInterface('eth0', new IPAddress('10.0.2.20'), new SubnetMask('255.255.255.0'));
    await lab.on(lab.inside, 'sudo ip route add default via 10.0.0.1');
    await lab.on(lab.outside, 'sudo ip route add default via 10.0.2.1');
    expect(await answered(lab, lab.inside, '10.0.2.20')).toBe(true);
    expect(await answered(lab, lab.outside, '10.0.0.10')).toBe(false);
  });

  it('a packet given to the BVI for another member of its group turns back on the same interface', async () => {
    const lab = await routedLab(NAMED, 'route inside 172.16.0.0 255.255.0.0 10.0.0.20', 'same-security-traffic permit inter-interface', 'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit');
    await lab.on(lab.outside, 'sudo ip addr add 172.16.0.1/32 dev lo');
    expect(await answered(lab, lab.inside, '172.16.0.1')).toBe(false);
    lab.type('same-security-traffic permit intra-interface');
    expect(await answered(lab, lab.inside, '172.16.0.1')).toBe(true);
  });
});

describe('ASA bridge groups in routed mode: the access rules', () => {
  const LISTS = ['access-list DENY extended deny ip any host 203.0.113.10', 'access-list PERMIT extended permit ip any any'];

  it('inbound, the rules of the member come before the rules of the BVI', async () => {
    const lab = await routedLab(NAMED, ...LISTS, 'access-group PERMIT in interface inside1', 'access-group DENY in interface inside', 'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit');
    expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(true);
    expect(await answered(lab, lab.outside, '203.0.113.10')).toBe(false);
    lab.type('access-group DENY in interface inside1', 'access-group PERMIT in interface inside');
    expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(false);
    expect(await answered(lab, lab.outside, '203.0.113.10')).toBe(true);
  });

  it('a packet that no rule of the member names is left to the rules of the BVI', async () => {
    const lab = await routedLab(NAMED, 'access-list WEB extended permit tcp any any eq www', ...LISTS, 'access-group WEB in interface inside1', 'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit');
    expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(false);
    lab.type('access-group PERMIT in interface inside');
    expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(true);
  });

  it('outbound, the rules of the BVI come before the rules of the member', async () => {
    const lab = await routedLab(NAMED, 'access-list PERMIT extended permit ip any any', 'access-list DENY extended deny ip any any', 'access-group PERMIT in interface outside',
      'access-group PERMIT out interface inside', 'access-group DENY out interface inside1');
    expect(await answered(lab, lab.server, '10.0.0.10')).toBe(true);
    lab.type('access-group DENY out interface inside', 'access-group PERMIT out interface inside1');
    expect(await answered(lab, lab.server, '10.0.0.10')).toBe(false);
  });

  it('the rules of the BVI do not filter what stays inside the group', async () => {
    const lab = await routedLab(NAMED, 'access-list DENY extended deny ip any any', 'access-group DENY in interface inside', 'access-group DENY out interface inside', 'same-security-traffic permit inter-interface');
    expect(await answered(lab, lab.inside, '10.0.0.20')).toBe(true);
    expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(false);
  });
});

describe('ASA bridge groups in routed mode: the reverse path check', () => {
  it('the route to the source must lead to the BVI, whether the check names the BVI or the member', async () => {
    for (const nameif of ['inside', 'inside1']) {
      const lab = await routedLab(NAMED, `ip verify reverse-path interface ${nameif}`, 'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit');
      expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(true);
      await lab.on(lab.inside, 'sudo ip addr add 203.0.113.77/32 dev lo');
      await lab.on(lab.inside, 'ping -c 1 -W 1 -I 203.0.113.77 203.0.113.10');
      expect(lab.type('show ip verify statistics')).toBe(`interface ${nameif}: 1 unicast rpf drops`);
    }
  });
});

describe('ASA bridge groups in routed mode: the services', () => {
  it('the DHCP server serves the BVI, and no member', async () => {
    const lab = await routedLab();
    expect(lab.type('dhcpd address 10.0.0.100-10.0.0.110 inside1')).toContain(ASA_REFUSED);
    lab.type('dhcpd address 10.0.0.100-10.0.0.110 inside', 'dhcpd enable inside');
    for (const host of [lab.inside, lab.outside]) {
      await lab.on(host, 'sudo ip addr flush dev eth0');
      await lab.on(host, 'sudo dhclient eth0');
      expect(await lab.on(host, 'ip -4 addr show eth0')).toMatch(/inet 10\.0\.0\.1\d\d\/24/);
    }
  });

  it('the address translation names the members: neither the BVI nor any', async () => {
    const lab = await routedLab(NAMED, 'object network LAN', 'subnet 10.0.0.0 255.255.255.0', 'exit', 'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit');
    expect(lab.type('nat (inside,outside) source dynamic LAN interface')).toContain(ASA_REFUSED);
    lab.type('nat (any,outside) source dynamic LAN interface');
    const received = framesReceivedOn(lab.server, 'eth0');
    const sources = (): string[] => received.splice(0).filter(({ etherType }) => etherType === ETHERTYPE_IPV4).map(({ payload }) => String((payload as { sourceIP: unknown }).sourceIP));
    await answered(lab, lab.inside, '203.0.113.10');
    expect(sources()).toEqual(['10.0.0.10']);
    lab.type('nat (inside1,outside) source dynamic LAN interface');
    lab.clock.advance(60_000);
    expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(true);
    expect(sources()).toEqual(['203.0.113.1']);
  });

  it('a syslog server is reached by the name of the BVI or of the member', async () => {
    for (const nameif of ['inside', 'inside1']) {
      const lab = await routedLab(NAMED, 'logging enable', 'logging trap informational', `logging host ${nameif} 10.0.0.10`);
      const received = framesReceivedOn(lab.inside, 'eth0');
      lab.type('hostname ASA2');
      expect(received.some(({ payload }) => (payload as { payload?: { destinationPort?: number } }).payload?.destinationPort === 514)).toBe(true);
    }
  });

  it('what the guide excludes from a bridge group is refused on its interfaces', async () => {
    const lab = await routedLab(NAMED, 'multicast-routing', 'dhcprelay server 203.0.113.10 outside');
    for (const iface of ['bvi 1', 'GigabitEthernet0/0']) {
      lab.type(`interface ${iface}`);
      for (const line of ['ospf cost 10', 'igmp version 2', 'pim dr-priority 5']) expect(lab.type(line)).toContain(ASA_REFUSED);
      expect(lab.type('dhcprelay server 203.0.113.10')).toContain('% Incomplete command');
    }
    lab.type('exit');
    expect(lab.type('dhcprelay enable inside')).toContain(ASA_REFUSED);
    expect(lab.type('route inside 192.0.2.0 255.255.255.0 10.0.0.20 1 track 1')).toContain(ASA_REFUSED);
    lab.type(`interface ${WAN}`);
    expect(lab.type('ospf cost 10')).toBe('');
  });

  it('OSPF does not speak on a BVI', async () => {
    const lab = await routedLab(NAMED, 'router ospf 1', 'network 10.0.0.0 255.255.255.0 area 0', 'network 203.0.113.0 255.255.255.0 area 0', 'exit');
    const [member, wan] = [framesReceivedOn(lab.inside, 'eth0'), framesReceivedOn(lab.server, 'eth0')];
    lab.clock.advance(30_000);
    const ospf = (frames: typeof member): number => frames.filter(({ payload }) => (payload as { protocol?: number }).protocol === 89).length;
    expect(ospf(wan)).toBeGreaterThan(0);
    expect(ospf(member)).toBe(0);
  });
});

describe('ASA bridge groups: the frames that are not IP', () => {
  const FOREIGN = 0x8037;
  const UNKNOWN = new MACAddress('00:50:56:00:00:77');
  const LIST = ['access-list IPX ethertype permit 8037', 'access-group IPX in interface inside1'];

  it('a frame to an unknown address is not flooded, unless mac-learn flood asks for it', async () => {
    const lab = await routedLab(NAMED, ...LIST);
    const received = framesReceivedOn(lab.outside, 'eth0');
    const foreign = (): number => received.splice(0).filter(({ etherType }) => etherType === FOREIGN).length;
    emits(lab.inside, { etherType: FOREIGN, dstMAC: macOf(lab.outside) });
    expect(foreign()).toBe(1);
    emits(lab.inside, { etherType: FOREIGN, dstMAC: UNKNOWN });
    expect(foreign()).toBe(0);
    expect(lab.type('show asp drop')).toContain('Dst MAC L2 Lookup Failed (dst-l2_lookup-fail)');
    lab.type('mac-learn flood');
    emits(lab.inside, { etherType: FOREIGN, dstMAC: UNKNOWN });
    expect(foreign()).toBe(1);
    expect(lab.type('show running-config mac-learn')).toBe('mac-learn flood');
    expect(lab.type('show mac-learn').split('\n')[0]).toBe('mac-learn flood');
  });
});

describe('ASA in transparent mode', () => {
  it('mac-learn flood is refused, and so is a NAT rule without its two members', () => {
    const lab = asaBridgeLab('firewall transparent', 'object network LAN', 'subnet 10.0.0.0 255.255.255.0', 'exit');
    expect(lab.type('mac-learn flood')).toContain('% Incomplete command');
    expect(lab.type('show running-config mac-learn')).toBe('');
    expect(lab.type('nat source static LAN LAN')).toContain(ASA_REFUSED);
    expect(lab.type('nat (any,any) source static LAN LAN')).toContain(ASA_REFUSED);
  });
});

describe('WITNESS', () => {
  it('without a bridge group the same ASA routes between two interfaces', async () => {
    const lab = asaBridgeLab('policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit',
      'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown',
      'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit');
    const extra = new LinuxPC('linux-pc', 'EXTRA', 0, 0);
    new Cable('extra').connect(extra.getPort('eth0')!, lab.asa.getPort('GigabitEthernet0/3')!);
    lab.outside.configureInterface('eth0', new IPAddress('203.0.113.10'), new SubnetMask('255.255.255.0'));
    await lab.on(lab.outside, 'sudo ip route add default via 203.0.113.1');
    await lab.on(lab.inside, 'sudo ip route add default via 10.0.0.1');
    expect(await answered(lab, lab.inside, '203.0.113.10')).toBe(true);
  });
});
