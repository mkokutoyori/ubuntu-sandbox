/*
 * Probe — a saved lab reopened by a later simulator, whose factory disk creates more files before the ones the lab saw, keeps the inode
 * numbers and dates of every file, the ones nobody touched included.
 *
 * Measured on the lab « 35-portable-vole » of the Linux book: a few files added to the factory disk after its export shifted the numbers of
 * the untouched files, which the export left out of its table, and `aide --check` on the reopened lab reported 175 changed entries.
 *
 * Authority: inode(7); a disk image carries the number of each of its files.
 *
 * Discrimination (src/store of commit 9eb83d8e8): 1 of the 2 cases falls. The WITNESS passes either way: the shifted factory really gives
 * other numbers to a new machine.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import type { Equipment } from '@/network';
import { exportTopology, importTopology } from '@/store/topologySerializer';

const STATE = "find /etc /usr /srv -printf '%p %i %t %c\\n' | sort";

interface FactoryDisk { nextInodeId: number; initializeRootFS(): void }

function shiftTheFactory(by: number): void {
  const disk = VirtualFileSystem.prototype as unknown as FactoryDisk;
  const original = disk.initializeRootFS;
  vi.spyOn(disk, 'initializeRootFS').mockImplementation(function shifted(this: FactoryDisk) {
    original.call(this);
    this.nextInodeId += by;
  });
}

async function poweredServer(): Promise<LinuxServer> {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  await server.executeCommand('echo x > /srv/note');
  return server;
}

afterEach(() => { vi.restoreAllMocks(); });

describe('a saved lab and a factory disk that changed since', () => {
  it('WITNESS: the changed factory numbers its files differently', async () => {
    const before = await (await poweredServer()).executeCommand('stat -c %i /etc/passwd');
    shiftTheFactory(7);
    expect(await (await poweredServer()).executeCommand('stat -c %i /etc/passwd')).not.toBe(before);
  });

  it('the reopened machine keeps the numbers and dates it was saved with', async () => {
    const server = await poweredServer();
    const before = await server.executeCommand(STATE);
    expect(before.split('\n').length).toBeGreaterThan(500);
    const text = JSON.stringify(exportTopology('essai', new Map<string, Equipment>([[server.id, server]]), [], { moment: 'frozen' }));
    shiftTheFactory(7);
    const { deviceInstances } = await importTopology(JSON.parse(text));
    expect(await ([...deviceInstances.values()][0] as LinuxServer).executeCommand(STATE)).toBe(before);
  });
});
