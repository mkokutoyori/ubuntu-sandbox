import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import type { IPv4Packet } from '@/network/core/types';

interface Cmd { executeCommand(cmd: string): Promise<string> }

export async function type(device: Cmd, commands: readonly string[]): Promise<void> {
  for (const command of commands) await device.executeCommand(command);
}

export const STRONGSWAN_DIALUP_CONN: readonly string[] = [
  'conn siege',
  '    keyexchange=ikev1',
  '    aggressive=yes',
  '    left=%defaultroute',
  '    leftsourceip=%config',
  '    leftauth=psk',
  '    leftauth2=xauth',
  '    xauth_identity=marie.durand',
  '    right=203.0.113.1',
  '    rightauth=psk',
  '    rightsubnet=192.168.10.0/24',
  '    ike=aes256-sha256-modp2048!',
  '    esp=aes256-sha256-modp2048!',
  '    auto=add',
];

export interface DialupLabOptions {
  readonly install?: boolean;
  readonly conn?: readonly string[];
  readonly gateway?: readonly string[];
}

export async function strongswanDialupLab(options: DialupLabOptions = {}) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT-01', 0, 0);
  const lan = new LinuxPC('linux-pc', 'PC-LAN', -200, 0);
  const laptop = new LinuxPC('linux-pc', 'PORTABLE', 200, 0);
  new Cable('lan').connect(lan.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('wan').connect(fgt.getPort('port1')!, laptop.getPort('eth0')!);
  await type(lan, ['sudo ip addr add 192.168.10.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.10.1']);
  await type(laptop, ['sudo ip addr add 203.0.113.50/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 203.0.113.1']);
  await type(fgt, [
    'config system interface', 'edit port1', 'set mode static', 'set ip 203.0.113.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config user local', 'edit "marie.durand"', 'set type password', 'set passwd "Direction2026!"', 'set status enable', 'next', 'end',
    'config user group', 'edit "GRP-T"', 'set member "marie.durand"', 'next', 'end',
    'config firewall address', 'edit "NET-LAN"', 'set subnet 192.168.10.0 255.255.255.0', 'next',
    'edit "NET-VPN"', 'set subnet 192.168.200.0 255.255.255.0', 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "VPN-T"', 'set type dynamic', 'set interface "port1"', 'set ike-version 1',
    'set mode aggressive', 'set peertype any', 'set net-device disable', 'set mode-cfg enable', 'set proposal aes256-sha256',
    'set dhgrp 14', 'set xauthtype auto', 'set authusrgrp "GRP-T"', 'set psksecret "CleTeletravail2026!"',
    'set ipv4-start-ip 192.168.200.10', 'set ipv4-end-ip 192.168.200.50', 'set ipv4-netmask 255.255.255.0',
    'set ipv4-split-include "NET-LAN"', 'set ipv4-dns-server1 192.168.10.1', ...(options.gateway ?? []), 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "VPN-T-P2"', 'set phase1name "VPN-T"', 'set proposal aes256-sha256',
    'set pfs enable', 'set dhgrp 14', 'next', 'end',
    'config firewall policy', 'edit 30', 'set name "T-vers-LAN"', 'set srcintf "VPN-T"', 'set dstintf "port2"',
    'set srcaddr "NET-VPN"', 'set dstaddr "NET-LAN"', 'set groups "GRP-T"', 'set action accept', 'set schedule "always"',
    'set service "ALL"', 'next', 'end',
  ]);
  if (options.install !== false) {
    const conn = (options.conn ?? STRONGSWAN_DIALUP_CONN).join('\n');
    await type(laptop, [
      'sudo apt install -y strongswan',
      `printf '${conn.replace(/%/g, '%%')}\\n' | sudo tee -a /etc/ipsec.conf`,
      `printf ': PSK "CleTeletravail2026!"\\nmarie.durand : XAUTH "Direction2026!"\\n' | sudo tee -a /etc/ipsec.secrets`,
      'sudo ipsec reload',
    ]);
  }
  return { fgt, laptop, lan };
}

export function wanPackets(fgt: FortiGate): IPv4Packet[] {
  return fgt.getPacketCapture()
    .select({ iface: 'port1', matches: () => true, limit: 0 })
    .map(entry => entry.frame.payload as IPv4Packet)
    .filter(packet => packet?.type === 'ipv4');
}
