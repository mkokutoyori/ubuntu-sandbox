import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { identityPkcs12 } from '@/network/devices/router/pki/TrustpointPem';
import { bytesToBase64 } from '@/crypto/encoding';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { asaSite, LEFT, resetLab, type AsaSite } from './asaTunnelLab';
import { configuring, importBundle, OUTSIDE, PASSPHRASE, type } from './asaCertificateLab';

export const USER = 'marie.durand';
export const PASSWORD = 'Direction2026';
export const GROUP_KEY = 'CleNomade2026';
const RADIUS_KEY = 'Sel-Gris';

export const GATEWAY: readonly string[] = [
  'ip local pool NOMADES 192.168.200.10-192.168.200.50 mask 255.255.255.0', `username ${USER} password ${PASSWORD}`,
  'access-list SPLIT standard permit 10.1.1.0 255.255.255.0',
  'group-policy GP-NOMADES internal', 'group-policy GP-NOMADES attributes', 'dns-server value 10.1.1.53', 'split-tunnel-policy tunnelspecified',
  'split-tunnel-network-list value SPLIT', 'default-domain value siege.example', 'exit',
  'tunnel-group NOMADES type remote-access', 'tunnel-group NOMADES general-attributes', 'address-pool NOMADES', 'default-group-policy GP-NOMADES',
  'tunnel-group NOMADES ipsec-attributes', `ikev1 pre-shared-key ${GROUP_KEY}`, 'exit',
  'crypto ikev1 policy 10', 'authentication pre-share', 'encryption aes-256', 'hash sha', 'group 14', 'exit', 'crypto ikev1 enable outside',
  'crypto ikev2 policy 1', 'encryption aes', 'integrity sha256', 'group 14', 'prf sha256', 'exit', 'crypto ikev2 enable outside',
  'crypto ipsec ikev1 transform-set TS esp-aes-256 esp-sha-hmac', 'crypto ipsec ikev2 ipsec-proposal PROP', 'protocol esp encryption aes', 'protocol esp integrity sha-256', 'exit',
  'crypto dynamic-map DYN 10 set ikev1 transform-set TS', 'crypto dynamic-map DYN 10 set ikev2 ipsec-proposal PROP',
  'crypto map CMAP 65535 ipsec-isakmp dynamic DYN', 'crypto map CMAP interface outside',
];

export interface RemoteAccessLab {
  readonly asa: AsaSite;
  readonly radius: CiscoRouter;
  readonly ca: CertificateAuthority;
  readonly laptop: (address: string) => Promise<LinuxPC>;
  readonly outsidePort: () => ReturnType<GenericSwitch['getPorts']>[number];
}

export async function wiredLab(): Promise<RemoteAccessLab> {
  resetLab();
  const asa = await asaSite('ASA1', { ...LEFT, peer: '203.0.113.254' });
  await configuring(asa.fw);
  const ports = new GenericSwitch('switch-generic', 'SW', 8).getPorts();
  let used = 0;
  const outsidePort = () => ports[used++];
  new Cable('out').connect(asa.fw.getPort(OUTSIDE)!, outsidePort());
  const radius = new CiscoRouter('RADIUS');
  new Cable('dmz').connect(asa.fw.getPort('GigabitEthernet0/2')!, radius.getPort('GigabitEthernet0/0')!);
  await type(radius, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.9.9.2 255.255.255.0', 'no shutdown', 'end');
  const agent = radius.getRadiusServer();
  agent.start();
  agent.setSharedSecret(RADIUS_KEY);
  agent.authorizeClient('10.9.9.1');
  agent.addUser(USER, PASSWORD);
  const ca = CertificateAuthority.generate('CN=Siege Root CA', { now: Math.floor(asa.fw.getSystemClockMs()) - 86_400_000 });
  const { cert, privateKey } = ca.issueCertificate({ subject: 'CN=203.0.113.1', subjectAltNames: ['IP:203.0.113.1'], notBefore: ca.rootCertificate.notBefore, notAfter: ca.rootCertificate.notAfter });
  await importBundle(asa, 'SIEGE', bytesToBase64(identityPkcs12('x', cert, privateKey, ca.rootCertificate, PASSPHRASE)).match(/.{1,64}/g)!.join('\n'));
  asa.run('interface GigabitEthernet0/2', 'nameif dmz', 'security-level 50', 'ip address 10.9.9.1 255.255.255.0', 'no shutdown', 'exit',
    'aaa-server NPS protocol radius', 'aaa-server NPS (dmz) host 10.9.9.2', `key ${RADIUS_KEY}`, 'authentication-port 1812', 'exit');
  const laptop = async (address: string): Promise<LinuxPC> => {
    const pc = new LinuxPC('linux-pc', `PORTABLE${address.split('.')[3]}`, 0, 0);
    new Cable(address).connect(pc.getPort('eth0')!, outsidePort());
    await type(pc, `sudo ip addr add ${address}/24 dev eth0`, 'sudo ip link set eth0 up', 'sudo ip route add default via 203.0.113.1', 'sudo apt install -y strongswan');
    return pc;
  };
  return { asa, radius, ca, laptop, outsidePort };
}

export async function remoteAccessLab(...settings: string[]): Promise<RemoteAccessLab> {
  const lab = await wiredLab();
  lab.asa.run(...GATEWAY, ...settings);
  return lab;
}

export const XAUTH_CONN = (group = 'NOMADES', user = USER): readonly string[] => [
  'conn siege', '    keyexchange=ikev1', '    aggressive=yes', '    left=%defaultroute', `    leftid=${group}`, '    leftsourceip=%config', '    leftauth=psk', '    leftauth2=xauth',
  `    xauth_identity=${user}`, '    right=203.0.113.1', '    rightauth=psk', '    rightsubnet=10.1.1.0/24', '    ike=aes256-sha1-modp2048!', '    esp=aes256-sha1!', '    auto=add',
];

export const EAP_CONN: readonly string[] = [
  'conn siege', '    keyexchange=ikev2', '    left=%defaultroute', '    leftsourceip=%config', '    leftauth=eap-mschapv2', `    eap_identity=${USER}`,
  '    right=203.0.113.1', '    rightid="CN=203.0.113.1"', '    rightauth=pubkey', '    rightsubnet=10.1.1.0/24', '    ike=aes128-sha256-modp2048!', '    esp=aes128-sha256!', '    auto=add',
];

export async function dialling(pc: LinuxPC, conn: readonly string[], secrets: readonly string[]): Promise<string> {
  return type(pc, `printf '${conn.join('\n').replace(/%/g, '%%')}\\n' | sudo tee -a /etc/ipsec.conf`, ...secrets.map((secret) => `printf '${secret}\\n' | sudo tee -a /etc/ipsec.secrets`),
    'sudo ipsec rereadcacerts', 'sudo ipsec reload', 'sudo ipsec up siege');
}
