/**
 * Un tunnel IPsec qui annonce un chiffrement le PRATIQUE : chaque paquet ESP emis sur le lien porte un chiffre, jamais le paquet interieur.
 *
 * Mesure avant correction, en capturant les trames ESP emises sur l'interface WAN pendant un ping a travers le tunnel :
 * - strongSwan <-> FortiGate en `aes192` ou `aes256` : le tunnel monte, `ipsec statusall` et `diagnose vpn tunnel list` annoncent AES, et
 *   chaque paquet ESP transporte le paquet interieur EN CLAIR (192.168.200.10 -> 192.168.10.10 lisible sur le fil). Le FortiGate et charon
 *   nommaient la transformation `esp-256-aes` / `esp-192-aes`, nom d'affichage IOS que la table des transformations ne connait pas :
 *   l'algorithme negocie restait `null` ;
 * - `3des` (strongSwan, FortiGate, IOS `esp-3des`) et `des` (IOS `esp-des`) : en clair aussi, le moteur ne chiffrait qu'AES ; sa branche
 *   3DES etait morte et bourrait de zeros un texte que le decodeur ne relit pas ;
 * - IOS `esp-aes 256` face a un FortiGate `aes256-sha256` : `No matching transform`, les deux jeux etant compares comme des chaines ;
 * - une session BGP entre deux FortiGate dans un tunnel `aes128` (que le moteur chiffrait deja) : le codec du paquet interieur rendait
 *   la charge `Uint8Array` du segment TCP comme un objet ordinaire, le recepteur n'en lisait rien et la session ne montait pas. Les
 *   laboratoires en `aes256` ne le voyaient pas : ils passaient en clair ;
 * - un client TCP sur le poste strongSwan : la pile TCP prenait l'adresse du port de sortie et non la source preferee de la route de la
 *   table 220 (`src` = adresse virtuelle), si bien que le SYN partait de 203.0.113.50, hors du selecteur de trafic, en clair, et la
 *   politique implicite du FortiGate le rejetait. Le ping et UDP lisaient deja cette source ; TCP la perdait au passage du port etroit.
 *
 * Discrimine par `git stash` de src/network : 7 des 8 cas tombent. Le TEMOIN — un ping en `aes128`, que le moteur chiffrait deja — passe
 * des deux cotes : il prouve que le laboratoire et la capture voient bien un ESP chiffre quand il l'est.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { Cable } from '@/network/hardware/Cable';
import type { EthernetFrame, IPv4Packet, ESPPacket } from '@/network/core/types';
import type { Equipment } from '@/network/equipment/Equipment';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { framesSentOn } from '@/__tests__/support/wireWatch';
import { strongswanDialupLab, STRONGSWAN_DIALUP_CONN, type } from '@/__tests__/support/strongswanDialupLab';
import { fortigateBgpTunnelLab, BGP_ESTABLISHED_WITH_B } from '@/__tests__/support/fortigateBgpTunnelLab';

beforeEach(() => restoreProductionDefaults());

interface WireVerdict { readonly esp: number; readonly sealed: number; readonly received: boolean }

function espOf(frames: readonly EthernetFrame[]): ESPPacket[] {
  return frames
    .map(frame => frame.payload as IPv4Packet)
    .filter(packet => packet?.type === 'ipv4')
    .map(packet => packet.payload as unknown as ESPPacket)
    .filter(payload => payload?.type === 'esp');
}

function verdict(frames: readonly EthernetFrame[], pingOutput: string): WireVerdict {
  const esp = espOf(frames);
  const sealed = esp.filter(packet => packet.ciphertext !== undefined && packet.innerPacket.sourceIP.toString() === '0.0.0.0');
  return { esp: esp.length, sealed: sealed.length, received: /\b[1-9] received/.test(pingOutput) };
}

async function strongswanTunnel(cipher: string): Promise<WireVerdict> {
  const conn = STRONGSWAN_DIALUP_CONN.map(line => (line.startsWith('    esp=') ? `    esp=${cipher}-sha256-modp2048!` : line));
  const { fgt, laptop } = await strongswanDialupLab({ conn });
  await type(fgt, ['config vpn ipsec phase2-interface', 'edit "VPN-T-P2"', `set proposal ${cipher}-sha256`, 'next', 'end']);
  await laptop.executeCommand('sudo ipsec up siege');
  const frames = framesSentOn(laptop as unknown as Equipment, 'eth0');
  return verdict(frames, await laptop.executeCommand('ping -c 2 192.168.10.10'));
}

function ciscoSite(transformSet: string, wan: string, lan: string, peer: string, local: string, remote: string): string[] {
  return ['enable', 'configure terminal', 'interface GigabitEthernet0/1', `ip address ${wan} 255.255.255.252`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/0', `ip address ${lan} 255.255.255.0`, 'no shutdown', 'exit',
    'crypto isakmp policy 10', 'encryption aes 256', 'hash sha256', 'authentication pre-share', 'group 14', 'exit',
    `crypto isakmp key CleDuSiege2026! address ${peer}`,
    `crypto ipsec transform-set TSET ${transformSet}`, 'mode tunnel', 'exit',
    'ip access-list extended VPN_ACL', `permit ip ${local} 0.0.0.255 ${remote} 0.0.0.255`, 'exit',
    'crypto map CMAP 10 ipsec-isakmp', `set peer ${peer}`, 'set transform-set TSET', 'match address VPN_ACL', 'exit',
    'interface GigabitEthernet0/1', 'crypto map CMAP', 'exit', `ip route ${remote} 255.255.255.0 ${peer}`, 'end'];
}

async function hosts(): Promise<{ pc1: LinuxPC; pc2: LinuxPC }> {
  const pc1 = new LinuxPC('linux-pc', 'PC1');
  const pc2 = new LinuxPC('linux-pc', 'PC2');
  await type(pc1, ['sudo ip addr add 192.168.1.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.1.1']);
  await type(pc2, ['sudo ip addr add 192.168.2.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.2.1']);
  return { pc1, pc2 };
}

async function ciscoPair(transformSet: string): Promise<WireVerdict> {
  const r1 = new CiscoRouter('R1');
  const r2 = new CiscoRouter('R2');
  const { pc1, pc2 } = await hosts();
  new Cable('wan').connect(r1.getPort('GigabitEthernet0/1')!, r2.getPort('GigabitEthernet0/1')!);
  new Cable('l1').connect(pc1.getPort('eth0')!, r1.getPort('GigabitEthernet0/0')!);
  new Cable('l2').connect(pc2.getPort('eth0')!, r2.getPort('GigabitEthernet0/0')!);
  await type(r1, ciscoSite(transformSet, '10.0.12.1', '192.168.1.1', '10.0.12.2', '192.168.1.0', '192.168.2.0'));
  await type(r2, ciscoSite(transformSet, '10.0.12.2', '192.168.2.1', '10.0.12.1', '192.168.2.0', '192.168.1.0'));
  const frames = framesSentOn(r1 as unknown as Equipment, 'GigabitEthernet0/1');
  return verdict(frames, await pc1.executeCommand('ping -c 2 192.168.2.10'));
}

async function ciscoToFortiGate(): Promise<WireVerdict> {
  const r1 = new CiscoRouter('R1');
  const fgt = new FortiGate('firewall-fortinet', 'FGT-01', 0, 0);
  const { pc1, pc2 } = await hosts();
  new Cable('wan').connect(r1.getPort('GigabitEthernet0/1')!, fgt.getPort('port1')!);
  new Cable('l1').connect(pc1.getPort('eth0')!, r1.getPort('GigabitEthernet0/0')!);
  new Cable('l2').connect(pc2.getPort('eth0')!, fgt.getPort('port2')!);
  await type(r1, ciscoSite('esp-aes 256 esp-sha256-hmac', '10.0.12.1', '192.168.1.1', '10.0.12.2', '192.168.1.0', '192.168.2.0'));
  await type(fgt, ['config system interface', 'edit port1', 'set mode static', 'set ip 10.0.12.2 255.255.255.252', 'next',
    'edit port2', 'set mode static', 'set ip 192.168.2.1 255.255.255.0', 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "SIEGE"', 'set interface "port1"', 'set remote-gw 10.0.12.1',
    'set proposal aes256-sha256', 'set dhgrp 14', 'set psksecret "CleDuSiege2026!"', 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "SIEGE-P2"', 'set phase1name "SIEGE"', 'set proposal aes256-sha256', 'set pfs disable',
    'set src-subnet 192.168.2.0 255.255.255.0', 'set dst-subnet 192.168.1.0 255.255.255.0', 'next', 'end',
    'config router static', 'edit 1', 'set dst 192.168.1.0 255.255.255.0', 'set device "SIEGE"', 'next', 'end',
    'config firewall policy', 'edit 1', 'set srcintf "port2"', 'set dstintf "SIEGE"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'next',
    'edit 2', 'set srcintf "SIEGE"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'next', 'end']);
  const frames = framesSentOn(r1 as unknown as Equipment, 'GigabitEthernet0/1');
  return verdict(frames, await pc1.executeCommand('ping -c 2 192.168.2.10'));
}

async function bgpThroughAes128Tunnel(): Promise<{ wire: WireVerdict; summary: string }> {
  const { a, clock } = await fortigateBgpTunnelLab({ proposal: 'aes128-sha256' });
  const frames = framesSentOn(a as unknown as Equipment, 'wan1');
  await a.executeCommand('diagnose vpn tunnel up t');
  clock.advance(600_000);
  const summary = await a.executeCommand('get router info bgp summary');
  return { wire: verdict(frames, '1 received'), summary };
}

function expectSealed(wire: WireVerdict): void {
  expect(wire.received).toBe(true);
  expect(wire.esp).toBeGreaterThan(0);
  expect(wire.sealed).toBe(wire.esp);
}

async function tcpThroughTunnel(): Promise<{ wire: WireVerdict; delivered: string }> {
  const { laptop, lan } = await strongswanDialupLab();
  await type(laptop, ['sudo ipsec up siege']);
  await lan.executeCommand('nc -l -p 9300 > /tmp/recu.txt &');
  const frames = framesSentOn(laptop as unknown as Equipment, 'eth0');
  await laptop.executeCommand('echo bilan-confidentiel | nc -N 192.168.10.10 9300');
  const wire = verdict(frames, await laptop.executeCommand('ping -c 1 192.168.10.10'));
  return { wire, delivered: (await lan.executeCommand('cat /tmp/recu.txt')).split('\n')[0] };
}

describe('ESP chiffre ce que le tunnel annonce', () => {
  it('TEMOIN — strongSwan <-> FortiGate en aes128 : chaque paquet ESP est chiffre', async () => {
    expectSealed(await strongswanTunnel('aes128'));
  });

  it('strongSwan <-> FortiGate en aes192 : chaque paquet ESP est chiffre', async () => {
    expectSealed(await strongswanTunnel('aes192'));
  });

  it('strongSwan <-> FortiGate en aes256 : chaque paquet ESP est chiffre', async () => {
    expectSealed(await strongswanTunnel('aes256'));
  });

  it('strongSwan <-> FortiGate en 3des : chaque paquet ESP est chiffre', async () => {
    expectSealed(await strongswanTunnel('3des'));
  });

  it('IOS <-> IOS en esp-des : chaque paquet ESP est chiffre', async () => {
    expectSealed(await ciscoPair('esp-des esp-sha-hmac'));
  });

  it('IOS esp-aes 256 et FortiGate aes256-sha256 s accordent et chiffrent', async () => {
    expectSealed(await ciscoToFortiGate());
  });

  it('FortiGate <-> FortiGate en aes128 : une session BGP monte dans le tunnel chiffre', async () => {
    const { wire, summary } = await bgpThroughAes128Tunnel();
    expectSealed(wire);
    expect(summary).toMatch(BGP_ESTABLISHED_WITH_B);
  });

  it('un client TCP du poste strongSwan part de l adresse virtuelle, dans le tunnel', async () => {
    const { wire, delivered } = await tcpThroughTunnel();
    expectSealed(wire);
    expect(delivered).toBe('bilan-confidentiel');
  });
});
