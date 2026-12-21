/*
 * Probe: measured on the Refuge lab of the RMAN book reopened from its JSON, /home/oracle came back root:root 755 and `touch /home/oracle/x` as oracle answered
 * Permission denied, so a BACKUP ... FORMAT '/home/oracle/...' typed by the reader failed where the same lab built in place succeeded. The export compares the
 * machine with a factory twin that already carries the Oracle installation (initOracleFilesystem), so /home/oracle, identical to the twin's, is not written,
 * while /home/oracle/scripts is. The import restored the lab files FIRST, creating /home/oracle as root on the way to scripts/, and provisioned Oracle AFTER;
 * useradd -m then found the directory already there and left it to root. The same order undid an Oracle file the lab had deleted (provisioning wrote it back).
 * The import now provisions the Oracle installation before it restores the lab files, so the file restore starts from the baseline the export compared against.
 *
 * Discriminated with git stash on src: 2 of 4 fall before the fix. Pass either way: the witness (a lab without any file under /home/oracle keeps an
 * oracle-owned home), because nothing creates the directory before useradd; and the edited tnsnames.ora, because initOracleFilesystem already keeps a
 * network/admin file that exists — the case stays as non-regression of the new order.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import type { Equipment } from '@/network';

beforeEach(() => { EquipmentRegistry.getInstance().clear(); resetAllOracleInstances(); });

const SQLNET = '/u01/app/oracle/product/19c/dbhome_1/network/admin/sqlnet.ora';
const TNSNAMES = '/u01/app/oracle/product/19c/dbhome_1/network/admin/tnsnames.ora';

async function reopened(server: LinuxServer): Promise<LinuxServer> {
  const json = JSON.parse(JSON.stringify(exportTopology('lab', new Map<string, Equipment>([[server.getId(), server]]), [])));
  EquipmentRegistry.getInstance().clear();
  resetAllOracleInstances();
  const result = await importTopology(json);
  return [...result.deviceInstances.values()][0] as LinuxServer;
}

async function oracleServer(): Promise<LinuxServer> {
  const server = new LinuxServer('linux-server', 'SRV-ORA');
  getOracleDatabase(server.getId());
  return server;
}

describe('reopening a lab provisions Oracle before it restores the lab files', () => {
  it('witness: with no lab file under /home/oracle the reopened home belongs to oracle', async () => {
    const back = await reopened(await oracleServer());
    expect(await back.executeCommand('stat -c "%U:%G %a" /home/oracle')).toContain('oracle:oinstall');
  });

  it('a lab file under /home/oracle leaves the home owned by oracle and writable by oracle', async () => {
    const server = await oracleServer();
    const session = server.openShellSession({ user: 'oracle' });
    await server.executeCommandInSession('mkdir -p /home/oracle/scripts && echo "SHOW ALL;" > /home/oracle/scripts/show.rman', session);
    const back = await reopened(server);
    expect(await back.executeCommand('stat -c "%U:%G" /home/oracle')).toContain('oracle:oinstall');
    const reopenedSession = back.openShellSession({ user: 'oracle' });
    const touched = await back.executeCommandInSession('touch /home/oracle/x && echo WRITTEN', reopenedSession);
    expect(touched).toContain('WRITTEN');
    expect(await back.executeCommand('cat /home/oracle/scripts/show.rman')).toContain('SHOW ALL;');
  });

  it('an Oracle file the lab deleted stays deleted', async () => {
    const server = await oracleServer();
    await server.executeCommand(`rm -f ${SQLNET}`);
    const back = await reopened(server);
    expect(await back.executeCommand(`ls ${SQLNET}`)).toContain('No such file or directory');
  });

  it('an Oracle file the lab edited keeps its edit', async () => {
    const server = await oracleServer();
    await server.executeCommand(`echo "REFUGE = (DESCRIPTION = (ADDRESS = (PROTOCOL = TCP)(HOST = srv-ora)(PORT = 1521)))" >> ${TNSNAMES}`);
    const back = await reopened(server);
    expect(await back.executeCommand(`cat ${TNSNAMES}`)).toContain('REFUGE =');
  });
});
