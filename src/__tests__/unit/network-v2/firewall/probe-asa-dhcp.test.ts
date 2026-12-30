/*
 * The ASA as a DHCP server, client and relay, and the syslog of a connection refused by the security levels.
 * Authority: ASA command reference (dhcpd, dhcprelay, ip address dhcp and their show commands); the text of
 * 106001 is the one of the ASA syslog guide.
 *
 * Every lease is obtained by a real exchange of frames. Measured before the change: 8 of the 11 cases fall.
 * The three that pass either way: the segment without `dhcpd enable` (witness), and the two made of refusals only
 * (a command that did not exist was refused too).
 */
import { describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

const SERVER = ['dhcpd address 10.0.1.101-10.0.1.110 inside', 'dhcpd dns 198.162.1.2 198.162.1.3', 'dhcpd wins 198.162.1.4',
  'dhcpd lease 3000', 'dhcpd ping_timeout 1000', 'dhcpd domain example.com', 'dhcpd enable inside'];

async function asa(name: string, inside: string, outside: string, ...lines: string[]): Promise<AsaFirewall> {
  const fw = new AsaFirewall('firewall-cisco', name, 0, 0);
  await type(fw, 'enable', 'configure terminal',
    'interface GigabitEthernet0/0', 'nameif inside', `ip address ${inside}`, 'no shutdown',
    'interface GigabitEthernet0/1', 'nameif outside', `ip address ${outside}`, 'no shutdown', 'exit', ...lines, 'end');
  return fw;
}

async function type(device: { executeCommand(line: string): Promise<string> }, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

function plug(fw: AsaFirewall, port: string, other: { getPort(name: string): unknown }, name = 'eth0'): void {
  new Cable(port).connect(other.getPort(name) as never, fw.getPort(port)!);
}

function fresh(): void { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); }

async function served(...lines: string[]) {
  fresh();
  const fw = await asa('ASA1', '10.0.1.1 255.255.255.0', '203.0.113.1 255.255.255.0', ...lines);
  const client = new LinuxPC('linux-pc', 'CLIENT', 0, 0);
  plug(fw, 'GigabitEthernet0/0', client);
  return { fw, client, address: async () => { await type(client, 'sudo dhclient eth0'); return client.executeCommand('ip -4 addr show eth0'); } };
}

describe('dhcpd', () => {
  it('serves the pool, with itself as gateway and the values configured', async () => {
    const { fw, client, address } = await served(...SERVER);
    expect(await address()).toContain('inet 10.0.1.101/24');
    expect(await client.executeCommand('ip route')).toContain('default via 10.0.1.1');
    const lease = await client.executeCommand('cat /var/lib/dhcp/dhclient.leases');
    for (const text of ['domain-name-servers 198.162.1.2, 198.162.1.3', 'domain-name "example.com"']) expect(lease).toContain(text);
    expect(await fw.executeCommand('show dhcpd binding')).toMatch(/^IP Address Client-id +Lease Expiration Type\n10\.0\.1\.101 01[0-9a-f]{2}(\.[0-9a-f]{4}){2}\.[0-9a-f]{2} (3000|299\d) seconds automatic$/);
    expect(await fw.executeCommand('show dhcpd state')).toContain('Interface outside, Not Configured for DHCP');
    const counts = await fw.executeCommand('show dhcpd statistics');
    expect(counts).toMatch(/Address pools +1\nAutomatic bindings +1\nExpired bindings +0/);
    expect(counts).toMatch(/DHCPDISCOVER +1\nDHCPREQUEST +1\n/);
    await type(fw, 'clear dhcpd binding all', 'clear dhcpd statistics');
    expect(await fw.executeCommand('show dhcpd statistics')).toMatch(/Automatic bindings +0[^]*DHCPDISCOVER +0/);
  });

  it('does not answer without `dhcpd enable` (witness)', async () => {
    const { address } = await served(...SERVER.slice(0, -1));
    expect(await address()).not.toContain('inet 10.0.1');
  });

  it('keeps a reserved address for its client, and a value typed for one interface wins', async () => {
    const { fw, client, address } = await served(...SERVER, 'dhcpd lease 600 interface inside');
    const mac = client.getPort('eth0')!.getMAC().toCiscoString();
    await type(fw, 'configure terminal', `dhcpd reserve-address 10.0.1.109 ${mac} inside`, 'dhcpd option 150 ip 10.0.1.5 interface inside', 'end');
    expect(await address()).toContain('inet 10.0.1.109/24');
    expect(await fw.executeCommand('show dhcpd binding')).toMatch(/ (600|59\d) seconds /);
  });

  it('refuses what the reference forbids', async () => {
    const { fw } = await served();
    await type(fw, 'configure terminal');
    for (const line of ['dhcpd enable inside', 'dhcpd address 10.9.0.1-10.9.0.9 inside', 'dhcpd address 10.0.1.9-10.0.1.2 inside', 'dhcpd address 10.0.1.5-10.0.1.9 nowhere',
      'dhcpd lease 299', 'dhcpd ping_timeout 9', 'dhcpd option 53 ascii x', 'dhcpd option 66 ip 1.1.1.1', 'dhcpd option 150 ascii x', 'dhcpd option 46 hex abc', 'dhcpd dns 1.1.1.1 2.2.2.2 3.3.3.3',
      'dhcpd reserve-address 10.0.1.5 0011.2233.4455 inside']) {
      expect(await fw.executeCommand(line), line).toContain('Invalid input');
    }
    expect(await fw.executeCommand('show running-config dhcpd')).toBe('');
  });

  it('saves its configuration, follows a renamed interface and is cleared', async () => {
    const { fw } = await served(...SERVER, 'dhcpd reserve-address 10.0.1.109 030c.f142.4cde inside');
    const saved = fw.getRunningConfig();
    const copy = new AsaFirewall('firewall-cisco', 'ASA2', 0, 0);
    expect(await copy.replayConfig(saved)).toEqual([]);
    expect(copy.getRunningConfig()).toBe(saved);
    expect(await type(fw, 'configure terminal', 'interface GigabitEthernet0/0', 'nameif lan', 'show running-config dhcpd')).toContain('dhcpd enable lan');
    expect(await type(fw, 'exit', 'clear configure dhcpd', 'show running-config dhcpd')).toBe('');
  });
});

describe('ip address dhcp', () => {
  async function provider() {
    fresh();
    const isp = await asa('ISP', '203.0.113.1 255.255.255.0', '198.51.100.1 255.255.255.0',
      'dhcpd address 203.0.113.50-203.0.113.60 inside', 'dhcpd dns 9.9.9.9', 'dhcpd domain isp.net', 'dhcpd enable inside');
    const fw = new AsaFirewall('firewall-cisco', 'ASA1', 0, 0);
    new Cable('wan').connect(isp.getPort('GigabitEthernet0/0')!, fw.getPort('GigabitEthernet0/1')!);
    return { isp, fw };
  }

  it('asks for a lease, and `setroute` takes the default route', async () => {
    const { fw } = await provider();
    await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/1', 'nameif outside', 'no shutdown', 'ip address dhcp setroute', 'end');
    expect(await fw.executeCommand('show ip address outside')).toMatch(/outside +203\.0\.113\.50 +255\.255\.255\.0 +DHCP/);
    expect(await fw.executeCommand('show route')).toContain('via 203.0.113.1');
    const lease = await fw.executeCommand('show ip address outside dhcp lease');
    expect(lease).toContain('Temp IP Addr:203.0.113.50 for peer on interface:outside');
    expect(lease).toContain('DHCP Lease server:203.0.113.1, state:3 Bound');
    expect(lease).toContain('Lease:3600 secs, Renewal:1800 secs, Rebind:3150 secs');
    expect(await fw.executeCommand('show running-config interface GigabitEthernet0/1')).toContain(' ip address dhcp setroute');
    await type(fw, 'configure terminal', 'interface GigabitEthernet0/1', 'no ip address', 'end');
    expect(await fw.executeCommand('show route')).not.toContain('via 203.0.113.1');
  });

  it('without `setroute` keeps its routes; `dhcpd auto_config` hands the values on', async () => {
    const { fw } = await provider();
    const client = new LinuxPC('linux-pc', 'CLIENT', 0, 0);
    plug(fw, 'GigabitEthernet0/0', client);
    await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown',
      'interface GigabitEthernet0/1', 'nameif outside', 'no shutdown', 'ip address dhcp', 'exit',
      'dhcpd address 10.0.1.101-10.0.1.110 inside', 'dhcpd auto_config outside', 'dhcpd enable inside', 'end');
    expect(await fw.executeCommand('show route')).not.toContain('via 203.0.113.1');
    await type(client, 'sudo dhclient eth0');
    const lease = await client.executeCommand('cat /var/lib/dhcp/dhclient.leases');
    expect(lease).toContain('domain-name-servers 9.9.9.9');
    expect(lease).toContain('domain-name "isp.net"');
  });
});

describe('dhcprelay', () => {
  async function relayed(...lines: string[]) {
    fresh();
    const fw = await asa('ASA1', '10.0.1.1 255.255.255.0', '203.0.113.1 255.255.255.0');
    const server = new LinuxPC('linux-pc', 'DHCP', 0, 0);
    const client = new LinuxPC('linux-pc', 'CLIENT', 0, 0);
    plug(fw, 'GigabitEthernet0/0', client);
    plug(fw, 'GigabitEthernet0/1', server);
    await type(server, 'sudo ip addr add 203.0.113.9/24 dev eth0', 'sudo ip route add default via 203.0.113.1', 'sudo apt-get install -y isc-dhcp-server',
      `sudo bash -c 'printf "subnet 203.0.113.0 netmask 255.255.255.0 {}\\nsubnet 10.0.1.0 netmask 255.255.255.0 { range 10.0.1.30 10.0.1.40; option routers 10.0.1.254; }\\n" > /etc/dhcp/dhcpd.conf'`,
      'sudo systemctl restart isc-dhcp-server');
    await type(fw, 'configure terminal', ...lines, 'end');
    await type(client, 'sudo dhclient eth0');
    return { fw, client };
  }

  it('needs a server first, in the words of the reference', async () => {
    const { fw } = await relayed();
    expect(await type(fw, 'configure terminal', 'dhcprelay enable inside')).toContain("Use the 'dhcprelay server <server_ip> <server_interface>' command");
    expect(await fw.executeCommand('show running-config dhcprelay')).toBe('');
  });

  it('carries the exchange to a distant server, and `setroute` replaces the gateway', async () => {
    const plain = await relayed('dhcprelay server 203.0.113.9 outside', 'dhcprelay timeout 90', 'dhcprelay enable inside');
    expect(await plain.client.executeCommand('ip -4 addr show eth0')).toContain('inet 10.0.1.30/24');
    expect(await plain.client.executeCommand('ip route')).toContain('default via 10.0.1.254');
    expect(await plain.fw.executeCommand('show dhcprelay state')).toBe(
      'Context Configured as DHCP Relay\nInterface inside, Configured for DHCP RELAY\nInterface outside, Configured for DHCP RELAY SERVER');
    expect(await plain.fw.executeCommand('show dhcprelay statistics')).toMatch(/DHCPDISCOVER +1\n[^]*DHCPOFFER +1\nDHCPACK +1/);
    expect(await plain.fw.executeCommand('show running-config dhcprelay')).toBe('dhcprelay server 203.0.113.9 outside\ndhcprelay enable inside\ndhcprelay timeout 90');
    const routed = await relayed('dhcprelay server 203.0.113.9 outside', 'dhcprelay setroute inside', 'dhcprelay enable inside');
    expect(await routed.client.executeCommand('ip route')).toContain('default via 10.0.1.1');
  });

  it('excludes the server on the same firewall', async () => {
    const { fw } = await served(...SERVER, 'dhcprelay server 203.0.113.9 outside');
    expect(await type(fw, 'configure terminal', 'dhcprelay enable inside')).toContain('Invalid input');
  });
});

describe('a connection refused by the levels', () => {
  it('is 106001 without an access list, 106023 with one', async () => {
    const { fw } = await served('logging enable', 'logging buffered informational');
    const outside = new LinuxPC('linux-pc', 'EXT', 0, 0);
    plug(fw, 'GigabitEthernet0/1', outside);
    await type(outside, 'sudo ip addr add 203.0.113.9/24 dev eth0', 'sudo ip route add default via 203.0.113.1');
    await type(outside, 'nc -zv -w 1 10.0.1.20 80');
    expect(await fw.executeCommand('show logging')).toMatch(/106001: Inbound TCP connection denied from 203\.0\.113\.9\/\d+ to 10\.0\.1\.20\/80 flags SYN on interface outside/);
    await type(fw, 'configure terminal', 'access-list A extended deny tcp any any', 'access-group A in interface outside', 'clear logging buffer', 'end');
    await type(outside, 'nc -zv -w 1 10.0.1.20 81');
    expect(await fw.executeCommand('show logging')).toMatch(/106023: Deny tcp src outside:203\.0\.113\.9\/\d+ dst inside:10\.0\.1\.20\/81/);
  });
});
