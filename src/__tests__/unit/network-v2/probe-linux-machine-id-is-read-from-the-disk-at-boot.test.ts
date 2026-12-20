/**
 * A Linux machine reopened from a saved topology answered two machine IDs. Measured on SRV-SAUVEGARDE of the Windows Server book
 * lab (a machine placed on the canvas, then renamed, like every machine the store builds): after the Import button, `cat
 * /etc/machine-id` printed the ID the machine had before the save (restored with the disk), while journald wrote under
 * /var/log/journal/<another ID> and hostnamectl printed that other one, derived from the machine's new name. (The export lists the factory
 * twin's journal directory as removed, and that is right: a machine rebuilt under the new name starts with that directory, which the
 * restored disk does not have.)
 *
 * systemd 249, src/shared/machine-id-setup.c, machine_id_setup(): at boot PID 1 opens /etc/machine-id and "Try to read any existing
 * machine ID" with id128_read_fd(fd, ID128_PLAIN, ret); only when "the id currently stored is not useful" does it generate one and
 * write it. The simulator now does the same at every boot, the first boot from a restored disk included: a valid ID on disk becomes
 * the machine's ID, an empty or invalid file is rewritten with the current one.
 *
 * Discriminated with `git stash push -- src/network`: 2 of 3 cases fail before the change. Passing either way: a machine never
 * renamed reads the same ID everywhere after a reopening (witness that the lab and the export work).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';

beforeEach(() => { EquipmentRegistry.getInstance().clear(); });

async function reopen(server: LinuxServer, name: string): Promise<LinuxServer> {
  const json = exportTopology('lab', new Map([[server.getId(), server]]), []);
  const back = await importTopology(JSON.parse(JSON.stringify(json)));
  return [...back.deviceInstances.values()].find((d) => d.getName() === name) as LinuxServer;
}

async function idsOf(machine: LinuxServer) {
  const file = (await machine.executeCommand('cat /etc/machine-id')).trim();
  const hostnamectl = /Machine ID: ([0-9a-f]{32})/.exec(await machine.executeCommand('hostnamectl'))?.[1];
  const journal = (await machine.executeCommand('ls /var/log/journal')).replace(/\x1b\[[0-9;]*m/g, '').trim().split(/\s+/);
  return { file, hostnamectl, journal };
}

describe('the machine ID is the one written on the disk', () => {
  it('a renamed machine reopened from a save reads its own ID in /etc/machine-id, hostnamectl and the journal directory', async () => {
    const server = new LinuxServer('linux-server', 'linux-server-1');
    server.setName('SRV-SAUVEGARDE');
    server.setHostname('SRV-SAUVEGARDE');
    const before = (await server.executeCommand('cat /etc/machine-id')).trim();
    const reopened = await reopen(server, 'SRV-SAUVEGARDE');
    const ids = await idsOf(reopened);
    expect(ids.file).toBe(before);
    expect(ids.hostnamectl).toBe(before);
    expect(ids.journal).toEqual([before]);
  });

  it('a valid ID written to /etc/machine-id is the machine ID after a reboot', async () => {
    const server = new LinuxServer('linux-server', 'SRV1');
    await server.executeCommand("echo 5f1e2d3c4b5a69788796a5b4c3d2e1f0 > /etc/machine-id");
    await server.executeCommand('reboot');
    expect(/Machine ID: ([0-9a-f]{32})/.exec(await server.executeCommand('hostnamectl'))?.[1]).toBe('5f1e2d3c4b5a69788796a5b4c3d2e1f0');
  });

  it('passes either way: a machine never renamed reads one ID everywhere after a reopening', async () => {
    const server = new LinuxServer('linux-server', 'SRV1');
    const before = (await server.executeCommand('cat /etc/machine-id')).trim();
    const ids = await idsOf(await reopen(server, 'SRV1'));
    expect(ids).toEqual({ file: before, hostnamectl: before, journal: [before] });
  });
});
