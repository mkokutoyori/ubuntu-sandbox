/*
 * Probe — a saved topology carries only what the package database of the machine has that a fresh one does not.
 *
 * Measured first: the first command that reads the package database writes about 300 files under /var/lib/dpkg/info; the export
 * compared them with a factory twin whose database had never been opened, so every machine of a lab repeated all of them (883
 * files in the lab of the Syslog book).
 *
 * Discrimination (the probe run on the parent commit): the first case falls. The two others are WITNESSES of the round trip:
 * the database answers the same after the import, and what the user removed or edited comes back.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';

const INFO = '/var/lib/dpkg/info/';
let server: LinuxServer;

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

const saved = (): TopologyExport => exportTopology('p', new Map([[server.getId(), server]]), []);

async function reopened(): Promise<LinuxServer> {
  const { deviceInstances, warnings } = await importTopology(JSON.parse(JSON.stringify(saved())) as TopologyExport);
  expect(warnings).toEqual([]);
  return [...deviceInstances.values()][0] as LinuxServer;
}

const infoFiles = (): string[] => (saved().devices[0].files ?? []).map(({ path }) => path).filter((path) => path.startsWith(INFO));

describe('the package database in a saved lab', () => {
  it('is not repeated when nothing changed, and one edited file is saved alone', async () => {
    expect(await server.executeCommand('dpkg -S /bin/ls')).toContain('coreutils');
    expect(infoFiles()).toEqual([]);
    await server.executeCommand(`echo touched > ${INFO}acl.md5sums`);
    expect(infoFiles()).toEqual([`${INFO}acl.md5sums`]);
  });

  it('WITNESS: answers the same after the import', async () => {
    const listing = await server.executeCommand('dpkg -l | md5sum; ls /var/lib/dpkg/info | wc -l');
    expect(await (await reopened()).executeCommand('dpkg -l | md5sum; ls /var/lib/dpkg/info | wc -l')).toBe(listing);
  });

  it('WITNESS: an edited or removed file of the database stays edited or removed', async () => {
    await server.executeCommand(`dpkg -l > /dev/null; echo touched > ${INFO}coreutils.md5sums; dpkg --purge at`);
    const again = await reopened();
    expect(await again.executeCommand(`cat ${INFO}coreutils.md5sums; ls ${INFO}at.list; dpkg -s at 2>&1 | head -1`))
      .toBe(await server.executeCommand(`cat ${INFO}coreutils.md5sums; ls ${INFO}at.list; dpkg -s at 2>&1 | head -1`));
  });
});
