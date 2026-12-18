/**
 * Une adresse posee sur `lo` ne met aucune route dans la table principale.
 *
 * Mesure : dans le livre FortiGate (chapitres 11 et 16), `ip route` sur un PC configure par netplan affichait
 * `127.0.0.0/8 dev lo proto kernel scope link src 127.0.0.1`, ce qu'aucun Ubuntu n'imprime. `configureInterface` ajoutait la route
 * connectee de toute interface, bouclage compris, alors que `buildFullRoutingTable` sautait deja le bouclage pour les routes qu'il
 * deduit lui-meme : deux ecritures d'une meme regle, dont une seule la respectait.
 *
 * Autorite : le noyau Linux, `fib_add_ifaddr` (net/ipv4/fib_frontend.c) — la route de prefixe d'une interface IFF_LOOPBACK est de
 * type RTN_LOCAL, et `fib_magic` range un RTN_LOCAL dans la table `local`, jamais dans `main`.
 *
 * Discrimine par `git stash` : 1 des 3 cas tombe, celui de netplan qui reapplique `lo` par `configureInterface`. Passent des deux
 * cotes : le TEMOIN (une adresse sur `eth0` met bien sa route connectee dans `main`) et « une adresse ajoutee sur lo », garde en
 * non-regression : `ip addr add` sur une interface qui porte deja une adresse passe par le chemin des adresses secondaires, qui
 * n'ajoutait deja aucune route.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { LinuxPC } from '@/network/devices/LinuxPC';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

describe('une adresse de bouclage reste hors de la table principale', () => {
  it('TEMOIN — une adresse sur eth0 met sa route connectee dans main', async () => {
    const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
    await pc.executeCommand('sudo ip addr add 10.1.1.10/24 dev eth0');
    await pc.executeCommand('sudo ip link set eth0 up');
    expect(await pc.executeCommand('ip route')).toContain('10.1.1.0/24 dev eth0 proto kernel scope link src 10.1.1.10');
  });

  it('netplan qui reapplique lo ne fait pas apparaitre 127.0.0.0/8 dans ip route', async () => {
    const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
    pc.configureInterface('lo', new IPAddress('127.0.0.1'), SubnetMask.fromCIDR(8));
    expect(await pc.executeCommand('ip route')).not.toContain('dev lo');
  });

  it('une adresse ajoutee sur lo ne donne pas de route dans main', async () => {
    const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
    await pc.executeCommand('sudo ip addr add 10.9.9.9/24 dev lo');
    expect(await pc.executeCommand('ip route')).not.toContain('dev lo');
  });
});
