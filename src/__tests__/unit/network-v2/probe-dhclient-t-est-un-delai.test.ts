/**
 * `dhclient` sans serveur DHCP consomme le delai du `timeout` de dhclient.conf, 60 s a defaut (isc-dhcp 4.4.1, client/clparse.c : `timeout` du bloc de configuration).
 * ISC dhclient n'a AUCUNE option `-t` : client/dhclient.c 4.4.1, boucle d'arguments, tout `-x` inconnu est `usage("Unknown command: %s")`, soit la banniere
 * (4 lignes), `Unknown command: -t`, le bloc `Usage:` et l'avis de bogue de log_fatal. La commande acceptait `-t N` comme un delai : c'etait une option inventee, et
 * la sonde precedente l'epinglait. Elle epingle maintenant le delai lu dans le fichier (`-cf` ou /etc/dhcp/dhclient.conf) et le refus de `-t`.
 *
 * Discrimination (git stash sur src/network) : 6 des 7 cas tombent (delais de `-cf`, `-t` refuse, `--version`, `--help`, argument manquant et interface inconnue) ; le TEMOIN (delai par defaut) passe dans les deux etats.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => {
  resetCounters(); MACAddress.resetCounter(); resetDeviceCounters(); Logger.reset(); EquipmentRegistry.resetInstance();
});

async function secondsSpent(command: string): Promise<number> {
  const pc = new LinuxPC('linux-pc', 'pc', 0, 0);
  await pc.executeCommand('sudo ip link set eth0 up');
  const before = pc.getSystemClockMs();
  await pc.executeCommand(command);
  return Math.round((pc.getSystemClockMs() - before) / 1000);
}

async function secondsSpentWithTimeout(seconds: number): Promise<number> {
  const pc = new LinuxPC('linux-pc', 'pc', 0, 0);
  await pc.executeCommand('sudo ip link set eth0 up');
  await pc.executeCommand(`echo 'timeout ${seconds};' > /tmp/dhclient-timeout.conf`);
  const before = pc.getSystemClockMs();
  await pc.executeCommand('sudo dhclient -cf /tmp/dhclient-timeout.conf eth0');
  return Math.round((pc.getSystemClockMs() - before) / 1000);
}

describe('dhclient sans serveur consomme le delai du fichier de configuration', () => {
  it('TEMOIN — a defaut, soixante secondes', async () => {
    expect(await secondsSpent('sudo dhclient eth0')).toBe(60);
  });

  it('timeout 1; dans -cf consomme une seconde', async () => {
    expect(await secondsSpentWithTimeout(1)).toBe(1);
  });

  it('timeout 20; dans -cf consomme vingt secondes', async () => {
    expect(await secondsSpentWithTimeout(20)).toBe(20);
  });
});

describe('options de dhclient 4.4.1', () => {
  const run = async (command: string): Promise<string> => {
    const pc = new LinuxPC('linux-pc', 'pc', 0, 0);
    return pc.executeCommand(command);
  };

  it('-t n existe pas : banniere, Unknown command et Usage', async () => {
    const output = await run('sudo dhclient -t 1 eth0');
    expect(output).toContain('Internet Systems Consortium DHCP Client 4.4.1\nCopyright 2004-2018 Internet Systems Consortium.\nAll rights reserved.\nFor info, please visit https://www.isc.org/software/dhcp/\nUnknown command: -t\nUsage: dhclient [-4|-6] [-SNTPRI1dvrxi] [-nw] [-p <port>] [-D LL|LLT]\n');
    expect(output).toContain('       dhclient {--version|--help|-h}\n\nIf you think you have received this message due to a bug rather');
    expect(output.trimEnd().endsWith('exiting.')).toBe(true);
  });

  it('--version', async () => {
    expect((await run('dhclient --version')).trim()).toBe('isc-dhclient-4.4.1');
  });

  it('--help', async () => {
    expect(await run('dhclient --help')).toMatch(/^Usage: dhclient \[-4\|-6\] \[-SNTPRI1dvrxi\] \[-nw\] \[-p <port>\] \[-D LL\|LLT\]\n/);
  });

  it('un argument manquant et une interface inconnue', async () => {
    expect(await run('sudo dhclient -s')).toContain('No argument for command: -s\nUsage: dhclient');
    expect(await run('sudo dhclient eth9')).toMatch(/^eth9: not found\n\nIf you think/);
  });
});
