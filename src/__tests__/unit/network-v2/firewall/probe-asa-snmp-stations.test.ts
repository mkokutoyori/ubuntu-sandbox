/*
 * The SNMP stations of an ASA: host-group over a network object, user-list, `priv 3des`, IPv6 stations.
 * Authority: ASA command reference, S commands (snmp-server host, host-group, user-list, user, show snmp-server host), the
 * SNMP chapter of the 9.16 general operations guide (4000 hosts, the last host group wins on a common station, host-group
 * without IPv6), draft-reeder-snmpv3-usm-3desede-00 for the 3DES keys (its published vectors) and RFC 3584 section 3.2 for
 * the agent address of a version 1 trap sent over IPv6. Requests and traps cross the cable, asked by the net-snmp of Linux
 * servers; net-snmp 5.9.1 has no 3DES, so that exchange is held by the USM client itself, over a UDP socket of the server.
 * On the previous sources 17 of the 18 cases fall. Passes either way: the witness, a single IPv4 host.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, MACAddress, resetCounters } from '@/network/core/types';
import { PortNumber } from '@/network/core/ports/PortNumber';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { SnmpClientSession, type SnmpClientHost } from '@/network/snmp/SnmpClientSession';
import { localizeCredentials, type UsmPrivProtocol } from '@/network/snmp/v3/UsmKeys';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
const ANSWER = 'Cisco Adaptive Security Appliance Version 9.16';
const SILENT = /Timeout/;
const LINK_DOWN = /iso\.3\.6\.1\.6\.3\.1\.1\.5\.3/;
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

const STATIONS = ['20', '21', '30'] as const;

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const lan = new GenericSwitch('switch-generic', 'LAN', 8, 0, 0);
  new Cable('fw').connect(fw.getPort('GigabitEthernet0/0')!, lan.getPort('eth0')!);
  const stations = new Map<string, LinuxServer>();
  for (const [index, last] of STATIONS.entries()) {
    const server = new LinuxServer('linux-server', `NMS${last}`, 0, 0);
    new Cable(`nms${last}`).connect(server.getPort('eth0')!, lan.getPort(`eth${index + 1}`)!);
    await type(server, `sudo ip addr add 10.0.1.${last}/24 dev eth0`, `sudo ip -6 addr add 2001:db8:1::${last}/64 dev eth0`, 'sudo ip link set eth0 up');
    await type(server, "echo 'authCommunity log,execute,net s3cret' > /etc/snmp/snmptrapd.conf", 'snmptrapd -Lf /var/log/traps.log udp:162 udp6:162');
    stations.set(last, server);
  }
  const spare = new Cable('spare');
  spare.connect(fw.getPort('GigabitEthernet0/3')!, lan.getPort('eth4')!);
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'ipv6 nd suppress-ra', 'ipv6 address 2001:db8:1::1/64', 'no shutdown',
    'interface GigabitEthernet0/3', 'no shutdown', 'exit',
    'object network net1', 'range 10.0.1.20 10.0.1.21', 'object network last', 'host 10.0.1.21', 'object network lan', 'subnet 10.0.1.0 255.255.255.0', 'exit', ...settings);
  clock.advance(5000);
  const ask = (last: string, options: string, agent = '10.0.1.1'): Promise<string> =>
    meanwhile(stations.get(last)!.executeCommand(`snmpget -r 0 -t 1 ${options} ${agent} 1.3.6.1.2.1.1.1.0`));
  const traps = async (last: string): Promise<string> => { clock.advance(1000); return stations.get(last)!.executeCommand('cat /var/log/traps.log'); };
  return { fw, spare, ask, traps, stations };
}

const USERS = ['snmp-server group ops v3 priv', 'snmp-server user anna ops v3 auth sha letmein12 priv aes 128 cisco12345', 'snmp-server user bruno ops v3 auth sha letmein34 priv aes 128 cisco67890'];
const ANNA = '-v3 -l authPriv -u anna -a SHA -A letmein12 -x AES -X cisco12345';
const BRUNO = '-v3 -l authPriv -u bruno -a SHA -A letmein34 -x AES -X cisco67890';
const V2 = '-v2c -c s3cret';

describe('host-group', () => {
  it('witness: a single host is served in this lab, and its neighbour is not', async () => {
    const { ask } = await lab('snmp-server host inside 10.0.1.20 community s3cret version 2c');
    expect(await ask('20', V2)).toContain(ANSWER);
    expect(await ask('21', V2)).toMatch(SILENT);
  });

  it('serves every address of the network object, and polls by default', async () => {
    const { ask, spare, traps } = await lab('snmp-server host-group inside net1 community s3cret version 2c');
    expect(await ask('20', V2)).toContain(ANSWER);
    expect(await ask('21', V2)).toContain(ANSWER);
    expect(await ask('30', V2)).toMatch(SILENT);
    expect(await ask('20', '-v1 -c s3cret')).toMatch(SILENT);
    spare.disconnect();
    expect(await traps('20')).not.toMatch(LINK_DOWN);
  });

  it('sends the traps to every address of a trap group, which may not poll', async () => {
    const { ask, spare, traps } = await lab('snmp-server host-group inside net1 trap community s3cret version 2c');
    expect(await ask('20', V2)).toMatch(SILENT);
    spare.disconnect();
    expect(await traps('20')).toMatch(LINK_DOWN);
    expect(await traps('21')).toMatch(LINK_DOWN);
    expect(await traps('30')).not.toMatch(LINK_DOWN);
  });

  it('the last host group decides for a station two groups name, and removing it restores the first', async () => {
    const { fw, ask } = await lab('snmp-server host-group inside net1 community first version 2c', 'snmp-server host-group inside last community second version 2c');
    expect(await ask('21', '-v2c -c second')).toContain(ANSWER);
    expect(await ask('21', '-v2c -c first')).toMatch(SILENT);
    expect(await ask('20', '-v2c -c first')).toContain(ANSWER);
    await type(fw, 'no snmp-server host-group inside last');
    expect(await ask('21', '-v2c -c first')).toContain(ANSWER);
  });

  it('polls by group and notifies by host, as in the mixed example of the reference', async () => {
    const { ask, spare, traps } = await lab('snmp-server host-group inside net1 poll community s3cret version 2c', 'snmp-server host inside 10.0.1.20 trap community s3cret version 2c');
    expect(await ask('20', V2)).toContain(ANSWER);
    spare.disconnect();
    expect(await traps('20')).toMatch(LINK_DOWN);
    expect(await traps('21')).not.toMatch(LINK_DOWN);
  });

  it('follows the object when it changes, and protects it while it is associated', async () => {
    const { fw, ask } = await lab('snmp-server host-group inside last community s3cret version 2c');
    expect(await type(fw, 'no object network last')).toBe('ERROR: unable to delete object (last). Object is being used.');
    await type(fw, 'object network last', 'host 10.0.1.30', 'exit');
    expect(await ask('30', V2)).toContain(ANSWER);
    expect(await ask('21', V2)).toMatch(SILENT);
    await type(fw, 'clear configure snmp-server host-group');
    expect(await type(fw, 'no object network last')).toBe('');
  });

  it('shows the members that poll, after the static hosts', async () => {
    const { fw, ask } = await lab('snmp-server host inside 10.0.1.30 trap community s3cret version 2c', 'snmp-server host-group inside net1 community s3cret version 2c');
    const fixed = 'host ip = 10.0.1.30, interface = inside trap community ***** version 2c';
    expect(await type(fw, 'show snmp-server host')).toBe(fixed);
    await ask('21', V2);
    await ask('20', '-v2c -c guess');
    expect(await type(fw, 'show snmp-server host')).toBe(`${fixed}\nhost ip = 10.0.1.21, interface = inside poll community ***** version 2c`);
  });
});

describe('user-list', () => {
  const LIST = ['snmp-server user-list engineering username anna', 'snmp-server user-list engineering username bruno'];

  it('gives the stations of a group to each user of the list', async () => {
    const { ask } = await lab(...USERS, ...LIST, 'snmp-server host-group inside net1 poll version 3 user-list engineering');
    expect(await ask('20', ANNA)).toContain(ANSWER);
    expect(await ask('21', BRUNO)).toContain(ANSWER);
    expect(await ask('30', ANNA)).toMatch(SILENT);
  });

  it('two hosts keep their own user', async () => {
    const { ask } = await lab(...USERS, 'snmp-server host inside 10.0.1.20 version 3 anna', 'snmp-server host inside 10.0.1.21 version 3 bruno');
    expect(await ask('20', ANNA)).toContain(ANSWER);
    expect(await ask('21', BRUNO)).toContain(ANSWER);
    expect(await ask('20', BRUNO)).toMatch(SILENT);
  });

  it('needs more than one user, and keeps the users it names', async () => {
    const { fw } = await lab(...USERS, LIST[0]);
    const associate = 'snmp-server host-group inside net1 trap version 3 user-list engineering';
    expect(await type(fw, associate)).toMatch(REFUSED);
    expect(await type(fw, LIST[1], associate)).toBe('');
    expect(await type(fw, `no ${LIST[1]}`)).toMatch(REFUSED);
    expect(await type(fw, 'no snmp-server user anna')).toMatch(REFUSED);
    expect(await type(fw, 'show running-config snmp-server user-list')).toBe(LIST.join('\n'));
    await type(fw, 'no snmp-server host-group inside net1', 'end', 'clear snmp-server user-list');
    expect(await type(fw, 'show running-config snmp-server user-list')).toBe('');
  });
});

describe('priv 3des', () => {
  const ENGINE = hexToBytes('000000000000000000000002');

  it('localizes the keys of the published vectors', () => {
    const key = (protocol: 'md5' | 'sha1'): string => bytesToHex(localizeCredentials(
      { auth: { protocol, passphrase: 'maplesyrup' }, priv: { protocol: '3des', passphrase: 'maplesyrup' } }, ENGINE).priv!.key);
    expect(key('md5')).toBe('526f5eed9fcce26f8964c2930787d82b79eff44a90650ee0a3a40abfac5acc12');
    expect(key('sha1')).toBe('6695febc9288e36282235fc7151f128497b38f3f9b8b6d78936ba6e7d19dfd9c');
  });

  const exchange = async (server: LinuxServer, agent: string, protocol: UsmPrivProtocol): Promise<string> => {
    const host: SnmpClientHost = {
      udpBind: (port, listener, name) => server.udpBind(port, listener, name), udpClose: (port) => { server.udpClose(port); }, hasInterface: () => true,
      sendUdpDatagram: (request) => server.sendUdpDatagram(request), sendUdpDatagram6: () => false, getScheduler: () => server.getScheduler(),
    };
    const session = SnmpClientSession.open(host, 'probe', { family: 'ipv4', iface: null })!;
    const outcome = await meanwhile(session.exchange({
      server: new IPAddress(agent), port: PortNumber.of(161), community: '', version: 'v2c', pduType: 'get-request', oids: ['1.3.6.1.2.1.1.1.0'],
      security: { user: { name: 'admin', credentials: { auth: { protocol: 'sha1', passphrase: 'letmein12' }, priv: { protocol, passphrase: 'cisco12345' } } }, level: 'auth-priv', contextName: '' },
    }, { timeoutMs: 1000, retries: 0 }));
    session.close();
    return outcome.kind === 'response' ? JSON.stringify(outcome.packet.varBindings[0].value) : outcome.kind;
  };

  it('answers a 3DES station over the wire, says so in its views, and replays its own line', async () => {
    const { fw, stations } = await lab('snmp-server group ops v3 priv', 'snmp-server user admin ops v3 auth sha letmein12 priv 3des cisco12345', 'snmp-server host inside 10.0.1.20 version 3 admin');
    const nms = stations.get('20')!;
    expect(await exchange(nms, '10.0.1.1', '3des')).toContain(ANSWER);
    expect(await exchange(nms, '10.0.1.1', 'aes128')).not.toContain(ANSWER);
    expect(await type(fw, 'show snmp-server user admin')).toContain('\nPrivacy protocol: 3DES\n');
    const line = (await type(fw, 'show running-config snmp-server user')).trim();
    expect(line).toMatch(/ priv 3des [0-9a-f]{2}(:[0-9a-f]{2}){31}$/);
    await type(fw, 'no snmp-server host inside 10.0.1.20', 'no snmp-server user admin', line, 'snmp-server host inside 10.0.1.20 version 3 admin');
    expect(await exchange(nms, '10.0.1.1', '3des')).toContain(ANSWER);
  });

  it('an IOS router encrypts with it too', async () => {
    const router = new CiscoRouter('router-cisco', 'R1', 0, 0);
    const nms = new LinuxServer('linux-server', 'NMS', 0, 0);
    new Cable('r').connect(router.getPorts()[0], nms.getPort('eth0')!);
    await type(nms, 'sudo ip addr add 10.0.1.20/24 dev eth0', 'sudo ip link set eth0 up');
    await type(router, 'enable', 'configure terminal', `interface ${router.getPorts()[0].getName()}`, 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'exit',
      'snmp-server group ops v3 priv', 'snmp-server user admin ops v3 auth sha letmein12 priv 3des cisco12345', 'end');
    expect(await exchange(nms, '10.0.1.1', '3des')).toContain('Cisco IOS Software');
    expect(await exchange(nms, '10.0.1.1', 'des')).not.toContain('Cisco IOS Software');
  });
});

describe('IPv6 stations', () => {
  const AGENT = 'udp6:[2001:db8:1::1]';

  it('answers the IPv6 station of its community, and no other', async () => {
    const { fw, ask } = await lab('snmp-server host inside 2001:DB8:1::20 community s3cret version 2c');
    expect(await ask('20', V2, AGENT)).toContain(ANSWER);
    expect(await ask('20', '-v2c -c guess', AGENT)).toMatch(SILENT);
    expect(await ask('21', V2, AGENT)).toMatch(SILENT);
    expect(await ask('20', V2)).toMatch(SILENT);
    expect(await type(fw, 'show snmp-server host')).toBe('host ip = 2001:db8:1::20, interface = inside trap poll community ***** version 2c');
    expect(await type(fw, 'show running-config snmp-server host')).toBe('snmp-server host inside 2001:db8:1::20 community ***** version 2c');
  });

  it('answers a version 3 user over IPv6', async () => {
    const { ask } = await lab(...USERS, 'snmp-server host inside 2001:db8:1::20 version 3 anna');
    expect(await ask('20', ANNA, AGENT)).toContain(ANSWER);
    expect(await ask('20', BRUNO, AGENT)).toMatch(SILENT);
  });

  it('notifies it, a version 1 trap keeping an IPv4 agent address', async () => {
    const { spare, traps } = await lab('snmp-server host inside 2001:db8:1::20 trap community s3cret version 2c', 'snmp-server host inside 2001:db8:1::21 trap community s3cret');
    spare.disconnect();
    expect(await traps('20')).toMatch(LINK_DOWN);
    expect(await traps('21')).toMatch(/10\.0\.1\.1/);
    expect(await traps('30')).not.toMatch(LINK_DOWN);
  });
});

describe('what is refused', () => {
  it('a foreign interface, an unknown object, a fully qualified name, an IPv6 object, too many hosts, a community with version 3', async () => {
    const { fw } = await lab(...USERS, 'object network name6', 'host 2001:db8:1::20', 'object network named', 'fqdn nms.example.com', 'object network wide', 'subnet 10.0.0.0 255.255.0.0', 'exit');
    for (const line of [
      'snmp-server host-group dmz net1', 'snmp-server host-group inside nobody', 'snmp-server host-group inside named', 'snmp-server host-group inside name6', 'snmp-server host-group inside wide',
      'snmp-server host-group inside net1 community c version 3 anna', 'snmp-server host inside 10.0.1.20 community c version 3 anna', 'snmp-server host inside 10.0.1.20 version 3 user-list engineering',
      'snmp-server host-group inside net1 version 3 nobody', 'no snmp-server host-group inside net1', `snmp-server user-list ${'l'.repeat(34)} username anna`, 'snmp-server user-list engineering username nobody',
      'clear configure snmp-server weather',
    ]) expect(await type(fw, line), line).toMatch(REFUSED);
    expect(await type(fw, 'snmp-server host-group inside lan')).toBe('');
  });

  it('the configuration replays in the order it was typed', async () => {
    const LINES = ['snmp-server host-group inside net1 poll', 'snmp-server host inside 10.0.1.20 trap', 'snmp-server host-group inside last trap udp-port 1162'];
    const { fw } = await lab(...LINES);
    expect((await type(fw, 'show running-config snmp-server')).split('\n').slice(0, 3)).toEqual(LINES);
    expect(await type(fw, 'show running-config snmp-server host-group')).toBe([LINES[0], LINES[2]].join('\n'));
  });
});
