/**
 * Sonde : `dd` lit tous les nombres que son aide annonce — `bs=1k`,
 * `2x512`, le `B` final qui compte en octets, `iseek=` / `oseek=` — et
 * refuse ceux que coreutils refuse, avec ses mots.
 *
 * Mesure avant le correctif, en preparant le chapitre 13 du livre RMAN
 * (abimer une piece avec `dd if=/dev/zero ... bs=1k seek=1000 count=10
 * conv=notrunc`) : la commande repondait « dd: invalid number: '1k' » et
 * laissait la piece intacte, alors que l'aide du simulateur annonce
 * « c=1, w=2, b=512, kB=1000, K=1024, ... xM=M », « If N ends in 'B', it
 * counts bytes not blocks » et « (or oseek=N) ». La grammaire etait une
 * table recopiee a cote de celle de CoreutilsKit ; elle est remplacee
 * par le portage de `xstrtoumax`, partage.
 *
 * Autorite : coreutils v9.4, `src/dd.c` (`parse_integer`, suffixes
 * « bcEGkKMPQRTwYZ0 », le `B` final, la multiplication `x`, l'avertissement
 * « '0x' is a zero multiplier », `n_min` = 1 pour bs/ibs/obs, l'erreur
 * « invalid number » avec EOVERFLOW), et gnulib `lib/xstrtol.c` pour les
 * suffixes (`k` et `K` valent 1024, `kB` 1000, `KiB` 1024).
 *
 * Discrimination (`git stash` de Dd.ts et CoreutilsKit.ts) : 7 des 9 cas
 * tombent avant le correctif. Passent des deux cotes : le TEMOIN
 * `bs=1024 count=2`, qui prouve que la sonde lit le vrai `dd`, et le
 * refus de `bs=1q`, que l'ancienne table refusait deja.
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

describe('dd reads every number its help announces', () => {
  it('witness: bs=1024 count=2 copies 2048 bytes', async () => {
    const host = await hostWithFile();
    const report = await host.executeCommand('dd if=/dev/zero of=/tmp/z bs=1024 count=2');
    expect(report).toMatch(/^2\+0 records in$/m);
    expect(report).toMatch(/^2048 bytes \(2\.0 kB, 2\.0 KiB\) copied/m);
  });

  it('reads the lowercase k as 1024', async () => {
    const host = await hostWithFile();
    const report = await host.executeCommand('dd if=/dev/zero of=/tmp/z bs=1k count=2');
    expect(report).toMatch(/^2048 bytes \(2\.0 kB, 2\.0 KiB\) copied/m);
  });

  it('multiplies with x', async () => {
    const host = await hostWithFile();
    const report = await host.executeCommand('dd if=/dev/zero of=/tmp/z bs=2x512 count=1');
    expect(report).toMatch(/^1024 bytes \(1\.0 kB, 1\.0 KiB\) copied/m);
  });

  it('counts bytes, not blocks, when count and iseek end in B', async () => {
    const host = await hostWithFile();
    await host.executeCommand('dd if=/tmp/f of=/tmp/cut iseek=2B count=3B');
    expect(await host.executeCommand('cat /tmp/cut')).toBe('cde');
  });

  it('seeks in bytes with oseek=NB and keeps the tail with conv=notrunc', async () => {
    const host = await hostWithFile();
    await host.executeCommand("printf 'XY' | dd of=/tmp/f oseek=3B conv=notrunc");
    expect(await host.executeCommand('cat /tmp/f')).toBe('abcXYfghij');
  });

  it('refuses a block size of zero', async () => {
    const host = await hostWithFile();
    expect(await host.executeCommand('dd if=/tmp/f of=/tmp/z bs=0')).toBe("dd: invalid number: '0'");
  });

  it('names the overflow of a count beyond INTMAX_MAX', async () => {
    const host = await hostWithFile();
    expect(await host.executeCommand('dd if=/tmp/f of=/tmp/z count=99999999999999999999'))
      .toBe("dd: invalid number: '99999999999999999999': Value too large for defined data type");
  });

  it('warns about a 0x multiplier before refusing the zero block size', async () => {
    const host = await hostWithFile();
    expect(await host.executeCommand('dd if=/tmp/f of=/tmp/z bs=0x512')).toBe([
      "dd: warning: '0x' is a zero multiplier; use '00x' if that is intended",
      "dd: invalid number: '0x512'",
    ].join('\n'));
  });

  it('refuses a suffix coreutils does not know', async () => {
    const host = await hostWithFile();
    expect(await host.executeCommand('dd if=/tmp/f of=/tmp/z bs=1q')).toBe("dd: invalid number: '1q'");
  });
});
