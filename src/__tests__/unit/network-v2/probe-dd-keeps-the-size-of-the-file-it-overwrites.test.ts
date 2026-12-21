/**
 * Sonde : la taille que `dd` laisse au fichier de sortie suit les regles
 * de coreutils — `conv=notrunc` garde la taille, `seek=` en blocs coupe
 * a l'offset, un `seek` en octets sans bloc entier vide le fichier a
 * l'ouverture, et un ecart au-dela de la fin est un trou de zeros.
 *
 * Mesure avant le correctif, en preparant le chapitre 13 du livre RMAN
 * (abimer une piece de 1,4 Go avec `dd ... conv=notrunc`) : la taille
 * etait recalculee sur le contenu, si bien qu'un fichier de 1 Mo ecrit
 * depuis `/dev/zero` (taille declaree, contenu non materialise, comme une
 * piece RMAN) retombait a cinq octets apres `dd conv=notrunc` — `ls -l`
 * d'une piece RMAN aurait montre quelques kilo-octets ; et un
 * `seek` au-dela de la fin collait les octets ecrits juste apres le
 * contenu, sans le trou.
 *
 * Autorite : coreutils v9.4, `src/dd.c` — `O_TRUNC` a l'ouverture sauf
 * `seek_records` ou `C_NOTRUNC`, `iftruncate (STDOUT_FILENO, size)` quand
 * `seek_records != 0 && !(conversions_mask & C_NOTRUNC)`.
 *
 * Discrimination (`git stash` de Dd.ts et CoreutilsKit.ts) : 3 des 5 cas
 * tombent avant le correctif. Passent des deux cotes : le TEMOIN, une
 * copie simple, et la coupe a l'offset de `seek=3` sans `notrunc`, que
 * l'ancien code faisait deja.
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

describe('dd keeps the size of the file it overwrites', () => {
  it('witness: a plain copy has the size of its source', async () => {
    const host = await hostWithFile();
    await host.executeCommand('dd if=/tmp/f of=/tmp/g');
    expect(await host.executeCommand('stat -c %s /tmp/g')).toBe('10');
  });

  it('keeps the declared size of a larger file with conv=notrunc', async () => {
    const host = await hostWithFile();
    await host.executeCommand('dd if=/dev/zero of=/tmp/big bs=1024 count=1024');
    expect(await host.executeCommand('stat -c %s /tmp/big')).toBe('1048576');
    await host.executeCommand("printf 'XY' | dd of=/tmp/big bs=1 seek=3 conv=notrunc");
    expect(await host.executeCommand('stat -c %s /tmp/big')).toBe('1048576');
  });

  it('cuts at the offset when seek counts whole blocks without notrunc', async () => {
    const host = await hostWithFile();
    await host.executeCommand("printf 'XY' | dd of=/tmp/f bs=1 seek=3");
    expect(await host.executeCommand('cat /tmp/f')).toBe('abcXY');
  });

  it('empties the file at open when the seek holds no whole block', async () => {
    const host = await hostWithFile();
    await host.executeCommand("printf 'XY' | dd of=/tmp/f oseek=3B");
    expect(await host.executeCommand('cat /tmp/f')).toBe('\0\0\0XY');
  });

  it('leaves a hole of zeros between the old end and the seek', async () => {
    const host = await hostWithFile();
    await host.executeCommand("printf 'X' | dd of=/tmp/f bs=1 seek=13 conv=notrunc");
    expect(await host.executeCommand('cat /tmp/f')).toBe('abcdefghij\0\0\0X');
  });
});
