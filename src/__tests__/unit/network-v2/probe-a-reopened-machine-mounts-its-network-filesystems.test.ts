/**
 * Sonde : une machine rouverte depuis un fichier de topologie remonte au demarrage les systemes de fichiers reseau de son
 * /etc/fstab, comme systemd 249 : systemd-fstab-generator range une ligne dans remote-fs.target quand son type est un type
 * reseau (`fstype_is_network`, src/basic/mountpoint-util.c, v249.11) ou qu'elle porte `_netdev` (`mount_is_network`,
 * src/fstab-generator/fstab-generator.c), saute `noauto`, et l'unite `<chemin echappe>.mount` (`unit_name_from_path`,
 * src/basic/unit-name.c) ecrit « Mounting %s... » puis « Mounted %s. » ou « Failed to mount %s. » (src/core/mount.c,
 * status_message_formats ; niveaux de src/core/job.c et src/core/unit.c). Et l'export ne capture que le disque local : un
 * fichier qui vit sur le serveur NFS n'est pas recopie dans les fichiers du client.
 *
 * Mesure avant le correctif, sur le lab refuge.json du livre RMAN (SRV-ORA monte srv-sauv:/srv/sauvegardes sur /sauvegardes
 * par /etc/fstab) : apres export puis import, `mount | grep sauvegardes` ne repondait rien, et `ls /sauvegardes` montrait
 * pourtant la piece de sauvegarde : l'export l'avait copiee depuis le montage dans les fichiers de SRV-ORA, si bien qu'elle
 * existait en deux exemplaires, l'un sur le disque du serveur, l'autre sur celui du client.
 *
 * Discrimination (`git stash`) : 5 des 7 cas tombent avant le correctif. Passent des deux cotes : le TEMOIN (le fichier ecrit
 * avant l'export est sur le disque du serveur rouvert) et la ligne `noauto`, qu'aucun demarrage ne monte (non-regression).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useNetworkStore } from '@/store/networkStore';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { loadDevicePlatform, type Equipment } from '@/network';
import { LabWorkbench } from '@/labs/LabWorkbench';
import { configureLinuxAddressing, staticAddressing } from '@/labs/hostAddressing';

const SERVER = '10.20.0.20';

beforeEach(async () => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.reset();
  useNetworkStore.getState().clearAll();
  await loadDevicePlatform('linux-server');
});

async function buildShare(fstab: readonly string[]): Promise<{ bench: LabWorkbench; client: Equipment; server: Equipment }> {
  const bench = new LabWorkbench();
  const client = bench.place('linux-server', 'SRV-ORA', 0, 0);
  const server = bench.place('linux-server', 'SRV-SAUV', 200, 0);
  bench.connect(client, 'eth0', server, 'eth0');
  await configureLinuxAddressing(bench, client, staticAddressing('10.20.0.10', 24, null, [], 'srv-ora'));
  await configureLinuxAddressing(bench, server, staticAddressing(SERVER, 24, null, [], 'srv-sauv'));
  await bench.shell(server, 'sudo mkdir -p /srv/partage');
  await bench.writeFile(server, '/etc/exports', '/srv/partage 10.20.0.0/24(rw,sync,no_root_squash)');
  await bench.shell(server, 'sudo systemctl enable --now rpcbind', 'sudo systemctl enable --now nfs-kernel-server', 'sudo exportfs -ra');
  await bench.shell(client, 'sudo mkdir -p /partage /archives', ...fstab.map((line) => `echo "${line}" | sudo tee -a /etc/fstab`), 'sudo mount -a');
  return { bench, client, server };
}

async function reopen(): Promise<{ json: TopologyExport; byName: (name: string) => Equipment }> {
  const { deviceInstances, connections } = useNetworkStore.getState();
  const json = JSON.parse(JSON.stringify(exportTopology('lab', deviceInstances, connections))) as TopologyExport;
  EquipmentRegistry.resetInstance();
  useNetworkStore.getState().clearAll();
  const result = await importTopology(json);
  useNetworkStore.getState().replaceTopology(result.deviceInstances, result.connections);
  return { json, byName: (name) => [...result.deviceInstances.values()].find((device) => device.getName() === name)! };
}

const SHARE = `${SERVER}:/srv/partage /partage nfs defaults 0 0`;

describe('une machine rouverte remonte ses systemes de fichiers reseau', () => {
  it('temoin : le fichier ecrit avant l\'export est sur le disque du serveur rouvert', async () => {
    const { client } = await buildShare([SHARE]);
    await client.executeCommand('echo piece-1 | sudo tee /partage/piece-1.bkp');
    const { byName } = await reopen();
    expect(await byName('SRV-SAUV').executeCommand('cat /srv/partage/piece-1.bkp')).toMatch(/^piece-1$/m);
  });

  it('la ligne nfs de /etc/fstab est montee au demarrage', async () => {
    await buildShare([SHARE]);
    const { byName } = await reopen();
    expect(await byName('SRV-ORA').executeCommand('mount')).toMatch(/^10\.20\.0\.20:\/srv\/partage on \/partage type nfs /m);
  });

  it('le journal porte les lignes de l\'unite partage.mount', async () => {
    await buildShare([SHARE]);
    const { byName } = await reopen();
    const journal = await byName('SRV-ORA').executeCommand('journalctl -u partage.mount --no-pager');
    expect(journal).toMatch(/systemd\[1\]: Mounting \/partage\.\.\.$/m);
    expect(journal).toMatch(/systemd\[1\]: Mounted \/partage\.$/m);
  });

  it('un fichier ecrit sous le point de montage apres la reouverture arrive sur le serveur', async () => {
    await buildShare([SHARE]);
    const { byName } = await reopen();
    await byName('SRV-ORA').executeCommand('echo piece-2 | sudo tee /partage/piece-2.bkp');
    expect(await byName('SRV-SAUV').executeCommand('cat /srv/partage/piece-2.bkp')).toMatch(/^piece-2$/m);
  });

  it('l\'export ne recopie pas dans les fichiers du client ce qui vit sur le serveur', async () => {
    const { client } = await buildShare([SHARE]);
    await client.executeCommand('echo piece-1 | sudo tee /partage/piece-1.bkp');
    const { json } = await reopen();
    const clientFiles = json.devices.find((device) => device.name === 'SRV-ORA')?.files ?? [];
    const serverFiles = json.devices.find((device) => device.name === 'SRV-SAUV')?.files ?? [];
    expect(clientFiles.map((file) => file.path).filter((path) => path.startsWith('/partage/'))).toEqual([]);
    expect(serverFiles.map((file) => file.path)).toContain('/srv/partage/piece-1.bkp');
  });

  it('une ligne noauto n\'est pas montee au demarrage', async () => {
    await buildShare([SHARE, `${SERVER}:/srv/partage /archives nfs ro,noauto 0 0`]);
    const { byName } = await reopen();
    expect(await byName('SRV-ORA').executeCommand('mount')).not.toContain('/archives');
  });

  it('un serveur introuvable fait echouer l\'unite, dans les mots de systemd', async () => {
    await buildShare([SHARE, 'nulle-part:/srv/x /archives nfs defaults 0 0']);
    const { byName } = await reopen();
    const journal = await byName('SRV-ORA').executeCommand('journalctl -u archives.mount --no-pager');
    expect(journal).toMatch(/systemd\[1\]: archives\.mount: Failed with result 'exit-code'\.$/m);
    expect(journal).toMatch(/systemd\[1\]: Failed to mount \/archives\.$/m);
  });
});
