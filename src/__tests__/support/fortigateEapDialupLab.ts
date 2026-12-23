import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { certToPem } from '@/network/pki/pem';
import { type } from '@/__tests__/support/strongswanDialupLab';
import { issue, flat, NOW } from '@/__tests__/unit/network-v2/firewall/_fortiCertificateLab';

export interface EapDialupGateway {
  readonly fgt: FortiGate;
  readonly lan: LinuxPC;
  readonly ca: CertificateAuthority;
}

export const EAP_USER = 'marie.durand';
export const EAP_PASSWORD = 'Direction2026!';

const PRECEDING_DIALUP: readonly string[] = [
  'config vpn ipsec phase1-interface', 'edit "VPN-V1"', 'set type dynamic', 'set interface "port1"', 'set ike-version 1',
  'set mode aggressive', 'set peertype any', 'set net-device disable', 'set mode-cfg enable', 'set proposal aes256-sha256',
  'set dhgrp 14', 'set xauthtype auto', 'set authusrgrp "GRP-W"', 'set psksecret "CleNomade2026!"',
  'set ipv4-start-ip 192.168.199.10', 'set ipv4-end-ip 192.168.199.50', 'set ipv4-netmask 255.255.255.0', 'next', 'end',
];

export async function fortigateEapDialupGateway(
  options: { eap?: readonly string[]; precedingDialup?: boolean } = {},
): Promise<EapDialupGateway> {
  const ca = CertificateAuthority.generate('CN = Siege Root CA', { now: NOW - 86_400_000 });
  const server = issue(ca, 'CN = 203.0.113.1');
  const fgt = new FortiGate('firewall-fortinet', 'FGT-01', 0, 0, { now: () => NOW });
  const lan = new LinuxPC('linux-pc', 'PC-LAN', -200, 0);
  new Cable('lan').connect(lan.getPort('eth0')!, fgt.getPort('port2')!);
  await type(lan, ['sudo ip addr add 192.168.10.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.10.1']);
  await type(fgt, [
    'config system interface', 'edit port1', 'set mode static', 'set ip 203.0.113.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config vpn certificate ca', 'edit "CA_Cert_1"', `set ca "${flat(certToPem(ca.rootCertificate))}"`, 'next', 'end',
    'config vpn certificate local', 'edit "FGT-VPN"', `set certificate "${server.certificate}"`,
    `set private-key "${server.privateKey}"`, 'next', 'end',
    'config user local', `edit "${EAP_USER}"`, 'set type password', `set passwd "${EAP_PASSWORD}"`, 'set status enable', 'next', 'end',
    'config user group', 'edit "GRP-W"', `set member "${EAP_USER}"`, 'next', 'end',
    ...(options.precedingDialup === true ? PRECEDING_DIALUP : []),
    'config firewall address', 'edit "NET-LAN"', 'set subnet 192.168.10.0 255.255.255.0', 'next',
    'edit "NET-VPN"', 'set subnet 192.168.200.0 255.255.255.0', 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "VPN-W"', 'set type dynamic', 'set interface "port1"', 'set ike-version 2',
    'set peertype any', 'set net-device disable', 'set mode-cfg enable', 'set authmethod signature', 'set certificate "FGT-VPN"',
    'set proposal aes128-sha256', 'set dhgrp 14', ...(options.eap ?? ['set eap enable', 'set eap-identity send-request']),
    'set authusrgrp "GRP-W"', 'set ipv4-start-ip 192.168.200.10', 'set ipv4-end-ip 192.168.200.50',
    'set ipv4-netmask 255.255.255.0', 'set ipv4-dns-server1 192.168.10.1', 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "VPN-W-P2"', 'set phase1name "VPN-W"', 'set proposal aes128-sha256',
    'set pfs enable', 'set dhgrp 14', 'next', 'end',
    'config firewall policy', 'edit 40', 'set name "W-vers-LAN"', 'set srcintf "VPN-W"', 'set dstintf "port2"',
    'set srcaddr "NET-VPN"', 'set dstaddr "NET-LAN"', 'set groups "GRP-W"', 'set action accept', 'set schedule "always"',
    'set service "ALL"', 'next', 'end',
  ]);
  return { fgt, lan, ca };
}
