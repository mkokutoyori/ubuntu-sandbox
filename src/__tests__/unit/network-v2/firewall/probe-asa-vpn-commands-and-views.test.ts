/*
 * Commands and views of the site-to-site VPN of an ASA: sub-modes, running
 * configuration line for line, keys hidden except in `more
 * system:running-config`, refusals, `clear configure`, the tunnel interface,
 * `show crypto ikev1|ikev2|ipsec sa` and `show vpn-sessiondb`.
 * Authority: ASA command reference and the captures of ntc-templates
 * (cisco_asa_show_crypto_ipsec_sa, cisco_asa_show_vpn-sessiondb*,
 * cisco_asa_show_interface_tun).
 *
 * Before the change every case falls: none of these commands existed.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { IKEV1, IKEV2, LEFT, reaches, resetLab, RIGHT, twoSites } from '../../../support/asaTunnelLab';

const INVALID = "ERROR: % Invalid input detected at '^' marker.";

function appliance() {
  const fw = new AsaFirewall('firewall-cisco', 'ASA1', 0, 0);
  const shell = new AsaShell(fw);
  const run = (...lines: string[]): string => lines.reduce((_, line) => shell.execute(line), '');
  run('enable', 'configure terminal', 'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit');
  return { fw, shell, run };
}

async function established(form: typeof IKEV1) {
  const lab = await twoSites();
  lab.left.run(...form(LEFT.peer));
  lab.right.run(...form(RIGHT.peer));
  await reaches(lab.left.host, '10.2.2.10');
  return lab;
}

beforeEach(() => resetLab());

describe('the commands', () => {
  it('every sub-mode has its prompt and renders what was typed', () => {
    const { shell, run } = appliance();
    const prompt = (line: string): string => { run(line); return shell.getPrompt(); };
    expect([
      prompt('crypto ikev1 policy 10'), prompt('crypto ikev2 policy 1'), prompt('crypto ipsec ikev2 ipsec-proposal P'),
      prompt('group-policy GP internal'), prompt('group-policy GP attributes'), prompt('tunnel-group 203.0.113.2 type ipsec-l2l'),
      prompt('tunnel-group 203.0.113.2 general-attributes'), prompt('tunnel-group 203.0.113.2 ipsec-attributes'),
    ]).toEqual([
      'ASA1(config-ikev1-policy)#', 'ASA1(config-ikev2-policy)#', 'ASA1(config-ipsec-proposal)#', 'ASA1(config)#', 'ASA1(config-group-policy)#', 'ASA1(config)#',
      'ASA1(config-tunnel-general)#', 'ASA1(config-tunnel-ipsec)#',
    ]);
  });

  it('the crypto section of the running configuration comes back line for line', () => {
    const { run } = appliance();
    const lines = [
      'crypto ipsec ikev1 transform-set TS esp-aes-192 esp-sha-hmac ', 'crypto ipsec ikev1 transform-set TS mode transport',
      'crypto ipsec ikev2 ipsec-proposal PROP', ' protocol esp encryption aes-256 aes', ' protocol esp integrity sha-256 sha-1',
      'crypto ipsec profile VTI', ' set ikev2 ipsec-proposal PROP', ' set pfs group19', ' set security-association lifetime seconds 3600', ' responder-only',
      'crypto ipsec security-association lifetime seconds 7200', 'crypto ipsec security-association lifetime kilobytes unlimited',
      'crypto map CMAP 10 match address VPN', 'crypto map CMAP 10 set pfs group14', 'crypto map CMAP 10 set connection-type originate-only', 'crypto map CMAP 10 set peer 203.0.113.2 203.0.113.3 ',
      'crypto map CMAP 10 set ikev1 phase1-mode aggressive group15', 'crypto map CMAP 10 set ikev1 transform-set TS', 'crypto map CMAP 10 set ikev2 ipsec-proposal PROP',
      'crypto map CMAP 10 set security-association lifetime seconds 1200', 'crypto map CMAP 10 set reverse-route', 'crypto map CMAP interface outside',
      'crypto isakmp identity key-id branch', 'crypto ikev2 policy 1', ' encryption aes-gcm-256', ' integrity null', ' group 20 19', ' prf sha384', ' lifetime seconds 43200',
      'crypto ikev2 enable outside', 'crypto ikev1 am-disable', 'crypto ikev1 enable outside',
      'crypto ikev1 policy 10', ' authentication pre-share', ' encryption aes-192', ' hash sha', ' group 16', ' lifetime 3600',
    ];
    for (const line of lines) expect([line, run(line)]).toEqual([line, '']);
    expect(run('show running-config crypto').split('\n')).toEqual(lines);
    expect(run('show running-config crypto map')).toBe(lines.filter((line) => line.startsWith('crypto map')).join('\n'));
  });

  it('tunnel groups and group policies come back, the keys hidden except in more system:running-config', () => {
    const { run } = appliance();
    run('access-list F extended permit ip any any', 'group-policy GP internal', 'group-policy GP attributes', 'vpn-filter value F', 'vpn-idle-timeout 15', 'vpn-session-timeout none', 'vpn-tunnel-protocol ikev2 ikev1',
      'tunnel-group 203.0.113.2 type ipsec-l2l', 'tunnel-group 203.0.113.2 general-attributes', 'default-group-policy GP',
      'tunnel-group 203.0.113.2 ipsec-attributes', 'ikev1 pre-shared-key K1', 'ikev2 local-authentication pre-shared-key K2', 'ikev2 remote-authentication pre-shared-key K3', 'isakmp keepalive threshold 30 retry 5');
    expect(run('show running-config group-policy').split('\n')).toEqual([
      'group-policy GP internal', 'group-policy GP attributes', ' vpn-idle-timeout 15', ' vpn-session-timeout none', ' vpn-filter value F', ' vpn-tunnel-protocol ikev1 ikev2 ']);
    expect(run('show running-config tunnel-group').split('\n')).toEqual([
      'tunnel-group 203.0.113.2 type ipsec-l2l', 'tunnel-group 203.0.113.2 general-attributes', ' default-group-policy GP', 'tunnel-group 203.0.113.2 ipsec-attributes',
      ' ikev1 pre-shared-key *****', ' isakmp keepalive threshold 30 retry 5', ' ikev2 remote-authentication pre-shared-key *****', ' ikev2 local-authentication pre-shared-key *****']);
    const clear = run('more system:running-config');
    for (const line of [' ikev1 pre-shared-key K1', ' ikev2 local-authentication pre-shared-key K2', ' ikev2 remote-authentication pre-shared-key K3']) expect(clear).toContain(line);
  });

  it('out of range values, unknown words and missing objects are refused', () => {
    const { run } = appliance();
    run('crypto ikev1 policy 10');
    const refused = ['crypto ikev1 policy 0', 'crypto ikev1 policy 65536', 'encryption rc4', 'group 2', 'lifetime 60', 'crypto ikev1 enable nowhere', 'crypto ipsec ikev1 transform-set TS esp-zorglub',
      'crypto ipsec security-association lifetime seconds 60', 'crypto map CMAP 10 set ikev1 transform-set MISSING', 'crypto map CMAP 10 set peer 999.1.1.1', 'crypto map CMAP 10 set pfs group3',
      'crypto map CMAP interface outside', 'tunnel-group 203.0.113.9 ipsec-attributes', 'tunnel-group X type zorglub', 'no tunnel-group DefaultL2LGroup', 'no group-policy DfltGrpPolicy',
      'group-policy MISSING attributes', 'show crypto ipsec sa zorglub', 'no crypto ikev2 policy 5'];
    for (const line of refused) expect([line, run(line)]).toEqual([line, INVALID]);
    for (const line of ['crypto ikev1 policy', 'crypto map', 'crypto ikev1 enable']) expect([line, run(line)]).toEqual([line, 'ERROR: % Incomplete command']);
  });

  it('a group policy a tunnel group uses, and a profile a tunnel uses, stay', () => {
    const { run } = appliance();
    run('group-policy GP internal', 'tunnel-group T type ipsec-l2l', 'tunnel-group T general-attributes', 'default-group-policy GP', 'exit',
      'crypto ipsec profile P', 'exit', 'interface Tunnel3', 'tunnel protection ipsec profile P', 'exit');
    expect([run('no group-policy GP'), run('no crypto ipsec profile P')]).toEqual([INVALID, INVALID]);
    run('tunnel-group T general-attributes', 'no default-group-policy', 'exit', 'no interface Tunnel3');
    expect([run('no group-policy GP'), run('no crypto ipsec profile P')]).toEqual(['', '']);
  });

  it('clear configure takes each section away', () => {
    const { run } = appliance();
    run('access-list VPN extended permit ip any any', ...IKEV1(LEFT.peer), 'group-policy GP internal', 'no sysopt connection permit-vpn');
    expect(run('show running-config sysopt')).toBe('no sysopt connection permit-vpn');
    run('clear configure crypto map');
    expect(run('show running-config crypto')).not.toContain('crypto map');
    expect(run('show running-config crypto')).toContain('crypto ikev1 policy 10');
    run('clear configure crypto', 'clear configure tunnel-group', 'clear configure group-policy', 'clear configure sysopt');
    expect(['crypto', 'tunnel-group', 'group-policy', 'sysopt'].map((section) => run(`show running-config ${section}`))).toEqual(['', '', '', '']);
  });

  it('a tunnel interface: number bound, physical settings refused, detailed view', () => {
    const { run } = appliance();
    expect(run('interface Tunnel1025')).toBe(INVALID);
    expect(run('interface tunnel 4')).toBe('');
    expect([run('speed 100'), run('duplex full'), run('management-only'), run('tunnel source interface nowhere')]).toEqual([INVALID, INVALID, INVALID, INVALID]);
    expect(run('show interface Tunnel4').split('\n')).toEqual([
      'Interface Tunnel4 "", is down, line protocol is down', '  Hardware is Virtual Tunnel\tAvailable but not configured via nameif', '\tMAC address N/A, MTU not set', '\tIP address unassigned',
      '  Tunnel Interface Information:', '\tSource interface: Not defined\tIP address: 0.0.0.0', '\tDestination IP address: 0.0.0.0', '\tMode: Not defined\tIPsec profile: Not defined']);
    run('interface Tunnel4', 'nameif vti', 'ip address 172.31.0.1 255.255.255.252', 'tunnel source interface outside', 'tunnel destination 203.0.113.2', 'tunnel mode ipsec ipv4', 'exit');
    expect(run('show running-config interface Tunnel4').split('\n')).toEqual([
      'interface Tunnel4', ' nameif vti', ' security-level 0', ' ip address 172.31.0.1 255.255.255.252', ' tunnel source interface outside', ' tunnel destination 203.0.113.2', ' tunnel mode ipsec ipv4']);
    expect(run('show interface ip brief')).toMatch(/^Tunnel4 +172\.31\.0\.1 +YES manual down +down/m);
  });

  it('the help offers the words of each place', () => {
    const { shell, run } = appliance();
    const words = (line: string): string[] => shell.help(line).map((row) => row.trim().split(/\s+/)[0]);
    expect(words('crypto ')).toEqual(expect.arrayContaining(['ikev1', 'ikev2', 'ipsec', 'isakmp', 'map']));
    expect(words('show crypto ')).toEqual(expect.arrayContaining(['ikev1', 'ikev2', 'ipsec', 'isakmp']));
    run('crypto ikev2 policy 1');
    expect(words('')).toEqual(expect.arrayContaining(['encryption', 'integrity', 'group', 'prf', 'lifetime', 'exit']));
  });
});

describe('the views', () => {
  it('nothing negotiated', () => {
    const { run } = appliance();
    expect(run('show crypto ipsec sa')).toBe('There are no ipsec sas');
  });

  it('an IKEv1 session, whichever command asks', async () => {
    const { left } = await established(IKEV1);
    expect(left.run('show crypto ikev1 sa detail').split('\n')).toEqual([
      'IKE Peer      Type  Dir   Rky  State      Encrypt Hash  Auth    Lifetime', '1 203.0.113.2 L2L   Init  No   MM_Active  aes-256 SHA   preshrd 86400']);
    expect(left.run('show crypto isakmp sa').split('\n')).toEqual(['IKE Peer            Type Dir Rky State', '203.0.113.2         L2L  Init No MM_Active']);
    const all = left.run('show crypto ipsec sa');
    expect(all).toMatch(/^interface: outside\n {4}Crypto map tag: CMAP, seq num: 10, local addr: 203\.0\.113\.1\n\n {6}access-list VPN extended permit ip 10\.1\.1\.0 255\.255\.255\.0 10\.2\.2\.0 255\.255\.255\.0/);
    expect(all).toContain('#pkts encaps: 2, #pkts encrypt: 2, #pkts digest: 2');
    expect(all).toContain('path mtu 1500, ipsec overhead 74(44), media mtu 1500');
    const from = (text: string): string => text.slice(text.indexOf('Crypto map tag'));
    expect(left.run(`show crypto ipsec sa peer ${LEFT.peer}`).split('\n')[0]).toBe('peer address: 203.0.113.2');
    expect(left.run('show crypto ipsec sa map CMAP').split('\n')[0]).toBe('cryptomap: CMAP');
    expect(from(left.run('show ipsec sa entry'))).toBe(from(all));
    expect([left.run('show crypto ipsec sa peer 192.0.2.1'), left.run('show crypto ipsec sa map OTHER')]).toEqual(Array(2).fill('There are no ipsec sas'));
    left.run('clear crypto ipsec sa counters');
    expect(left.run('show crypto ipsec sa')).toContain('#pkts encaps: 0, #pkts encrypt: 0, #pkts digest: 0');
  });

  it('an IKEv2 session and both ends of the same association', async () => {
    const { left, right } = await established(IKEV2);
    const mine = left.run('show crypto ikev2 sa detail');
    const theirs = right.run('show crypto ikev2 sa detail');
    expect(mine).toContain('Encr: AES-CBC, keysize: 256, Hash: SHA256, DH Grp:19, Auth sign: PSK, Auth verify: PSK');
    expect([/INITIATOR/.test(mine), /RESPONDER/.test(theirs)]).toEqual([true, true]);
    const [, input, output] = /ESP spi in\/out: (\S+)\/(\S+)/.exec(mine)!;
    expect(theirs).toContain(`ESP spi in/out: ${output}/${input}`);
    expect(left.run('show crypto ikev1 sa')).toBe('');
  });

  it('show vpn-sessiondb counts the sessions and remembers the closed ones', async () => {
    const { left } = await established(IKEV2);
    const detail = left.run('show vpn-sessiondb detail l2l');
    for (const line of ['Session Type: LAN-to-LAN Detailed', 'Connection   : 203.0.113.2', 'Protocol     : IKEv2 IPsec', 'IKEv2 Tunnels: 1', 'IPsec Tunnels: 1', '  Local Addr   : 10.1.1.0/255.255.255.0/0/0', '  Pkts Tx      : 2                       Pkts Rx      : 2']) {
      expect(detail.split('\n')).toContain(line);
    }
    expect(left.run('show vpn-sessiondb')).toMatch(/^Site-to-Site VPN +: +1 : +1 : +1$/m);
    left.run('vpn-sessiondb logoff all noconfirm');
    expect(left.run('show vpn-sessiondb')).toMatch(/^Site-to-Site VPN +: +0 : +1 : +1$/m);
    expect(left.run('show vpn-sessiondb l2l')).toBe('');
  });
});
