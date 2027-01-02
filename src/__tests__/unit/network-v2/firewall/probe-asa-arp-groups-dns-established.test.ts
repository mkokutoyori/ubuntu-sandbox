/*
 * Probe: `show object-group`, `show|clear arp statistics`, `arp permit-nonconnected`, `arp rate-limit`, `show dns-hosts`, `show dns`, `clear dns-hosts cache` and `established`.
 * Authority: ASA command reference (the page of each command).
 * On the previous sources every case falls but the witness (a host of the connected subnet is learned, and the outside cannot open a connection).
 */
import { beforeEach, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { ETHERTYPE_ARP, IPAddress, MACAddress, resetCounters, type ARPPacket } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

interface Cli { executeCommand(line: string): Promise<string> }

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
});

async function lab() {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const wire = async (name: string, port: string, nameif: string, network: string): Promise<LinuxServer> => {
    const host = new LinuxServer('linux-server', name, 0, 0);
    host.powerOn();
    new Cable(name).connect(fw.getPort(port)!, host.getPort('eth0')!);
    await type(fw, 'enable', 'configure terminal', `interface ${port}`, `nameif ${nameif}`, `ip address ${network}.1 255.255.255.0`, 'no shutdown', 'exit');
    await type(host, `sudo ip addr add ${network}.10/24 dev eth0`, 'sudo ip link set eth0 up', `sudo ip route add default via ${network}.1`);
    return host;
  };
  const pc = await wire('PC', 'GigabitEthernet0/0', 'inside', '10.0.0');
  const srv = await wire('SRV', 'GigabitEthernet0/1', 'outside', '203.0.113');
  return { fw, pc, srv };
}

function claims(from: LinuxServer, sender: string, target: string): void {
  const senderMAC = from.getPort('eth0')!.getMAC();
  const packet: ARPPacket = { type: 'arp', operation: 'request', senderMAC, senderIP: new IPAddress(sender), targetMAC: new MACAddress('00:00:00:00:00:00'), targetIP: new IPAddress(target) };
  from.getPort('eth0')!.sendFrame({ srcMAC: senderMAC, dstMAC: MACAddress.broadcast(), etherType: ETHERTYPE_ARP, payload: packet });
}

const opens = async (from: LinuxServer, to: string, port: number): Promise<boolean> => /succeeded/.test(await type(from, `nc -v -z -w 1 ${to} ${port} 2>&1`));

it('witness: a neighbour of the subnet is learned, and the outside opens nothing', async () => {
  const { fw, srv } = await lab();
  claims(srv, '203.0.113.77', '203.0.113.1');
  expect(await type(fw, 'show arp')).toContain('outside 203.0.113.77 ');
  expect(await opens(srv, '10.0.0.10', 22)).toBe(false);
});

it('learns a neighbour outside the connected subnet only when permitted', async () => {
  const { fw, srv } = await lab();
  claims(srv, '198.51.100.7', '203.0.113.1');
  expect(await type(fw, 'show arp')).not.toContain('198.51.100.7');
  await type(fw, 'arp permit-nonconnected');
  claims(srv, '198.51.100.7', '203.0.113.1');
  expect(await type(fw, 'show arp')).toContain('outside 198.51.100.7 ');
  expect(await type(fw, 'show running-config arp')).toBe('arp permit-nonconnected');
  await type(fw, 'clear arp', 'no arp permit-nonconnected');
  claims(srv, '198.51.100.7', '203.0.113.1');
  expect(await type(fw, 'show arp')).not.toContain('198.51.100.7');
});

it('ignores the ARP packets above the rate', async () => {
  const { fw, srv } = await lab();
  await type(fw, 'arp rate-limit 10');
  for (let host = 100; host < 130; host++) claims(srv, `203.0.113.${host}`, '203.0.113.1');
  const learned = (await type(fw, 'show arp')).split('\n').filter((line) => /203\.0\.113\.1[0-2]\d /.test(line));
  expect(learned.length).toBe(10);
  expect(await type(fw, 'arp rate-limit 9')).toMatch(/Invalid input/);
  expect(await type(fw, 'show running-config arp')).toBe('arp rate-limit 10');
});

it('counts the packets lost without a neighbour, the collisions and the defences', async () => {
  const { fw, pc, srv } = await lab();
  await type(fw, 'clear arp', 'clear arp statistics');
  await type(pc, 'ping -c 1 -W 1 203.0.113.99');
  claims(srv, '203.0.113.1', '203.0.113.50');
  claims(srv, '203.0.113.1', '203.0.113.50');
  const shown = await type(fw, 'show arp statistics');
  expect(shown).toMatch(/^Number of ARP entries:\nASA : \d+\nDropped blocks in ARP: 1\nMaximum Queued blocks: 1\nQueued blocks: 0\n/);
  expect(shown).toContain('Interface collision ARPs Received: 2\nARP-defense Gratuitous ARPS sent: 1\n');
  expect(shown).toMatch(/Maximum Unresolved hosts: 1$/);
  await type(fw, 'clear arp statistics');
  expect(await type(fw, 'show arp statistics')).toContain('Dropped blocks in ARP: 0');
});

it('shows the object groups with the hits of their members', async () => {
  const { fw, pc } = await lab();
  await type(fw, 'object-group network CLIENTS', 'description Postes', 'network-object host 10.0.0.10', 'network-object 10.0.9.0 255.255.255.0', 'object-group network ALL', 'group-object CLIENTS', 'exit',
    'object-group service WEB tcp', 'port-object eq 22', 'exit', 'access-list IN extended permit tcp object-group ALL any object-group WEB', 'access-group IN in interface inside');
  await opens(pc, '203.0.113.10', 22);
  expect(await type(fw, 'show object-group id CLIENTS')).toBe([
    'object-group network CLIENTS (hitcnt=1)', ' description Postes', ' network-object host 10.0.0.10 (hitcnt=1)', ' network-object 10.0.9.0 255.255.255.0 (hitcnt=0)',
  ].join('\n'));
  expect(await type(fw, 'show object-group service')).toBe('object-group service WEB tcp\n port-object eq ssh');
  expect(await type(fw, 'show object-group')).toContain('object-group network ALL (hitcnt=1)\n group-object CLIENTS (hitcnt=1)');
  expect(await type(fw, 'show object-group id NONE')).toMatch(/does not exist/);
});

it('shows and clears the names it resolved', async () => {
  const { fw, srv } = await lab();
  await type(srv, "echo 'address=/www.example.com/203.0.113.10' > /tmp/d.conf", 'sudo dnsmasq -C /tmp/d.conf --no-daemon &');
  await type(fw, 'dns domain-lookup outside', 'dns server-group DefaultDNS', 'name-server 203.0.113.10', 'exit', 'name 10.0.0.10 poste', 'object network SITE', 'fqdn www.example.com', 'exit',
    'access-list IN extended permit tcp any object SITE', 'access-group IN in interface inside');
  await type(fw, 'ping www.example.com repeat 1');
  expect(await type(fw, 'show access-list IN')).toContain('203.0.113.10');
  const hosts = await type(fw, 'show dns-hosts');
  expect(hosts).toContain('Host                             Flags      Age Type        Address(es)\n');
  expect(hosts).toContain('www.example.com                  (temp, OK) 0    IP         203.0.113.10');
  expect(hosts).toContain('poste                            (perm, OK) 0    IP         10.0.0.10');
  expect(await type(fw, 'show dns host www.example.com')).toMatch(/^Name: www\.example\.com\n {2}Address: 203\.0\.113\.10 {32,}TTL \d\d:\d\d:\d\d$/);
  await type(fw, 'clear dns-hosts cache');
  expect(await type(fw, 'show dns-hosts')).not.toContain('www.example.com');
  expect(await type(fw, 'show dns-hosts')).toContain('poste ');
});

it('lets a server come back to the client that called it, on the permitted ports only', async () => {
  const { fw, pc, srv } = await lab();
  const rule = 'established tcp 22 0 permitto tcp 22 permitfrom tcp 1024-65535';
  await type(fw, 'sysopt connection timewait', rule);
  expect(await opens(srv, '10.0.0.10', 22)).toBe(false);
  expect(await opens(pc, '203.0.113.10', 22)).toBe(true);
  expect(await opens(srv, '10.0.0.10', 22)).toBe(true);
  expect(await type(fw, 'show running-config established')).toBe(rule);
  await type(fw, 'access-list OUT extended deny tcp any any eq 22', 'access-group OUT in interface outside');
  expect(await opens(srv, '10.0.0.10', 22)).toBe(false);
  await type(fw, 'no access-group OUT in interface outside', `no ${rule}`, 'established tcp 22 0 permitto tcp 23 permitfrom tcp 0');
  expect(await opens(srv, '10.0.0.10', 22)).toBe(false);
  await type(fw, 'established tcp 22');
  expect(await opens(srv, '10.0.0.10', 22)).toBe(true);
  expect(await type(fw, 'established icmp 0')).toMatch(/Invalid input/);
});
