/**
 * Sonde : `dd` sans `if=` lit l'entree standard, et `conv=notrunc`
 * ecrase les octets vises sans toucher a la suite du fichier, que la
 * source soit un tube ou `/dev/zero`.
 *
 * Mesure avant le correctif, en preparant le chapitre 13 du livre RMAN
 * (abimer une piece de sauvegarde pour voir VALIDATE la refuser) :
 * `printf 'ABIME' | dd of=piece bs=1 seek=300 conv=notrunc` repondait
 * « 0+0 records in » et laissait le fichier intact, le tube etait jete ;
 * `dd if=/dev/zero ... seek=N conv=notrunc` gardait la taille annoncee
 * mais perdait tout le contenu apres l'octet N.
 *
 * Autorite : coreutils `dd` (« if=FILE read from FILE instead of stdin »,
 * « notrunc do not truncate the output file »), texte deja porte par
 * l'aide de la commande dans le simulateur.
 *
 * Discrimination (`git stash`) : 3 des 4 cas tombent avant le correctif.
 * Passe des deux cotes : le TEMOIN, une copie `if=... of=...` d'un vrai
 * fichier, qui prouve que la sonde lit le vrai `dd`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createDevice, resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetCounters, MACAddress } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

interface Host { executeCommand(cmd: string): Promise<string> }

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  EquipmentRegistry.resetInstance();
});

async function hostWithFile(): Promise<Host> {
  const host = createDevice('linux-pc', 0, 0) as unknown as Host;
  await host.executeCommand("printf 'abcdefghij' > /tmp/f");
  return host;
}

describe('dd reads its standard input and overwrites in place', () => {
  it('witness: if= copies a real file', async () => {
    const host = await hostWithFile();
    await host.executeCommand('dd if=/tmp/f of=/tmp/copy');
    expect(await host.executeCommand('cat /tmp/copy')).toBe('abcdefghij');
  });

  it('writes what the pipe carries when if= is absent', async () => {
    const host = await hostWithFile();
    const report = await host.executeCommand("printf 'xyz' | dd of=/tmp/piped bs=1");
    expect(report).toMatch(/^3\+0 records in$/m);
    expect(await host.executeCommand('cat /tmp/piped')).toBe('xyz');
  });

  it('overwrites the bytes after seek and keeps the rest with conv=notrunc', async () => {
    const host = await hostWithFile();
    await host.executeCommand("printf 'ABIME' | dd of=/tmp/f bs=1 seek=3 conv=notrunc");
    expect(await host.executeCommand('cat /tmp/f')).toBe('abcABIMEij');
  });

  it('writes zeros from /dev/zero in place and keeps the tail with conv=notrunc', async () => {
    const host = await hostWithFile();
    await host.executeCommand('dd if=/dev/zero of=/tmp/f bs=1 seek=2 count=3 conv=notrunc');
    expect(await host.executeCommand('cat /tmp/f')).toBe('ab\0\0\0fghij');
  });
});
