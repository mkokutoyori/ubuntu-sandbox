/*
 * Une `phase1-interface` peut porter plusieurs `phase2-interface` (FortiOS CLI Reference, config vpn ipsec phase2-interface : `phase1name`) :
 * chacune a ses selecteurs, et chacune negocie sa propre SA de phase 2, comme deux lignes de crypto ACL chez Cisco. MESURE avant
 * correctif, face a un routeur Cisco dont l'ACL a deux lignes : seule la premiere phase 2 etait programmee, le second reseau partait
 * dans la SA du premier, et le Cisco, qui verifie les selecteurs a la reception, ne repondait jamais ; le tunnel s'annoncait pourtant 2/2.
 * Avant correctif (git stash), 2 cas tombent sur 4 ; passent dans les deux etats : le TEMOIN (le premier reseau) et le retrait de la
 * seconde phase 2, dont le reseau ne passe dans aucun des deux etats.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Cable } from '@/network/hardware/Cable';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import type { Equipment } from '@/network';

const type = async (device: Equipment, lines: readonly string[]): Promise<string> => {
  const said: string[] = [];
  for (const line of lines) said.push(await device.executeCommand(line));
  return said.join('\n');
};

const phase2 = (name: string, third: number): string[] => [
  'config vpn ipsec phase2-interface', `edit "${name}"`, 'set phase1name "T"', 'set proposal aes256-sha256', 'set pfs disable',
  'set src-subnet 10.1.0.0 255.255.255.0', `set dst-subnet 10.2.${third}.0 255.255.255.0`, 'next', 'end',
];

let desk: LinuxServer;
let fortigate: FortiGate;
let router: CiscoRouter;

beforeEach(async () => {
  desk = new LinuxServer('linux-server', 'POSTE');
  fortigate = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  router = new CiscoRouter('R1');
  for (const device of [desk, fortigate, router]) device.powerOn();
  new Cable('lan').connect(desk.getPort('eth0')!, fortigate.getPort('port1')!);
  new Cable('wan').connect(fortigate.getPort('wan1')!, router.getPort('GigabitEthernet0/0')!);
  await type(desk, ['ip addr add 10.1.0.50/24 dev eth0', 'ip link set eth0 up', 'ip route add default via 10.1.0.1']);
  await type(fortigate, [
    'config system interface', 'edit wan1', 'set mode static', 'set ip 192.0.2.1 255.255.255.0', 'next',
    'edit port1', 'set mode static', 'set ip 10.1.0.1 255.255.255.0', 'next', 'end',
    'config vpn ipsec phase1-interface', 'edit "T"', 'set interface "wan1"', 'set ike-version 2', 'set peertype any',
    'set proposal aes256-sha256', 'set dhgrp 14', 'set remote-gw 192.0.2.2', 'set psksecret Meule-1187', 'next', 'end',
    ...phase2('T-A', 0), ...phase2('T-B', 1),
    'config router static', 'edit 1', 'set dst 10.2.0.0 255.255.0.0', 'set device "T"', 'next', 'end',
    'config firewall policy', 'edit 1', 'set srcintf "port1"', 'set dstintf "T"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set service "ALL"', 'set action accept', 'set schedule "always"', 'next', 'end',
  ]);
  await type(router, [
    'enable', 'configure terminal',
    'crypto ikev2 proposal P', 'encryption aes-cbc-256', 'integrity sha256', 'group 14', 'exit', 'crypto ikev2 policy P', 'proposal P', 'exit',
    'crypto ikev2 keyring K', 'peer FGT', 'address 192.0.2.1', 'pre-shared-key Meule-1187', 'exit', 'exit',
    'crypto ikev2 profile F', 'match identity remote address 192.0.2.1 255.255.255.255', 'authentication remote pre-share',
    'authentication local pre-share', 'keyring local K', 'exit',
    'crypto ipsec transform-set TS esp-aes 256 esp-sha256-hmac', 'exit',
    'ip access-list extended VPN', 'permit ip 10.2.0.0 0.0.0.255 10.1.0.0 0.0.0.255', 'permit ip 10.2.1.0 0.0.0.255 10.1.0.0 0.0.0.255', 'exit',
    'crypto map CM 10 ipsec-isakmp', 'set peer 192.0.2.1', 'set transform-set TS', 'set ikev2-profile F', 'match address VPN', 'exit',
    'interface Loopback0', 'ip address 10.2.0.1 255.255.255.0', 'exit', 'interface Loopback1', 'ip address 10.2.1.1 255.255.255.0', 'exit',
    'interface GigabitEthernet0/0', 'ip address 192.0.2.2 255.255.255.0', 'no shutdown', 'crypto map CM', 'exit',
    'ip route 0.0.0.0 0.0.0.0 192.0.2.1', 'end',
  ]);
});

const reaches = async (address: string): Promise<boolean> =>
  (await desk.executeCommand(`ping -c 2 ${address}`)).includes(' 0% packet loss');

describe('two phase 2 under one phase 1', () => {
  it('witness: the network of the first one is reached', async () => {
    expect(await reaches('10.2.0.1')).toBe(true);
  });

  it('the network of the second one is reached as well', async () => {
    expect(await reaches('10.2.0.1')).toBe(true);
    expect(await reaches('10.2.1.1')).toBe(true);
  });

  it('each holds its own pair of associations at the other end', async () => {
    await reaches('10.2.0.1');
    await reaches('10.2.1.1');
    const seen = await router.executeCommand('show crypto session');
    expect(seen.match(/IPSEC FLOW/g)).toHaveLength(2);
    expect(seen).toContain('permit ip 10.2.1.0/255.255.255.0 10.1.0.0/255.255.255.0');
  });

  it('a removed phase 2 no longer admits its network', async () => {
    await type(fortigate, ['config vpn ipsec phase2-interface', 'delete "T-B"', 'end']);
    expect(await reaches('10.2.1.1')).toBe(false);
    expect(await reaches('10.2.0.1')).toBe(true);
  });
});
