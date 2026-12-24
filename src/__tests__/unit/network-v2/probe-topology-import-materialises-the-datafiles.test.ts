/*
 * Probe: measured on the Lumiere lab reopened from its export, /u01/app/oracle/oradata/ORCL held the five default datafiles (system, sysaux, undotbs1, users, temp), the three redo
 * logs and the control files, but not the datafiles of the tablespaces the lab had created (SHOP_DATA, SHOP_IDX), although the restored database knew them and answered queries on
 * them. The export leaves the files of oradata out on purpose (they are regenerated), and the regeneration only ran on an instance state change: the Oracle section restore adds the
 * tablespaces without any, so the files of everything created after the first boot were never written back. The restore now asks the filesystem sync to materialise the datafiles,
 * redo members and control files of the restored storage, and to write the datafile images, as the first checkpoint after the restore would.
 *
 * Discriminated with git stash on src: 3 of 4 fall before the fix; the witness (the file exists on the server before the export) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';
import type { Equipment } from '@/network';

beforeEach(() => { __setSuperuserIsOsdba(true); EquipmentRegistry.getInstance().clear(); resetAllOracleInstances(); });

const DIRECTORY = '/u01/app/oracle/oradata/ORCL';
const asMap = (devices: Equipment[]) => new Map(devices.map((device) => [device.getId(), device]));

async function shopServer(): Promise<LinuxServer> {
  const server = new LinuxServer('linux-server', 'SHOP');
  await server.executeCommand([
    "sqlplus -s / as sysdba <<'EOF'",
    `CREATE TABLESPACE shop_data DATAFILE '${DIRECTORY}/shop_data01.dbf' SIZE 10M;`,
    `CREATE TABLESPACE shop_idx DATAFILE '${DIRECTORY}/shop_idx01.dbf' SIZE 10M;`,
    'CREATE USER shop IDENTIFIED BY shop DEFAULT TABLESPACE shop_data QUOTA UNLIMITED ON shop_data;',
    'GRANT CREATE SESSION, CREATE TABLE TO shop;',
    'CREATE TABLE shop.orders (id NUMBER, total NUMBER) TABLESPACE shop_data;',
    'INSERT INTO shop.orders VALUES (1, 4242);',
    'COMMIT;',
    'EXIT',
    'EOF',
  ].join('\n'));
  return server;
}

async function reopened(server: LinuxServer): Promise<LinuxServer> {
  const json = JSON.parse(JSON.stringify(exportTopology('lab', asMap([server]), [])));
  resetAllOracleInstances();
  const result = await importTopology(json);
  return [...result.deviceInstances.values()].find((device) => device.getName() === 'SHOP') as LinuxServer;
}

describe('the datafiles of a reopened Oracle server', () => {
  it('WITNESS: the datafiles of the created tablespaces exist before the export', async () => {
    const server = await shopServer();
    const listing = await server.executeCommand(`ls ${DIRECTORY}`);
    expect(listing).toContain('shop_data01.dbf');
    expect(listing).toContain('shop_idx01.dbf');
  });

  it('the reopened server lists them next to the default ones', async () => {
    const server = await reopened(await shopServer());
    const listing = await server.executeCommand(`ls ${DIRECTORY}`);
    expect(listing).toContain('system01.dbf');
    expect(listing).toContain('shop_data01.dbf');
    expect(listing).toContain('shop_idx01.dbf');
  });

  it('find sees them and the database still answers on the tablespace', async () => {
    const server = await reopened(await shopServer());
    expect(await server.executeCommand('find / -name "shop_*.dbf" 2>/dev/null')).toContain('shop_data01.dbf');
    const rows = await server.executeCommand("sqlplus -s / as sysdba <<'EOF'\nSELECT total FROM shop.orders;\nEXIT\nEOF");
    expect(rows).toContain('4242');
  });

  it('the control file of the reopened server lists the new datafiles', async () => {
    const server = await reopened(await shopServer());
    expect(await server.executeCommand(`cat ${DIRECTORY}/control01.ctl`)).toContain('shop_data01.dbf');
  });
});
