/**
 * Une adresse ajoutee a une interface Linux suit le noyau : `secondary` seulement dans le sous-reseau d'une primaire, et une route
 * de prefixe dont la source est l'adresse elle-meme — aucune pour une /32.
 *
 * Mesure : dans le livre FortiGate (chapitre 16), l'IP virtuelle que strongSwan pose en /32 apparaissait comme
 * `inet 192.168.200.10/32 scope global secondary eth0` et `ip route` montrait `192.168.200.10/32 dev eth0 proto kernel scope link
 * src 203.0.113.10`. Toute adresse au-dela de la premiere etait marquee `secondary`, et chacune donnait une route connectee dont la
 * source etait l'adresse PRIMAIRE du port.
 *
 * Autorite : le noyau Linux. `inet_insert_ifa` (net/ipv4/devinet.c) ne pose IFA_F_SECONDARY que sur une adresse de meme masque et
 * de meme sous-reseau qu'une primaire existante ; `fib_add_ifaddr` (net/ipv4/fib_frontend.c) n'ajoute la route de prefixe qu'a une
 * adresse non secondaire dont le prefixe n'est pas une /32, avec cette adresse pour `prefsrc`.
 *
 * Discrimine par `git stash` : 3 des 4 cas tombent. Le TEMOIN — une seconde adresse du meme /24 reste `secondary` et n'ajoute pas
 * de route — passe des deux cotes.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { LinuxPC } from '@/network/devices/LinuxPC';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function host(): Promise<LinuxPC> {
  const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
  await pc.executeCommand('sudo ip addr add 203.0.113.10/30 dev eth0');
  await pc.executeCommand('sudo ip link set eth0 up');
  return pc;
}

describe('les adresses supplementaires suivent le noyau', () => {
  it('TEMOIN — une adresse du meme sous-reseau est secondary et n ajoute pas de route', async () => {
    const pc = await host();
    await pc.executeCommand('sudo ip addr add 203.0.113.9/30 dev eth0');
    expect(await pc.executeCommand('ip addr show eth0')).toContain('inet 203.0.113.9/30 brd 203.0.113.11 scope global secondary eth0');
    expect((await pc.executeCommand('ip route')).match(/203\.0\.113\.8\/30/g)).toHaveLength(1);
  });

  it('une /32 d un autre reseau n est pas secondary', async () => {
    const pc = await host();
    await pc.executeCommand('sudo ip addr add 192.168.200.10/32 dev eth0');
    expect(await pc.executeCommand('ip addr show eth0')).toContain('inet 192.168.200.10/32 scope global eth0');
  });

  it('une /32 ne met aucune route de prefixe dans la table principale', async () => {
    const pc = await host();
    await pc.executeCommand('sudo ip addr add 192.168.200.10/32 dev eth0');
    expect(await pc.executeCommand('ip route')).not.toContain('192.168.200.10');
  });

  it('la route d une adresse d un autre reseau a cette adresse pour source', async () => {
    const pc = await host();
    await pc.executeCommand('sudo ip addr add 10.20.30.1/24 dev eth0');
    expect(await pc.executeCommand('ip route')).toContain('10.20.30.0/24 dev eth0 proto kernel scope link src 10.20.30.1');
  });
});
