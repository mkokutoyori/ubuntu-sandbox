/*
 * Probe: SSL-VPN tunnel mode, from a Linux laptop running openfortivpn to a FortiGate 7.6.2.
 *
 * Measured before: `set srcintf "ssl.root"` answered `node_check_object fail!`, `tunnel-mode enable` was stored and built nothing, the portal
 * served a login page and no protocol, `openfortivpn` was not found, and `get vpn ssl monitor` was always empty.
 *
 * Authorities. Client: openfortivpn v1.17.1 (main.c, config.c, http.c, tunnel.c, io.c, ipv4.c, the jammy package files) and pppd 2.4.9
 * (main.c, auth.c, ipcp.c). Protocol: the same sources, and openconnect v9.12 fortinet.c for the configuration document. PPP: RFC 1661 and
 * RFC 1332. Gateway: FortiOS 7.6.2 administration guide "SSL VPN split tunnel for remote user", the log message reference 39424, 39425,
 * 39426, 39943, 39947, 39948 and the Fortinet community articles 331206 and 201818, which quote those log lines.
 *
 * Discriminated on 2e1c72a50: 20 of 21 fall. The one that passes either way is the WITNESS that the lab itself is sound.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

interface Typist { executeCommand(line: string): Promise<string> }

const type = async (device: Typist, ...lines: string[]): Promise<string> => {
  const said: string[] = [];
  for (const line of lines) said.push(await device.executeCommand(line));
  return said.join('\n');
};

let clock: VirtualTimeScheduler;
beforeEach(() => {
  restoreProductionDefaults();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const GATEWAY = '198.51.100.1:10443';
const PORTAL = ['config vpn ssl web portal', 'edit full-access', 'set tunnel-mode enable', 'set split-tunneling enable', 'set split-tunneling-routing-address LAN', 'set dns-server1 192.168.1.10', 'set dns-suffix corp.example', 'next', 'end'];
const SETTINGS = ['config vpn ssl settings', 'set status enable', 'set servercert "Fortinet_Factory"', 'set tunnel-ip-pools "SSLVPN_TUNNEL_ADDR1"',
  'set source-interface "port1"', 'set source-address "all"', 'set default-portal "full-access"', 'set port 10443',
  'config authentication-rule', 'edit 1', 'set groups VPN', 'set portal full-access', 'next', 'end', 'end'];

async function lab(extra: readonly string[] = []) {
  const gateway = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const laptop = new LinuxPC('linux-pc', 'LAPTOP', 100, 0);
  const server = new LinuxServer('linux-server', 'SRV', 200, 0);
  new Cable('wan').connect(laptop.getPort('eth0')!, gateway.getPort('port1')!);
  new Cable('lan').connect(server.getPort('eth0')!, gateway.getPort('port2')!);
  await type(gateway,
    'config system interface', 'edit port1', 'set mode static', 'set ip 198.51.100.1 255.255.255.0', 'next', 'edit port2', 'set ip 192.168.1.99 255.255.255.0', 'next', 'end',
    'config firewall address', 'edit LAN', 'set subnet 192.168.1.0 255.255.255.0', 'next', 'end',
    'config user local', 'edit marie', 'set type password', 'set passwd Secret-2027', 'next', 'edit jean', 'set type password', 'set passwd Autre-2027', 'next', 'end',
    'config user group', 'edit VPN', 'set member marie', 'next', 'end',
    'config firewall policy', 'edit 1', 'set name sslvpn', 'set srcintf "ssl.root"', 'set dstintf port2', 'set srcaddr all', 'set dstaddr LAN',
    'set action accept', 'set schedule always', 'set service ALL', 'set groups VPN', 'next', 'end', ...PORTAL, ...SETTINGS, ...extra);
  await type(server, 'ip addr add 192.168.1.10/24 dev eth0', 'ip route add default via 192.168.1.99');
  await type(laptop, 'sudo ip addr add 198.51.100.10/24 dev eth0', 'sudo ip route add default via 198.51.100.1', 'sudo apt-get install -y openfortivpn');
  return { gateway, laptop, server };
}

type Lab = Awaited<ReturnType<typeof lab>>;

async function digestOf({ laptop }: Lab): Promise<string> {
  const refused = await laptop.executeCommand(`sudo openfortivpn ${GATEWAY} -u marie -p Secret-2027`);
  return /trusted-cert = ([0-9a-f]{64})/.exec(refused)?.[1] ?? 'none';
}

async function connect(network: Lab, options = '', password = 'Secret-2027'): Promise<string> {
  const digest = await digestOf(network);
  return network.laptop.executeCommand(`sudo openfortivpn ${GATEWAY} -u marie -p ${password} --trusted-cert ${digest} ${options}`);
}

const vpnLog = (gateway: FortiGate): Promise<string> => type(gateway, 'execute log filter category 1', 'execute log filter field subtype vpn', 'execute log filter view-lines 200', 'execute log display');

async function asTimePasses(running: Promise<string>): Promise<string> {
  let answer: string | null = null;
  void running.then((text) => { answer = text; });
  for (let step = 0; answer === null && step < 200; step++) {
    await new Promise((resolve) => setImmediate(resolve));
    if (answer === null && step > 20) clock.advance(100);
  }
  return running;
}

const pingLan = (laptop: LinuxPC): Promise<string> => asTimePasses(laptop.executeCommand('ping -c 1 -W 1 192.168.1.10'));

describe('SSL-VPN tunnel mode', () => {
  it('WITNESS: without a tunnel the LAN is out of reach and the gateway is not', async () => {
    const { laptop } = await lab();
    expect(await pingLan(laptop)).toContain('0 received');
    expect(await laptop.executeCommand('ip route')).toContain('default via 198.51.100.1 dev eth0');
  });

  it('an unknown certificate is refused with the digest to trust, once to connect and once to log out', async () => {
    const network = await lab();
    const refused = await network.laptop.executeCommand(`sudo openfortivpn ${GATEWAY} -u marie -p Secret-2027`);
    expect(refused).toContain('ERROR:  Gateway certificate validation failed, and the certificate digest is not in the local whitelist. If you trust it, rerun with:\nERROR:      --trusted-cert ');
    expect(refused.match(/Gateway certificate validation failed/g)).toHaveLength(2);
    expect(refused.trimEnd()).toMatch(/INFO: {3}Could not log out\.$/);
    expect(await network.laptop.executeCommand('ss -tn state established')).not.toContain('10443');
  });

  it('the tunnel comes up with the messages of openfortivpn and pppd, in their order', async () => {
    const said = await connect(await lab());
    expect(said.trimEnd().split('\n').slice(1)).toEqual([
      'INFO:   Connected to gateway.', 'INFO:   Authenticated.', 'INFO:   Remote gateway has allocated a VPN.',
      'Using interface ppp0', expect.stringMatching(/^Connect: ppp0 <--> \/dev\/pts\/\d+$/),
      'INFO:   Negotiation complete.', 'INFO:   Got addresses: [10.212.134.200], ns [192.168.1.10, 0.0.0.0], ns_suffix [corp.example]', 'INFO:   Negotiation complete.',
      'local  IP address 10.212.134.200', 'remote IP address 169.254.2.1',
      'INFO:   Interface ppp0 is UP.', 'INFO:   Setting new routes...', 'INFO:   Adding VPN nameservers...', 'INFO:   Tunnel is up and running.',
    ]);
  });

  it('the laptop gets a ppp interface, the split route, a host route to the gateway and the name server', async () => {
    const network = await lab();
    await connect(network);
    const { laptop } = network;
    expect(await laptop.executeCommand('ip addr show ppp0')).toMatch(
      /ppp0: <POINTOPOINT,MULTICAST,NOARP,UP,LOWER_UP> mtu 1354 .* qlen 3\n {4}link\/ppp \n {4}inet 10\.212\.134\.200 peer 169\.254\.2\.1\/32 scope global ppp0/);
    const routes = (await laptop.executeCommand('ip route')).trimEnd().split('\n').map((line) => line.trimEnd());
    expect(routes).toEqual(expect.arrayContaining([
      'default via 198.51.100.1 dev eth0', '169.254.2.1 dev ppp0 proto kernel scope link src 10.212.134.200',
      '192.168.1.0/24 dev ppp0 scope link', '198.51.100.1 dev eth0 scope link',
    ]));
    expect((await laptop.executeCommand('cat /etc/resolv.conf')).split('\n').slice(0, 2)).toEqual(['nameserver 192.168.1.10', 'search corp.example']);
  });

  it('a ping crosses it both ways, and the wire carries nothing but TCP 10443', async () => {
    const network = await lab();
    await connect(network);
    const seen = new Set<string>();
    network.laptop.getPort('eth0')!.attachTap(({ frame }) => {
      const packet = frame.payload as { type?: string; protocol?: number; payload?: { sourcePort?: number; destinationPort?: number } };
      if (packet.type === 'ipv4') seen.add(`${packet.protocol} ${[packet.payload?.sourcePort, packet.payload?.destinationPort].includes(10443)}`);
    });
    const arrived: string[] = [];
    network.server.getPort('eth0')!.attachTap(({ frame }) => {
      const packet = frame.payload as { type?: string; protocol?: number; sourceIP?: { toString(): string } };
      if (packet.type === 'ipv4' && packet.protocol === 1) arrived.push(String(packet.sourceIP));
    });
    expect(await pingLan(network.laptop)).toContain('1 received');
    expect([...seen]).toEqual(['6 true']);
    expect(arrived).toEqual(['10.212.134.200', '192.168.1.10']);
  });

  it('the policy decides: without the group of the user, the same tunnel carries nothing', async () => {
    const network = await lab(['config user group', 'edit AUTRES', 'set member jean', 'next', 'end', 'config firewall policy', 'edit 1', 'set groups AUTRES', 'next', 'end']);
    expect(await connect(network)).toContain('Tunnel is up and running.');
    expect(await pingLan(network.laptop)).toContain('0 received');
  });

  it('the gateway shows the session, a route to the client and who holds the address', async () => {
    const network = await lab();
    await connect(network);
    await pingLan(network.laptop);
    const { gateway } = network;
    const monitor = await gateway.executeCommand('get vpn ssl monitor');
    expect(monitor).toMatch(/^SSL VPN Login Users:\n Index +User +Group +Auth Type +Timeout +From +HTTP in\/out +HTTPS in\/out\n 0 +marie +VPN +1\(1\) +300 +198\.51\.100\.10 /);
    expect(monitor).toMatch(/SSL VPN sessions:\n Index +User +Group +Source IP +Duration +I\/O Bytes +Tunnel\/Dest IP\n 0 +marie +VPN +198\.51\.100\.10 +\d+ +84\/84 +10\.212\.134\.200/);
    expect(await gateway.executeCommand('get router info routing-table all')).toContain('10.212.134.200/32 [1/0] is directly connected, ssl.root');
    expect(await gateway.executeCommand('diagnose firewall auth list')).toMatch(/^10\.212\.134\.200, marie$/m);
    expect(await gateway.executeCommand('diagnose firewall auth list')).not.toContain('198.51.100.10');
  });

  it('the event log follows the connection as Fortinet documents it', async () => {
    const network = await lab();
    await connect(network);
    await network.laptop.executeCommand('sudo pkill openfortivpn');
    const journal = await vpnLog(network.gateway);
    expect(journal).toMatch(/logid="0101039943".*action="ssl-new-con" tunneltype="ssl" tunnelid=0 remip=198\.51\.100\.10 user="N\/A"/);
    expect(journal).toMatch(/logid="0101039424".*action="tunnel-up" tunneltype="ssl-web" tunnelid=\d+ remip=198\.51\.100\.10 user="marie" group="VPN" dst_host="N\/A" reason="login successfully" msg="SSL tunnel established"/);
    expect(journal).toMatch(/logid="0101039947".*tunneltype="ssl-tunnel" tunnelid=\d+ remip=198\.51\.100\.10 tunnelip=10\.212\.134\.200 user="marie" group="VPN" dst_host="N\/A" reason="tunnel established"/);
    expect(journal).toMatch(/logid="0101039948".*action="tunnel-down" tunneltype="ssl-tunnel".*msg="SSL tunnel shutdown"/);
  });

  it('killing the client restores the routes and the name servers and closes the session', async () => {
    const network = await lab();
    const { laptop, gateway } = network;
    const before = await type(laptop, 'ip route', 'cat /etc/resolv.conf');
    await connect(network);
    expect(await laptop.executeCommand('ps -eo comm')).toMatch(/openfortivpn[\s\S]*pppd/);
    await laptop.executeCommand('sudo pkill openfortivpn');
    expect(await type(laptop, 'ip route', 'cat /etc/resolv.conf')).toBe(before);
    expect(await laptop.executeCommand('ps -eo comm')).not.toMatch(/openfortivpn|pppd/);
    expect(await gateway.executeCommand('get vpn ssl monitor')).toBe('');
    expect(await gateway.executeCommand('get router info routing-table all')).not.toContain('ssl.root');
  });

  it('`execute vpn sslvpn del-tunnel` hangs up on the client, which cleans up after itself', async () => {
    const network = await lab();
    expect(await connect(network)).toContain('Tunnel is up and running.');
    await network.gateway.executeCommand('execute vpn sslvpn del-tunnel 0');
    expect(await network.laptop.executeCommand('ip route')).not.toContain('ppp0');
    expect(await network.laptop.executeCommand('ps -eo comm')).not.toContain('openfortivpn');
  });

  it('an idle tunnel is closed after idle-timeout, a busy one is not', async () => {
    const network = await lab(['config vpn ssl settings', 'set idle-timeout 60', 'end']);
    await connect(network);
    for (let quarter = 0; quarter < 6; quarter++) {
      clock.advance(30_000);
      expect(await pingLan(network.laptop)).toContain('1 received');
    }
    clock.advance(90_000);
    expect(await network.laptop.executeCommand('ip route')).not.toContain('ppp0');
  });

  it('a wrong password is refused and logged, and two failures block the address for login-block-time', async () => {
    const network = await lab();
    const digest = await digestOf(network);
    const attempt = (password: string): Promise<string> => network.laptop.executeCommand(`sudo openfortivpn ${GATEWAY} -u marie -p ${password} --trusted-cert ${digest}`);
    expect(await attempt('faux')).toContain('ERROR:  Could not authenticate to gateway. Please check the password, client certificate, etc.');
    expect(await vpnLog(network.gateway)).toMatch(/logid="0101039426".*level="alert".*action="ssl-login-fail" tunneltype="ssl-web" tunnelid=0 remip=198\.51\.100\.10 user="marie" group="N\/A" dst_host="N\/A" reason="sslvpn_login_permission_denied" msg="SSL user failed to logged in"/);
    await attempt('faux');
    expect(await attempt('Secret-2027')).toContain('Could not authenticate to gateway');
    clock.advance(61_000);
    expect(await attempt('Secret-2027')).toContain('Tunnel is up and running.');
  });

  it('split tunnelling without an address of its own pushes the destinations of the policy', async () => {
    const network = await lab(['config vpn ssl web portal', 'edit full-access', 'unset split-tunneling-routing-address', 'next', 'end']);
    await connect(network);
    expect(await network.laptop.executeCommand('ip route')).toMatch(/^192\.168\.1\.0\/24 dev ppp0/m);
  });

  it('without split tunnelling the default route moves into the tunnel, and comes back', async () => {
    const network = await lab(['config vpn ssl web portal', 'edit full-access', 'set split-tunneling disable', 'next', 'end']);
    await connect(network);
    const routes = await network.laptop.executeCommand('ip route');
    expect(routes).toMatch(/^default dev ppp0/m);
    expect(routes).toMatch(/^198\.51\.100\.1 dev eth0/m);
    expect(await pingLan(network.laptop)).toContain('1 received');
    await network.laptop.executeCommand('sudo pkill openfortivpn');
    expect(await network.laptop.executeCommand('ip route')).toMatch(/^default via 198\.51\.100\.1 dev eth0/m);
  });

  it('the portal is served only on source-interface, to source-address', async () => {
    const network = await lab(['config firewall address', 'edit AILLEURS', 'set subnet 203.0.113.0 255.255.255.0', 'next', 'end',
      'config vpn ssl settings', 'set source-address AILLEURS', 'end']);
    expect(await asTimePasses(network.laptop.executeCommand(`curl -sk -m 2 https://${GATEWAY}/remote/login; echo $?`))).not.toContain('SSL-VPN');
    await type(network.gateway, 'config vpn ssl settings', 'set source-address all', 'end');
    expect(await network.laptop.executeCommand(`curl -sk -m 2 https://${GATEWAY}/remote/login`)).toContain('SSL-VPN Login');
    expect(await asTimePasses(network.server.executeCommand('curl -sk -m 2 https://192.168.1.99:10443/remote/login; echo $?'))).not.toContain('SSL-VPN');
  });

  it('a portal without tunnel mode gives no configuration', async () => {
    const network = await lab(['config vpn ssl web portal', 'edit full-access', 'set tunnel-mode disable', 'next', 'end']);
    expect(await connect(network)).toContain('ERROR:  Could not get VPN configuration');
  });

  it('a user outside the rules is refused, one that only the policy names lands on the default portal', async () => {
    const network = await lab(['config vpn ssl settings', 'config authentication-rule', 'delete 1', 'end', 'end']);
    expect(await connect(network)).toContain('Tunnel is up and running.');
    const digest = await digestOf(network);
    expect(await network.laptop.executeCommand(`sudo openfortivpn ${GATEWAY} -u jean -p Autre-2027 --trusted-cert ${digest}`)).toContain('Could not authenticate to gateway');
  });

  it('the settings come from the configuration file, and the program wants root', async () => {
    const network = await lab();
    const digest = await digestOf(network);
    await type(network.laptop, `printf 'host = 198.51.100.1\\nport = 10443\\nusername = marie\\npassword = Secret-2027\\ntrusted-cert = ${digest}\\nset-dns = 0\\n' | sudo tee /etc/openfortivpn/config`);
    expect(await network.laptop.executeCommand('openfortivpn')).toBe('ERROR:  This process was not spawned with root privileges, which are required.');
    const said = await network.laptop.executeCommand('sudo openfortivpn');
    expect(said).toContain('INFO:   Tunnel is up and running.');
    expect(said).not.toContain('Adding VPN nameservers');
  });

  it('the packaged systemd unit holds the tunnel until it is stopped, and so does a background job until it is killed', async () => {
    const network = await lab();
    const { laptop } = network;
    const digest = await digestOf(network);
    await type(laptop, `printf 'host = 198.51.100.1\\nport = 10443\\nusername = marie\\npassword = Secret-2027\\ntrusted-cert = ${digest}\\n' | sudo tee /etc/openfortivpn/siege.conf`);
    await laptop.executeCommand('sudo systemctl start openfortivpn@siege');
    expect(await laptop.executeCommand('systemctl is-active openfortivpn@siege')).toBe('active');
    expect(await laptop.executeCommand('journalctl -u openfortivpn@siege --no-pager')).toMatch(/openfortivpn\[\d+\]: INFO: {3}Tunnel is up and running\./);
    expect(await pingLan(laptop)).toContain('1 received');
    await laptop.executeCommand('sudo systemctl stop openfortivpn@siege');
    expect(await laptop.executeCommand('ip route')).not.toContain('ppp0');
    await laptop.executeCommand('sudo openfortivpn -c /etc/openfortivpn/siege.conf &');
    expect(await laptop.executeCommand('jobs')).toContain('Running');
    expect(await laptop.executeCommand('ip route')).toContain('dev ppp0');
    await laptop.executeCommand('sudo pkill openfortivpn');
    expect(await laptop.executeCommand('ip route')).not.toContain('ppp0');
  });

  it('the command line is read like getopt_long, with the usage of the program', async () => {
    const { laptop } = await lab();
    expect((await laptop.executeCommand('openfortivpn --help')).split('\n')[0]).toBe('Usage: openfortivpn [<host>[:<port>]] [-u <user>] [-p <pass>]');
    expect(await laptop.executeCommand('openfortivpn --version')).toBe('1.17.1');
    expect(await laptop.executeCommand('openfortivpn --bogus')).toMatch(/^openfortivpn: unrecognized option '--bogus'\nUsage: openfortivpn /);
    expect(await laptop.executeCommand('openfortivpn vpn.example.org')).toMatch(/ERROR: {2}Specify a username\./);
  });

  it('in a terminal the password is asked for, the tunnel holds the prompt and Ctrl-C gives it back', async () => {
    const network = await lab();
    const digest = await digestOf(network);
    await network.laptop.executeCommand('sudo usermod -aG sudo user');
    const session = new LinuxTerminalSession('t1', network.laptop);
    await session.init?.();
    const key = (name: string, ctrlKey = false): KeyEvent => ({ key: name, ctrlKey, altKey: false, metaKey: false, shiftKey: false });
    const screen = (): string => session.lines.map((line) => line.segments?.map(({ text }) => text).join('') ?? line.text).join('\n');
    const enter = (line: string): void => { session.setInput(line); session.handleKey(key('Enter')); };
    enter('sudo -i');
    await expect.poll(() => { if (session.inputMode.type === 'password') { session.setPasswordBuf('admin'); session.handleKey(key('Enter')); } return session.getPrompt(); }, { timeout: 10_000 }).toContain('root@');
    enter(`openfortivpn ${GATEWAY} -u marie --trusted-cert ${digest}`);
    await expect.poll(() => session.inputMode.type, { timeout: 10_000 }).toBe('password');
    session.setPasswordBuf('Secret-2027');
    session.handleKey(key('Enter'));
    await expect.poll(screen, { timeout: 10_000 }).toContain('Tunnel is up and running.');
    expect(screen()).toContain('VPN account password:');
    expect(screen()).not.toContain('Secret-2027');
    expect(await network.laptop.executeCommand('ip route')).toContain('dev ppp0');
    session.handleKey(key('c', true));
    await expect.poll(screen, { timeout: 10_000 }).toMatch(/Cancelling threads[\s\S]*Modem hangup[\s\S]*pppd: The link was terminated by the modem hanging up\.[\s\S]*Logged out\./);
    expect(await network.laptop.executeCommand('ip route')).not.toContain('ppp0');
  }, 40_000);
});
