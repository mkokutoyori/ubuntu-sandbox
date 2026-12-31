/*
 * Probe: `names` and `name`, the options of `ping` (size, data, validate, interface name, source of `ping tcp`) and its dialogue,
 * `retries` and `timeout` of a DNS server group.
 * Authority: official_docs/cisco/asa, command reference (names, name, ping, retries, timeout (dns server-group)). The same reference
 * describes no `telnet` or `ssh` client on the ASA: those words only grant access to it.
 * On the previous sources 14 of the 15 cases fall; the one that passes is the witness, which only needs the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { NO_NETEM } from '@/network/hardware/Netem';
import { MACAddress, resetCounters, type ICMPPacket, type IPv4Packet, type UDPPacket } from '@/network/core/types';
import type { TcpSegment } from '@/network/tcp/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { answeredOn } from '../../../support/interactionPlan';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

interface Cli { executeCommand(line: string): Promise<string> }

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

const INVALID = /ERROR: % Invalid input/;

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
});

async function lab() {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  const cable = new Cable('out');
  cable.connect(fw.getPort('GigabitEthernet0/1')!, server.getPort('eth0')!);
  await type(server, 'sudo ip addr add 203.0.113.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add 10.0.0.0/24 via 203.0.113.1');
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit');
  const sent: IPv4Packet[] = [];
  const transmit = cable.transmit.bind(cable);
  cable.transmit = ((frame: { payload?: unknown }, from: unknown, ...others: unknown[]) => {
    const packet = frame.payload as IPv4Packet | undefined;
    if (from === fw.getPort('GigabitEthernet0/1') && packet?.type === 'ipv4') sent.push(packet);
    return (transmit as (...all: unknown[]) => unknown)(frame, from, ...others);
  }) as typeof cable.transmit;
  const shell = new AsaShell(fw);
  shell.execute('enable');
  const echoes = (): ICMPPacket[] => sent.map((packet) => packet.payload as ICMPPacket).filter((payload) => payload?.type === 'icmp' && payload.icmpType === 'echo-request');
  const slowDown = (delayMs: number): void => { cable.setEgressNetem(fw.getPort('GigabitEthernet0/1')!, { ...NO_NETEM, delayMs }); };
  return { fw, server, slowDown, sent, echoes, dialogue: (line: string, ...answers: string[]) => answeredOn((typed) => fw.executeCommand(typed), shell.interactionPlanFor(line), ...answers) };
}

describe('ping', () => {
  it('witness: the lab carries traffic', async () => {
    const { fw, echoes } = await lab();
    expect(await type(fw, 'ping 203.0.113.10')).toContain('Success rate is 100 percent (5/5)');
    expect(echoes()).toHaveLength(5);
  });

  it('sends datagrams of the size asked, filled with the pattern', async () => {
    const { fw, sent, echoes } = await lab();
    expect(await type(fw, 'ping 203.0.113.10 size 500 data 1234 repeat 2')).toMatch(/^Sending 2, 500-byte ICMP Echos to 203\.0\.113\.10, timeout is 2 seconds:\n!!\n/);
    expect(sent.map((packet) => packet.totalLength)).toEqual([500, 500]);
    expect(echoes()[0].data?.slice(0, 4)).toEqual([0x12, 0x34, 0x12, 0x34]);
  });

  it('sends 100 bytes of abcd when nothing is asked', async () => {
    const { fw, sent, echoes } = await lab();
    await type(fw, 'ping 203.0.113.10 repeat 1');
    expect(sent[0].totalLength).toBe(100);
    expect(echoes()[0].data?.slice(0, 2)).toEqual([0xab, 0xcd]);
  });

  it('validates the answer when asked, and refuses what the grammar does not hold', async () => {
    const { fw } = await lab();
    expect(await type(fw, 'ping 203.0.113.10 size 200 validate')).toContain('100 percent');
    expect(await type(fw, 'ping 203.0.113.10 data 12345')).toMatch(INVALID);
    expect(await type(fw, 'ping 203.0.113.10 size 70000')).toMatch(INVALID);
    expect(await type(fw, 'ping tcp 203.0.113.10 22 size 200')).toMatch(INVALID);
  });

  it('takes the address of the interface named, whatever the way out', async () => {
    const { fw, sent } = await lab();
    expect(await type(fw, 'ping inside 203.0.113.10 repeat 1')).toContain('100 percent');
    expect(String(sent[0].sourceIP)).toBe('10.0.0.1');
  });

  it('counts an answer later than the timeout as lost', async () => {
    const { fw, slowDown } = await lab();
    slowDown(1200);
    const slow = await type(fw, 'ping 203.0.113.10 repeat 2 timeout 1');
    expect(slow).toContain('Success rate is 0 percent');
    expect(await type(fw, 'ping 203.0.113.10 repeat 2 timeout 2')).toMatch(/100 percent \(2\/2\), round-trip min\/avg\/max = 1200\/1200\/1200 ms/);
  });

  it('TCP: says where it comes from, and moves off a busy port', async () => {
    const { fw, sent } = await lab();
    await type(fw, 'ping tcp 203.0.113.10 22 repeat 1');
    const answer = await type(fw, 'ping tcp 203.0.113.10 22 repeat 2 source 203.0.113.1 4321');
    expect(answer).toMatch(/^Type escape sequence to abort\.\nSending 2 TCP SYN requests to 203\.0\.113\.10 port 22\nfrom 203\.0\.113\.1 starting port 4321, timeout is 2 seconds:\n!!\n/);
    const ports = sent.map((packet) => packet.payload as TcpSegment).filter((segment) => segment.type === 'tcp' && segment.flags.syn).map(({ sourcePort }) => sourcePort);
    expect(ports.slice(-2)).toEqual([4321, 4322]);
    fw.getTcpStack().connect('203.0.113.10', 22, { localPort: (await import('@/network/core/ports/PortNumber')).PortNumber.of(5000) });
    expect(await type(fw, 'ping tcp 203.0.113.10 22 repeat 1 source 203.0.113.1 5000')).toContain('Source port 5000 in use! Using port 5001 instead.\nSending 1 TCP SYN');
  });

  it('asks its questions when typed alone', async () => {
    const { dialogue, sent } = await lab();
    const icmp = await dialogue('ping', '', '', '203.0.113.10', '3', '300', '', '', '');
    expect(icmp.slice(0, -1)).toEqual(['TCP [n]: ', 'Interface: ', 'Target IP address: ', 'Repeat count: [5] ', 'Datagram size: [100] ', 'Timeout in seconds: [2] ', 'Extended commands [n]: ', 'Sweep range of sizes [n]: ']);
    expect(icmp.at(-1)).toMatch(/^Sending 3, 300-byte ICMP Echos/);
    expect(sent.map((packet) => packet.totalLength)).toEqual([300, 300, 300]);
    const tcp = await dialogue('ping', 'y', '', '203.0.113.10', '22', 'y', '203.0.113.1', '4000', '1', '');
    expect(tcp.at(-1)).toContain('from 203.0.113.1 starting port 4000, timeout is 2 seconds:');
  });
});

describe('names', () => {
  it('shows the name in place of the address until `no names`', async () => {
    const { fw } = await lab();
    await type(fw, 'names', 'name 203.0.113.1 sa_outside description the way out');
    expect(await type(fw, 'show ip address')).toMatch(/outside\s+sa_outside\s/);
    expect(await type(fw, 'show running-config')).toContain('ip address sa_outside 255.255.255.0');
    expect(await type(fw, 'show names')).toBe('name 203.0.113.1 sa_outside description the way out');
    await type(fw, 'no names');
    expect(await type(fw, 'show ip address')).toMatch(/outside\s+203\.0\.113\.1\s/);
    expect(await type(fw, 'show running-config')).toMatch(/^no names\nname 203\.0\.113\.1 sa_outside description the way out$/m);
  });

  it('is accepted where an address is, and sent as an address', async () => {
    const { fw, sent } = await lab();
    await type(fw, 'names', 'name 203.0.113.10 server', 'name 192.0.2.0 lan', 'name 10.0.0.9 second');
    expect(await type(fw, 'ping server repeat 1')).toContain('100 percent');
    expect(String(sent[0].destinationIP)).toBe('203.0.113.10');
    expect(await type(fw, 'route outside lan 255.255.255.0 server')).toBe('');
    expect(await type(fw, 'show running-config route')).toBe('route outside lan 255.255.255.0 server 1');
    expect(await type(fw, 'interface GigabitEthernet0/0', 'ip address second 255.255.255.0')).toBe('');
    expect(String(fw.getPort('GigabitEthernet0/0')!.getIPAddress())).toBe('10.0.0.9');
  });

  it('keeps one name per address and refuses a mask or a name it cannot hold', async () => {
    const { fw } = await lab();
    await type(fw, 'names', 'name 192.0.2.1 first', 'name 192.0.2.1 second');
    expect(await type(fw, 'show names')).toBe('name 192.0.2.1 second');
    expect(await type(fw, 'name 255.255.255.0 class-C-mask')).toMatch(INVALID);
    expect(await type(fw, 'name 192.0.2.2 2nd')).toMatch(INVALID);
    expect(await type(fw, `name 192.0.2.2 ${'a'.repeat(64)}`)).toMatch(INVALID);
  });
});

describe('the DNS server group', () => {
  const GROUP = ['dns domain-lookup outside', 'dns server-group DefaultDNS'];

  async function servers(...lines: string[]) {
    const built = await lab();
    await type(built.fw, ...GROUP, 'name-server 203.0.113.20', ...lines);
    const asked = (): string[] => built.sent.filter((packet) => (packet.payload as UDPPacket)?.type === 'udp' && (packet.payload as UDPPacket).destinationPort === 53).map(({ destinationIP }) => String(destinationIP));
    await type(built.server, 'sudo ip addr add 203.0.113.20/24 dev eth0', 'sudo ip addr add 203.0.113.21/24 dev eth0', 'sudo ip addr add 203.0.113.22/24 dev eth0', 'sudo iptables -A INPUT -p udp --dport 53 -j DROP');
    return { ...built, asked };
  }

  it('asks the whole list again as many times as `retries` says', async () => {
    const { fw, asked } = await servers('name-server 203.0.113.21', 'name-server 203.0.113.22', 'retries 1', 'exit');
    await type(fw, 'ping www.example.com');
    expect(asked()).toEqual(['203.0.113.20', '203.0.113.21', '203.0.113.22', '203.0.113.20', '203.0.113.21', '203.0.113.22']);
  });

  it('retries twice by default and not at all with 0', async () => {
    const usual = await servers('exit');
    await type(usual.fw, 'ping www.example.com');
    expect(usual.asked()).toHaveLength(3);
    const never = await servers('retries 0', 'exit');
    await type(never.fw, 'ping www.example.com');
    expect(never.asked()).toHaveLength(1);
  });

  it('gives up on an answer later than the timeout, which doubles at each round', async () => {
    const { fw, server, slowDown, asked } = await servers('timeout 1', 'retries 0', 'exit');
    await type(server, 'sudo iptables -F INPUT', "echo 'address=/www.example.com/203.0.113.10' > /tmp/d.conf", 'sudo dnsmasq -C /tmp/d.conf --no-daemon &');
    slowDown(1400);
    expect(await type(fw, 'ping www.example.com repeat 1')).toContain('Unrecognized host');
    await type(fw, 'dns server-group DefaultDNS', 'retries 1', 'exit');
    expect(await type(fw, 'ping www.example.com repeat 2')).toContain('\n?!\n');
    expect(asked()).toHaveLength(3);
  });

  it('is written in the configuration when it is not the default, and refuses what is out of range', async () => {
    const { fw } = await lab();
    await type(fw, ...GROUP, 'retries 5', 'timeout 10');
    expect(await type(fw, 'retries 11')).toMatch(INVALID);
    expect(await type(fw, 'timeout 0')).toMatch(INVALID);
    expect(await type(fw, 'show running-config')).toContain('dns server-group DefaultDNS\n retries 5\n timeout 10');
    await type(fw, 'no retries', 'no timeout');
    expect(await type(fw, 'show running-config')).not.toMatch(/^ (?:retries|timeout) \d+$/m);
  });
});
