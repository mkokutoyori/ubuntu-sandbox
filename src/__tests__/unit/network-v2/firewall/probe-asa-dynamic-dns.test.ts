/*
 * The dynamic DNS updates of the ASA for its own interfaces: `ddns update method` and its mode (`ddns`, `interval maximum`, `web update-url`,
 * `web update-type`), `ddns update` and `ddns update hostname` on an interface, `dhcp-client update dns` and `dhcp client update dns`,
 * `show ddns update interface|method`, `show running-config ddns`, `clear configure ddns`.
 * Authority: ASA command reference (the pages of these commands), RFC 2136 for the updates, RFC 4702 for option 81.
 * The names are read in a BIND server that receives the updates as frames; the web updates in the access log of an nginx server, over TLS.
 * On the previous sources 15 of the 17 cases fall; the two that pass either way are the witness, a name server without any name for the ASA,
 * and the refusals, which the previous sources gave for every one of these commands.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import { DHCPPacket } from '@/network/dhcp/DHCPPacket';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters, type EthernetFrame, type IPv4Packet, type UDPPacket } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { importBundle, OpensslAuthority, type } from '../../../support/asaCertificateLab';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

const INVALID = 'ERROR: % Invalid input detected at \'^\' marker.';
const LOOKUP = ['dns domain-lookup dmz', 'dns server-group DefaultDNS', 'name-server 10.0.3.53', 'domain-name example.com', 'exit'];
const STANDARD = ['ddns update method ddns-2', 'ddns both', 'exit'];
const ASSOCIATED = ['interface GigabitEthernet0/0', 'ddns update ddns-2', 'ddns update hostname asa1.example.com', 'exit'];

afterEach(() => { __setDefaultScheduler(null); });

beforeEach(() => { restoreProductionDefaults(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

async function asa(...lines: string[]): Promise<AsaFirewall> {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown',
    'interface GigabitEthernet0/2', 'nameif dmz', 'ip address 10.0.3.1 255.255.255.0', 'no shutdown', 'exit', ...lines);
  return fw;
}

const zone = (origin: string): string => [`$ORIGIN ${origin}.`, '$TTL 3600', '@ IN SOA ns1.example.com. admin.example.com. ( 100 3600 900 604800 300 )', '  IN NS ns1.example.com.', ...(origin === 'example.com' ? ['ns1 IN A 10.0.3.53', 'provider IN A 10.0.3.53'] : []), ''].join('\n');

async function startNames(names: LinuxServer): Promise<void> {
  const disk = (names as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  const write = (path: string, text: string): void => { disk.writeFile(path, text, 0, 0, 0o022); };
  const zones = ['example.com', '1.0.10.in-addr.arpa', '2.0.10.in-addr.arpa'];
  write('/etc/bind/named.conf', ['options { recursion no; };', ...zones.map((name) => `zone "${name}" { type primary; file "/etc/bind/db.${name}"; allow-update { 10.0.3.1; }; };`), ''].join('\n'));
  for (const name of zones) write(`/etc/bind/db.${name}`, zone(name));
  await type(names, 'sudo systemctl start named', 'sudo hostname ns1');
}

async function lab(...settings: string[]) {
  const time = new VirtualTimeScheduler();
  __setDefaultScheduler(time);
  const fw = await asa(...LOOKUP);
  const inside = new LinuxServer('linux-server', 'IN', 0, 0);
  const names = new LinuxServer('linux-server', 'NS1', 0, 0);
  for (const each of [inside, names]) each.powerOn();
  new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, inside.getPort('eth0')!);
  const link = new Cable('b');
  link.connect(fw.getPort('GigabitEthernet0/2')!, names.getPort('eth0')!);
  await type(names, 'sudo ip addr add 10.0.3.53/24 dev eth0', 'sudo ip link set eth0 up');
  await startNames(names);
  await type(fw, ...settings);
  const forward = async (name = 'asa1.example.com'): Promise<string> => (await names.executeCommand(`dig +short @127.0.0.1 ${name}`)).trim();
  const reverse = async (address = '10.0.1.1'): Promise<string> => (await names.executeCommand(`dig +short @127.0.0.1 -x ${address}`)).trim();
  return { fw, time, names, link, forward, reverse };
}

const requests = (device: AsaFirewall, port: string): DHCPPacket[] => {
  const seen: DHCPPacket[] = [];
  device.getBus().subscribe('port.frame.tx-requested', ({ payload }) => {
    const udp = ((payload.frame as EthernetFrame).payload as IPv4Packet).payload as UDPPacket | undefined;
    if (payload.portName === port && udp?.payload instanceof DHCPPacket) seen.push(udp.payload);
  });
  return seen;
};

describe('the IETF updates of an interface', () => {
  it('witness: the name server holds no name for the ASA by itself', async () => {
    const { fw, forward, reverse } = await lab();
    expect(await type(fw, 'ping ns1.example.com')).toContain('Success rate is 100 percent');
    expect([await forward(), await reverse()]).toEqual(['', '']);
  });

  it('writes the A and the PTR with `ddns both`, the A alone with `ddns`', async () => {
    const both = await lab(...STANDARD, ...ASSOCIATED);
    expect([await both.forward(), await both.reverse()]).toEqual(['10.0.1.1', 'asa1.example.com.']);
    const alone = await lab('ddns update method ddns-2', 'ddns', 'exit', ...ASSOCIATED);
    expect([await alone.forward(), await alone.reverse()]).toEqual(['10.0.1.1', '']);
  });

  it('completes a short name with the domain, and follows the address and the name', async () => {
    const { fw, forward, reverse } = await lab(...STANDARD, 'interface GigabitEthernet0/0', 'ddns update hostname asa1', 'ddns update ddns-2');
    expect(await forward()).toBe('10.0.1.1');
    await type(fw, 'ip address 10.0.1.7 255.255.255.0');
    expect([await forward(), await reverse(), await reverse('10.0.1.7')]).toEqual(['10.0.1.7', '', 'asa1.example.com.']);
    await type(fw, 'ddns update hostname edge.example.com');
    expect([await forward(), await forward('edge.example.com'), await reverse('10.0.1.7')]).toEqual(['', '10.0.1.7', 'edge.example.com.']);
  });

  it('sends nothing without a host name, without a method content or without a reachable server', async () => {
    const { fw, forward } = await lab('no dns domain-lookup dmz', 'ddns update method ddns-2', 'exit', 'interface GigabitEthernet0/0', 'ddns update ddns-2', 'exit');
    expect(await forward()).toBe('');
    await type(fw, 'interface GigabitEthernet0/0', 'ddns update hostname asa1.example.com', 'exit', 'ddns update method ddns-2', 'ddns', 'exit');
    expect(await forward()).toBe('');
    await type(fw, 'dns domain-lookup dmz');
    expect(await forward()).toBe('10.0.1.1');
  });

  it('updates again at the interval maximum', async () => {
    const { fw, time, names, forward } = await lab(...STANDARD, 'ddns update method ddns-2', 'interval maximum 0 0 10 0', 'exit', ...ASSOCIATED);
    await startNames(names);
    await type(names, 'sudo systemctl restart named');
    expect(await forward()).toBe('');
    time.advance(9 * 60_000);
    expect(await forward()).toBe('');
    time.advance(61_000);
    expect(await forward()).toBe('10.0.1.1');
    expect(await type(fw, 'show ddns update method ddns-2')).toBe('Dynamic DNS Update Method: ddns-2\nIETF standardized Dynamic DNS \'A\' and \'PTR\' records update\nMaximum update interval: 0 days 0 hours 10 minutes 0 seconds');
  });

  it('sends from the active unit of a failover pair only, then from the one that takes over', async () => {
    const time = new VirtualTimeScheduler();
    __setDefaultScheduler(time);
    const [one, two] = ['ASA-1', 'ASA-2'].map((name) => new AsaFirewall('firewall-cisco', name, 0, 0));
    const segment = new GenericSwitch('switch-generic', 'SW', 8, 0, 0).getPorts();
    const names = new LinuxServer('linux-server', 'NS1', 0, 0);
    names.powerOn();
    new Cable('fo').connect(one.getPort('GigabitEthernet0/2')!, two.getPort('GigabitEthernet0/2')!);
    [one.getPort('GigabitEthernet0/0')!, two.getPort('GigabitEthernet0/0')!, names.getPort('eth0')!].forEach((port, at) => new Cable(`s${at}`).connect(port, segment[at]));
    await type(names, 'sudo ip addr add 10.0.3.53/24 dev eth0', 'sudo ip link set eth0 up');
    await startNames(names);
    const pair = (unit: string): string[] => ['enable', 'configure terminal', 'interface GigabitEthernet0/2', 'no shutdown', 'exit', `failover lan unit ${unit}`, 'failover lan interface FOLINK GigabitEthernet0/2', 'failover link FOLINK GigabitEthernet0/2',
      'failover interface ip FOLINK 10.99.0.1 255.255.255.252 standby 10.99.0.2', 'failover'];
    await type(one, ...pair('primary'));
    time.advance(20_000);
    await type(two, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'no shutdown', ...pair('secondary'));
    time.advance(12_000);
    await type(one, 'interface GigabitEthernet0/0', 'nameif dmz', 'ip address 10.0.3.1 255.255.255.0 standby 10.0.3.2', 'no shutdown', 'exit', ...LOOKUP, ...STANDARD, ...ASSOCIATED);
    const sent = (unit: AsaFirewall): string[] => unit.getDdns().results().map(({ address, record }) => `${record} ${address}`);
    expect(two.getRunningConfig()).toContain(' ddns update ddns-2');
    expect([sent(one), sent(two)]).toEqual([['A 10.0.3.1', 'PTR 10.0.3.1'], []]);
    one.powerOff();
    time.advance(60_000);
    expect(sent(two)).toEqual(['A 10.0.3.1', 'PTR 10.0.3.1']);
  });
});

describe('the web updates of an interface', () => {
  const URL = 'https://captain:enterpr1s3@provider.example.com/ddns?hostname=<h>&myip=<a>';

  async function web(...settings: string[]) {
    const authority = new OpensslAuthority();
    await authority.prepare('10.0.3.53');
    const { server } = authority;
    const fw = await asa(...LOOKUP);
    new Cable('b').connect(fw.getPort('GigabitEthernet0/2')!, server.getPort('eth0')!);
    const inside = new LinuxServer('linux-server', 'IN', 0, 0);
    new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, inside.getPort('eth0')!);
    await startNames(server);
    const site = await authority.issue('/CN=provider.example.com', 'subjectAltName=DNS:provider.example.com');
    const bundle = await authority.bundle(await authority.issue('/CN=asa1.example.com'));
    const answers = async (status: number): Promise<void> => {
      await type(server, `printf 'server {\\n listen 443 ssl;\\n ssl_certificate /tmp/${site}.crt;\\n ssl_certificate_key /tmp/${site}.key;\\n location / { return ${status} "good"; }\\n}\\n' | sudo tee /etc/nginx/conf.d/tls.conf`, 'sudo systemctl restart nginx');
    };
    await answers(200);
    await type(fw, 'interface GigabitEthernet0/0', 'ipv6 address 2001:db8::1/64', 'exit', 'ddns update method web-1', `web update-url ${URL}`, ...settings, 'exit',
      'interface GigabitEthernet0/0', 'ddns update web-1', 'ddns update hostname asa1.example.com', 'exit');
    const settled = (): Promise<void> => fw.dynamicDns().webUpdatesSettled();
    const received = async (): Promise<string[]> => (await server.executeCommand('sudo cat /var/log/nginx/access.log')).split('\n').flatMap((line) => /"(GET [^"]*)"/.exec(line)?.[1] ?? []);
    return { fw, server, answers, settled, received, trust: async () => { await importBundle({ fw } as never, 'LAB', bundle); await settled(); } };
  }

  it('asks the provider over HTTPS with the name and the addresses, once its certificate is trusted', async () => {
    const { fw, settled, received, trust } = await web();
    await settled();
    expect(await received()).toEqual([]);
    expect(await type(fw, 'show ddns update interface inside')).toMatch(/\n\nLast Update attempted on \d\d:\d\d:\d\d\.\d{3} UTC \w{3} \w{3} \d+ \d{4}\nStatus : Failed\nReason : Could not establish a connection to the server$/);
    await trust();
    expect(await received()).toEqual(['GET /ddns?hostname=asa1.example.com&myip=10.0.1.1,2001:db8::1 HTTP/1.1']);
    expect(await type(fw, 'show ddns update interface inside')).toMatch(new RegExp(`^Dynamic DNS Update on inside:\\n {2}Update Method Name {12}Update Destination\\n {2}web-1 {25}not available\\n\\nLast Update attempted on [^\\n]+\\nStatus : Success\\nFQDN : asa1\\.example\\.com\\nIP addresses\\(s\\): 10\\.0\\.1\\.1,2001:db8::1$`, 'i'));
  });

  it('sends the addresses of the update type, and again when one changes', async () => {
    const { fw, settled, received, trust } = await web('web update-type ipv4');
    await settled();
    await trust();
    await type(fw, 'interface GigabitEthernet0/0', 'ip address 10.0.1.9 255.255.255.0', 'exit', 'ddns update method web-1', 'web update-type ipv6', 'exit');
    await settled();
    expect((await received()).map((line) => /myip=(\S+)/.exec(line)![1])).toEqual(['10.0.1.1', '10.0.1.9', '2001:db8::1']);
  });

  it('tells a refusal of the server from an unreachable one', async () => {
    const { fw, answers, settled, trust } = await web();
    await settled();
    await answers(500);
    await trust();
    expect(await type(fw, 'show ddns update interface')).toMatch(/Status : Failed\nReason : Server error \(Error response from server\)$/);
  });

  it('shows the method, takes the documented URL only and leaves `web reference-identity` to 9.18', async () => {
    const fw = await asa('ddns update method web-1', `web update-url ${URL}`, 'web update-type ipv4', 'interval maximum 0 0 2 0');
    expect(fw.getPrompt()).toBe('HQ(DDNS-update-method)#');
    expect(await type(fw, 'show ddns update method web-1')).toBe(`Dynamic DNS Update Method: web-1\nDynamic DNS updated via HTTP(s) protocols\n  URL used to update record:\n${URL}\n  Update type configured: ipv4\n  Maximum update interval: 0 days 0 hours 2 minutes 0 seconds`);
    expect(await type(fw, 'show running-config ddns')).toBe(`ddns update method web-1\n web update-url ${URL}\n web update-type ipv4\n interval maximum 0 0 2 0`);
    for (const line of ['web update-url http://u:p@h/x?hostname=<h>&myip=<a>', 'web update-url https://h/x?hostname=<h>&myip=<a>', 'web update-url https://u:p@h/x', 'web update-type ipv4 all', 'web reference-identity REF']) expect(await type(fw, line), line).toMatch(/^ERROR: %/);
  });
});

describe('dhcp-client update dns', () => {
  async function client(...settings: string[]) {
    const fw = await asa(...LOOKUP, ...settings);
    const server = new CiscoRouter('ISP');
    new Cable('c').connect(server.getPort('GigabitEthernet0/0')!, fw.getPort('GigabitEthernet0/1')!);
    await type(server, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.2.1 255.255.255.0', 'no shutdown', 'exit',
      'ip dhcp excluded-address 10.0.2.1 10.0.2.19', 'ip dhcp pool LAN', 'network 10.0.2.0 255.255.255.0', 'end');
    const sent = requests(fw, 'GigabitEthernet0/1');
    await type(fw, 'interface GigabitEthernet0/1', 'nameif outside', 'no shutdown');
    return { fw, asked: async (...own: string[]) => { await type(fw, ...own, 'ip address dhcp'); return sent.map((packet) => [packet.getMessageType(), packet.getOption(81)]); } };
  }
  const option = (flags: number, name = 'HQ.example.com') => [['DHCPDISCOVER', { flags, name }], ['DHCPREQUEST', { flags, name }]];

  it('sends no option 81 when it is not typed', async () => {
    expect(await (await client()).asked()).toEqual([['DHCPDISCOVER', undefined], ['DHCPREQUEST', undefined]]);
  });

  it('asks the server for the PTR alone, for both records or for none', async () => {
    for (const [words, flags] of [['', 0x00], [' server both', 0x01], [' server none', 0x08]] as const) {
      expect(await (await client(`dhcp-client update dns${words}`)).asked(), words).toEqual(option(flags));
    }
  });

  it('is overridden by the interface, which also gives its host name', async () => {
    const { asked } = await client('dhcp-client update dns server both');
    expect(await asked('ddns update hostname edge', 'dhcp client update dns server none')).toEqual(option(0x08, 'edge.example.com'));
  });

  it('registers the leased address', async () => {
    const { fw, asked } = await client(...STANDARD, 'dhcp-client update dns server none');
    const names = new LinuxServer('linux-server', 'NS1', 0, 0);
    names.powerOn();
    new Cable('b').connect(fw.getPort('GigabitEthernet0/2')!, names.getPort('eth0')!);
    await type(names, 'sudo ip addr add 10.0.3.53/24 dev eth0', 'sudo ip link set eth0 up');
    await startNames(names);
    await asked('ddns update hostname edge', 'ddns update ddns-2');
    expect((await names.executeCommand('dig +short @127.0.0.1 edge.example.com')).trim()).toBe('10.0.2.20');
    expect((await names.executeCommand('dig +short @127.0.0.1 -x 10.0.2.20')).trim()).toBe('edge.example.com.');
  });
});

describe('the configuration', () => {
  const EVERYTHING = ['dhcp-client update dns server both', ...STANDARD, 'ddns update method ddns-2', 'interval maximum 0 0 10 0', 'exit', ...ASSOCIATED, 'interface GigabitEthernet0/0', 'dhcp client update dns', 'exit'];

  it('is shown, read back by another box and cleared', async () => {
    const fw = await asa(...EVERYTHING);
    for (const lines of ['ddns update method ddns-2\n ddns both\n interval maximum 0 0 10 0\n!', ' dhcp client update dns\n ddns update hostname asa1.example.com\n ddns update ddns-2', 'dhcp-client update dns server both']) expect(fw.getRunningConfig()).toContain(lines);
    const copy = new AsaFirewall('firewall-cisco', 'COPY', 0, 0);
    expect(await copy.replayConfig(fw.getRunningConfig())).toEqual([]);
    expect(copy.getRunningConfig()).toBe(fw.getRunningConfig());
    await type(fw, 'clear configure ddns');
    expect(await type(fw, 'show running-config ddns')).toBe('');
    expect(fw.getRunningConfig()).not.toContain('ddns-2');
    await type(copy, 'enable', 'configure terminal', 'clear configure all');
    expect(copy.getRunningConfig()).not.toMatch(/ddns|update dns/);
  });

  it('is undone line by line, and a removed method leaves its interfaces', async () => {
    const fw = await asa(...EVERYTHING, 'no dhcp-client update dns', 'interface GigabitEthernet0/0', 'no dhcp client update dns', 'no ddns update hostname asa1.example.com', 'exit');
    expect(fw.getRunningConfig()).not.toMatch(/update dns|hostname asa1/);
    expect(await type(fw, 'show ddns update interface')).toBe('Dynamic DNS Update on inside:\n  Update Method Name            Update Destination\n  ddns-2                        not available');
    await type(fw, 'ddns update method ddns-2', 'no interval maximum', 'no ddns');
    expect(await type(fw, 'show running-config ddns')).toBe('ddns update method ddns-2');
    await type(fw, 'exit', 'no ddns update method ddns-2');
    expect(fw.getRunningConfig()).not.toContain('ddns');
  });

  it('refuses an unknown method, a value out of range and an unknown name', async () => {
    const fw = await asa('interface GigabitEthernet0/0');
    expect(await type(fw, 'ddns update nobody')).toBe(INVALID);
    expect(await type(fw, 'ddns update hostname bad_name!')).toBe(INVALID);
    expect(await type(fw, 'exit', 'ddns update method m', 'interval maximum 365 0 0 0')).toMatch(/^ERROR: %/);
    for (const line of ['no ddns update method nobody', 'show ddns update method nobody', 'show ddns update interface nobody']) expect(await type(fw, line), line).toBe(INVALID);
  });
});
