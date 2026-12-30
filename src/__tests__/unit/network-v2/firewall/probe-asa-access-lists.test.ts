/*
 * What an ASA access list filters, how it is shown, and what a saved topology keeps of it.
 *
 * Authorities: official_docs/cisco/asa (access-list extended/standard/remark/rename, access-group, object, object-group,
 * time-range, clear configure), the port, protocol and ICMP tables of the ASA 9.16 configuration guide, and the captured
 * outputs of networktocode/ntc-templates (tests/cisco_asa/show_access-list). A hash is an MD5 folded by exclusive or: of the
 * name for a list, and for an entry of its text with protocol, ports and ICMP type in numbers and groups expanded. Found by comparison
 * with the captures, and checked against them here.
 *
 * Measured before the change: an entry ignored its protocol and its ports, `host X` was stored truncated, a list bound to no
 * interface filtered every packet, `out` and `global` did not exist, and each line of a saved configuration was refused at import.
 * Discriminated with git stash: 26 of the 27 cases fell; the witness (without a list, inside reaches outside and not the
 * reverse) passed either way.
 */
import { describe, it, expect } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { buildConnection } from '@/store/networkStore';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import type { Equipment } from '@/network/equipment/Equipment';

const BASE = [
  'enable', 'configure terminal',
  'interface GigabitEthernet0/0', 'nameif inside', 'security-level 100', 'ip address 10.0.0.1 255.255.255.0', 'exit',
  'interface GigabitEthernet0/1', 'nameif outside', 'security-level 0', 'ip address 203.0.113.1 255.255.255.0', 'exit',
];

const NEIGHBOURS = [
  'arp outside 203.0.113.9 0050.56b0.0009', ...[5, 6, 20, 40].map((host) => `arp inside 10.0.0.${host} 0050.56b0.00${host.toString().padStart(2, '0')}`),
];

async function configured(lines: readonly string[]): Promise<AsaFirewall> {
  const fw = new AsaFirewall('firewall-cisco', 'ASA1', 0, 0);
  for (const line of [...BASE, ...lines]) await fw.executeCommand(line);
  return fw;
}

const lab = (...lines: string[]): Promise<AsaFirewall> => configured([...NEIGHBOURS, ...lines]);

async function verdict(fw: AsaFirewall, packet: string): Promise<string> {
  const out = await fw.executeCommand(`packet-tracer input ${packet}`);
  return /Action: (\w+)/.exec(out)?.[1] ?? out;
}

const IN = 'outside tcp 198.51.100.7 1000 10.0.0.5';

describe('ASA access lists filter what they say', () => {
  it('witness: without a list, the levels decide', async () => {
    const fw = await lab();
    expect(await verdict(fw, 'inside tcp 10.0.0.5 1000 203.0.113.9 80')).toBe('allow');
    expect(await verdict(fw, `${IN} 443`)).toBe('drop');
  });

  it('an entry matches its protocol, its host and its port, and nothing else', async () => {
    const fw = await lab('access-list OUT_IN extended permit tcp any host 10.0.0.5 eq https', 'access-group OUT_IN in interface outside');
    expect(await verdict(fw, `${IN} 443`)).toBe('allow');
    expect(await verdict(fw, `${IN} 22`)).toBe('drop');
    expect(await verdict(fw, 'outside udp 198.51.100.7 1000 10.0.0.5 443')).toBe('drop');
    expect(await verdict(fw, 'outside tcp 198.51.100.7 1000 10.0.0.6 443')).toBe('drop');
  });

  it('a list bound to no interface filters nothing', async () => {
    const fw = await lab('access-list LONELY extended deny ip any any');
    expect(await verdict(fw, 'inside tcp 10.0.0.5 1000 203.0.113.9 80')).toBe('allow');
  });

  it.each([
    ['gt 1024', 1025, 1024], ['lt 1024', 1023, 1024], ['neq 80', 81, 80], ['range 8000 8010', 8010, 8011], ['eq www', 80, 81],
  ])('the port operator %s decides', async (operator, inside, outside) => {
    const fw = await lab(`access-list A extended permit tcp any any ${operator}`, 'access-group A in interface outside');
    expect(await verdict(fw, `${IN} ${inside}`)).toBe('allow');
    expect(await verdict(fw, `${IN} ${outside}`)).toBe('drop');
  });

  it('a source port and an ICMP type are criteria too', async () => {
    const fw = await lab('access-list A extended permit udp any eq domain any', 'access-list A extended permit icmp any any echo-reply', 'access-group A in interface outside');
    expect(await verdict(fw, 'outside udp 198.51.100.7 53 10.0.0.5 5000')).toBe('allow');
    expect(await verdict(fw, 'outside udp 198.51.100.7 54 10.0.0.5 5000')).toBe('drop');
    expect(await verdict(fw, 'outside icmp 198.51.100.7 0 0 10.0.0.5')).toBe('allow');
    expect(await verdict(fw, 'outside icmp 198.51.100.7 8 0 10.0.0.5')).toBe('drop');
  });

  it('objects and groups are followed, and changing one changes the filtering', async () => {
    const fw = await lab(
      'object network WEB', 'host 10.0.0.5', 'exit',
      'object-group network SERVERS', 'network-object object WEB', 'network-object 10.0.0.16 255.255.255.240', 'exit',
      'object-group service WEBPORTS tcp', 'port-object eq www', 'port-object range 8000 8010', 'exit',
      'access-list A extended permit tcp any object-group SERVERS object-group WEBPORTS', 'access-group A in interface outside');
    expect(await verdict(fw, `${IN} 8005`)).toBe('allow');
    expect(await verdict(fw, 'outside tcp 198.51.100.7 1000 10.0.0.20 80')).toBe('allow');
    expect(await verdict(fw, 'outside tcp 198.51.100.7 1000 10.0.0.40 80')).toBe('drop');
    for (const line of ['object network WEB', 'host 10.0.0.40']) await fw.executeCommand(line);
    expect(await verdict(fw, 'outside tcp 198.51.100.7 1000 10.0.0.40 80')).toBe('allow');
    expect(await verdict(fw, `${IN} 80`)).toBe('drop');
  });

  it('a service group carries protocol and port together', async () => {
    const fw = await lab(
      'object-group service APPS', 'service-object tcp destination eq ssh', 'service-object tcp-udp destination eq domain', 'service-object icmp echo', 'exit',
      'access-list A extended permit object-group APPS any any', 'access-group A in interface outside');
    expect(await verdict(fw, `${IN} 22`)).toBe('allow');
    expect(await verdict(fw, 'outside udp 198.51.100.7 1000 10.0.0.5 53')).toBe('allow');
    expect(await verdict(fw, 'outside udp 198.51.100.7 1000 10.0.0.5 22')).toBe('drop');
    expect(await verdict(fw, 'outside icmp 198.51.100.7 8 0 10.0.0.5')).toBe('allow');
  });

  it('`out` filters what leaves by the interface', async () => {
    const fw = await lab('access-list NOSMTP extended deny tcp any any eq smtp', 'access-list NOSMTP extended permit ip any any', 'access-group NOSMTP out interface outside');
    expect(await verdict(fw, 'inside tcp 10.0.0.5 1000 203.0.113.9 25')).toBe('drop');
    expect(await verdict(fw, 'inside tcp 10.0.0.5 1000 203.0.113.9 80')).toBe('allow');
  });

  it('interface rules come before the global ones, then everything is denied', async () => {
    const fw = await lab(
      'access-list IFC extended deny tcp any any eq www', 'access-list ALL extended permit tcp any any eq www', 'access-list ALL extended permit tcp any any eq https',
      'access-group ALL global', 'access-group IFC in interface outside');
    expect(await verdict(fw, `${IN} 80`)).toBe('drop');
    expect(await verdict(fw, `${IN} 443`)).toBe('allow');
    expect(await verdict(fw, 'inside tcp 10.0.0.5 1000 203.0.113.9 80')).toBe('allow');
    expect(await verdict(fw, 'inside tcp 10.0.0.5 1000 203.0.113.9 25')).toBe('drop');
  });

  it('`line` inserts, `inactive` disables, `no` removes', async () => {
    const fw = await lab('access-list A extended permit ip any any', 'access-group A in interface outside', 'access-list A line 1 extended deny tcp any any eq telnet');
    expect(await verdict(fw, `${IN} 23`)).toBe('drop');
    await fw.executeCommand('access-list A extended deny tcp any any eq telnet inactive');
    expect(await verdict(fw, `${IN} 23`)).toBe('allow');
    await fw.executeCommand('no access-list A extended permit ip any any');
    expect(await verdict(fw, `${IN} 80`)).toBe('drop');
  });

  it('a time range opens and closes the entry', async () => {
    const fw = await lab('time-range PAST', 'absolute end 10:00 01 January 2001', 'exit',
      'access-list A extended permit tcp any any eq www time-range PAST', 'access-list A extended permit tcp any any eq https', 'access-group A in interface outside');
    expect(await verdict(fw, `${IN} 80`)).toBe('drop');
    expect(await verdict(fw, `${IN} 443`)).toBe('allow');
  });
});

describe('ASA access lists as they are shown', () => {
  it('folds the name hash as five captured lists do', async () => {
    const captured = { test: '0xcb4257a3', 'fifth-acl': '0x6f26777b', 'third-acl': '0x178be4f2', 'sixth-acl': '0x9d252764', 'fourth-acl': '0x5d7174ae' };
    for (const [name, hash] of Object.entries(captured)) {
      const fw = await lab(`access-list ${name} extended permit ip any any`);
      expect(await fw.executeCommand(`show access-list ${name}`)).toContain(`access-list ${name}; 1 elements; name hash: ${hash}`);
    }
  });

  it('hashes the entries as the captures do', async () => {
    const fw = await lab(
      'object network Host', 'host 10.10.10.10', 'exit', 'object network Network', 'subnet 10.0.0.0 255.0.0.0', 'exit',
      'object-group network NetworkGroup', 'network-object host 10.10.10.20', 'network-object 11.11.11.0 255.255.255.0', 'exit',
      'object-group protocol ProtocolGroupTCPUDP', 'protocol-object udp', 'protocol-object tcp', 'exit',
      'access-list NTC_Test-ACL extended permit icmp object Network any traceroute',
      'access-list NTC_Test-ACL extended permit object-group ProtocolGroupTCPUDP object Host object-group NetworkGroup gt 1024',
      'access-list NTC_Test-ACL extended permit icmp any any',
      'access-list test extended deny udp host 10.10.10.11 host 10.10.12.12 eq dnsix',
      'access-list test extended deny ip any4 any');
    const out = `${await fw.executeCommand('show access-list NTC_Test-ACL')}\n${await fw.executeCommand('show access-list test')}`;
    expect(out).toContain('permit icmp object Network any traceroute (hitcnt=0) 0xdba52ef6');
    expect(out).toContain('permit icmp 10.0.0.0 255.0.0.0 any traceroute (hitcnt=0) 0xdba52ef6');
    expect(out).toContain('permit object-group ProtocolGroupTCPUDP object Host object-group NetworkGroup gt 1024 (hitcnt=0) 0x588ac39a');
    expect(out).toContain('permit tcp host 10.10.10.10 host 10.10.10.20 gt 1024 (hitcnt=0) 0xbd45c256');
    expect(out).toContain('permit udp host 10.10.10.10 11.11.11.0 255.255.255.0 gt 1024 (hitcnt=0) 0xbc37b47d');
    expect(out).toContain('permit icmp any any (hitcnt=0) 0x939c7976');
    expect(out).toContain('deny udp host 10.10.10.11 host 10.10.12.12 eq dnsix (hitcnt=0) 0xfe42d16f');
    expect(out).toContain('deny ip any4 any (hitcnt=0) 0x60edeab9');
  });

  it('expands objects under the entry, with their own counters', async () => {
    const fw = await lab(
      'object network ip-friend', 'host 198.18.0.1', 'exit',
      'object-group service telssh', 'service-object tcp destination eq ssh', 'service-object tcp destination eq telnet', 'exit',
      'access-list third-acl extended permit object-group telssh any object ip-friend');
    const lines = (await fw.executeCommand('show access-list third-acl')).split('\n').map((line) => line.replace(/ 0x[0-9a-f]{8}$/, ''));
    expect(lines.slice(1)).toEqual([
      'access-list third-acl line 1 extended permit object-group telssh any object ip-friend (hitcnt=0)',
      '  access-list third-acl line 1 extended permit tcp any host 198.18.0.1 eq ssh (hitcnt=0)',
      '  access-list third-acl line 1 extended permit tcp any host 198.18.0.1 eq telnet (hitcnt=0)',
    ]);
  });

  it('writes numbers as the names the ASA knows, and the log options of the capture', async () => {
    const fw = await lab('access-list T extended permit tcp host 10.1.1.2 10.20.0.0 255.255.0.0 range 80 88 log 1 inactive',
      'access-list T remark explicit-deny', 'access-list T extended deny icmp any any 11');
    const out = (await fw.executeCommand('show access-list T')).split('\n').map((line) => line.replace(/ 0x[0-9a-f]{8}$/, ''));
    expect(out[1]).toBe('access-list T line 1 extended permit tcp host 10.1.1.2 10.20.0.0 255.255.0.0 range www 88 log alerts interval 300 inactive (hitcnt=0) (inactive)');
    expect(out[2]).toBe('access-list T line 2 remark explicit-deny');
    expect(out[3]).toBe('access-list T line 3 extended deny icmp any any time-exceeded (hitcnt=0)');
    expect(await fw.executeCommand('show running-config access-list')).toContain('range www 88 log alerts inactive');
  });

  it('counts hits, keeps them when the list is edited, and clears them on demand', async () => {
    const fw = await lab('access-list A extended permit tcp any any eq www', 'access-group A in interface outside');
    await verdict(fw, `${IN} 80`);
    await fw.executeCommand('access-list A extended permit tcp any any eq https');
    expect(await fw.executeCommand('show access-list A')).toMatch(/eq www \(hitcnt=1\)/);
    await fw.executeCommand('clear access-list A counters');
    expect(await fw.executeCommand('show access-list A')).toMatch(/eq www \(hitcnt=0\)/);
  });
});

describe('ASA refusals', () => {
  it.each([
    ['access-group NOPE in interface outside', 'ERROR: access-list <NOPE> does not exist'],
    ['access-list A extended permit tcp any any eq zorglub', 'Invalid input'],
    ['access-list A extended permit tcp any', 'Incomplete command'],
    ['access-list A extended permit tcp any 10.0.0.0 0.0.0.255', 'Invalid input'],
  ])('%s', async (line, answer) => {
    const fw = await lab();
    expect(await fw.executeCommand(line)).toContain(answer);
  });

  it('an object in use cannot be deleted', async () => {
    const fw = await lab('object network WEB', 'host 10.0.0.5', 'exit', 'access-list A extended permit ip any object WEB');
    expect(await fw.executeCommand('no object network WEB')).toBe('ERROR: unable to delete object (WEB). Object is being used.');
  });
});

describe('a saved ASA comes back', () => {
  it('replays its own configuration without a refusal, and filters the same', async () => {
    const fw = await lab(
      'object network WEB', 'host 10.0.0.5', 'nat (inside,outside) static 203.0.113.5', 'exit',
      'object-group network SERVERS', 'network-object object WEB', 'exit',
      'object-group service WEBPORTS tcp', 'port-object eq www', 'exit',
      'time-range ALWAYS', 'periodic daily 0:00 to 23:59', 'exit',
      'access-list A remark the web servers', 'access-list A extended permit tcp any object-group SERVERS object-group WEBPORTS log time-range ALWAYS',
      'access-group A in interface outside', 'route outside 0.0.0.0 0.0.0.0 203.0.113.254 1',
      'username bob password Tr0ub4dor&3 privilege 15', 'enable password S3cret-pass', 'ssh 10.0.0.0 255.255.255.0 inside', 'logging enable');
    const saved = fw.getRunningConfig();
    const copy = new AsaFirewall('firewall-cisco', 'ASA2', 0, 0);
    expect(await copy.replayConfig(saved)).toEqual([]);
    expect(copy.getRunningConfig()).toBe(saved);
    expect(saved).not.toContain('Tr0ub4dor');
    expect(copy.authenticateAdmin('bob', 'Tr0ub4dor&3')).toBe(true);
    expect(copy.authenticateAdmin('bob', 'wrong')).toBe(false);
    for (const machine of [fw, copy]) {
      await machine.executeCommand('enable');
      expect(await verdict(machine, 'outside tcp 198.51.100.7 1000 203.0.113.5 80')).toBe('allow');
      expect(await verdict(machine, 'outside tcp 198.51.100.7 1000 203.0.113.5 22')).toBe('drop');
    }
  });

  it('a reopened topology keeps the list, which still decides on real frames', async () => {
    const fw = await configured(['access-list A extended permit icmp any any echo', 'access-group A in interface outside',
      'access-list B extended permit icmp any any', 'access-group B in interface inside']);
    const inside = new LinuxPC('linux-pc', 'IN', 0, 0);
    const outside = new LinuxPC('linux-pc', 'EXT', 0, 0);
    await inside.executeCommand('sudo ip addr add 10.0.0.5/24 dev eth0; sudo ip route add default via 10.0.0.1');
    await outside.executeCommand('sudo ip addr add 203.0.113.9/24 dev eth0; sudo ip route add default via 203.0.113.1');
    const cables = [
      buildConnection(inside, 'eth0', fw, 'GigabitEthernet0/0', 'ethernet'),
      buildConnection(outside, 'eth0', fw, 'GigabitEthernet0/1', 'ethernet'),
    ];
    const devices = new Map<string, Equipment>([inside, outside, fw].map((device) => [device.id, device]));
    const reachable = async (from: LinuxPC, to: string): Promise<boolean> => (await from.executeCommand(`ping -c 1 -W 1 ${to}`)).includes(' 0% packet loss');
    expect(await reachable(outside, '10.0.0.5')).toBe(true);
    const reopened = await importTopology(JSON.parse(JSON.stringify(exportTopology('lab', devices, cables as never))));
    expect(reopened.warnings).toEqual([]);
    const byName = (name: string): Equipment => [...reopened.deviceInstances.values()].find((device) => device.getName() === name)!;
    const copy = byName('ASA1') as AsaFirewall;
    expect(copy.getRunningConfig()).toBe(fw.getRunningConfig());
    expect(await reachable(byName('EXT') as LinuxPC, '10.0.0.5')).toBe(true);
    await copy.executeCommand('enable');
    await copy.executeCommand('configure terminal');
    await copy.executeCommand('access-list A line 1 extended deny icmp any any');
    expect(await reachable(byName('EXT') as LinuxPC, '10.0.0.5')).toBe(false);
  });
});
