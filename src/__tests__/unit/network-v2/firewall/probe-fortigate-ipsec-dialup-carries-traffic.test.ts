/**
 * An IPsec dial-up (type dynamic, mode-cfg, XAuth group) tunnel carries traffic both ways: the server decrypts what the client sends
 * (the tunnel was looked up by the peer address only, a dynamic one has none), routes the reply to the assigned address through the
 * tunnel, treats that address as the authenticated XAuth user (the policy names the group), and seals the reply for the peer that
 * holds the address.
 *
 * MESURÉ avant correctif (git stash de src/network) : 1 cas sur 2 tombe — le ping du client vers le LAN perdait 100 % des paquets
 * (tuto-fortigate-tp18 `etape 8` ne le voyait pas : /0% packet loss/ reconnaît aussi « 100% packet loss ») ; le témoin (le client reçoit
 * bien une adresse de la réserve) passe dans les deux états.
 *
 * Revu quand le schema FortiOS a suivi FortiOS 7.6.2 (mesure sur fg2) : `authusrgrp` sous `ike-version 2` sans `eap enable`, et
 * `xauthtype` en IKEv2, n'existent pas ; le laboratoire passe a IKEv1 agressif, `xauthtype auto` cote passerelle.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

interface Cmd { executeCommand(cmd: string): Promise<string> }

async function type(device: Cmd, commands: string[]): Promise<void> {
  for (const command of commands) await device.executeCommand(command);
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

const KEY = 'CleLabTeletravail2026!';

async function laboratory() {
  const fgt = new FortiGate('firewall-fortinet', 'FGT-01', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC-LAN', -200, 0);
  const portable = new FortiGate('firewall-fortinet', 'PORTABLE', 200, 0);
  new Cable('lan').connect(pc.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('wan').connect(fgt.getPort('port1')!, portable.getPort('port1')!);
  await type(pc, ['sudo ip addr add 192.168.10.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.10.1']);
  await type(portable, [
    'config system interface', 'edit port1', 'set mode static', 'set ip 203.0.113.50 255.255.255.0', 'set allowaccess ping', 'next', 'end',
  ]);
  await type(fgt, [
    'config system interface', 'edit port1', 'set mode static', 'set ip 203.0.113.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit port2', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config user local', 'edit "marie.durand"', 'set type password', 'set passwd "Direction2026!"', 'set status enable', 'next', 'end',
    'config user group', 'edit "GRP-T"', 'set member "marie.durand"', 'next', 'end',
    'config firewall address', 'edit "NET-LAN"', 'set subnet 192.168.10.0 255.255.255.0', 'next', 'edit "NET-VPN"', 'set subnet 192.168.200.0 255.255.255.0', 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "VPN-T"', 'set type dynamic', 'set interface "port1"', 'set ike-version 1', 'set mode aggressive', 'set peertype any', 'set net-device disable',
    'set mode-cfg enable', 'set proposal aes256-sha256', 'set dhgrp 14', 'set xauthtype auto', 'set authusrgrp "GRP-T"', `set psksecret "${KEY}"`,
    'set ipv4-start-ip 192.168.200.10', 'set ipv4-end-ip 192.168.200.50', 'set ipv4-netmask 255.255.255.0', 'set ipv4-split-include "NET-LAN"', 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "VPN-T-P2"', 'set phase1name "VPN-T"', 'set proposal aes256-sha256', 'set pfs enable', 'set dhgrp 14', 'next', 'end',
    'config firewall policy', 'edit 30', 'set name "T-vers-LAN"', 'set srcintf "VPN-T"', 'set dstintf "port2"', 'set srcaddr "NET-VPN"', 'set dstaddr "NET-LAN"',
    'set groups "GRP-T"', 'set action accept', 'set schedule "always"', 'set service "ALL"', 'next', 'end',
  ]);
  await type(portable, [
    'config vpn ipsec phase1-interface', 'edit "VERS"', 'set interface "port1"', 'set ike-version 1', 'set mode aggressive', 'set remote-gw 203.0.113.1', 'set proposal aes256-sha256', 'set dhgrp 14',
    'set mode-cfg enable', 'set xauthtype client', 'set authusr "marie.durand"', 'set authpasswd "Direction2026!"', `set psksecret "${KEY}"`, 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "VERS-P2"', 'set phase1name "VERS"', 'set proposal aes256-sha256', 'set pfs enable', 'set dhgrp 14', 'next', 'end',
    'diagnose vpn tunnel up VERS',
  ]);
  return { portable };
}

describe('an IPsec dial-up tunnel carries traffic', () => {
  it('witness: the client receives an address of the pool', async () => {
    const { portable } = await laboratory();
    expect(await portable.executeCommand('get system interface')).toMatch(/192\.168\.200\.\d+/);
  });

  it('the client reaches the LAN through the tunnel', async () => {
    const { portable } = await laboratory();
    expect(await portable.executeCommand('execute ping 192.168.10.10')).toMatch(/5 packets received, 0% packet loss/);
  });
});
