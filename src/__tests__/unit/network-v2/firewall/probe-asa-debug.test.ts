/*
 * `debug`, `undebug` and `show debug` of the ASA, read on the terminal of the session that typed them.
 * Authority: ASA command reference (show debug, undebug, arp permit-nonconnected, logging debug-trace), ASA 9.16 general CLI guide
 * (`debug icmp trace`), Cisco documents 113574 (IKEv1 main mode debugs) and 116265 (DHCP relay debugs).
 * Before the change the commands were refused: every case falls but the witness (the ping through the firewall and the tunnel).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { asaSite, IKEV1, joinOutside, LEFT, reaches, resetLab, RIGHT, twoSites, type AsaSite } from '../../../support/asaTunnelLab';

beforeEach(resetLab);

function terminal(site: AsaSite, ...lines: string[]) {
  const shell = new AsaShell(site.fw);
  const printed: string[] = [];
  const close = shell.subscribeOutput((line) => printed.push(line));
  const run = (line: string): string => shell.execute(line);
  for (const line of ['enable', ...lines]) run(line);
  return { run, close, read: () => printed.splice(0) };
}

async function tunnel() {
  const { left, right } = await twoSites();
  left.run(...IKEV1(LEFT.peer));
  right.run(...IKEV1(RIGHT.peer));
  return { left, right };
}

describe('debug', () => {
  it('witness: the ping crosses the firewalls', async () => {
    expect(await reaches((await tunnel()).left.host, '10.2.2.10')).toBe(true);
  });

  it('is enabled at a level, shown and disabled per command', async () => {
    const console = terminal(await asaSite('ASA1', LEFT));
    expect(console.run('debug icmp trace')).toBe('debug icmp trace enabled at level 1');
    expect(console.run('debug crypto ikev1 127')).toBe('debug crypto ikev1 enabled at level 127');
    expect(console.run('show debug')).toBe('debug crypto ikev1 enabled at level 127\ndebug icmp trace enabled at level 1');
    expect(console.run('show debug dhcprelay')).toBe('debug dhcprelay event is disabled.\ndebug dhcprelay packet is disabled.');
    console.run('no debug icmp trace');
    expect(console.run('show debug')).toBe('debug crypto ikev1 enabled at level 127');
    console.run('undebug all');
    expect(console.run('show debug')).toBe('');
    expect(console.run('debug icmp trace 256')).toMatch(/ERROR: %/);
    expect(console.run('debug zorglub')).toMatch(/ERROR: %/);
  });

  it('traces the echoes: without a direction to the ASA, with one through it', async () => {
    const { left, right } = await tunnel();
    await reaches(left.host, '10.2.2.10');
    const console = terminal(left, 'debug icmp trace');
    await reaches(left.host, '10.1.1.1', 1);
    expect(console.read()).toEqual([
      expect.stringMatching(/^ICMP echo request \(len 56 id \d+ seq 1\) 10\.1\.1\.10 > 10\.1\.1\.1$/), expect.stringMatching(/^ICMP echo reply \(len 56 id \d+ seq 1\) 10\.1\.1\.1 > 10\.1\.1\.10$/),
    ]);
    await reaches(left.host, '10.2.2.10', 1);
    await reaches(right.host, '10.1.1.10', 1);
    expect(console.read().map((line) => line.replace(/\(.*?\) /, ''))).toEqual([
      'Outbound ICMP echo request 10.1.1.10 > 10.2.2.10', 'Inbound ICMP echo reply 10.2.2.10 > 10.1.1.10',
      'Inbound ICMP echo request 10.2.2.10 > 10.1.1.10', 'Outbound ICMP echo reply 10.1.1.10 > 10.2.2.10',
    ]);
  });

  it('sees one echo per packet behind a dynamic PAT', async () => {
    const site = await asaSite('ASA1', LEFT);
    const outside = new LinuxPC('linux-pc', 'OUT', 0, 0);
    joinOutside(site.fw.getPort('GigabitEthernet0/1')!, outside.getPort('eth0')!);
    for (const line of ['ip link set eth0 up', 'ip addr add 203.0.113.2/24 dev eth0']) await outside.executeCommand(`sudo ${line}`);
    site.run('object network LAN', 'subnet 10.1.1.0 255.255.255.0', 'nat (inside,outside) dynamic interface', 'exit', 'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit');
    const console = terminal(site, 'debug icmp trace');
    expect(await reaches(site.host, '203.0.113.2', 1)).toBe(true);
    expect(console.read().map((line) => line.replace(/\(.*?\) /, ''))).toEqual(['Outbound ICMP echo request 10.1.1.10 > 203.0.113.2', 'Inbound ICMP echo reply 203.0.113.2 > 203.0.113.1']);
  });

  it('traces the main mode and the quick mode with the payloads and the length of the real messages', async () => {
    const { left } = await tunnel();
    const console = terminal(left, 'debug crypto ikev1 127');
    await reaches(left.host, '10.2.2.10');
    const lines = console.read();
    expect(lines[0]).toMatch(/^\[IKEv1\]: IP = 203\.0\.113\.2, IKE_DECODE SENDING Message \(msgid=0\) with payloads : HDR \+ SA \(1\) \+ .*NONE \(0\) total length : \d+$/);
    const completed = lines.indexOf('[IKEv1]: Group = 203.0.113.2, IP = 203.0.113.2, PHASE 1 COMPLETED');
    expect(lines.slice(0, completed).filter((line) => line.includes('(msgid=0)'))).toHaveLength(6);
    expect(lines[completed - 1]).toContain('RECEIVED Message (msgid=0) with payloads : HDR + ID (5) + HASH (8) + NONE (0)');
    const id = /IKE Initiator starting QM: msg id = ([0-9a-f]+)/.exec(lines.join('\n'))![1];
    expect(lines).toContain(`[IKEv1]: Group = 203.0.113.2, IP = 203.0.113.2, PHASE 2 COMPLETED (msgid=${id})`);
    const spi = /current inbound spi\s*:\s*([0-9A-F]+)/i.exec(left.run('show crypto ipsec sa'))![1].toLowerCase();
    expect(lines.join('\n')).toContain(`Security negotiation complete for LAN-to-LAN Group (203.0.113.2) Initiator, Inbound SPI = 0x${spi}`);
  });

  it('keeps the IKE decoding of the message identifiers for the high levels', async () => {
    const { right, left } = await tunnel();
    const console = terminal(right, 'debug crypto ikev1');
    await reaches(left.host, '10.2.2.10');
    const text = console.read().join('\n');
    expect(text).toContain('PHASE 2 COMPLETED');
    expect(text).toContain('(203.0.113.1) Responder');
    expect(text).not.toContain('starting QM');
  });

  it('traces the ARP requests and responses received, and an address of another subnet', async () => {
    const site = await asaSite('ASA1', LEFT);
    const console = terminal(site, 'debug arp');
    await site.host.executeCommand('sudo ip neigh flush all');
    await reaches(site.host, '10.1.1.1', 1);
    const hers = site.host.getPort('eth0')!.getMAC().toCiscoString();
    expect(console.read()[0]).toBe(`arp-in: request at inside from 10.1.1.10 ${hers} for 10.1.1.1 0000.0000.0000 having smac ${hers} dmac ffff.ffff.ffff`);
    await site.host.executeCommand('sudo ip addr flush dev eth0');
    await site.host.executeCommand('sudo ip addr add 10.9.9.9/8 dev eth0');
    await site.host.executeCommand('sudo ip neigh flush all');
    await site.host.executeCommand('ping -c 1 -W 1 10.1.1.1');
    expect(console.read()).toContain('arp-in: Arp packet received from 10.9.9.9 which is in different subnet than the connected interface 10.1.1.1/255.255.255.0');
  });

  it('traces the DHCP relay from the first request to the acknowledgement', async () => {
    const site = await asaSite('ASA1', { ...LEFT, outside: '10.0.2.1', peer: '10.0.2.2' });
    const server = new CiscoRouter('S2');
    new Cable('s').connect(server.getPort('GigabitEthernet0/0')!, site.fw.getPort('GigabitEthernet0/1')!);
    for (const line of ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.2.2 255.255.255.0', 'no shutdown', 'exit', 'ip route 10.1.1.0 255.255.255.0 10.0.2.1',
      'ip dhcp pool LAN', 'network 10.1.1.0 255.255.255.0', 'end']) await server.executeCommand(line);
    site.run('dhcprelay server 10.0.2.2 outside', 'dhcprelay enable inside');
    const console = terminal(site, 'debug dhcprelay event', 'debug dhcprelay packet');
    await site.host.executeCommand('sudo dhclient eth0');
    const client = site.host.getPort('eth0')!.getMAC().toCiscoString();
    const forwarded = ['DHCPRA: setting giaddr to 10.1.1.1.', `dhcpd_forward_request: request from ${client} forwarded to 10.0.2.2.`];
    expect(console.read()).toEqual([
      `DHCPRA: relay binding created for client ${client}.`, ...forwarded, `DHCPRA: relay binding found for client ${client}.`, `DHCPRA: forwarding reply to client ${client}.`,
      `DHCPRA: relay binding found for client ${client}.`, ...forwarded, `DHCPRA: relay binding found for client ${client}.`,
      `DHCPRA: exchange complete - relay binding deleted for client ${client}.`, `DHCPRA: forwarding reply to client ${client}.`,
    ]);
  });

  it('belongs to its session, ends with it, and goes to the logs with `logging debug-trace`', async () => {
    const site = await asaSite('ASA1', LEFT);
    const [first, second] = [terminal(site, 'debug icmp trace'), terminal(site)];
    await reaches(site.host, '10.1.1.1', 1);
    expect(first.read()).toHaveLength(2);
    expect(second.read()).toEqual([]);
    expect(second.run('show debug')).toBe('');
    site.run('logging enable', 'logging buffered debugging', 'logging debug-trace');
    await reaches(site.host, '10.1.1.1', 1);
    expect(first.read()).toEqual([]);
    expect(site.run('show logging')).toMatch(/%ASA-7-711001: ICMP echo request \(len 56 id \d+ seq 1\) 10\.1\.1\.10 > 10\.1\.1\.1/);
    first.close();
    expect(first.run('show debug')).toBe('');
  });
});
