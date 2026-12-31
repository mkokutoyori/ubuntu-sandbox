/*
 * Remote access VPN on an ASA, with real clients: strongSwan 5.9.5 on Linux in IKEv1 (aggressive mode, XAUTH, mode config) and in IKEv2 (EAP relayed to
 * a RADIUS server), and the IKEv2 client of Windows. What is read: the address drawn from the pool, the settings pushed by the group policy, the traffic,
 * the attributes of the group policy and of the user, `show vpn-sessiondb ra-ikev1-ipsec|ra-ikev2-ipsec`, `show ip local pool`.
 * Authority: ASA command reference (ip local pool, tunnel-group, address-pool, authentication-server-group, ikev1 user-authentication, ikev2
 * remote-authentication, group-policy attributes, username attributes, vpn-simultaneous-logins, show vpn-sessiondb, show ip local pool); strongSwan 5.9.5 eap_authenticator.c for the lines of the refused EAP method.
 * On the previous sources 12 of the 13 cases fall; the witness (the laptop reaches the ASA in clear) passes either way.
 */
import { describe, expect, it } from 'vitest';
import { createIPv4Packet, IP_PROTO_ESP, IP_PROTO_ICMP, IPAddress, type ESPPacket } from '@/network/core/types';
import { sealAndSignEsp } from '@/network/ipsec/IPSecEngine';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { certToPem } from '@/network/pki/pem';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { reaches } from '../../../support/asaTunnelLab';
import { type } from '../../../support/asaCertificateLab';
import { dialling, EAP_CONN, GROUP_KEY, PASSWORD, remoteAccessLab, USER, wiredLab, XAUTH_CONN, type RemoteAccessLab } from '../../../support/asaRemoteAccessLab';

const REFUSED = /ERROR: %/;
const SECRETS = [`: PSK "${GROUP_KEY}"`, `${USER} : XAUTH "${PASSWORD}"`];
const EAP_GROUP = ['tunnel-group DefaultRAGroup general-attributes', 'address-pool NOMADES', 'default-group-policy GP-NOMADES', 'authentication-server-group NPS',
  'tunnel-group DefaultRAGroup ipsec-attributes', 'ikev2 local-authentication certificate SIEGE', 'ikev2 remote-authentication eap query-identity', 'exit'];

async function xauth(settings: readonly string[] = [], secrets: readonly string[] = SECRETS, conn = XAUTH_CONN()) {
  const lab = await remoteAccessLab(...settings);
  const pc = await lab.laptop('203.0.113.50');
  return { ...lab, pc, said: await dialling(pc, conn, secrets) };
}

const sessionsOf = ({ asa }: RemoteAccessLab): string[] => asa.fw.vpnSessions().all().map(({ client }) => `${client?.user}@${client?.address}`);

describe('IKEv1 with XAUTH and mode config', () => {
  it('witness: the laptop reaches the outside interface in clear', async () => {
    const lab = await wiredLab();
    expect(await reaches(await lab.laptop('203.0.113.50'), '203.0.113.1')).toBe(true);
  });

  it('gives an address of the pool and the settings of the group policy, and carries the traffic', async () => {
    const { asa, pc, said } = await xauth();
    expect(said).toContain("connection 'siege' established successfully");
    expect(said).toContain('installing new virtual IP 192.168.200.10');
    expect(await reaches(pc, '10.1.1.10')).toBe(true);
    expect(asa.run('show crypto ipsec sa')).toContain('remote ident (addr/mask/prot/port): (192.168.200.10/255.255.255.255/0/0)');
    expect(asa.run('show crypto ikev1 sa')).toMatch(/203\.0\.113\.50\s+user Resp No AM_Active/);
    expect(asa.run('show route')).toMatch(/^V\s+192\.168\.200\.10 255\.255\.255\.255/m);
    const shown = asa.run('show vpn-sessiondb ra-ikev1-ipsec');
    expect(shown).toContain('Username     : marie.durand            Index        : 1\nAssigned IP  : 192.168.200.10          Public IP    : 203.0.113.50\nProtocol     : IKEv1 IPsec\n');
    expect(shown).toContain('Group Policy : GP-NOMADES              Tunnel Group : NOMADES');
    expect(asa.run('show vpn-sessiondb detail ra-ikev1-ipsec')).toMatch(/IKE Neg Mode\s*: Aggressive\s+Auth Mode\s*: preSharedKeysXauth/);
    expect(asa.run('show vpn-sessiondb l2l')).toBe('');
    expect(asa.run('show ip local pool NOMADES')).toMatch(/^Begin {11}End {13}Mask {28}Free {6}Held {8}In use\n192\.168\.200\.10 {2}192\.168\.200\.50 {2}255\.255\.255\.0 +40 +0 +1\n\nAvailable Addresses:\n192\.168\.200\.11\n/);
    await type(pc, 'sudo ipsec down siege');
    expect([sessionsOf({ asa } as RemoteAccessLab), asa.run('show ip local pool NOMADES').split('\n')[1].endsWith(' 0')]).toEqual([[], true]);
  });

  it('refuses a wrong password, a wrong group key, a group without pool and a client that will not authenticate', async () => {
    const wrongPassword = await xauth([], [SECRETS[0], `${USER} : XAUTH "Faux"`]);
    const wrongKey = await xauth([], [': PSK "Faux"', SECRETS[1]]);
    const noPool = await xauth(['tunnel-group NOMADES general-attributes', 'no address-pool NOMADES', 'exit']);
    const silent = await xauth([], SECRETS, XAUTH_CONN().filter((line) => !/auth2|xauth_identity|sourceip/.test(line)));
    for (const lab of [wrongPassword, wrongKey, noPool, silent]) {
      expect(lab.said).not.toContain('established successfully');
      expect(sessionsOf(lab)).toEqual([]);
      expect(await reaches(lab.pc, '10.1.1.10', 1)).toBe(false);
    }
  });

  it('asks the RADIUS group, and LOCAL only when it is silent and named', async () => {
    const servers = (method: string): string[] => [`no username ${USER}`, 'tunnel-group NOMADES general-attributes', `authentication-server-group ${method}`, 'exit'];
    const relayed = await xauth(servers('NPS'));
    expect(relayed.said).toContain("connection 'siege' established successfully");
    expect(sessionsOf(relayed)).toEqual([`${USER}@192.168.200.10`]);
    expect(sessionsOf(await xauth(servers('LOCAL')))).toEqual([]);
  });

  it('does not ask for a user when told so', async () => {
    const lab = await xauth(['tunnel-group NOMADES ipsec-attributes', 'ikev1 user-authentication none', 'exit'], SECRETS, XAUTH_CONN().filter((line) => !/auth2|xauth_identity/.test(line)));
    expect(sessionsOf(lab)).toEqual(['NOMADES@192.168.200.10']);
  });
});

describe('IKEv2 with EAP', () => {
  async function eap(settings: readonly string[] = [], password = PASSWORD) {
    const lab = await remoteAccessLab(...EAP_GROUP, ...settings);
    const pc = await lab.laptop('203.0.113.50');
    await type(pc, `printf -- '${certToPem(lab.ca.rootCertificate).replace(/\n/g, '\\n')}' | sudo tee /etc/ipsec.d/cacerts/ca.pem`);
    return { ...lab, pc, said: await dialling(pc, EAP_CONN, [`${USER} : EAP "${password}"`]) };
  }

  it('relays the exchange to the RADIUS server and opens the tunnel of strongSwan', async () => {
    const { asa, pc, said } = await eap();
    expect(said).toContain('server requested EAP_MD5 authentication (id 0x02)\nrequesting EAP_MSCHAPV2 authentication, sending EAP_NAK\n');
    expect(said).toContain("connection 'siege' established successfully");
    expect(await reaches(pc, '10.1.1.10')).toBe(true);
    const shown = asa.run('show vpn-sessiondb detail ra-ikev2-ipsec');
    expect(shown).toContain('Username     : marie.durand            Index        : 1\nAssigned IP  : 192.168.200.10          Public IP    : 203.0.113.50\nProtocol     : IKEv2 IPsec\n');
    expect(shown).toMatch(/Rem Auth Mode: EAP\n\s+Loc Auth Mode: rsaCertificate/);
    expect(asa.run('show vpn-sessiondb')).toMatch(/Generic IKEv2 Remote Access *: +1 : +1 : +1\n/);
    expect(asa.run('show aaa-server NPS')).toMatch(/Number of accepts\s+1/);
  });

  it('refuses a wrong password and a group without EAP server', async () => {
    const wrong = await eap([], 'Faux');
    const local = await eap(['tunnel-group DefaultRAGroup general-attributes', 'authentication-server-group LOCAL', 'exit']);
    for (const lab of [wrong, local]) expect([lab.said.includes('established successfully'), sessionsOf(lab)]).toEqual([false, []]);
  });

  it('serves the client of Windows', async () => {
    const lab = await remoteAccessLab(...EAP_GROUP);
    const windows = new WindowsPC('windows-pc', 'POSTE-W', 0, 0);
    new Cable('win').connect(windows.getPort('eth0')!, lab.outsidePort());
    await windows.executeCommand('netsh interface ip set address "Ethernet0" static 203.0.113.60 255.255.255.0 203.0.113.1');
    windows.addTrustedCertificateAuthority(lab.ca.rootCertificate);
    const shell = PowerShellSubShell.create(windows).subShell;
    for (const line of ['Add-VpnConnection -Name "Siege" -ServerAddress "203.0.113.1" -TunnelType Ikev2 -AuthenticationMethod Eap -Force',
      'Set-VpnConnectionIPsecConfiguration -ConnectionName "Siege" -AuthenticationTransformConstants SHA256128 -CipherTransformConstants AES128 -DHGroup Group14 -EncryptionMethod AES128 -IntegrityCheckMethod SHA256 -PfsGroup None -Force']) await shell.processLine(line);
    expect(await windows.executeCommand(`rasdial Siege ${USER} ${PASSWORD}`)).toContain('Successfully connected to Siege.');
    expect(await windows.executeCommand('ping -n 1 10.1.1.10')).toContain('Reply from 10.1.1.10');
    expect(sessionsOf(lab)).toEqual([`${USER}@192.168.200.10`]);
  });

  it('asks for a certificate on the ASA before EAP', async () => {
    const { asa } = await remoteAccessLab();
    asa.run('tunnel-group DefaultRAGroup ipsec-attributes');
    const refusal = 'ERROR: The local-authentication method is required to be certificate based\nif remote-authentication allows EAP';
    expect(asa.run('ikev2 remote-authentication eap query-identity')).toBe(refusal);
    asa.run('ikev2 local-authentication certificate SIEGE', 'ikev2 remote-authentication eap query-identity');
    expect(asa.run('ikev2 local-authentication pre-shared-key 12345678')).toBe(refusal);
  });
});

describe('attributes of the group policy and of the user', () => {
  it('limits the simultaneous logins: the idlest session leaves, zero refuses', async () => {
    const lab = await xauth(['group-policy GP-NOMADES attributes', 'vpn-simultaneous-logins 1', 'exit']);
    expect(sessionsOf(lab)).toEqual([`${USER}@192.168.200.10`]);
    const second = await lab.laptop('203.0.113.51');
    await dialling(second, XAUTH_CONN(), SECRETS);
    expect(lab.asa.fw.vpnSessions().all().map(({ peer }) => peer)).toEqual(['203.0.113.51']);
    expect(sessionsOf(await xauth(['group-policy GP-NOMADES attributes', 'vpn-simultaneous-logins 0', 'exit']))).toEqual([]);
  });

  it('lets the user attributes prevail: fixed address, group policy, group lock, protocol', async () => {
    const own = (...lines: string[]): string[] => [`username ${USER} attributes`, ...lines, 'exit'];
    expect(sessionsOf(await xauth(own('vpn-framed-ip-address 192.168.77.7 255.255.255.0')))).toEqual([`${USER}@192.168.77.7`]);
    expect(sessionsOf(await xauth(own('group-lock value DefaultRAGroup')))).toEqual([]);
    expect(sessionsOf(await xauth(own('vpn-tunnel-protocol ikev2')))).toEqual([]);
    const policy = await xauth(['ip local pool DIRECTION 192.168.88.1-192.168.88.9', 'group-policy GP-DIRECTION internal', 'group-policy GP-DIRECTION attributes', 'address-pools value DIRECTION', 'exit', ...own('vpn-group-policy GP-DIRECTION')]);
    expect(sessionsOf(policy)).toEqual([`${USER}@192.168.88.1`]);
    expect(policy.asa.run('show vpn-sessiondb ra-ikev1-ipsec')).toContain('Group Policy : GP-DIRECTION');
  });

  it('filters what a user may reach, and refuses a source that was not assigned', async () => {
    const { asa, pc } = await xauth(['access-list ONLY53 extended permit udp any host 10.1.1.10 eq 53', `username ${USER} attributes`, 'vpn-filter value ONLY53', 'exit']);
    expect(await reaches(pc, '10.1.1.10', 1)).toBe(false);
    asa.run('access-list ONLY53 extended permit icmp any any');
    expect(await reaches(pc, '10.1.1.10')).toBe(true);
    const engine = asa.fw.getIpsecEngine();
    const [sa] = engine.getIPSecSAs('203.0.113.50');
    const from = (source: string): boolean => {
      const inner = createIPv4Packet(new IPAddress(source), new IPAddress('10.1.1.10'), IP_PROTO_ICMP, 64, { type: 'icmp' }, 8);
      const esp: ESPPacket = { type: 'esp', spi: sa.spiIn, sequenceNumber: sa.replayWindowLastSeq + 1, innerPacket: inner };
      sealAndSignEsp(sa.inboundKeys, esp);
      return engine.processInboundESP(createIPv4Packet(new IPAddress('203.0.113.50'), new IPAddress('203.0.113.1'), IP_PROTO_ESP, 64, esp, 200)) !== null;
    };
    expect([from('192.168.200.10'), from('192.168.200.99')]).toEqual([true, false]);
  });

  it('is written in the running configuration, survives a reload, and refuses what does not exist', async () => {
    const { asa } = await remoteAccessLab(...EAP_GROUP, `username ${USER} attributes`, 'vpn-group-policy GP-NOMADES', 'vpn-framed-ip-address 192.168.77.7 255.255.255.0', 'exit',
      'group-policy GP-NOMADES attributes', 'banner value Bonjour a tous', 'wins-server none', 'address-pools value NOMADES', 'vpn-simultaneous-logins 2', 'exit');
    const read = async (): Promise<string[]> => (await type(asa.fw, 'show running-config')).split('\n').filter((line) => /pool|dns-server|split|domain value|banner value|wins|simultaneous|vpn-group|framed|remote-auth|authentication-server/.test(line));
    const before = await read();
    expect(before).toEqual(expect.arrayContaining(['ip local pool NOMADES 192.168.200.10-192.168.200.50 mask 255.255.255.0', ' dns-server value 10.1.1.53', ' split-tunnel-policy tunnelspecified', ' split-tunnel-network-list value SPLIT',
      ' default-domain value siege.example', ' banner value Bonjour a tous', ' wins-server none', ' vpn-simultaneous-logins 2', ' vpn-group-policy GP-NOMADES', ' vpn-framed-ip-address 192.168.77.7 255.255.255.0',
      ' address-pool NOMADES', ' address-pools value NOMADES', ' authentication-server-group NPS', ' ikev2 remote-authentication eap query-identity']));
    await type(asa.fw, 'write memory', 'reload noconfirm', 'enable', 'configure terminal');
    expect(await read()).toEqual(before);
    for (const line of ['no ip local pool NOMADES', 'ip local pool X 10.0.0.9-10.0.0.1', 'ip local pool X 10.0.0.1-10.0.0.9 mask 255.255.255.255', 'no aaa-server NPS protocol radius']) expect(await type(asa.fw, line), line).toMatch(REFUSED);
    await type(asa.fw, 'group-policy GP-NOMADES attributes');
    for (const line of ['address-pools value NONE', 'split-tunnel-policy excludespecified', 'dns-server value 1.2.3', 'group-lock value NONE', 'default-domain value a_b']) expect(await type(asa.fw, line), line).toMatch(REFUSED);
  });
});
