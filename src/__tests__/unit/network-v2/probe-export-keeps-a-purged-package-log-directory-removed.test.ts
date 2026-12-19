/**
 * A package's log directory is part of the package: `apt purge -y auditd` removes /var/log/audit (the jammy postrm), and a lab
 * exported after the purge must reopen without it. The export leaves /var/log out of its delta because the log FILES are runtime
 * state, so a reopened machine boots with the /var/log of a fresh image - auditd's directory included.
 * Measured before the fix, on the Syslog book's lab: after the purge and a reopening, `ls /var/log` still listed `audit`.
 * The directories the factory image ships under /var/log are now compared like the rest of the disk: one the lab removed is written
 * to `removedPaths` and removed again at import. Log files stay out of the delta.
 * Discriminated with git stash on src/store: 2 of the 4 cases fall (the directory is written as removed, and it stays removed after
 * reopening). Pass either way: the WITNESS that a fresh machine reopened keeps /var/log/audit, and the NON-REGRESSION that a deleted log
 * file is still not written.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { Equipment } from '@/network';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';

beforeEach(() => { EquipmentRegistry.getInstance().clear(); });

const MISSING_AUDIT_DIRECTORY = "ls: cannot access '/var/log/audit': No such file or directory";

function exported(machine: Equipment): TopologyExport {
  return JSON.parse(JSON.stringify(exportTopology('lab', new Map([[machine.getId(), machine]]), []))) as TopologyExport;
}

async function reopened(json: TopologyExport): Promise<LinuxServer> {
  const result = await importTopology(json);
  return [...result.deviceInstances.values()][0] as LinuxServer;
}

const removedPaths = (json: TopologyExport): string[] => json.devices[0].removedPaths ?? [];

describe('a package log directory removed by the lab', () => {
  it('is written as removed', async () => {
    const machine = new LinuxServer('linux-server', 'SRV');
    await machine.executeCommand('apt purge -y auditd');
    expect(removedPaths(exported(machine))).toContain('/var/log/audit');
  });

  it('stays removed after reopening', async () => {
    const machine = new LinuxServer('linux-server', 'SRV');
    await machine.executeCommand('apt purge -y auditd');
    const back = await reopened(exported(machine));
    expect(await back.executeCommand('ls -d /var/log/audit')).toBe(MISSING_AUDIT_DIRECTORY);
  });

  it('WITNESS: a fresh machine reopened keeps /var/log/audit', async () => {
    const back = await reopened(exported(new LinuxServer('linux-server', 'SRV')));
    expect(await back.executeCommand('ls -d /var/log/audit')).toBe('/var/log/audit');
  });

  it('NON-REGRESSION: a deleted log file is runtime state, not written', async () => {
    const machine = new LinuxServer('linux-server', 'SRV');
    await machine.executeCommand('rm /var/log/kern.log');
    expect(removedPaths(exported(machine)).filter((path) => path.startsWith('/var/log'))).toEqual([]);
  });
});
