/*
 * DHCPv6 on the ASA: address client, Prefix Delegation client, stateless server and relay agent, on the client, server and relay
 * engines shared by the hosts, the routers and the FortiGate.
 * Authority: ASA command reference (ipv6 address dhcp, ipv6 dhcp client pd [hint], ipv6 dhcp pool, ipv6 dhcp server, import,
 * ipv6 dhcprelay server|enable|timeout, show ipv6 dhcp, show ipv6 general-prefix, show ipv6 dhcprelay binding|statistics).
 * On the previous sources 10 of the 12 cases fall; the static lab (witness) and the case made of refusals pass either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { DHCPv6Packet } from '@/network/dhcpv6/DHCPv6Packet';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters, type EthernetFrame, type IPv6Packet, type UDPPacket } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }

let clock: VirtualTimeScheduler;

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function meanwhile<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => { done = true; });
  while (!done) {
    clock.advance(500);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  return run;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const POOL = ['ipv6 local pool CUSTOMERS 2001:db8:1200::/40 56', 'ipv6 dhcp pool WAN', 'address prefix 2001:db8:ff::/64 lifetime 600 500', 'prefix-delegation pool CUSTOMERS', 'dns-server 2001:db8:53::53', 'domain-name isp.example', 'exit'];
const SERVING = ['interface GigabitEthernet0/0', 'ipv6 dhcp server WAN', 'exit'];

async function lab(isp: readonly string[] = [...POOL, ...SERVING]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const provider = new CiscoRouter('ISP');
  const inner = new LinuxPC('linux-pc', 'IN', 0, 0);
  new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, inner.getPort('eth0')!);
  new Cable('b').connect(fw.getPort('GigabitEthernet0/1')!, provider.getPort('GigabitEthernet0/0')!);
  await type(provider, 'enable', 'configure terminal', 'ipv6 unicast-routing', 'interface GigabitEthernet0/0', 'ipv6 address 2001:db8:ff::1/64', 'no shutdown', 'exit', ...isp, 'end');
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'no shutdown', 'interface GigabitEthernet0/1', 'nameif outside', 'no shutdown');
  await type(inner, 'sudo ip link set eth0 up');
  return { fw, provider, inner };
}

const messages = (device: AsaFirewall | CiscoRouter): DHCPv6Packet[] => {
  const seen: DHCPv6Packet[] = [];
  device.getBus().subscribe('port.frame.tx-requested', ({ payload }) => {
    const udp = ((payload.frame as EthernetFrame).payload as IPv6Packet).payload as UDPPacket | undefined;
    if (udp?.payload instanceof DHCPv6Packet) seen.push(udp.payload);
  });
  return seen;
};

const reaches = async (host: LinuxPC, target: string): Promise<boolean> => (await meanwhile(host.executeCommand(`ping -6 -c 1 -W 1 ${target}`))).includes(' 0% packet loss');
const addressesOf = async (host: LinuxPC): Promise<string> => host.executeCommand('ip -6 addr show dev eth0');

describe('the lab', () => {
  it('carries IPv6 with static addresses', async () => {
    const { fw, provider, inner } = await lab();
    await type(fw, 'interface GigabitEthernet0/0', 'ipv6 address 2001:db8:1::1/64', 'interface GigabitEthernet0/1', 'ipv6 address 2001:db8:ff::2/64');
    await type(provider, 'configure terminal', 'ipv6 route 2001:db8:1::/64 2001:db8:ff::2', 'end');
    await type(inner, 'sudo ip -6 addr add 2001:db8:1::10/64 dev eth0', 'sudo ip -6 route add default via 2001:db8:1::1');
    expect(await reaches(inner, '2001:db8:ff::1')).toBe(true);
  });
});

describe('the address client', () => {
  it('asks a real server, holds the address it gives and renews it at T1', async () => {
    const { fw } = await lab();
    const sent = messages(fw);
    await type(fw, 'ipv6 address dhcp');
    expect(sent.map(({ msgType }) => msgType)).toEqual(['SOLICIT', 'REQUEST']);
    const view = await type(fw, 'show ipv6 dhcp interface outside');
    expect(view).toMatch(/^GigabitEthernet0\/1 is in client mode\n {2}Prefix State is IDLE\n {2}Address State is OPEN\n {2}Renew for address will be sent in 00:04:10\n {2}List of known servers:\n {4}Reachable via address: fe80::/);
    expect(view).toMatch(/\n {6}IA NA: IA ID 0x00020001, T1 250, T2 400\n {8}Address: 2001:db8:ff::\S+\/128\n {16}preferred lifetime 500, valid lifetime 600\n {16}expires at \w{3} \d\d \d{4} \d\d:\d\d [AP]M \(600 seconds\)\n {6}DNS server: 2001:db8:53::53\n {6}Domain name: isp\.example\n/);
    clock.advance(260_000);
    expect(sent.map(({ msgType }) => msgType)).toEqual(['SOLICIT', 'REQUEST', 'RENEW']);
    expect(await type(fw, 'show ipv6 dhcp client statistics')).toMatch(/Total number of Renew messages sent: +1\n/);
    expect(await type(fw, 'show ipv6 interface outside')).toContain('/128');
    await type(fw, 'interface GigabitEthernet0/1', 'no ipv6 address dhcp');
    expect(sent.at(-1)!.msgType).toBe('RELEASE');
    expect(await type(fw, 'show ipv6 interface brief')).not.toContain('2001:db8:ff::');
  });

  it('takes the default route of the router that advertises itself, only when asked', async () => {
    const { fw } = await lab();
    await type(fw, 'ipv6 address dhcp');
    expect(await type(fw, 'show ipv6 route')).not.toContain('::/0');
    await type(fw, 'interface GigabitEthernet0/1', 'ipv6 address dhcp setroute default');
    expect(await type(fw, 'show ipv6 route')).toMatch(/\nS {3}::\/0 \[1\/0\]\n {5}via fe80::\S+, outside\n/);
    expect(await type(fw, 'show running-config interface GigabitEthernet0/1')).toContain(' ipv6 address dhcp setroute default');
    expect(await type(fw, 'show running-config ipv6')).not.toContain('ipv6 route');
  });

  it('gives autoconfiguration a trusted router: the one whose server gave the address', async () => {
    const { fw } = await lab();
    await type(fw, 'ipv6 address autoconfig default trust dhcp');
    expect(await type(fw, 'show ipv6 route')).not.toContain('::/0');
    await type(fw, 'ipv6 address dhcp');
    expect(await type(fw, 'show ipv6 route')).toMatch(/\nS {3}::\/0 \[1\/0\]\n {5}via fe80::\S+, outside\n/);
  });

  it('keeps asking until a server answers', async () => {
    const { fw, provider } = await lab(POOL);
    await type(fw, 'ipv6 address dhcp');
    clock.advance(10_000);
    expect(await type(fw, 'show ipv6 dhcp interface outside')).toContain('Address State is IDLE');
    await type(provider, 'configure terminal', ...SERVING, 'end');
    clock.advance(30_000);
    expect(await type(fw, 'show ipv6 dhcp interface outside')).toContain('Address State is OPEN');
    expect(await type(fw, 'show ipv6 dhcp client statistics')).toMatch(/Re-transmission messages sent: +[1-9]/);
  });
});

describe('the delegated prefix', () => {
  const DELEGATED = ['interface GigabitEthernet0/1', 'ipv6 address dhcp setroute default', 'ipv6 dhcp client pd Outside-Prefix', 'interface GigabitEthernet0/0', 'ipv6 address Outside-Prefix ::1:0:0:0:1/64'];

  it('numbers the inside and reaches the hosts through router advertisements', async () => {
    const { fw, provider, inner } = await lab();
    await type(fw, ...DELEGATED);
    expect(await type(fw, 'show ipv6 interface inside')).toContain('    2001:db8:1200:1::1, subnet is 2001:db8:1200:1::/64');
    expect(await addressesOf(inner)).toContain('2001:db8:1200:1:');
    const outside = /Address: (\S+)\/128/.exec(await type(fw, 'show ipv6 dhcp interface outside'))![1];
    await type(provider, 'configure terminal', `ipv6 route 2001:db8:1200::/56 ${outside}`, 'interface Loopback0', 'ipv6 address 2001:db8:99::1/128', 'end');
    expect(await reaches(inner, '2001:db8:99::1')).toBe(true);
    expect(await type(fw, 'show ipv6 general-prefix')).toMatch(/^IPv6 Prefix Outside-Prefix, acquired via DHCP PD\n {2}2001:db8:1200::\/56 Valid lifetime \d+, preferred lifetime \d+\n {3}Consumer List +Usage count\n {5}inside \(Address command\) +1$/);
  });

  it('asks for the hinted length and withdraws the addresses once the lease has expired', async () => {
    const { fw, provider } = await lab();
    const sent = messages(fw);
    await type(fw, 'interface GigabitEthernet0/1', 'ipv6 dhcp client pd hint ::/60', ...DELEGATED);
    const asked = sent.find(({ msgType, prefixDelegations }) => msgType === 'SOLICIT' && prefixDelegations.length > 0)!;
    expect(asked.prefixDelegations[0].prefixes.map(({ prefix, prefixLength }) => `${prefix}/${prefixLength}`)).toEqual(['::/60']);
    expect(await type(fw, 'show ipv6 interface inside')).toContain('2001:db8:1200:1::1');
    await type(provider, 'configure terminal', 'interface GigabitEthernet0/0', 'no ipv6 dhcp server WAN', 'shutdown', 'end');
    clock.advance(620_000);
    expect(sent.some(({ msgType }) => msgType === 'REBIND')).toBe(true);
    expect(await type(fw, 'show ipv6 interface inside')).toContain('No global unicast address is configured');
    expect(await type(fw, 'show ipv6 general-prefix')).toBe('');
  });
});

describe('the stateless server', () => {
  it('gives what the operator typed and what the provider sent, and no address', async () => {
    const { fw, inner } = await lab();
    await type(fw, 'ipv6 dhcp pool Eng-Pool', 'domain-name eng.example.com', 'import dns-server', 'sip address 2001:db8::5060', 'interface GigabitEthernet0/1', 'ipv6 dhcp client pd Outside-Prefix',
      'interface GigabitEthernet0/0', 'ipv6 address Outside-Prefix ::1:0:0:0:1/64', 'ipv6 dhcp server Eng-Pool', 'ipv6 nd other-config-flag');
    expect(await type(fw, 'show ipv6 dhcp pool')).toBe('DHCPv6 pool: Eng-Pool\n  Imported DNS server: 2001:db8:53::53\n  Domain name: eng.example.com\n  SIP server address: 2001:db8::5060');
    const answers = messages(fw);
    inner.requestDhcpv6Lease('eth0');
    expect(answers).toEqual([]);
    expect(inner.requestDhcpv6Information('eth0', true)).toContain('DHCPv6 REPLY with nameserver 2001:db8:53::53');
    expect(answers.map(({ msgType, domainList }) => [msgType, ...domainList])).toEqual([['REPLY', 'eng.example.com']]);
    expect(await type(fw, 'show ipv6 dhcp server statistics')).toMatch(/Total number of Reply messages sent: +[1-9]/);
    expect(await type(fw, 'show ipv6 dhcp interface inside')).toBe('GigabitEthernet0/0 is in server mode\n  Using pool: Eng-Pool');
    expect(await type(fw, 'ipv6 dhcp pool Eng-Pool', 'dns-server 2001:db8::53')).toMatch(/ERROR/);
  });
});

describe('the relay agent', () => {
  const INSIDE = ['interface GigabitEthernet0/0', 'ipv6 address 2001:db8:1::1/64', 'interface GigabitEthernet0/1', 'ipv6 address 2001:db8:ff::2/64', 'exit'];
  const REMOTE = ['ipv6 dhcp pool LAN', 'address prefix 2001:db8:1::/64', 'dns-server 2001:db8:53::53', 'exit', 'ipv6 route 2001:db8:1::/64 2001:db8:ff::2', 'interface GigabitEthernet0/0', 'ipv6 dhcp server LAN', 'exit'];

  it('carries the requests to the server and its answers back, through a binding', async () => {
    const { fw, inner } = await lab(REMOTE);
    await type(fw, ...INSIDE, 'ipv6 dhcprelay server 2001:db8:ff::1 outside');
    expect(inner.requestDhcpv6Lease('eth0', true)).toContain('No DHCPv6 ADVERTISE received');
    await type(fw, 'ipv6 dhcprelay enable inside');
    const relayed = messages(fw);
    expect(inner.requestDhcpv6Lease('eth0', true)).toMatch(/DHCPv6 REPLY of 2001:db8:1::/);
    expect(relayed.map(({ msgType }) => msgType)).toEqual(['RELAY-FORW', 'ADVERTISE', 'RELAY-FORW', 'REPLY']);
    expect(await type(fw, 'show ipv6 dhcprelay binding')).toMatch(/^1 in use, 1 most used\nClient: fe80::\S+ \(inside\)\n {2}DUID: 00030001[0-9a-f]{12}, Timeout in 60 seconds$/);
    const counts = await type(fw, 'show ipv6 dhcprelay statistics');
    expect(counts).toMatch(/^Relay Messages:\n {2}SOLICIT {54}1\n {2}ADVERTISE {52}1\n/);
    expect(counts).toMatch(/RELAY-FORWARD +2\n {2}RELAY-REPLY +2\n/);
    clock.advance(61_000);
    expect(await type(fw, 'show ipv6 dhcprelay binding')).toBe('0 in use, 1 most used');
  });

  it('drops what the server sends once the binding is gone', async () => {
    const { fw, provider, inner } = await lab(REMOTE);
    await type(fw, ...INSIDE, 'ipv6 dhcprelay server 2001:db8:ff::1 outside', 'ipv6 dhcprelay timeout 5', 'ipv6 dhcprelay enable inside');
    const answers: EthernetFrame[] = [];
    provider.getBus().subscribe('port.frame.tx-requested', ({ payload }) => {
      const frame = payload.frame as EthernetFrame;
      const udp = (frame.payload as IPv6Packet).payload as UDPPacket | undefined;
      if (udp?.payload instanceof DHCPv6Packet) answers.push(frame);
    });
    inner.requestDhcpv6Lease('eth0');
    const relayed = messages(fw);
    provider.getPort('GigabitEthernet0/0')!.sendFrame(answers[1]);
    expect(relayed.map(({ msgType }) => msgType)).toEqual(['REPLY']);
    clock.advance(6_000);
    provider.getPort('GigabitEthernet0/0')!.sendFrame(answers[1]);
    expect(relayed).toHaveLength(1);
    expect(await type(fw, 'show ipv6 dhcprelay statistics')).toMatch(/Reply binding lookup failures: +1\n/);
  });

  it('refuses a destination the reference refuses', async () => {
    const { fw } = await lab(REMOTE);
    for (const line of ['ipv6 dhcprelay server ::', 'ipv6 dhcprelay server ::1', 'ipv6 dhcprelay server fe80::1', 'ipv6 dhcprelay timeout 3601', 'ipv6 dhcprelay enable nowhere']) {
      expect(await type(fw, 'configure terminal', line), line).toMatch(/ERROR/);
    }
  });
});

describe('the configuration', () => {
  it('is written back as typed and leaves with its commands', async () => {
    const { fw } = await lab();
    await type(fw, 'ipv6 dhcp pool P', 'dns-server 2001:db8::53', 'nis domain-name nis.example', 'import domain-name sntp address', 'exit',
      'interface GigabitEthernet0/1', 'ipv6 address dhcp default', 'ipv6 dhcp client pd WAN', 'ipv6 dhcp client pd hint ::/60', 'interface GigabitEthernet0/0', 'ipv6 address WAN ::1/64', 'ipv6 dhcp server P', 'exit',
      'ipv6 dhcprelay server 2001:db8::547', 'ipv6 dhcprelay enable inside', 'ipv6 dhcprelay timeout 90');
    const written = await type(fw, 'show running-config');
    for (const line of [
      ' ipv6 address dhcp default\n ipv6 dhcp client pd WAN\n ipv6 dhcp client pd hint ::/60', ' ipv6 address WAN ::1/64\n ipv6 dhcp server P',
      'ipv6 dhcp pool P\n dns-server 2001:db8::53\n nis domain-name nis.example\n import domain-name sntp address', 'ipv6 dhcprelay server 2001:db8::547\nipv6 dhcprelay enable inside\nipv6 dhcprelay timeout 90',
    ]) expect(written).toContain(line);
    await type(fw, 'interface GigabitEthernet0/0', 'nameif lan', 'exit');
    expect(await type(fw, 'show running-config')).toContain('ipv6 dhcprelay enable lan');
    await type(fw, 'clear configure all');
    expect(await type(fw, 'show running-config')).not.toMatch(/ipv6 dhcp|ipv6 address/);
  });
});
