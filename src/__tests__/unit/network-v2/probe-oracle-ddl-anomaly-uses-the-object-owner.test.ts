/*
 * Probe: the alert log of ORA-PRD of the Lumiere lab, reopened from its export, carried `[HIGH] DDL_ON_SYS_OBJECT: DDL (CREATE INDEX) targeted SYS-owned object ORDERS_CUSTOMER_IX`
 * for every index and table of the SHOP schema. The monitor decided on the SESSION's schema (SYS, because the restore, like any DBA, works as SYSDBA), not on the owner of the
 * object the statement touches, so a DBA creating an index in another schema was reported as tampering with SYS. The DDL event now carries the owner the executor resolves for the
 * statement, and the monitor reads it.
 *
 * The report is read in DBA_ALERT_HISTORY; the alert log no longer carries it (no Oracle writes such a line).
 *
 * Discriminated with git stash on src: 2 of 3 fall before the fix; the witness (DDL that really targets a SYS-owned object is still reported) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

beforeEach(() => { __setSuperuserIsOsdba(true); EquipmentRegistry.getInstance().clear(); resetAllOracleInstances(); });

const ALERT = '/u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log';
const sql = (server: LinuxServer, body: string) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${body}\nEXIT\nEOF`);
const reported = (server: LinuxServer) => sql(server, 'SET PAGESIZE 0 LINESIZE 200\nSELECT reason_id FROM dba_alert_history;');
const shop = [
  'CREATE USER shop IDENTIFIED BY shop QUOTA UNLIMITED ON users;',
  'CREATE TABLE shop.orders (id NUMBER PRIMARY KEY, customer NUMBER);',
  'CREATE INDEX shop.orders_customer_ix ON shop.orders(customer);',
].join('\n');

describe('DDL_ON_SYS_OBJECT follows the owner of the object', () => {
  it('WITNESS: DDL on a SYS-owned object is still reported', async () => {
    const server = new LinuxServer('linux-server', 'ORA');
    await sql(server, 'CREATE TABLE sys.marker (x NUMBER);');
    expect(await reported(server)).toContain('DDL_ON_SYS_OBJECT');
    expect(await server.executeCommand(`cat ${ALERT}`)).not.toContain('DDL_ON_SYS_OBJECT');
  });

  it('a DBA creating a table and an index in another schema is not reported', async () => {
    const server = new LinuxServer('linux-server', 'ORA');
    await sql(server, shop);
    expect(await reported(server)).not.toContain('DDL_ON_SYS_OBJECT');
  });

  it('reopening the export reports nothing for the objects it restores', async () => {
    const server = new LinuxServer('linux-server', 'ORA');
    await sql(server, shop);
    const json = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    resetAllOracleInstances();
    const result = await importTopology(json);
    const reopened = [...result.deviceInstances.values()].find((device) => device.getName() === 'ORA') as LinuxServer;
    expect(await reported(reopened)).not.toContain('DDL_ON_SYS_OBJECT');
  });
});
