/*
 * Probe — the machines of a topology that is opened again are new machines, never taken for those of the topology it replaces.
 *
 * Measured on 67019a8a9: opening a topology put the identifier counter back to zero and held the clock at the date the machines were installed, so the
 * second opening of one file in one page gave its machines the identifiers of those still on the canvas. Everything the page keeps by identifier was then
 * shared by a machine and the one it replaces: the Oracle server of the second opening was handed the database of the first one, which left with it a
 * moment later (no database on the machine, and none in the next save); the third opening stopped on ORA-01109.
 *
 * On 67019a8a9 four cases of six fall. The two others pass on both sides: the first opening (witness) and the names, which the file decides.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import '@/network/devices/platforms/linuxPlatform';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import { useNetworkStore } from '@/store/networkStore';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { captureOracleIdentity, getOracleDatabase, getRegisteredOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const store = () => useNetworkStore.getState();
let file: string;

async function open(): Promise<LinuxServer[]> {
  const { deviceInstances, connections } = await importTopology(JSON.parse(file) as TopologyExport);
  store().replaceTopology(deviceInstances, connections);
  return [...deviceInstances.values()] as LinuxServer[];
}

const query = (server: LinuxServer, sql: string): Promise<string> =>
  server.executeCommandInSession(`sqlplus -s / as sysdba <<'EOF'\nSET HEADING OFF\n${sql}\nEOF`, server.openShellSession({ user: 'oracle' }));

beforeEach(async () => {
  restoreProductionDefaults();
  resetAllOracleInstances();
  store().clearAll();
  store().addDevice('linux-server', 0, 0);
  store().addDevice('linux-server', 200, 0);
  const [server, client] = [...store().deviceInstances.values()] as LinuxServer[];
  store().addConnection(server.getId(), 'eth0', client.getId(), 'eth0');
  getOracleDatabase(server.getId());
  await query(server, 'CREATE TABLE opened_twice (n NUMBER);\nINSERT INTO opened_twice VALUES (4711);\nCOMMIT;');
  file = JSON.stringify(exportTopology('lab', store().deviceInstances, store().connections, { moment: 'timePasses' }));
});

describe('a topology opened again in the same page', () => {
  it('witness: the first opening finds the database of the file', async () => {
    const [server] = await open();
    expect(getRegisteredOracleDatabase(server.getId())).toBeDefined();
    expect(await query(server, 'SELECT n FROM opened_twice;')).toContain('4711');
  });

  it('keeps the names of the file', async () => {
    const first = (await open()).map((device) => device.getName());
    expect((await open()).map((device) => device.getName())).toEqual(first);
  });

  it('gives no machine and no cable the identifier of one it replaces', async () => {
    const first = [...await open()].map((device) => device.getId()).concat(store().connections.map(({ id }) => id));
    const second = [...await open()].map((device) => device.getId()).concat(store().connections.map(({ id }) => id));
    expect(second).toHaveLength(3);
    expect(second.filter((id) => first.includes(id))).toEqual([]);
  });

  it('finds the database of the file each time', async () => {
    for (let opening = 0; opening < 3; opening++) {
      const [server] = await open();
      expect(getRegisteredOracleDatabase(server.getId())).toBeDefined();
      expect(await query(server, 'SELECT n FROM opened_twice;')).toContain('4711');
    }
  });

  it('does not share the database of the topology it replaces', async () => {
    const [first] = await open();
    const before = getRegisteredOracleDatabase(first.getId());
    const [second] = await open();
    expect(before).toBeDefined();
    expect(getRegisteredOracleDatabase(second.getId())).not.toBe(before);
    expect(getRegisteredOracleDatabase(second.getId())?.instance.isOpen).toBe(true);
  });

  it('saves the database it was opened with', async () => {
    await open();
    const [server] = await open();
    const saved = exportTopology('lab', store().deviceInstances, store().connections);
    expect(captureOracleIdentity(server.getId())).not.toBeNull();
    expect(saved.devices.some(({ oracle }) => JSON.stringify(oracle ?? '').includes('OPENED_TWICE'))).toBe(true);
  });
});
