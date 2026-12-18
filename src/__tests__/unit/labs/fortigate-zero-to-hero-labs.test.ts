/*
 * Every lab shipped with the book « FortiGate, de zero a heros » (tutoriels/fortigate-de-zero-a-heros/labs/*.json) is opened
 * exactly as the Import button does it (the file text through JSON.parse, importTopology, replaceTopology) in a blank canvas:
 * the import must neither throw, nor warn, nor log an error, must bring back every device and every cable of the file, and the
 * lab must then do what the book says it does at that checkpoint (LAB_HEALTH: pings, tunnels, OSPF, cluster, SD-WAN probes,
 * syslog, TFTP backup). A file of the folder without its checks fails the suite, so a new checkpoint cannot ship unchecked.
 * It runs under the production defaults (restoreProductionDefaults), not the legacy ones the suite's setup gives every test: under
 * the legacy four-port Cisco router, lab 00 was green here and lost its R-ISP:GigabitEthernet0/3 - PORTABLE:wan1 cable at the
 * Import button. With the previous labs and the production defaults, 10 of the 15 cases fall (every campus checkpoint).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { readdirSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { importTopology, type TopologyExport } from '@/store/topologySerializer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { runTutorial } from '@/labs/tutorial/engine';
import { LAB_HEALTH } from '@/labs/tutorielFortigate/labHealth';

const LAB_DIR = resolve(process.cwd(), 'tutoriels/fortigate-de-zero-a-heros/labs');
const LAB_FILES = readdirSync(LAB_DIR).filter((name) => name.endsWith('.json')).sort();

beforeEach(() => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  restoreProductionDefaults();
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.reset();
  useNetworkStore.getState().clearAll();
});

describe('Labs du livre FortiGate, de zero a heros', () => {
  it('every lab of the folder has its checks, and every check names a lab of the folder', () => {
    expect(LAB_FILES.length).toBeGreaterThan(0);
    expect([...LAB_FILES].sort()).toEqual(Object.keys(LAB_HEALTH).sort());
  });

  it.each(LAB_FILES)('%s imports like the Import button, without error, and works', async (file) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const topology = JSON.parse(readFileSync(join(LAB_DIR, file), 'utf8')) as TopologyExport;
    const result = await importTopology(topology);
    useNetworkStore.getState().replaceTopology(result.deviceInstances, result.connections);
    errors.mockRestore();

    expect(result.warnings, file).toEqual([]);
    expect(errors.mock.calls.map((call) => call.map(String).join(' ')), file).toEqual([]);
    const devices = new Map([...useNetworkStore.getState().deviceInstances.values()].map((device) => [device.getName(), device]));
    expect([...devices.keys()].sort(), file).toEqual(topology.devices.map((device) => device.name).sort());
    expect(useNetworkStore.getState().connections, file).toHaveLength(topology.connections.length);

    const run = await runTutorial(devices, LAB_HEALTH[file]);
    const failures = run.records
      .filter((record) => record.missing.length > 0 || record.forbidden.length > 0)
      .map((record) => `${record.step.id} @${record.step.device}: missing ${record.missing.join(' ')} forbidden ${record.forbidden.join(' ')}\n${record.command}\n${record.output}`);
    expect(failures, file).toEqual([]);
  }, 600_000);
});
