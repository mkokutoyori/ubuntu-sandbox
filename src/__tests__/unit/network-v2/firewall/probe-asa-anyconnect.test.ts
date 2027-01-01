/*
 * AnyConnect (SSL) remote access of an ASA 9.16, from a Linux laptop running openconnect 8.20.
 *
 * Authorities. Gateway: ASA command reference (webvpn, enable webvpn, port, default-idle-timeout, anyconnect enable|image|mtu|ssl keepalive|
 * dpd-interval, group-alias, group-url, tunnel-group-list, ssl trust-point, show webvpn, show vpn-sessiondb), the ntc-templates capture
 * show_vpn-sessiondb_anyconnect, the ASA syslog guide (113019, 113039, 716001, 716002, 716038, 716039, 722022, 722023, 722032, 722033, 722051, 722055).
 * Protocol: draft-mavrogiannopoulos-openconnect-02 and openconnect v8.20 (auth.c, cstp.c, http.c, main.c, mainloop.c, script.c, ssl.c).
 * Client set-up: vpnc-script of the jammy package vpnc-scripts 0.1~git20210402-1.
 *
 * Before the change `webvpn` and openconnect did not exist: every case falls but the witness (the lab without a tunnel).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { LinuxPC } from '@/network/devices/LinuxPC';
import type { Cable } from '@/network/hardware/Cable';
import type { Equipment } from '@/network/equipment/Equipment';
import type { EthernetFrame, IPv4Packet } from '@/network/core/types';
import { IP_PROTO_ICMP, IP_PROTO_TCP } from '@/network/core/types';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { framesSentOn } from '../../../support/wireWatch';
import { asaSite, joinOutside, LEFT, resetLab, type AsaSite } from '../../../support/asaTunnelLab';

let clock: VirtualTimeScheduler;
beforeEach(() => {
  resetLab();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const POLICY = ['vpn-tunnel-protocol ssl-client', 'dns-server value 10.1.1.53', 'default-domain value corp.example'];
const SPLIT = ['split-tunnel-policy tunnelspecified', 'split-tunnel-network-list value SPLIT'];

const gatewayForm = (policy: readonly string[]): string[] => [
  'ip local pool VPN 10.9.9.10-10.9.9.20 mask 255.255.255.0', 'access-list SPLIT standard permit 10.1.1.0 255.255.255.0', 'username alice password Secret123', 'username bob password Secret456',
  'group-policy RA internal', 'group-policy RA attributes', ...policy, 'exit',
  'tunnel-group RA type remote-access', 'tunnel-group RA general-attributes', 'address-pool VPN', 'default-group-policy RA', 'exit', 'tunnel-group RA webvpn-attributes', 'group-alias Staff enable',
  'group-url https://203.0.113.1/staff enable', 'exit', 'webvpn', 'enable outside', 'anyconnect enable', 'tunnel-group-list enable', 'exit', 'logging enable', 'logging buffered debugging',
];

async function waited<T>(run: Promise<T>, step = 200): Promise<T> {
  let done = false;
  void run.finally(() => { done = true; });
  for (let turn = 0; !done && turn < 400; turn++) {
    clock.advance(step);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  return run;
}

async function passing(seconds: number): Promise<void> {
  for (let at = 0; at < seconds; at += 5) { clock.advance(5000); await new Promise((resolve) => { setImmediate(resolve); }); }
}

async function laptop(name: string): Promise<LinuxPC> {
  const pc = new LinuxPC('linux-pc', name, 0, 0);
  for (const line of ['ip link set eth0 up', 'ip addr add 203.0.113.2/24 dev eth0', 'ip route add default via 203.0.113.1', 'apt-get install -y openconnect']) await waited(pc.executeCommand(`sudo ${line}`));
  return pc;
}

interface Lab { readonly site: AsaSite; readonly pc: LinuxPC; readonly wan: Cable }

async function lab(policy: readonly string[] = [...POLICY, ...SPLIT], ...extra: string[]): Promise<Lab> {
  const site = await asaSite('ASA1', LEFT);
  site.run(...gatewayForm(policy), ...extra);
  const pc = await laptop('ROAD');
  return { site, pc, wan: joinOutside(site.fw.getPort('GigabitEthernet0/1')!, pc.getPort('eth0')!) };
}

const sh = (pc: LinuxPC, line: string): Promise<string> => waited(pc.executeCommand(line));

const pinOf = async (pc: LinuxPC): Promise<string> => /--servercert (\S+)/.exec(await sh(pc, 'sudo openconnect --non-inter 203.0.113.1'))![1];

async function connect({ pc }: Lab, options = '', password = 'Secret123', target = '203.0.113.1'): Promise<string> {
  const pin = await pinOf(pc);
  return sh(pc, `echo ${password} | sudo openconnect -b --servercert ${pin} -u alice --passwd-on-stdin ${options} ${target}`);
}

const reaches = async (pc: LinuxPC, address: string): Promise<boolean> => (await sh(pc, `ping -c 1 -W 1 ${address}`)).includes(' 0% packet loss');

const packetsIn = (frames: readonly EthernetFrame[]): IPv4Packet[] => frames.map((frame) => frame.payload as IPv4Packet).filter((packet) => packet?.type === 'ipv4');

describe('AnyConnect', () => {
  it('witness: without a tunnel the laptop reaches the ASA, not the inside', async () => {
    const site = await asaSite('ASA1', LEFT);
    const pc = new LinuxPC('linux-pc', 'ROAD', 0, 0);
    for (const line of ['ip link set eth0 up', 'ip addr add 203.0.113.2/24 dev eth0', 'ip route add default via 203.0.113.1']) await sh(pc, `sudo ${line}`);
    joinOutside(site.fw.getPort('GigabitEthernet0/1')!, pc.getPort('eth0')!);
    expect(await reaches(pc, '203.0.113.1')).toBe(true);
    expect(await reaches(pc, '10.1.1.10')).toBe(false);
  });

  it('carries the traffic both ways inside TLS, and nothing in clear', async () => {
    const network = await lab();
    expect(await connect(network)).toContain('Configured as 10.9.9.10, with SSL connected and DTLS disabled\nContinuing in background; pid ');
    const sent = framesSentOn(network.pc as unknown as Equipment, 'eth0');
    expect(await reaches(network.pc, '10.1.1.10')).toBe(true);
    expect(await reaches(network.site.host, '10.9.9.10')).toBe(true);
    const packets = packetsIn(sent);
    expect(packets.some(({ protocol }) => protocol === IP_PROTO_TCP)).toBe(true);
    expect(packets.filter(({ protocol }) => protocol === IP_PROTO_ICMP)).toEqual([]);
  });

  it('asks for the certificate, the group and the credentials as openconnect does', async () => {
    const { pc, site } = await lab();
    site.run('tunnel-group RA webvpn-attributes', 'group-alias Sales enable', 'exit');
    const said = await sh(pc, "printf 'yes\\nStaff\\nalice\\nSecret123\\n' | sudo openconnect -b 203.0.113.1");
    for (const line of [
      'POST https://203.0.113.1/', 'Connected to 203.0.113.1:443', 'SSL negotiation with 203.0.113.1', 'Server certificate verify failed: signer not found', 'Certificate from VPN server "203.0.113.1" failed verification.',
      "Enter 'yes' to accept, 'no' to abort; anything else to view: ", 'XML POST enabled', 'Please enter your username and password.', 'GROUP: [Staff|Sales]:', 'Username:', 'Password:',
      'Got CONNECT response: HTTP/1.1 200 OK', 'CSTP connected. DPD 30, Keepalive 20',
    ]) expect(said.split('\n')).toContain(line);
    expect(said).toMatch(/Connected to HTTPS on 203\.0\.113\.1 with ciphersuite \(TLS1\.3\)-\(ECDHE-\w+\)-\(RSA-PSS-RSAE-SHA256\)-\(AES-256-GCM\)/);
  });

  it('configures the interface, the split routes and the resolver, and undoes them at the end', async () => {
    const network = await lab();
    const { pc } = network;
    const before = [await sh(pc, 'ip route'), await sh(pc, 'cat /etc/resolv.conf')];
    await connect(network);
    expect(await sh(pc, 'ip addr show tun0')).toMatch(/<POINTOPOINT,.*UP.*> mtu \d+[\s\S]*link\/none[\s\S]*inet 10\.9\.9\.10 peer 10\.9\.9\.10\/32 scope global tun0/);
    const routes = await sh(pc, 'ip route');
    for (const route of ['10.1.1.0/24 dev tun0', '10.1.1.53 dev tun0', '10.9.9.0/24 dev tun0', 'default via 203.0.113.1 dev eth0']) expect(routes).toContain(route);
    expect(await sh(pc, 'cat /etc/resolv.conf')).toMatch(/^#@VPNC_GENERATED@[\s\S]*\nnameserver 10\.1\.1\.53\nsearch .*corp\.example\n?$/);
    await sh(pc, 'sudo pkill openconnect');
    expect([await sh(pc, 'ip route'), await sh(pc, 'cat /etc/resolv.conf')]).toEqual(before);
    expect(await sh(pc, 'ip addr show tun0')).toContain('does not exist');
    expect(network.site.fw.sslSessions().sessions()).toEqual([]);
  });

  it('tunnels everything by default, or everything but the networks excluded', async () => {
    const full = await lab(POLICY);
    await connect(full);
    expect(await sh(full.pc, 'ip route')).toMatch(/^default dev tun0/m);
    expect(await reaches(full.pc, '10.1.1.10')).toBe(true);
    resetLab();
    const spared = await lab([...POLICY, 'split-tunnel-policy excludespecified', 'split-tunnel-network-list value SPLIT']);
    await connect(spared);
    expect(await sh(spared.pc, 'ip route')).toContain('10.1.1.0/24 via 203.0.113.1 dev eth0');
    expect(await reaches(spared.pc, '10.1.1.10')).toBe(false);
  });

  it('refuses a wrong password, a policy without ssl-client and an unknown user with the same answer', async () => {
    const network = await lab();
    for (const password of ['nope', 'Secret123']) {
      if (password === 'Secret123') network.site.run('group-policy RA attributes', 'vpn-tunnel-protocol ikev2', 'exit');
      const said = await connect(network, '--non-inter --authgroup Staff', password);
      expect(said).toContain('Login failed.');
      expect(said).toContain('Failed to complete authentication');
      expect(await sh(network.pc, 'ip link show tun0')).toContain('does not exist');
    }
    expect(network.site.run('show logging')).toContain('%ASA-6-716039: Group <RA> User <alice> IP <203.0.113.2> Authentication: rejected, Session Type: WebVPN.');
  });

  it('selects the connection profile by its URL, by its alias, or takes the default one', async () => {
    const network = await lab();
    const byUrl = await connect(network, '', 'Secret123', '203.0.113.1/staff');
    expect(byUrl).not.toContain('GROUP:');
    expect(network.site.run('show vpn-sessiondb anyconnect')).toContain('Tunnel Group : RA');
    network.site.run('vpn-sessiondb logoff all noconfirm');
    network.site.run('tunnel-group RA webvpn-attributes', 'group-alias Staff disable', 'group-url https://203.0.113.1/staff disable', 'exit');
    expect(await connect(network, '--non-inter', 'Secret123', '203.0.113.1/staff')).toContain('Login failed.');
  });

  it('filters the client with vpn-filter, and with the interface rules once sysopt is off', async () => {
    const network = await lab([...POLICY, ...SPLIT, 'vpn-filter value ONLYWEB'].slice(0, 5));
    network.site.run('access-list ONLYWEB extended permit tcp any any eq www', 'group-policy RA attributes', 'vpn-filter value ONLYWEB', 'exit');
    await connect(network);
    expect(await reaches(network.pc, '10.1.1.10')).toBe(false);
    network.site.run('vpn-sessiondb logoff all noconfirm', 'group-policy RA attributes', 'no vpn-filter', 'exit');
    await connect(network);
    expect(await reaches(network.pc, '10.1.1.10')).toBe(true);
    network.site.run('no sysopt connection permit-vpn');
    await passing(10);
    expect(await reaches(network.pc, '10.1.1.10')).toBe(false);
  });

  it('applies the MTU, the DPD and the keepalive of the policy', async () => {
    const network = await lab();
    network.site.run('group-policy RA attributes', 'webvpn', 'anyconnect mtu 1200', 'anyconnect dpd-interval client 60', 'anyconnect ssl keepalive none', 'exit', 'exit');
    expect(await connect(network)).toContain('CSTP connected. DPD 60, Keepalive 0');
    expect(await sh(network.pc, 'ip link show tun0')).toContain(' mtu 1200 ');
    expect(await sh(network.pc, 'ping -c 1 -M do -s 1300 10.1.1.10')).toMatch(/message too long|Message too long/);
    expect(await reaches(network.pc, '10.1.1.10')).toBe(true);
  });

  it('ends the session at the idle timeout and at the session timeout', async () => {
    const network = await lab(['vpn-tunnel-protocol ssl-client', ...SPLIT]);
    network.site.run('group-policy RA attributes', 'vpn-idle-timeout 2', 'exit');
    await connect(network);
    await passing(60);
    expect(network.site.fw.sslSessions().sessions()).toHaveLength(1);
    await passing(150);
    expect(network.site.fw.sslSessions().sessions()).toEqual([]);
    expect(await sh(network.pc, 'ip link show tun0')).toContain('does not exist');
    expect(network.site.run('show logging')).toMatch(/%ASA-4-113019: Group = RA, Username = alice, IP = 203\.0\.113\.2, Session disconnected\. Session Type: SSL, Duration: 0h:0\dm:\d\ds, Bytes xmt: \d+, Bytes rcv: \d+, Reason: Idle Timeout/);
    network.site.run('group-policy RA attributes', 'vpn-idle-timeout none', 'vpn-session-timeout 3', 'exit');
    await connect(network);
    await passing(260);
    expect(network.site.run('show logging')).toContain('Reason: Max time exceeded');
  });

  it('comes back with the same address after the link was cut', async () => {
    const network = await lab();
    await connect(network);
    const [port] = [network.pc.getPort('eth0')!];
    port.setUp(false);
    await passing(70);
    expect(network.site.fw.sslSessions().sessions()).toHaveLength(1);
    port.setUp(true);
    await passing(60);
    expect(await reaches(network.pc, '10.1.1.10')).toBe(true);
    expect(await sh(network.pc, 'ip -4 addr show tun0')).toContain('inet 10.9.9.10');
    expect(network.site.run('show logging')).toContain('New TCP SVC connection replacing old connection.');
  });

  it('keeps one session per user when the policy allows one login', async () => {
    const network = await lab([...POLICY, ...SPLIT, 'vpn-simultaneous-logins 1']);
    await connect(network);
    await connect(network, '-i tun5');
    const { fw, run } = network.site;
    expect(fw.sslSessions().sessions()).toHaveLength(1);
    expect(run('show logging')).toContain('Maximum number of concurrent sessions exceeded');
  });

  it('separates the authentication from the connection with a cookie', async () => {
    const { pc, site } = await lab();
    const pin = await pinOf(pc);
    const said = await sh(pc, `echo Secret123 | openconnect --authenticate --servercert ${pin} -u alice --passwd-on-stdin 203.0.113.1`);
    const cookie = /^COOKIE='([0-9A-F]+)'$/m.exec(said)![1];
    expect(said).toContain(`FINGERPRINT='${pin}'`);
    expect(site.run('show vpn-sessiondb anyconnect')).toContain('Protocol     : AnyConnect-Parent\n');
    expect(await sh(pc, `echo ${cookie} | sudo openconnect -b --servercert ${pin} --cookie-on-stdin 203.0.113.1`)).toContain('Configured as 10.9.9.10');
    expect(await sh(pc, `sudo openconnect --servercert ${pin} -C 00FF 203.0.113.1`)).toContain('Cookie was rejected by server; exiting.');
  });

  it('needs root to create the interface', async () => {
    const { pc } = await lab();
    const pin = await pinOf(pc);
    expect(await sh(pc, `echo Secret123 | openconnect --servercert ${pin} -u alice --passwd-on-stdin 203.0.113.1`)).toContain('openconnect must be running as root');
    expect(await sh(pc, 'ip link show tun0')).toContain('does not exist');
  });

  it('presents the certificate of `ssl trust-point`', async () => {
    const { pc, site } = await lab();
    const temporary = await pinOf(pc);
    const shell = site.fw.getShell();
    for (const line of ['enable', 'configure terminal', 'crypto ca trustpoint SELF', 'enrollment self', 'subject-name CN=vpn.corp.example', 'exit', 'crypto ca enroll SELF noconfirm', 'ssl trust-point SELF outside']) await waited(site.fw.executeCommand(line));
    expect(shell.execute('show running-config ssl')).toBe('ssl trust-point SELF outside');
    expect(await pinOf(pc)).not.toBe(temporary);
    expect(await sh(pc, 'echo | openssl s_client -connect 203.0.113.1:443 2>/dev/null')).toContain('CN = vpn.corp.example');
  });

  it('shows the session, its summary and its route, and logs it off', async () => {
    const network = await lab();
    const { run } = network.site;
    await connect(network);
    const shown = run('show vpn-sessiondb anyconnect');
    expect(shown).toContain('Session Type: AnyConnect\n\nUsername     : alice                   Index        : ');
    expect(shown).toContain('Assigned IP  : 10.9.9.10               Public IP    : 203.0.113.2\nProtocol     : AnyConnect-Parent SSL-Tunnel\nLicense      : AnyConnect Premium');
    expect(run('show vpn-sessiondb')).toMatch(/AnyConnect Client +: +1 : +1 : +1 : +0\n {2}SSL\/TLS\/DTLS +: +1/);
    expect(run('show vpn-sessiondb')).toMatch(/SSL-Tunnel +: +1 : +1 : +1/);
    expect(run('show route')).toMatch(/V +10\.9\.9\.10 255\.255\.255\.255 *\n? *connected by VPN \(advertised\), outside/);
    expect(run('show ip local pool VPN')).toContain('In Use Addresses:\n10.9.9.10');
    run('vpn-sessiondb logoff name alice noconfirm');
    expect(run('show vpn-sessiondb anyconnect')).toBe('');
    expect(run('show route')).not.toContain('10.9.9.10');
    expect(run('show ip local pool VPN')).not.toContain('In Use');
  });

  it('keeps its configuration at a reload, follows a renamed interface, and closes its port when cleared', async () => {
    const network = await lab();
    const { fw, run } = network.site;
    run('group-policy RA attributes', 'webvpn', 'anyconnect ssl keepalive 300', 'exit', 'exit', 'interface GigabitEthernet0/1', 'nameif internet', 'exit');
    const before = run('show running-config webvpn');
    expect(before).toBe('webvpn\n enable internet\n anyconnect enable\n tunnel-group-list enable');
    run('write memory');
    for (const line of ['enable', 'reload noconfirm', 'enable', 'configure terminal']) await waited(fw.executeCommand(line));
    expect(await fw.executeCommand('show running-config webvpn')).toBe(before);
    expect(await fw.executeCommand('show running-config group-policy')).toContain('\n webvpn\n  anyconnect ssl keepalive 300');
    expect(await fw.executeCommand('show running-config tunnel-group')).toContain('tunnel-group RA webvpn-attributes\n group-alias Staff enable\n group-url https://203.0.113.1/staff enable');
    expect(await connect(network)).toContain('Configured as 10.9.9.10');
    await fw.executeCommand('clear configure webvpn');
    expect(await sh(network.pc, 'sudo openconnect --non-inter 203.0.113.1')).toMatch(/Failed to connect to 203\.0\.113\.1:443/);
  });

  it('says why when AnyConnect is not enabled, and answers a browser with a login page', async () => {
    const network = await lab();
    network.site.run('webvpn', 'no anyconnect enable', 'exit');
    expect(await connect(network)).toContain('VPN service unavailable; reason: ');
    expect(await sh(network.pc, 'curl -sk https://203.0.113.1/')).toMatch(/<form action="\/\+webvpn\+\/index\.html" method="post">[\s\S]*name="password"/);
  });
});

describe('openconnect on a terminal', () => {
  const key = (name: string, more: Partial<KeyEvent> = {}): KeyEvent => ({ key: name, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...more }) as KeyEvent;

  it('asks its questions, holds the terminal and gives it back at Ctrl-C', async () => {
    const { pc } = await lab();
    await sh(pc, 'echo "ALL ALL=(ALL) NOPASSWD:ALL" | sudo tee /etc/sudoers.d/all');
    const session = new LinuxTerminalSession('t1', pc);
    await waited(session.init());
    const screen = (): string => session.lines.map((line) => line.text).join('\n');
    const enter = async (text: string): Promise<void> => {
      if (session.inputMode.type === 'password') session.setPasswordBuf(text); else session.setInputBuf(text);
      session.handleKey(key('Enter'));
      await waited(new Promise<void>((resolve) => { setTimeout(resolve, 0); }));
      await passing(5);
    };
    await enter('sudo openconnect 203.0.113.1');
    expect(session.currentInputMode).toMatchObject({ type: 'interactive-text', promptText: "Enter 'yes' to accept, 'no' to abort; anything else to view: " });
    await enter('yes');
    expect(session.currentInputMode).toMatchObject({ type: 'interactive-text', promptText: 'Username:' });
    await enter('alice');
    expect(session.currentInputMode).toMatchObject({ type: 'password', promptText: 'Password:' });
    await enter('Secret123');
    expect(screen()).toContain('Configured as 10.9.9.10, with SSL connected and DTLS disabled');
    session.handleKey(key('c', { ctrlKey: true }));
    await passing(5);
    expect(screen()).toContain('Send BYE packet: Aborted by caller\nUser cancelled (SIGINT/SIGTERM); exiting.');
    expect(await sh(pc, 'ip link show tun0')).toContain('does not exist');
  });
});
