/*
 * ASA `firewall transparent`: bridge groups, bridge virtual interface, MAC address table, ARP inspection and EtherType lists.
 *
 * Authorities: official_docs/cisco/asa (`firewall transparent`, `interface bvi`, `bridge-group`, `show bridge-group`, `mac-address-table`, `mac-learn`, `show mac-learn`,
 * `arp-inspection`, `show arp-inspection`, `access-list ethertype`, `access-group`, and the Routed / Transparent table of every command), the 9.16 CLI guides (books 1 and 2:
 * "Transparent or Routed Firewall Mode", "Access Rules") and the 9.16 syslog guide (322001, 322002, 322003, 322004, 412001).
 *
 * Measured before the change: `firewall transparent` was refused, `show firewall` was a constant and `access-list ... ethertype` did not exist.
 * Discriminated on the parent tree: 26 of the 27 cases fall. The one that passes either way is the WITNESS (a new ASA is routed and answers its own subnet).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCounters, MACAddress, type ARPPacket, type IPv4Packet } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { framesReceivedOn } from '@/__tests__/support/wireWatch';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { ASA_REFUSED, asaBridgeLab, BRIDGED, emits, macOf, type AsaBridgeLab } from '../../../support/asaBridgeLab';

const ARP = 0x0806;
const MPLS = 0x8847;
const BPDU = 0x4242;
const LOGGED = ['logging enable', 'logging buffered debugging'];

beforeEach(() => { restoreProductionDefaults(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

const transparent = (...lines: string[]): AsaBridgeLab => asaBridgeLab('firewall transparent', ...BRIDGED(1, '10.0.0.1'), ...lines);
const ping = async ({ on }: AsaBridgeLab, from: AsaBridgeLab['inside'], to: string): Promise<boolean> => (await on(from, `ping -c 1 -W 1 ${to}`)).includes('1 received');
const opens = async ({ on }: AsaBridgeLab, from: AsaBridgeLab['inside'], to: string, port: number): Promise<boolean> => (await on(from, `nc -zv -w 2 ${to} ${port} 2>&1`)).includes('succeeded');
const INSPECTED = ['policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit'];

describe('the firewall mode', () => {
  it('WITNESS: a new ASA is routed, and routes between two subnets', async () => {
    const lab = asaBridgeLab('interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'exit');
    expect(lab.type('show firewall')).toBe('Firewall mode: Router');
    expect(await ping(lab, lab.inside, '10.0.0.1')).toBe(true);
  });

  it('firewall transparent clears the running configuration and is its first line', () => {
    const { type } = asaBridgeLab('interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.0.1 255.255.255.0', 'exit', 'firewall transparent');
    expect(type('show firewall')).toBe('Firewall mode: Transparent');
    const lines = type('show running-config').split('\n');
    expect(lines.filter((line) => /nameif inside|ip address/.test(line))).toEqual([]);
    expect(lines.indexOf('firewall transparent')).toBe(lines.findIndex((line) => line.startsWith('hostname')) - 1);
    type('no firewall transparent');
    expect(type('show firewall')).toBe('Firewall mode: Router');
    expect(type('show running-config')).not.toContain('firewall transparent');
  });

  it('the mode, the groups and the addresses survive a reload', async () => {
    const lab = transparent('access-list ETHER ethertype permit mpls-unicast', 'access-group ETHER in interface inside', 'mac-learn dmz disable', 'end', 'write memory');
    const before = lab.type('show running-config');
    lab.asa.powerOff();
    lab.asa.powerOn();
    const shell = new AsaShell(lab.asa);
    shell.execute('enable');
    expect(shell.execute('show running-config')).toBe(before);
    expect(before).toContain('interface GigabitEthernet0/0\n nameif inside\n bridge-group 1\n security-level 100\n!');
    expect(before).toContain('interface BVI1\n ip address 10.0.0.1 255.255.255.0\n!');
    expect(await opens(lab, lab.inside, '10.0.0.20', 22)).toBe(true);
  });

  it('only the bridge virtual interface holds an address, and it holds no name', () => {
    const { type } = transparent();
    type('interface GigabitEthernet0/0');
    expect(type('ip address 10.9.9.9 255.255.255.0')).toContain(ASA_REFUSED);
    type('interface bvi 1');
    expect(type('nameif bridge')).toContain(ASA_REFUSED);
    expect(type('bridge-group 1')).toContain(ASA_REFUSED);
    expect(type('interface bvi 251')).toContain(ASA_REFUSED);
  });

  it('the commands of the routed mode are refused, and come back with it', () => {
    const { type } = transparent();
    const routed = ['router ospf 1', 'multicast-routing', 'crypto ikev2 policy 10', 'management-access inside', 'show ospf', 'ddns update method HOME'];
    for (const line of routed) expect(type(line), line).toContain(ASA_REFUSED);
    expect(type('?')).not.toMatch(/^ +router /m);
    type('no firewall transparent');
    expect(type('router ospf 1')).toBe('');
  });
});

describe('the traffic between two members', () => {
  it('a packet crosses with its own MAC addresses and time to live', async () => {
    const lab = transparent(...INSPECTED);
    const seen = framesReceivedOn(lab.outside, 'eth0');
    expect(await ping(lab, lab.inside, '10.0.0.20')).toBe(true);
    const [echo] = seen.filter(({ payload }) => (payload as IPv4Packet).type === 'ipv4');
    expect([echo.srcMAC.toString(), echo.dstMAC.toString(), (echo.payload as IPv4Packet).ttl]).toEqual([macOf(lab.inside).toString(), macOf(lab.outside).toString(), 64]);
  });

  it('it goes from a higher to a lower security level, and the other way only with an access rule', async () => {
    const lab = transparent();
    expect(await opens(lab, lab.inside, '10.0.0.20', 22)).toBe(true);
    expect(await opens(lab, lab.outside, '10.0.0.10', 22)).toBe(false);
    lab.type('access-list OUT extended permit tcp any host 10.0.0.10 eq ssh', 'access-group OUT in interface outside');
    expect(await opens(lab, lab.outside, '10.0.0.10', 22)).toBe(true);
    expect(await opens(lab, lab.dmz, '10.0.0.10', 22)).toBe(false);
  });

  it('a broadcast needs an access rule, whatever the levels', async () => {
    const lab = transparent();
    const heard = framesReceivedOn(lab.outside, 'eth0');
    const broadcasts = (): number => heard.filter(({ payload }) => (payload as IPv4Packet).type === 'ipv4' && (payload as IPv4Packet).destinationIP.toString() === '10.0.0.255').length;
    await lab.on(lab.inside, 'ping -b -c 1 -W 1 10.0.0.255');
    expect(broadcasts()).toBe(0);
    lab.type('access-list ALL extended permit ip any any', 'access-group ALL in interface inside');
    await lab.on(lab.inside, 'ping -b -c 1 -W 1 10.0.0.255');
    expect(broadcasts()).toBe(1);
  });

  it('two groups do not reach each other', async () => {
    const lab = transparent(...INSPECTED, 'interface bvi 2', 'ip address 10.0.0.2 255.255.255.0', 'interface GigabitEthernet0/1', 'bridge-group 2', 'exit');
    expect(await ping(lab, lab.inside, '10.0.0.20')).toBe(false);
    expect(await ping(lab, lab.inside, '10.0.0.30')).toBe(true);
  });

  it('without an address on the bridge interface no IPv4 packet passes', async () => {
    const lab = asaBridgeLab('firewall transparent', ...BRIDGED(1, undefined), ...LOGGED, ...INSPECTED);
    expect(await ping(lab, lab.inside, '10.0.0.20')).toBe(false);
    expect(lab.type('show logging')).toContain('%ASA-6-322004: No management IP address configured for transparent firewall. Dropping protocol icmp packet from inside:10.0.0.10/0 to outside:10.0.0.20/0');
    lab.type('interface bvi 1', 'ip address 10.0.0.1 255.255.255.0', 'exit');
    expect(await ping(lab, lab.inside, '10.0.0.20')).toBe(true);
  });

  it('a static translation answers on the other side', async () => {
    const lab = transparent(...INSPECTED, 'object network SERVER', 'host 10.0.0.10', 'nat (inside,outside) static 10.0.0.77', 'exit',
      'access-list OUT extended permit icmp any any', 'access-group OUT in interface outside');
    expect(await ping(lab, lab.outside, '10.0.0.77')).toBe(true);
    expect(await lab.on(lab.outside, 'ip neigh')).toContain(`10.0.0.77 dev eth0 lladdr ${lab.asa.getPort('BVI1')!.getMAC()}`);
  });
});

describe('the address of the group', () => {
  it('every member side reaches it, and the services are opened by member', async () => {
    const lab = transparent('username admin password Secret123 privilege 15', 'aaa authentication telnet console LOCAL', 'telnet 0.0.0.0 0.0.0.0 inside');
    expect(await ping(lab, lab.inside, '10.0.0.1')).toBe(true);
    expect(await ping(lab, lab.outside, '10.0.0.1')).toBe(true);
    expect(await opens(lab, lab.inside, '10.0.0.1', 23)).toBe(true);
    expect(await opens(lab, lab.outside, '10.0.0.1', 23)).toBe(false);
  });

  it('the ASA speaks from it, through the member that holds the destination', async () => {
    const lab = transparent('route outside 0.0.0.0 0.0.0.0 10.0.0.20');
    const seen = framesReceivedOn(lab.outside, 'eth0');
    const aside = framesReceivedOn(lab.dmz, 'eth0');
    lab.type('ping 198.51.100.7');
    const echoes = (frames: typeof seen): string[] => frames.map(({ payload }) => payload as IPv4Packet).filter(({ type }) => type === 'ipv4').map(({ sourceIP, destinationIP }) => `${sourceIP}>${destinationIP}`);
    expect(new Set(echoes(seen))).toEqual(new Set(['10.0.0.1>198.51.100.7']));
    expect(echoes(aside)).toEqual([]);
  });

  it('the views give it to the members', () => {
    const { type } = transparent();
    expect(type('show interface ip brief')).toMatch(/GigabitEthernet0\/0 +10\.0\.0\.1 +YES unset +up +up *\n[^]*BVI1 +10\.0\.0\.1 +YES manual up +up/);
    expect(type('show bridge-group 1')).toBe([
      ' Interfaces: GigabitEthernet0/0, GigabitEthernet0/1, GigabitEthernet0/2', ' Management System IP Address: 10.0.0.1 255.255.255.0',
      ' Management Current IP Address: 10.0.0.1 255.255.255.0', ' Management IPv6 Global Unicast Address(es):', '    N/A',
      ' Static mac-address entries: 0', ' Dynamic mac-address entries: 3',
    ].join('\n'));
  });

  it('the DHCP server serves one member, and the group no longer carries DHCP', async () => {
    const lab = transparent('access-list ALL extended permit ip any any', 'access-group ALL in interface inside');
    const heard = framesReceivedOn(lab.outside, 'eth0');
    const requests = (): number => heard.filter(({ payload }) => (payload as IPv4Packet).type === 'ipv4' && (payload as IPv4Packet).destinationIP.toString() === '255.255.255.255').length;
    await lab.on(lab.inside, 'sudo timeout 5 dhclient -1 eth0');
    const before = requests();
    expect(before).toBeGreaterThan(0);
    lab.type('dhcpd address 10.0.0.100-10.0.0.110 inside', 'dhcpd enable inside');
    await lab.on(lab.inside, 'sudo dhclient eth0');
    expect(requests()).toBe(before);
    expect(await lab.on(lab.inside, 'ip -4 addr show eth0')).toContain('10.0.0.100/24');
  });
});

describe('the MAC address table', () => {
  it('a destination it does not know is looked for, and the packet is lost', async () => {
    const lab = transparent(...INSPECTED);
    await ping(lab, lab.inside, '10.0.0.20');
    lab.type('clear mac-address-table', 'clear asp drop');
    const heard = framesReceivedOn(lab.outside, 'eth0');
    expect(await ping(lab, lab.inside, '10.0.0.20')).toBe(false);
    expect(heard.filter(({ etherType }) => etherType === ARP).map(({ payload }) => { const { senderIP, targetIP } = payload as ARPPacket; return `${senderIP}?${targetIP}`; })).toEqual(['10.0.0.1?10.0.0.20']);
    expect(lab.type('show asp drop')).toContain('Dst MAC L2 Lookup Failed (dst-l2_lookup-fail)');
    expect(await ping(lab, lab.inside, '10.0.0.20')).toBe(true);
  });

  it('a remote destination is looked for with a ping to its address', async () => {
    const lab = transparent();
    await lab.on(lab.inside, 'sudo ip route add default via 10.0.0.20');
    await ping(lab, lab.inside, '10.0.0.20');
    lab.type('clear mac-address-table');
    const heard = framesReceivedOn(lab.outside, 'eth0');
    await ping(lab, lab.inside, '198.51.100.7');
    expect(heard.map(({ dstMAC, payload }) => `${dstMAC} ${(payload as IPv4Packet).sourceIP}>${(payload as IPv4Packet).destinationIP}`)).toEqual([`${macOf(lab.outside)} 10.0.0.1>198.51.100.7`]);
  });

  it('an entry ages, and a static one stays', async () => {
    const lab = transparent('mac-address-table aging-time 10', 'mac-address-table static outside 0009.7cbe.5101');
    await lab.on(lab.inside, 'arping -c 1 10.0.0.20');
    const row = (host: AsaBridgeLab['inside'], name: string, left: number): string => `${name}     ${macOf(host).toCiscoString()}       dynamic    ${left}`;
    const head = ['interface        mac address           type         Time Left', '-'.repeat(71), 'outside     0009.7cbe.5101       static    -'];
    expect(lab.type('show mac-address-table')).toBe([...head, row(lab.inside, 'inside', 10), row(lab.outside, 'outside', 10), row(lab.dmz, 'dmz', 10)].join('\n'));
    expect(lab.type('show mac-address-table count')).toBe('Static     mac-address bridges (curr/max): 1/65535\nDynamic    mac-address bridges (curr/max): 3/65535');
    await lab.clock.advanceBy(601_000);
    expect(lab.type('show mac-address-table')).toBe(head.join('\n'));
  });

  it('the address of a static entry is refused on another interface', async () => {
    const lab = transparent(...LOGGED);
    lab.type(`mac-address-table static inside ${macOf(lab.inside).toCiscoString()}`);
    emits(lab.dmz, { srcMAC: macOf(lab.inside), etherType: ARP, payload: { type: 'arp', operation: 'request', senderMAC: macOf(lab.inside), senderIP: lab.inside.getPort('eth0')!.getIPAddress()!, targetMAC: MACAddress.broadcast(), targetIP: lab.outside.getPort('eth0')!.getIPAddress()! } as ARPPacket });
    expect(lab.type('show logging')).toContain(`%ASA-3-322001: Deny MAC address ${macOf(lab.inside).toCiscoString()}, possible spoof attempt on interface dmz`);
    expect(await ping(lab, lab.inside, '10.0.0.1')).toBe(true);
  });

  it('an address that moves is logged, and an interface that does not learn stays out', async () => {
    const lab = transparent(...LOGGED, 'mac-learn inside disable');
    await lab.on(lab.inside, 'arping -c 1 10.0.0.20');
    expect(lab.type('show mac-address-table')).not.toContain('inside');
    expect(lab.type('show mac-learn')).toBe(['no mac-learn flood', 'interface                         mac learn', '-'.repeat(43),
      ' inside                             disabled', ' outside                            enabled', ' dmz                                enabled'].join('\n'));
    emits(lab.dmz, { srcMAC: macOf(lab.outside), etherType: BPDU });
    expect(lab.type('show logging')).toContain(`%ASA-4-412001: MAC ${macOf(lab.outside).toCiscoString()} moved from outside to dmz`);
  });

  it('the settings follow the name of the interface, and leave with it', () => {
    const { type } = transparent('mac-learn inside disable', 'arp-inspection inside enable', 'mac-address-table static inside 0009.7cbe.5101');
    type('interface GigabitEthernet0/0', 'nameif lan', 'exit');
    const config = type('show running-config');
    expect(config).toContain('mac-learn lan disable');
    expect(config).toContain('arp-inspection lan enable');
    expect(config).toContain('mac-address-table static lan 0009.7cbe.5101');
    type('interface GigabitEthernet0/0', 'no nameif', 'exit');
    expect(type('show running-config')).not.toMatch(/mac-learn|arp-inspection|mac-address-table/);
  });
});

describe('ARP inspection', () => {
  const binding = (host: AsaBridgeLab['inside'], name: string, address: string): string => `arp ${name} ${address} ${macOf(host).toCiscoString()}`;

  it('a packet that matches no static entry is flooded by default, dropped with no-flood', async () => {
    const lab = transparent(...LOGGED, 'arp-inspection inside enable');
    expect(await lab.on(lab.inside, 'arping -c 1 10.0.0.20')).toContain('Received 1 response');
    lab.type('arp-inspection inside enable no-flood');
    expect(await lab.on(lab.inside, 'arping -c 1 10.0.0.20')).toContain('Received 0 response');
    const mac = macOf(lab.inside).toCiscoString();
    expect(lab.type('show logging')).toContain(`%ASA-3-322003: ARP inspection check failed for arp request received from host ${mac} on interface inside. This host is advertising MAC Address ${mac} for IP Address 10.0.0.10, which is not bound to any MAC Address`);
    lab.type(binding(lab.inside, 'inside', '10.0.0.10'));
    expect(await lab.on(lab.inside, 'arping -c 1 10.0.0.20')).toContain('Received 1 response');
    expect(lab.type('show arp-inspection')).toBe(['interface                arp-inspection         miss', '-'.repeat(52),
      'inside                   enabled                no-flood', 'outside                  disabled                -', 'dmz                      disabled                -'].join('\n'));
  });

  it('a packet that contradicts a static entry is dropped in both cases', async () => {
    const lab = transparent(...LOGGED, 'arp-inspection inside enable', 'arp inside 10.0.0.10 0009.7cbe.5101');
    expect(await lab.on(lab.inside, 'arping -c 1 10.0.0.20')).toContain('Received 0 response');
    expect(lab.type('show logging')).toContain('for IP Address 10.0.0.10, which is statically bound to MAC Address 0009.7cbe.5101');
  });
});

describe('the other frames', () => {
  const carried = (lab: AsaBridgeLab, etherType: number, dstMAC?: MACAddress): number => {
    const heard = framesReceivedOn(lab.outside, 'eth0');
    emits(lab.inside, { etherType, ...(dstMAC === undefined ? {} : { dstMAC }) });
    return heard.filter((frame) => frame.etherType === etherType).length;
  };

  it('a BPDU crosses, any other type needs an EtherType rule', () => {
    const lab = transparent();
    expect([carried(lab, BPDU, new MACAddress('01:80:c2:00:00:00')), carried(lab, MPLS)]).toEqual([1, 0]);
    expect(lab.type('show asp drop')).toContain('FP L2 rule drop (l2_acl)');
    lab.type('access-list ETHER ethertype permit mpls-unicast', 'access-group ETHER in interface inside');
    expect([carried(lab, BPDU, new MACAddress('01:80:c2:00:00:00')), carried(lab, MPLS), carried(lab, 0x1234)]).toEqual([0, 1, 0]);
    expect(carried(lab, MPLS, new MACAddress('01:80:c2:00:00:0e'))).toBe(0);
    expect(lab.type('show access-list ETHER')).toBe('access-list ETHER; 1 elements\naccess-list ETHER ethertype permit mpls-unicast (hitcount=1)');
  });

  it('a rule at the exit is checked too', () => {
    const lab = transparent('access-list ETHER ethertype permit any', 'access-group ETHER in interface inside', 'access-list OUT ethertype permit bpdu', 'access-group OUT out interface outside');
    expect([carried(lab, MPLS), carried(lab, BPDU)]).toEqual([0, 1]);
  });

  it('the implicit deny spares IP and ARP, an explicit deny any does not', async () => {
    const lab = transparent(...INSPECTED, 'access-list ETHER ethertype permit bpdu', 'access-group ETHER in interface inside');
    expect(await ping(lab, lab.inside, '10.0.0.20')).toBe(true);
    lab.type('access-list ETHER ethertype deny any');
    expect(await ping(lab, lab.inside, '10.0.0.20')).toBe(false);
  });

  it('the keywords are saved as the types they stand for', () => {
    const { type } = transparent();
    expect(type('access-list ETHER ethertype permit ipx')).toBe(['INFO: ethertype ipx is saved to config as ethertype eii-ipx',
      'INFO: ethertype ipx is saved to config as ethertype dsap ipx', 'INFO: ethertype ipx is saved to config as ethertype dsap raw-ipx'].join('\n'));
    expect(type('access-list ETHER ethertype permit bpdu')).toBe('INFO: ethertype bpdu is saved to config as ethertype dsap bpdu');
    type('access-list ETHER ethertype permit mpls-unicast', 'access-group ETHER in interface inside');
    expect(type('show access-list ETHER')).toBe(['access-list ETHER; 5 elements', 'access-list ETHER ethertype permit eii-ipx (hitcount=0)', 'access-list ETHER ethertype permit dsap ipx(hitcount=0)',
      'access-list ETHER ethertype permit dsap raw-ipx(hitcount=0)', 'access-list ETHER ethertype permit dsap bpdu(hitcount=0)', 'access-list ETHER ethertype permit mpls-unicast (hitcount=0)'].join('\n'));
    expect(type('access-list ETHER ethertype permit 0x5ff')).toContain(ASA_REFUSED);
    expect(type('access-list ETHER extended permit ip any any')).toContain(ASA_REFUSED);
    expect(type('access-group ETHER global')).toContain(ASA_REFUSED);
    type('access-list IP extended permit ip any any', 'access-group IP in interface inside');
    expect(type('show running-config access-group')).toBe('access-group ETHER in interface inside\naccess-group IP in interface inside');
    type('no access-group ETHER in interface inside');
    expect(type('show running-config access-group')).toBe('access-group IP in interface inside');
  });
});
