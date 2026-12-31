/*
 * The rest of the IPv4 DHCP commands of the ASA: `dhcprelay server` and `dhcprelay information trusted` on an interface,
 * `dhcprelay information trust-all`, `dhcpd update dns [both] [override]` and the `vpnclient-wins-override` word of `dhcpd auto_config`.
 * Authority: ASA command reference (dhcprelay server (interface), dhcprelay information, dhcpd update dns, dhcpd auto_config), RFC 3046
 * section 2.1 for option 82 from an untrusted circuit, RFC 4702 for option 81, RFC 2136 for the updates.
 * The names are read in a BIND server that receives the updates as frames.
 * On the previous sources 9 of the 10 cases fall; the pool without `dhcpd update dns` passes either way (witness).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import { DHCPPacket } from '@/network/dhcp/DHCPPacket';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters, type EthernetFrame, type IPv4Packet, type UDPPacket } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

interface Cli { executeCommand(line: string): Promise<string> }

const POOL = ['dhcpd address 10.0.1.101-10.0.1.110 inside', 'dhcpd domain example.com', 'dhcpd enable inside'];
const LOOKUP = ['dns domain-lookup dmz', 'dns server-group DefaultDNS', 'name-server 10.0.3.53', 'exit'];

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

async function asa(...lines: string[]): Promise<AsaFirewall> {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown',
    'interface GigabitEthernet0/1', 'nameif outside', 'ip address 10.0.2.1 255.255.255.0', 'no shutdown',
    'interface GigabitEthernet0/2', 'nameif dmz', 'ip address 10.0.3.1 255.255.255.0', 'no shutdown', 'exit', ...lines);
  return fw;
}

const linux = (): LinuxPC => new LinuxPC('linux-pc', 'pc7', 0, 0);

const zone = (origin: string): string => [`$ORIGIN ${origin}.`, '$TTL 3600', '@ IN SOA ns1.example.com. admin.example.com. ( 100 3600 900 604800 300 )', '  IN NS ns1.example.com.', ...(origin === 'example.com' ? ['ns1 IN A 10.0.3.53'] : []), ''].join('\n');

async function named(client: LinuxPC | WindowsPC, ...settings: string[]) {
  const fw = await asa(...LOOKUP, ...POOL, ...settings);
  const names = new LinuxServer('linux-server', 'NS1', 0, 0);
  new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, client.getPort('eth0')!);
  new Cable('b').connect(fw.getPort('GigabitEthernet0/2')!, names.getPort('eth0')!);
  await type(names, 'sudo ip addr add 10.0.3.53/24 dev eth0', 'sudo ip link set eth0 up');
  const disk = (names as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  const write = (path: string, text: string): void => { disk.writeFile(path, text, 0, 0, 0o022); };
  write('/etc/bind/named.conf', ['options { recursion no; };', ...['example.com', '1.0.10.in-addr.arpa'].map((name) => `zone "${name}" { type primary; file "/etc/bind/db.${name}"; allow-update { 10.0.3.1; }; };`), ''].join('\n'));
  for (const name of ['example.com', '1.0.10.in-addr.arpa']) write(`/etc/bind/db.${name}`, zone(name));
  await type(names, 'sudo systemctl start named', 'sudo hostname ns1');
  const read = async (): Promise<[string, string]> => [
    (await names.executeCommand('dig +short @127.0.0.1 pc7.example.com')).trim(), (await names.executeCommand('dig +short @127.0.0.1 -x 10.0.1.101')).trim(),
  ];
  return { fw, read };
}

const requests = (device: AsaFirewall | CiscoRouter, port: string): DHCPPacket[] => {
  const seen: DHCPPacket[] = [];
  device.getBus().subscribe('port.frame.tx-requested', ({ payload }) => {
    const udp = ((payload.frame as EthernetFrame).payload as IPv4Packet).payload as UDPPacket | undefined;
    if (payload.portName === port && udp?.payload instanceof DHCPPacket) seen.push(udp.payload);
  });
  return seen;
};

describe('dhcpd update dns', () => {
  it('leaves the names alone when it is not typed (witness)', async () => {
    const client = linux();
    const { read } = await named(client);
    await type(client, 'sudo dhclient eth0');
    expect(await client.executeCommand('ip -4 addr show eth0')).toContain('inet 10.0.1.101/24');
    expect(await read()).toEqual(['', '']);
  });

  it('writes the PTR alone by default, and removes it with the lease', async () => {
    const client = linux();
    const { read } = await named(client, 'dhcpd update dns');
    await type(client, 'sudo dhclient eth0');
    expect(await read()).toEqual(['', 'pc7.example.com.']);
    await type(client, 'sudo dhclient -r eth0');
    expect(await read()).toEqual(['', '']);
  });

  it('writes the A and the PTR with `both`, on the interface it names', async () => {
    const client = linux();
    const { fw, read } = await named(client, 'dhcpd update dns both interface inside');
    const answers = requests(fw, 'GigabitEthernet0/0');
    await type(client, 'sudo dhclient eth0');
    expect(await read()).toEqual(['10.0.1.101', 'pc7.example.com.']);
    expect(answers.at(-1)!.getOption(81)).toBeUndefined();
    expect(await type(fw, 'show running-config dhcpd')).toContain('dhcpd update dns both interface inside');
  });

  it('leaves the A to the client that asks for it, unless `override`', async () => {
    for (const [settings, forward, flags] of [['dhcpd update dns both', '', 0x00], ['dhcpd update dns both override', '10.0.1.101', 0x03]] as const) {
      const client = new WindowsPC('windows-pc', 'pc7', 0, 0);
      const { fw, read } = await named(client, settings);
      const answers = requests(fw, 'GigabitEthernet0/0');
      await type(client, 'ipconfig /renew');
      expect(await read(), settings).toEqual([forward, 'pc7.example.com.']);
      expect((answers.at(-1)!.getOption(81) as { flags: number }).flags & 0x03, settings).toBe(flags);
    }
  });
});

describe('dhcprelay', () => {
  const pool = (name: string): string[] => ['enable', 'configure terminal', 'interface GigabitEthernet0/0', `ip address ${name === 'S2' ? '10.0.2.2' : '10.0.2.3'} 255.255.255.0`, 'no shutdown', 'exit',
    'ip route 10.0.1.0 255.255.255.0 10.0.2.1', `ip dhcp excluded-address 10.0.1.1 10.0.1.${name === 'S2' ? 19 : 29}`, 'ip dhcp pool LAN', 'network 10.0.1.0 255.255.255.0', 'default-router 10.0.1.1', 'end'];

  async function relayed(...lines: string[]) {
    const fw = await asa(...lines);
    const client = new LinuxPC('linux-pc', 'CLIENT', 0, 0);
    const segment = new GenericSwitch('switch-generic', 'SW', 8, 0, 0);
    new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, client.getPort('eth0')!);
    new Cable('b').connect(fw.getPort('GigabitEthernet0/1')!, segment.getPorts()[0]);
    for (const [at, name] of ['S2', 'S3'].entries()) {
      const server = new CiscoRouter(name);
      new Cable(name).connect(server.getPort('GigabitEthernet0/0')!, segment.getPorts()[at + 1]);
      await type(server, ...pool(name));
    }
    return { fw, client, lease: async () => { await type(client, 'sudo dhclient eth0'); return client.executeCommand('ip -4 addr show eth0'); } };
  }

  it('sends what an interface receives to the servers typed on it, not to the others', async () => {
    const global = await relayed('dhcprelay server 10.0.2.2 outside', 'dhcprelay enable inside');
    expect(await global.lease()).toContain('inet 10.0.1.20/24');
    const own = await relayed('dhcprelay server 10.0.2.2 outside', 'interface GigabitEthernet0/0', 'dhcprelay server 10.0.2.3', 'exit', 'dhcprelay enable inside');
    const sent = requests(own.fw, 'GigabitEthernet0/1');
    expect(await own.lease()).toContain('inet 10.0.1.30/24');
    expect(sent.map((packet) => packet.getMessageType())).toEqual(['DHCPDISCOVER', 'DHCPREQUEST']);
    expect(await type(own.fw, 'show running-config dhcprelay')).toBe('dhcprelay server 10.0.2.2 outside\ndhcprelay enable inside\ninterface GigabitEthernet0/0\n nameif inside\n dhcprelay server 10.0.2.3');
  });

  it('is enough for `dhcprelay enable`, takes four servers and excludes the DHCP client', async () => {
    const { fw } = await relayed();
    expect(await type(fw, 'dhcprelay enable inside')).not.toBe('');
    expect(await type(fw, 'interface GigabitEthernet0/0', ...[1, 2, 3, 4].map((last) => `dhcprelay server 10.0.2.${last}`))).toBe('');
    expect(await type(fw, 'dhcprelay server 10.0.2.5')).toMatch(/ERROR/);
    expect(await type(fw, 'ip address dhcp')).toMatch(/ERROR/);
    expect(await type(fw, 'exit', 'dhcprelay enable inside')).toBe('');
    expect(await type(fw, 'interface GigabitEthernet0/1', 'ip address dhcp', 'dhcprelay server 10.0.2.9')).toMatch(/ERROR/);
  });

  it('drops a request that already carries option 82, unless the interface is trusted', async () => {
    const { fw, client } = await relayed('dhcprelay server 10.0.2.2 outside', 'dhcprelay enable inside');
    let discover: EthernetFrame | undefined;
    client.getBus().subscribe('port.frame.tx-requested', ({ payload }) => {
      const udp = ((payload.frame as EthernetFrame).payload as IPv4Packet).payload as UDPPacket | undefined;
      if (udp?.payload instanceof DHCPPacket) discover ??= payload.frame as EthernetFrame;
    });
    await type(client, 'sudo dhclient eth0');
    const marked = (): void => {
      const message = ((discover!.payload as IPv4Packet).payload as UDPPacket).payload as DHCPPacket;
      Object.assign(message, { giaddr: '0.0.0.0', hops: 0 });
      message.setOption(82, { circuitId: 'port-7', remoteId: 'access' });
      client.getPort('eth0')!.sendFrame(discover!);
    };
    const sent = requests(fw, 'GigabitEthernet0/1');
    marked();
    expect(sent).toHaveLength(0);
    await type(fw, 'interface GigabitEthernet0/0', 'dhcprelay information trusted');
    marked();
    expect(sent.map((packet) => packet.getOption(82))).toEqual([{ circuitId: 'port-7', remoteId: 'access' }]);
    expect(await type(fw, 'show running-config dhcprelay')).toContain('\n nameif inside\n dhcprelay information trusted');
    await type(fw, 'no dhcprelay information trusted');
    marked();
    expect(sent).toHaveLength(1);
    await type(fw, 'exit', 'dhcprelay information trust-all');
    marked();
    expect(sent).toHaveLength(2);
    expect(await type(fw, 'show running-config dhcprelay')).toContain('dhcprelay information trust-all');
  });
});

describe('the relay of an IOS router', () => {
  it('applies the same rule on option 82, with `ip dhcp relay information trusted`', async () => {
    const router = new CiscoRouter('R1');
    const client = new LinuxPC('linux-pc', 'CLIENT', 0, 0);
    const server = new LinuxPC('linux-pc', 'SERVER', 0, 0);
    new Cable('a').connect(router.getPort('GigabitEthernet0/0')!, client.getPort('eth0')!);
    new Cable('b').connect(router.getPort('GigabitEthernet0/1')!, server.getPort('eth0')!);
    await type(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/1', 'ip address 10.0.2.1 255.255.255.0', 'no shutdown',
      'interface GigabitEthernet0/0', 'ip address 10.0.1.1 255.255.255.0', 'ip helper-address 10.0.2.2', 'no shutdown');
    const sent = requests(router, 'GigabitEthernet0/1');
    client.getBus().subscribe('port.frame.tx-requested', ({ payload }) => {
      const udp = ((payload.frame as EthernetFrame).payload as IPv4Packet).payload as UDPPacket | undefined;
      if (udp?.payload instanceof DHCPPacket) udp.payload.setOption(82, { circuitId: 'port-7', remoteId: 'access' });
    });
    await type(client, 'sudo dhclient eth0');
    expect(sent).toEqual([]);
    await type(router, 'ip dhcp relay information trusted');
    await type(client, 'sudo dhclient eth0');
    expect(sent.length).toBeGreaterThan(0);
  });
});

describe('dhcpd auto_config', () => {
  it('keeps the word `vpnclient-wins-override`, which needs an interface', async () => {
    const fw = await asa('interface GigabitEthernet0/1', 'ip address dhcp', 'exit');
    expect(await type(fw, 'dhcpd auto_config outside vpnclient-wins-override')).toMatch(/ERROR/);
    expect(await type(fw, 'dhcpd auto_config outside vpnclient-wins-override interface inside')).toBe('');
    expect(await type(fw, 'show running-config dhcpd')).toContain('dhcpd auto_config outside vpnclient-wins-override interface inside');
  });
});

describe('the configuration', () => {
  it('is read back by another box and cleared', async () => {
    const fw = await asa('dhcprelay information trust-all', 'dhcpd update dns both override', 'interface GigabitEthernet0/0', 'dhcprelay server 10.0.2.2', 'dhcprelay information trusted', 'exit');
    for (const line of ['dhcpd update dns both override', 'dhcprelay information trust-all', ' dhcprelay server 10.0.2.2\n dhcprelay information trusted']) expect(fw.getRunningConfig()).toContain(line);
    const copy = new AsaFirewall('firewall-cisco', 'COPY', 0, 0);
    expect(await copy.replayConfig(fw.getRunningConfig())).toEqual([]);
    expect(copy.getRunningConfig()).toBe(fw.getRunningConfig());
    await type(fw, 'clear configure dhcprelay', 'clear configure dhcpd');
    expect(fw.getRunningConfig()).not.toMatch(/dhcprelay|dhcpd/);
  });
});
