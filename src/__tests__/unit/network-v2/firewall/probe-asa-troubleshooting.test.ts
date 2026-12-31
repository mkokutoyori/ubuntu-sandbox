/*
 * What an ASA administrator reads when traffic does not pass: `show conn`, `clear conn`, `packet-tracer`,
 * `show asp drop` and `capture`. Authority: ASA command reference (same names), the Cisco note 118097
 * (samples of show capture, both directions of `match`) and ntc-templates cisco_asa/show_asp_drop.
 *
 * Every packet is real traffic between Linux hosts, except the traced ones. The 16 cases fall on the sources
 * before the change (packet-tracer had another renderer, the other commands did not exist or counted nothing).
 */
import { describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

const ARP = 'arp outside 203.0.113.200 0050.56b0.00aa';
const INSPECT_ICMP = ['policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit'];
const TRACE = 'packet-tracer input inside tcp 10.1.1.10 40000 203.0.113.200 80';

function lab(...lines: string[]) {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  const fw = new AsaFirewall('firewall-cisco', 'ASA1', 0, 0);
  const shell = new AsaShell(fw);
  const run = (...typed: string[]): string => typed.reduce((_, line) => shell.execute(line), '');
  run('enable', 'configure terminal',
    'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.1.1.1 255.255.255.0', 'no shutdown',
    'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit', ...lines, 'end');
  return { fw, run };
}

async function cabled(...lines: string[]) {
  const base = lab(...lines);
  const client = new LinuxPC('linux-pc', 'CLIENT', 0, 0);
  const server = new LinuxServer('linux-server', 'SERVER', 0, 0);
  const plug = async (host: LinuxPC | LinuxServer, port: string, address: string, gateway: string) => {
    new Cable(port).connect(host.getPort('eth0')!, base.fw.getPort(port)!);
    for (const line of ['ip link set eth0 up', `ip addr add ${address}/24 dev eth0`, `ip route add default via ${gateway}`]) await host.executeCommand(`sudo ${line}`);
  };
  await plug(client, 'GigabitEthernet0/0', '10.1.1.10', '10.1.1.1');
  await plug(server, 'GigabitEthernet0/1', '203.0.113.200', '203.0.113.1');
  await server.executeCommand('sudo systemctl start nginx');
  return { ...base, client, server };
}

const types = (text: string): string[] => [...text.matchAll(/^Type: (.*)$/gm)].map((found) => found[1]);
const phase = (text: string, type: string): string => text.split('\n\n').find((block) => block.includes(`Type: ${type}\n`)) ?? '';

describe('packet-tracer', () => {
  it('describes each phase the packet crosses, then the result', () => {
    const { run } = lab(ARP);
    const text = run(TRACE);
    expect(types(text)).toEqual(['ROUTE-LOOKUP', 'ACCESS-LIST', 'NAT', 'IP-OPTIONS', 'NAT', 'IP-OPTIONS', 'FLOW-CREATION',
      'INPUT-ROUTE-LOOKUP-FROM-OUTPUT-ROUTE-LOOKUP', 'ADJACENCY-LOOKUP']);
    expect(phase(text, 'ROUTE-LOOKUP')).toContain('Found next-hop 203.0.113.200 using egress ifc  outside(vrfid:0)');
    expect(phase(text, 'ACCESS-LIST')).toContain('Config:\nImplicit Rule');
    expect(text.split('Result:\n').pop()).toBe(['input-interface: inside(vrfid:0)', 'input-status: up', 'input-line-status: down',
      'output-interface: outside(vrfid:0)', 'output-status: up', 'output-line-status: down', 'Action: allow'].join('\n'));
  });

  it('without an address resolution of the next hop, the packet is not sent', () => {
    expect(lab().run(TRACE)).toContain('Action: drop\nDrop-reason: (no-v4-adjacency) No valid V4 adjacency.');
  });

  it('quotes the access list line that refuses', () => {
    const { run } = lab(ARP, 'access-list NO extended deny tcp any any eq www', 'access-list NO extended permit ip any any', 'access-group NO in interface inside');
    const text = run(TRACE);
    expect(phase(text, 'ACCESS-LIST')).toBe(['Phase: 2', 'Type: ACCESS-LIST', 'Subtype: log', 'Result: DROP', 'Config:',
      'access-group NO in interface inside', 'access-list NO extended deny tcp any any eq www', 'Additional Information:'].join('\n'));
    expect(text).toContain('Drop-reason: (acl-drop) Flow is denied by configured rule');
    expect(run(TRACE.replace(/80$/, '81'))).toContain('Action: allow');
  });

  it('shows both translations and their rules', () => {
    const { run } = lab(ARP, 'object network SRV', 'host 10.1.1.20', 'nat (inside,outside) static 203.0.113.20', 'object network LAN', 'subnet 10.1.1.0 255.255.255.0',
      'nat (inside,outside) dynamic interface', 'access-list OUT extended permit ip any any', 'access-group OUT in interface outside', 'arp inside 10.1.1.20 0050.56b0.00bb');
    expect(phase(run(TRACE), 'NAT')).toContain('object network LAN\n nat (inside,outside) dynamic interface\nAdditional Information:\nDynamic translate 10.1.1.10/40000 to 203.0.113.1/');
    const back = run('packet-tracer input outside tcp 203.0.113.200 5000 203.0.113.20 443');
    expect(types(back)[0]).toBe('UN-NAT');
    expect(phase(back, 'UN-NAT')).toContain('NAT divert to egress interface inside(vrfid:0)\nUntranslate 203.0.113.20/443 to 10.1.1.20/443');
    expect(back).toContain('Subtype: rpf-check');
  });

  it('names the inspection of the flow', () => {
    const text = lab(ARP).run('packet-tracer input inside udp 10.1.1.10 5000 203.0.113.200 53');
    expect(text).toContain('Subtype: inspect-dns');
    expect(text).toContain('  inspect dns preset_dns_map\nservice-policy global_policy global');
  });

  it('decides for the firewall itself, and for a raw protocol', () => {
    const { run } = lab(ARP, 'ssh 10.1.1.0 255.255.255.0 inside');
    const toBox = (port: number) => run(`packet-tracer input inside tcp 10.1.1.10 5000 10.1.1.1 ${port}`);
    expect(toBox(22)).toContain('egress ifc  identity(vrfid:0)');
    expect(toBox(22)).toContain('output-interface: NP Identity Ifc');
    expect(toBox(22)).toContain('Action: allow');
    expect(toBox(23)).toContain('Action: drop');
    expect(run('packet-tracer input inside rawip 10.1.1.10 47 203.0.113.200')).toContain('Action: allow');
  });

  it('refuses what it cannot decide, and leaves nothing behind', () => {
    const { run } = lab(ARP);
    run(TRACE);
    expect(run('show conn')).toBe('0 in use, 0 most used');
    expect(run('show asp drop')).not.toContain('(acl-drop)');
    for (const typed of [`${TRACE} transmit`, `${TRACE} xml`, 'packet-tracer input nowhere tcp 1.1.1.1 1 2.2.2.2 2', 'packet-tracer input inside icmp 1.1.1.1 99 0 2.2.2.2']) {
      expect(run(typed)).toContain('Invalid input');
    }
  });

  it('finds an existing flow again', async () => {
    const { run, client } = await cabled();
    await client.executeCommand('ping -c 1 203.0.113.200');
    const opened = run('show conn');
    expect(opened).toContain('ICMP');
    const port = /inside 10\.1\.1\.10:(\d+)/.exec(opened)![1];
    expect(run(`packet-tracer input inside icmp 10.1.1.10 8 0 ${port} 203.0.113.200`)).toContain('using existing flow');
  });
});

describe('show conn and clear conn', () => {
  it('reads the state and the application bytes of a real exchange', async () => {
    const { run, client } = await cabled('sysopt connection timewait');
    await client.executeCommand('echo ping | nc 203.0.113.200 80 &');
    expect(run('show conn')).toMatch(/^1 in use, 1 most used\nTCP outside 203\.0\.113\.200:80 inside 10\.1\.1\.10:\d+, idle 0:00:\d\d, bytes \d+, flags U/);
    run('clear conn protocol tcp');
    await client.executeCommand('ping -c 1 203.0.113.200');
    expect(run('show conn protocol icmp')).toMatch(/\nICMP outside 203\.0\.113\.200:0 inside 10\.1\.1\.10:\d+, idle 0:00:\d\d, bytes \d+, flags -/);
    expect(run('show conn count')).toMatch(/^1 in use, \d+ most used$/);
    expect(run('show conn address 10.1.1.99')).toMatch(/^1 in use, \d+ most used$/);
    run('clear conn address 10.1.1.99');
    expect(run('show conn count')).toContain('1 in use');
    run('clear conn address 10.1.1.10');
    expect(run('show conn count')).toContain('0 in use');
  });
});

describe('show asp drop', () => {
  it('counts the real packets the policy refuses, and can be cleared', async () => {
    const { run, client } = await cabled('access-list NO extended deny icmp any any', 'access-list NO extended permit ip any any', 'access-group NO in interface inside');
    expect(run('show asp drop')).toBe('Frame drop:\n\nLast clearing: Never\n\nFlow drop:\n\nLast clearing: Never');
    await client.executeCommand('ping -c 2 -W 1 203.0.113.200');
    const row = run('show asp drop').split('\n')[1];
    expect(row).toMatch(/^ {2}Flow is denied by configured rule \(acl-drop\) +2$/);
    expect(row).toHaveLength(78);
    run('clear asp drop');
    expect(run('show asp drop frame')).toMatch(/^Frame drop:\n\nLast clearing: \d\d:\d\d:\d\d UTC \w{3} \d+ \d{4} by enable_15$/);
  });

  it('names the reason, not only the fact', async () => {
    const { run, fw } = await cabled();
    expect(run('show asp drop frame tcp-not-syn')).toContain('Frame drop:');
    expect(run('show asp drop frame nonsense')).toContain('Invalid input');
    expect(fw.dropCounters()).toBeDefined();
  });
});

describe('capture', () => {
  it('stores both directions of a match, on the interface named', async () => {
    const { run, client } = await cabled(...INSPECT_ICMP);
    run('capture CAP interface inside match icmp host 10.1.1.10 host 203.0.113.200');
    expect(run('show capture')).toBe('capture CAP type raw-data interface inside [Capturing - 0 bytes]\n  match icmp host 10.1.1.10 host 203.0.113.200');
    await client.executeCommand('ping -c 2 203.0.113.200');
    await client.executeCommand('curl -s http://203.0.113.200/');
    const lines = run('show capture CAP').split('\n');
    expect(lines[0]).toBe('4 packets captured');
    expect(lines[2]).toMatch(/^ {3}1: \d\d:\d\d:\d\d\.\d{6} {7}10\.1\.1\.10 > 203\.0\.113\.200: icmp: echo request$/);
    expect(lines[3]).toMatch(/203\.0\.113\.200 > 10\.1\.1\.10: icmp: echo reply$/);
    expect(lines.at(-1)).toBe('4 packets shown');
    expect(run('show capture CAP count 1')).toContain('1 packets shown');
    expect(run('show capture')).toMatch(/\[Capturing - [1-9]\d* bytes\]/);
  });

  it('prints TCP segments, and an access list keeps one direction', async () => {
    const { run, client } = await cabled('access-list WEB extended permit tcp any any eq www');
    run('capture W access-list WEB interface outside');
    await client.executeCommand('curl -s http://203.0.113.200/');
    const text = run('show capture W');
    expect(text).toMatch(/10\.1\.1\.10\.\d+ > 203\.0\.113\.200\.80: S (\d+):\1\(0\) win \d+ <mss 1380/);
    expect(text).toMatch(/\.80: P \d+:\d+\(\d+\) ack \d+ win \d+/);
    expect(text).not.toContain('203.0.113.200.80 > ');
    expect(run('show capture W detail count 1')).toMatch(/[0-9a-f.]{14} [0-9a-f.]{14} 0x0800 Length: \d+\n {6}10\.1\.1\.10/);
  });

  it('sees ARP only when asked, and stops, starts, empties and disappears', async () => {
    const { run, client } = await cabled(...INSPECT_ICMP);
    run('capture A ethernet-type arp interface inside', 'capture I interface inside');
    await client.executeCommand('sudo ip neigh flush all');
    await client.executeCommand('ping -c 1 203.0.113.200');
    expect(run('show capture A')).toContain('arp who-has 10.1.1.1 tell 10.1.1.10');
    expect(run('show capture I')).not.toContain('arp');
    run('capture I stop');
    expect(run('show capture')).toContain('capture I type raw-data interface inside [Stopped');
    await client.executeCommand('ping -c 1 203.0.113.200');
    expect(run('show capture I')).toContain('2 packets captured');
    run('no capture I stop', 'clear capture I');
    await client.executeCommand('ping -c 3 203.0.113.200');
    expect(run('show capture I')).toContain('6 packets captured');
    run('no capture I');
    expect(run('show capture I')).toContain('Invalid input');
    expect(run('show running-config')).not.toContain('capture');
  });

  it('stops when the buffer is full, unless it is circular', async () => {
    const { run, client } = await cabled(...INSPECT_ICMP);
    run('capture F buffer 300 interface inside', 'capture C buffer 300 circular-buffer interface inside');
    await client.executeCommand('ping -c 4 203.0.113.200');
    expect(run('show capture')).toMatch(/capture F .*\[Buffer Full - \d+ bytes\]/);
    expect(run('show capture F')).toContain('3 packets captured');
    expect(run('show capture C')).toMatch(/3 packets captured[^]*echo reply/);
  });

  it('keeps the dropped packets with their reason', async () => {
    const { run, client } = await cabled('access-list NO extended deny icmp any any', 'access-list NO extended permit ip any any', 'access-group NO in interface inside');
    run('capture D type asp-drop acl-drop', 'capture N type asp-drop no-route');
    await client.executeCommand('ping -c 1 -W 1 203.0.113.200');
    expect(run('show capture D')).toMatch(/1 packets captured\n\n.*icmp: echo request Drop-reason: \(acl-drop\) Flow is denied by configured rule\n1 packets shown/);
    expect(run('show capture N')).toContain('0 packets captured');
    expect(run('capture X type asp-drop interface inside')).toContain('Invalid input');
  });
});
