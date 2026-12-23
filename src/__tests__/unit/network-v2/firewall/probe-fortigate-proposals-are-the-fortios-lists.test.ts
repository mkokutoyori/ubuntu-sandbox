/**
 * `set proposal` n'accepte que les propositions de FortiOS, chaque phase la sienne, et chaque proposition acceptee est appliquee.
 *
 * Autorite : FortiOS 7.6.7 CLI Reference (official_docs/forti-cli-ref-767.txt), tables `proposal` de `vpn ipsec phase1-interface`
 * (57 valeurs : `<chiffre>-<hachage>`, `aes128gcm|aes256gcm|chacha20poly1305-prf<hachage>`) et de `phase2-interface` (62 valeurs :
 * `null-*`, `*-null`, `aes128gcm`, `aes256gcm`, `chacha20poly1305` seuls). Le boitier de reference (fg2, 7.6.2) refuse `set proposal
 * bogus` en `command parse error before 'bogus'`, code -61 (corpus « families », entree 20). Il refuse aussi `aes128-sha256` en phase 1
 * (entree 8) : sa licence d'evaluation n'offre que le chiffrement faible ; le simulateur modele un boitier licencie et ne le reproduit pas.
 *
 * Mesure avant correction : tout mot etait accepte dans les deux phases (`bogus`, `aes128gcm` en phase 1), puis ecarte en silence au
 * commit ; `aes256gcm` et `chacha20poly1305` en phase 2 ne montaient aucune SA tandis que `diagnose vpn tunnel list` affichait
 * `enc=aes256-sha256` ; ARIA et SEED etaient ecartes de meme ; `sha384`/`sha512` chiffraient sans aucun ICV ; et deux propositions
 * (`aes128-sha256 aes256-sha256`, la forme du defaut) formaient UN jeu de transformations a deux chiffrements, si bien qu'un client
 * strongSwan n'offrant que `aes256-sha256` echouait. Une phase 1 `aes256-sha1` face a IOS `hash sha` restait en `MM_NO_STATE` : la politique
 * ISAKMP comparait `sha1` et `sha` comme des chaines (et de meme `aes` et `aes 128`).
 *
 * Discrimine par `git stash` de src/network : 9 des 11 cas tombent. Passent des deux cotes : le TEMOIN (`aes256-sha256` en phase 2
 * monte et chiffre, prouvant le laboratoire) et le refus par IOS d'un mot que seul le moteur connait (`esp-aria-128`), garde de
 * non-regression : les chiffrements ajoutes au moteur ne doivent pas elargir la grammaire IOS.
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
import { strongswanDialupLab, type } from '@/__tests__/support/strongswanDialupLab';
import { fortigateBgpTunnelLab } from '@/__tests__/support/fortigateBgpTunnelLab';

beforeEach(() => restoreProductionDefaults());

const PARSE_ERROR = (word: string) => `command parse error before '${word}'\nCommand fail. Return code -61`;

function espOf(frames: readonly EthernetFrame[]): ESPPacket[] {
  return frames
    .map(frame => frame.payload as IPv4Packet)
    .filter(packet => packet?.type === 'ipv4')
    .map(packet => packet.payload as unknown as ESPPacket)
    .filter(payload => payload?.type === 'esp');
}

interface TunnelReading { readonly esp: ESPPacket[]; readonly list: string }

async function phase2Tunnel(proposal: string): Promise<TunnelReading> {
  const { a, clock } = await fortigateBgpTunnelLab({ phase2Proposal: proposal });
  const frames = framesSentOn(a as unknown as Equipment, 'wan1');
  await a.executeCommand('diagnose vpn tunnel up t');
  clock.advance(60_000);
  return { esp: espOf(frames), list: await a.executeCommand('diagnose vpn tunnel list') };
}

function expectSealed(reading: TunnelReading, proposal: string): void {
  expect(reading.list).toContain(`enc=${proposal}`);
  expect(reading.esp.length).toBeGreaterThan(0);
  expect(reading.esp.every(packet => packet.ciphertext !== undefined)).toBe(true);
}

async function phase2Answer(word: string): Promise<string> {
  const { fgt } = await strongswanDialupLab({ install: false });
  await type(fgt, ['config vpn ipsec phase2-interface', 'edit "VPN-T-P2"']);
  return fgt.executeCommand(`set proposal ${word}`);
}

async function phase1Answer(word: string): Promise<string> {
  const { fgt } = await strongswanDialupLab({ install: false });
  await type(fgt, ['config vpn ipsec phase1-interface', 'edit "VPN-T"']);
  return fgt.executeCommand(`set proposal ${word}`);
}

describe('set proposal suit les listes de FortiOS et chaque proposition est appliquee', () => {
  it('TEMOIN — aes256-sha256 en phase 2 monte et chiffre', async () => {
    expectSealed(await phase2Tunnel('aes256-sha256'), 'aes256-sha256');
  });

  it('phase 2 : un mot hors liste est refuse comme sur le boitier', async () => {
    expect(await phase2Answer('bogus')).toMatch(new RegExp(`^${PARSE_ERROR('bogus')}`));
  });

  it('phase 1 : un mot de phase 2 (aes128gcm) est refuse', async () => {
    expect(await phase1Answer('aes128gcm')).toMatch(new RegExp(`^${PARSE_ERROR('aes128gcm')}`));
  });

  it('`set proposal ?` liste les propositions de la phase', async () => {
    const { fgt } = await strongswanDialupLab({ install: false });
    await type(fgt, ['config vpn ipsec phase2-interface', 'edit "VPN-T-P2"']);
    const help = await fgt.executeCommand('set proposal ?');
    expect(help).toMatch(/^aes128gcm\s+aes128gcm$/m);
    expect(help).toMatch(/^chacha20poly1305\s+chacha20poly1305$/m);
    expect(help).not.toMatch(/prfsha256/);
  });

  it('deux propositions s accordent avec un client qui n en offre qu une', async () => {
    const { fgt, laptop } = await strongswanDialupLab();
    await type(fgt, ['config vpn ipsec phase2-interface', 'edit "VPN-T-P2"', 'set proposal aes128-sha256 aes256-sha256', 'next', 'end']);
    expect(await laptop.executeCommand('sudo ipsec up siege')).toContain("connection 'siege' established successfully");
  });

  it('aes256gcm monte une SA dont chaque paquet porte une etiquette GCM de 16 octets', async () => {
    const reading = await phase2Tunnel('aes256gcm');
    expectSealed(reading, 'aes256gcm');
    expect(reading.esp.every(packet => packet.icv?.length === 32)).toBe(true);
  });

  it('chacha20poly1305 monte une SA dont chaque paquet porte une etiquette Poly1305 de 16 octets', async () => {
    const reading = await phase2Tunnel('chacha20poly1305');
    expectSealed(reading, 'chacha20poly1305');
    expect(reading.esp.every(packet => packet.icv?.length === 32)).toBe(true);
  });

  it('aria256-sha256 est negociee telle qu ecrite et chiffre', async () => {
    expectSealed(await phase2Tunnel('aria256-sha256'), 'aria256-sha256');
  });

  it('aes128-sha512 signe chaque paquet d un ICV HMAC-SHA-512', async () => {
    const reading = await phase2Tunnel('aes128-sha512');
    expectSealed(reading, 'aes128-sha512');
    expect(reading.esp.every(packet => packet.icv?.length === 128)).toBe(true);
  });

  it('une phase 1 aes256-sha1 s accorde avec IOS `hash sha`', async () => {
    const router = new CiscoRouter('R1');
    const fgt = new FortiGate('firewall-fortinet', 'FGT-01', 0, 0);
    const pc1 = new LinuxPC('linux-pc', 'PC1');
    const pc2 = new LinuxPC('linux-pc', 'PC2');
    new Cable('wan').connect(router.getPort('GigabitEthernet0/1')!, fgt.getPort('port1')!);
    new Cable('l1').connect(pc1.getPort('eth0')!, router.getPort('GigabitEthernet0/0')!);
    new Cable('l2').connect(pc2.getPort('eth0')!, fgt.getPort('port2')!);
    await type(pc1, ['sudo ip addr add 192.168.1.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.1.1']);
    await type(pc2, ['sudo ip addr add 192.168.2.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.2.1']);
    await type(router, ['enable', 'configure terminal', 'interface GigabitEthernet0/1', 'ip address 10.0.12.1 255.255.255.252',
      'no shutdown', 'exit', 'interface GigabitEthernet0/0', 'ip address 192.168.1.1 255.255.255.0', 'no shutdown', 'exit',
      'crypto isakmp policy 10', 'encryption aes 256', 'hash sha', 'authentication pre-share', 'group 14', 'exit',
      'crypto isakmp key CleDuSiege2026! address 10.0.12.2', 'crypto ipsec transform-set TSET esp-aes 256 esp-sha256-hmac', 'mode tunnel', 'exit',
      'ip access-list extended VPN_ACL', 'permit ip 192.168.1.0 0.0.0.255 192.168.2.0 0.0.0.255', 'exit',
      'crypto map CMAP 10 ipsec-isakmp', 'set peer 10.0.12.2', 'set transform-set TSET', 'match address VPN_ACL', 'exit',
      'interface GigabitEthernet0/1', 'crypto map CMAP', 'exit', 'ip route 192.168.2.0 255.255.255.0 10.0.12.2', 'end']);
    await type(fgt, ['config system interface', 'edit port1', 'set mode static', 'set ip 10.0.12.2 255.255.255.252', 'next',
      'edit port2', 'set mode static', 'set ip 192.168.2.1 255.255.255.0', 'next', 'end',
      'config vpn ipsec phase1-interface', 'edit "S"', 'set interface "port1"', 'set remote-gw 10.0.12.1', 'set proposal aes256-sha1',
      'set dhgrp 14', 'set psksecret "CleDuSiege2026!"', 'next', 'end',
      'config vpn ipsec phase2-interface', 'edit "S2"', 'set phase1name "S"', 'set proposal aes256-sha256', 'set pfs disable',
      'set src-subnet 192.168.2.0 255.255.255.0', 'set dst-subnet 192.168.1.0 255.255.255.0', 'next', 'end',
      'config router static', 'edit 1', 'set dst 192.168.1.0 255.255.255.0', 'set device "S"', 'next', 'end',
      'config firewall policy', 'edit 1', 'set srcintf "port2"', 'set dstintf "S"', 'set srcaddr "all"', 'set dstaddr "all"',
      'set action accept', 'set schedule "always"', 'set service "ALL"', 'next',
      'edit 2', 'set srcintf "S"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "all"',
      'set action accept', 'set schedule "always"', 'set service "ALL"', 'next', 'end']);
    expect(await pc1.executeCommand('ping -c 2 192.168.2.10')).toContain('2 received');
  });

  it('IOS refuse esp-aria-128, que seul le moteur connait', async () => {
    const router = new CiscoRouter('R1');
    await type(router, ['enable', 'configure terminal']);
    expect(await router.executeCommand('crypto ipsec transform-set T esp-aria-128 esp-sha-hmac')).toContain("% Invalid input detected at '^' marker.");
  });
});
