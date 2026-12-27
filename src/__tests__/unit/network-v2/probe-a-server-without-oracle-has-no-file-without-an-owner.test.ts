/*
 * The image of a server ships the listener of Oracle under /u01 as uid 54321, a number no account holds until Oracle is provisioned:
 * `find / -nouser`, the audit of chapter 9 of the Linux security book, listed eight paths on a machine nobody had touched.
 * They belong to root until the first Oracle command creates the account, then to oracle:oinstall as before, saved labs included.
 * Before the change 1 of the 3 cases falls. Passing either way: the two that provision Oracle (non-regression: the owner they expect was
 * then the image's, it is now given by the installation).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

const OWNERS = 'stat -c "%U:%G %n" /u01/app /u01/app/oracle/product/19c/dbhome_1/bin /u01/app/oracle/product/19c/dbhome_1/bin/tnslsnr';
const ORACLES = ['/u01/app', '/u01/app/oracle/product/19c/dbhome_1/bin', '/u01/app/oracle/product/19c/dbhome_1/bin/tnslsnr']
  .map((path) => `oracle:oinstall ${path}`).join('\n');

describe('the files of the Oracle listener on a server', () => {
  let server: LinuxServer;

  beforeEach(() => {
    restoreProductionDefaults();
    resetAllOracleInstances();
    server = new LinuxServer('linux-server', 'SRV', 0, 0);
    server.powerOn();
  });

  it('have an owner before Oracle has an account', async () => {
    expect(await server.executeCommand('find / -nouser')).toBe('');
  });

  it('belong to oracle once it is provisioned', async () => {
    await server.executeCommand('sqlplus -v; su - oracle -c "sqlplus -S / as sysdba" < /dev/null');
    expect(await server.executeCommand(OWNERS)).toBe(ORACLES);
  });

  it('still belong to oracle in a lab saved and opened again', async () => {
    await server.executeCommand('su - oracle -c "sqlplus -S / as sysdba" < /dev/null');
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), []))) as TopologyExport;
    resetAllOracleInstances();
    EquipmentRegistry.getInstance().clear();
    const [opened] = [...(await importTopology(saved)).deviceInstances.values()] as LinuxServer[];
    expect(await opened.executeCommand(OWNERS)).toBe(ORACLES);
  });
});
