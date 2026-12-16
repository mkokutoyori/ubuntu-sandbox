/**
 * strongSwan sur un poste Linux joint un FortiGate en dial-up, et le trafic passe REELLEMENT dans le tunnel.
 *
 * Mesure de depart : `ipsec up` n'avait pas de demon derriere lui — il annoncait « initiating IKE_SA X[1] » puis « no IKE daemon
 * on a Linux host » ; strongSwan etait livre d'origine par l'image alors qu'Ubuntu 22.04 ne l'installe pas ; aucune trame IKE ni
 * ESP ne quittait le poste. Un client VPN Linux etait donc impossible dans un laboratoire.
 *
 * Ce qui est construit, porte depuis strongSwan 5.9.5 (la version qu'annonce `dpkg`, 5.9.5-2ubuntu2) et le paquet Ubuntu
 * 5.9.5-2ubuntu2.8 extrait pour lecture :
 * - le paquet : `/usr/sbin/ipsec` n'existe qu'apres `apt install strongswan`, qui pose les fichiers par defaut du `.deb`
 *   (`/etc/ipsec.conf`, `/etc/ipsec.secrets` en 0600, `/etc/strongswan.d/...`) et l'unite `strongswan-starter` du paquet ;
 * - le demon charon : il ecoute UDP 500 et 4500 (`ss -ulpn` nomme `charon`), pose la regle `220: from all lookup 220` a son
 *   demarrage (kernel-netlink) et negocie sur le fil par le moteur IKE partage avec les routeurs et le FortiGate ;
 * - `ipsec up` imprime les lignes que le bus relaie a stroke (`stroke_control.c`, niveau 1) : `aggressive_mode.c`
 *   (« initiating Aggressive Mode IKE_SA »), `proposal.c` (« selected proposal: »), `xauth.c` (« XAuth authentication of ...
 *   (myself) successful », « IKE_SA ... established between »), `ike_sa.c` (reauthentification, IP virtuelle), le plugin
 *   resolve (« installing DNS server ... to /etc/resolv.conf », `/sbin/resolvconf` etant absent), `quick_mode.c` (« CHILD_SA
 *   ... established with SPIs ») ;
 * - l'IP virtuelle recue en mode-config est posee en /32 sur l'interface de sortie, la route du selecteur distant va dans la
 *   table 220 avec `src` = l'IP virtuelle, et l'xfrm du noyau chiffre ce qui correspond a la politique et dechiffre l'ESP recu.
 *
 * - une connexion dont l'authentification locale n'est pas un PSK (`leftauth=pubkey`, le defaut d'`authby`) s'arrete sur
 *   `no private key found` (phase1.c) au lieu d'etre negociee en PSK : un critere que le moteur ne sait pas evaluer echoue ferme.
 *
 * Discrimine par `git stash` : 7 des 8 cas tombent. Le TEMOIN passe des deux cotes, et c'est son role : le laboratoire est sain
 * (le poste joint l'interface WAN du FortiGate en clair), donc l'echec des autres cas est celui du client, pas du cablage.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress, IP_PROTO_ESP, IP_PROTO_ICMP, type IPv4Packet } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { pingOnSimulatedClock } from '../../support/fastPing';

interface Cmd { executeCommand(cmd: string): Promise<string> }

async function type(device: Cmd, commands: string[]): Promise<void> {
  for (const command of commands) await device.executeCommand(command);
}

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

const CONN = [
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
].join('\n');

async function laboratory(options: { install?: boolean } = {}) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT-01', 0, 0);
  const lan = new LinuxPC('linux-pc', 'PC-LAN', -200, 0);
  const laptop = new LinuxPC('linux-pc', 'PORTABLE', 200, 0);
  new Cable('lan').connect(lan.getPort('eth0')!, fgt.getPort('port2')!);
  new Cable('wan').connect(fgt.getPort('port1')!, laptop.getPort('eth0')!);
  await type(lan, ['ip addr add 192.168.10.10/24 dev eth0', 'ip link set eth0 up', 'ip route add default via 192.168.10.1']);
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
    'set ipv4-split-include "NET-LAN"', 'set ipv4-dns-server1 192.168.10.1', 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "VPN-T-P2"', 'set phase1name "VPN-T"', 'set proposal aes256-sha256',
    'set pfs enable', 'set dhgrp 14', 'next', 'end',
    'config firewall policy', 'edit 30', 'set name "T-vers-LAN"', 'set srcintf "VPN-T"', 'set dstintf "port2"',
    'set srcaddr "NET-VPN"', 'set dstaddr "NET-LAN"', 'set groups "GRP-T"', 'set action accept', 'set schedule "always"',
    'set service "ALL"', 'next', 'end',
  ]);
  if (options.install !== false) {
    await type(laptop, [
      'sudo apt install -y strongswan',
      `printf '${CONN.replace(/%/g, '%%')}\\n' | sudo tee -a /etc/ipsec.conf`,
      `printf ': PSK "CleTeletravail2026!"\\nmarie.durand : XAUTH "Direction2026!"\\n' | sudo tee -a /etc/ipsec.secrets`,
    ]);
  }
  return { fgt, laptop };
}

function wanPackets(fgt: FortiGate): IPv4Packet[] {
  return fgt.getPacketCapture()
    .select({ iface: 'port1', matches: () => true, limit: 0 })
    .map(entry => entry.frame.payload as IPv4Packet)
    .filter(packet => packet?.type === 'ipv4');
}

describe('strongSwan joint un FortiGate dial-up (IKEv1 agressif, XAuth, mode-config)', () => {
  it('TEMOIN — le poste joint le FortiGate en clair', async () => {
    const { laptop } = await laboratory({ install: false });
    expect(await pingOnSimulatedClock(laptop, 'ping -c 1 203.0.113.1')).toMatch(/1 received/);
  });

  it('strongSwan n est pas livre d origine : `ipsec` n existe qu apres apt install', async () => {
    const { laptop } = await laboratory({ install: false });
    expect(await laptop.executeCommand('ipsec version')).toContain('command not found');
    await laptop.executeCommand('sudo apt install -y strongswan');
    expect(await laptop.executeCommand('ipsec version')).toBe([
      'Linux strongSwan U5.9.5/K5.15.0-130-generic',
      'University of Applied Sciences Rapperswil, Switzerland',
      "See 'ipsec --copyright' for copyright information.",
    ].join('\n'));
    expect(await laptop.executeCommand('sudo stat -c %a /etc/ipsec.secrets')).toBe('600');
  });

  it('`ipsec up` imprime les lignes de charon, dans l ordre du code', async () => {
    const { laptop } = await laboratory();
    const lines = (await laptop.executeCommand('sudo ipsec up siege')).split('\n');
    expect(lines[0]).toBe('initiating Aggressive Mode IKE_SA siege[1] to 203.0.113.1');
    expect(lines[1]).toBe('selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048');
    expect(lines[2]).toBe("XAuth authentication of 'marie.durand' (myself) successful");
    expect(lines[3]).toBe('IKE_SA siege[1] established between 203.0.113.50[203.0.113.50]...203.0.113.1[203.0.113.1]');
    expect(lines[4]).toMatch(/^scheduling reauthentication in \d+s$/);
    expect(lines[5]).toMatch(/^maximum IKE_SA lifetime \d+s$/);
    expect(lines[6]).toBe('installing DNS server 192.168.10.1 to /etc/resolv.conf');
    expect(lines[7]).toBe('installing new virtual IP 192.168.200.10');
    expect(lines[8]).toBe('selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/MODP_2048/NO_EXT_SEQ');
    expect(lines[9]).toMatch(/^CHILD_SA siege\{1\} established with SPIs [0-9a-f]{8}_i [0-9a-f]{8}_o and TS 192\.168\.200\.10\/32 === 192\.168\.10\.0\/24$/);
    expect(lines[10]).toBe("connection 'siege' established successfully");
  });

  it('l IP virtuelle, la regle 220 et sa route sont posees comme par kernel-netlink', async () => {
    const { laptop } = await laboratory();
    await laptop.executeCommand('sudo ipsec up siege');
    expect(await laptop.executeCommand('ip addr show eth0')).toContain('inet 192.168.200.10/32 scope global secondary eth0');
    expect(await laptop.executeCommand('ip rule')).toContain('220:\tfrom all lookup 220');
    expect(await laptop.executeCommand('ip route show table 220'))
      .toBe('192.168.10.0/24 via 203.0.113.1 dev eth0 proto static src 192.168.200.10');
    expect(await laptop.executeCommand('cat /etc/resolv.conf')).toContain('nameserver 192.168.10.1   # by strongSwan');
  });

  it('le ping vers le LAN traverse le WAN en ESP, jamais en clair', async () => {
    const { fgt, laptop } = await laboratory();
    await laptop.executeCommand('sudo ipsec up siege');
    const before = wanPackets(fgt).filter(packet => packet.protocol === IP_PROTO_ESP).length;
    expect(await pingOnSimulatedClock(laptop, 'ping -c 3 192.168.10.10')).toMatch(/3 received, 0% packet loss/);
    const packets = wanPackets(fgt);
    expect(packets.filter(packet => packet.protocol === IP_PROTO_ESP).length - before).toBe(6);
    expect(packets.some(packet => packet.protocol === IP_PROTO_ICMP && packet.destinationIP.toString() === '192.168.10.10'))
      .toBe(false);
  });

  it('`ipsec statusall` decrit la SA comme stroke_list.c', async () => {
    const { laptop } = await laboratory();
    await laptop.executeCommand('sudo ipsec up siege');
    const status = await laptop.executeCommand('sudo ipsec statusall');
    expect(status).toContain('       siege:  %any...203.0.113.1  IKEv1 Aggressive');
    expect(status).toContain("       siege:   local:  uses XAuth authentication: any with XAuth identity 'marie.durand'");
    expect(status).toContain('Security Associations (1 up, 0 connecting):');
    expect(status).toMatch(/siege\[1\]: IKEv1 SPIs: [0-9a-f]{16}_i\* [0-9a-f]{16}_r, pre-shared key\+XAuth reauthentication in \d+ hours?/);
    expect(status).toContain('    siege[1]: IKE proposal: AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048');
    expect(status).toContain('    siege{1}:   192.168.200.10/32 === 192.168.10.0/24');
    expect(await laptop.executeCommand('sudo ss -ulpn')).toMatch(/0\.0\.0\.0:500 .*"charon"/);
  });

  it('une authentification par cle publique sans cle privee ne negocie pas en PSK', async () => {
    const { fgt, laptop } = await laboratory();
    await laptop.executeCommand("sudo sed -i 's/leftauth=psk/leftauth=pubkey/' /etc/ipsec.conf");
    const before = wanPackets(fgt).length;
    expect(await laptop.executeCommand('sudo ipsec up siege')).toBe([
      'initiating Aggressive Mode IKE_SA siege[1] to 203.0.113.1',
      "no private key found for '%any'",
      'configuration uses unsupported authentication',
      "establishing connection 'siege' failed",
    ].join('\n'));
    expect(wanPackets(fgt).length).toBe(before);
  });

  it('`ipsec down` rend l adresse, la route et le DNS, et le LAN n est plus joignable', async () => {
    const { laptop } = await laboratory();
    await laptop.executeCommand('sudo ipsec up siege');
    const down = (await laptop.executeCommand('sudo ipsec down siege')).split('\n');
    expect(down[1]).toMatch(/^sending DELETE for ESP CHILD_SA with SPI [0-9a-f]{8}$/);
    expect(down[2]).toBe('deleting IKE_SA siege[1] between 203.0.113.50[203.0.113.50]...203.0.113.1[203.0.113.1]');
    expect(down[4]).toBe('IKE_SA [1] closed successfully');
    expect(await laptop.executeCommand('ip addr show eth0')).not.toContain('192.168.200.10');
    expect((await laptop.executeCommand('ip route show table 220')).trim()).toBe('');
    expect(await laptop.executeCommand('cat /etc/resolv.conf')).not.toContain('strongSwan');
    expect(await pingOnSimulatedClock(laptop, 'ping -c 1 192.168.10.10')).toMatch(/0 received/);
  });
});
