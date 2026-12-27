/*
 * What the page keeps in memory. Measured in Chromium on the labs of the books (heap after a forced collection): the IPsec lab (20 machines) took
 * 229 MB, 227 MB once the canvas was cleared and 325 MB at its third import; the Oracle lab took one more database at every import and at every save.
 *
 * Causes, one block each:
 *  - a cancelled task kept its closure, so its machine, until its due time;
 *  - `replaceTopology` deregistered the machines without disposing them, and a machine that was gone could arm timers again;
 *  - the IPsec engine, the firewall NTP client and the Oracle adapters armed timers that belonged to no machine;
 *  - every export of an Oracle topology started a reference database and never stopped it;
 *  - the systemd journal: its whole file cached as text (8 MB a machine), its trailing zeros stored, and each field of each entry copied;
 *  - every FortiOS CLI context ever visited kept its table, and every Cisco shell its command table (2.3 MB a router).
 *
 * Discriminated on edf0b1ec2: 9 of 10 cases fall. The one that passes either way is the witness, the machines still on the canvas.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { setFlagsFromString } from 'v8';
import { runInNewContext } from 'vm';
import { useNetworkStore } from '@/store/networkStore';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { loadAllDevicePlatforms } from '@/network/devices/platformLoaders';
import { VirtualTimeScheduler, getDefaultScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { getOracleDatabase, getRegisteredOracleDatabase, captureOracleState } from '@/terminal/commands/database';
import { GappedBytes } from '@/network/devices/linux/journal/format/GappedBytes';
import { JournalFile, itemOf } from '@/network/devices/linux/journal/JournalFileSet';
import type { Equipment } from '@/network';
import type { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';

setFlagsFromString('--expose_gc');
const collect = runInNewContext('gc') as () => void;

async function collectGarbage(): Promise<void> {
  for (let turn = 0; turn < 4; turn++) {
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    collect();
  }
}

const store = () => useNetworkStore.getState();
const TYPES = ['linux-pc', 'linux-server', 'windows-pc', 'router-cisco', 'router-huawei', 'switch-cisco', 'switch-generic', 'firewall-fortinet'] as const;

function fillCanvas(): WeakRef<Equipment>[] {
  for (const type of TYPES) store().addDevice(type, 10, 10);
  return [...store().deviceInstances.values()].map((device) => new WeakRef(device));
}

const alive = (refs: readonly WeakRef<Equipment>[]): string[] => refs.flatMap((ref) => ref.deref()?.getType() ?? []);

beforeEach(async () => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  await loadAllDevicePlatforms();
  store().clearAll();
});

describe('a topology that is closed', () => {
  it('witness: the machines on the canvas are alive', async () => {
    const refs = fillCanvas();
    await collectGarbage();
    expect(alive(refs)).toHaveLength(TYPES.length);
  });

  it('gives its machines back when the canvas is cleared', async () => {
    const refs = fillCanvas();
    store().clearAll();
    await collectGarbage();
    expect(alive(refs)).toEqual([]);
  });

  it('gives its machines back when another topology is opened', async () => {
    const refs = fillCanvas();
    const { deviceInstances, connections } = await importTopology(JSON.parse(JSON.stringify(exportTopology('t', new Map(), []))));
    store().replaceTopology(deviceInstances, connections);
    await collectGarbage();
    expect(alive(refs)).toEqual([]);
  });

  it('leaves no timer behind, and a machine that is gone arms none', () => {
    const scheduler = getDefaultScheduler() as VirtualTimeScheduler;
    fillCanvas();
    const device = [...store().deviceInstances.values()][0] as unknown as { getScheduler(): { setInterval(fn: () => void, ms: number): unknown } };
    expect(scheduler.pendingCount()).toBeGreaterThan(0);
    store().clearAll();
    device.getScheduler().setInterval(() => undefined, 1_000);
    expect(scheduler.pendingCount()).toBe(0);
  });
});

describe('the clock', () => {
  it('a cancelled task releases what it would have run on', async () => {
    const scheduler = new VirtualTimeScheduler();
    const arm = (): WeakRef<object> => {
      const held = { size: 1 };
      scheduler.clear(scheduler.setTimeout(() => { held.size++; }, 3_600_000));
      return new WeakRef(held);
    };
    const ref = arm();
    await collectGarbage();
    expect(ref.deref()).toBeUndefined();
  });
});

describe('an Oracle server', () => {
  it('saving it starts nothing that stays, and closing it stops its database', () => {
    const scheduler = getDefaultScheduler() as VirtualTimeScheduler;
    const { id } = store().addDevice('linux-server', 10, 10);
    getOracleDatabase(id);
    const before = scheduler.pendingCount();
    captureOracleState(id);
    captureOracleState(id);
    expect(scheduler.pendingCount()).toBe(before);
    store().clearAll();
    expect(getRegisteredOracleDatabase(id)).toBeUndefined();
    expect(scheduler.pendingCount()).toBe(0);
  });
});

describe('the systemd journal', () => {
  it('stores what was written, not the zeros that follow', () => {
    const file = new Uint8Array(8 * 1024 * 1024);
    file[100_000] = 7;
    const bytes = new GappedBytes(64 * 1024);
    bytes.load(file);
    expect((bytes as unknown as { dense: Uint8Array }).dense.length).toBeLessThan(200_000);
    expect(bytes.capacity).toBe(file.length);
    expect(bytes.u8(100_000)).toBe(7);
    expect(bytes.u32(7_000_000)).toBe(0);
    bytes.ensure(5_000_004);
    bytes.setU32(5_000_000, 42);
    expect(bytes.slice(5_000_000, 4)).toEqual(Uint8Array.from([42, 0, 0, 0]));
  });

  it('two entries share the fields they have in common', () => {
    const id = '0123456789abcdef0123456789abcdef';
    const file = new JournalFile({ path: '/var/log/journal/x/system.journal', fileId: id, seqnumId: id, machineId: id });
    const first = file.append([itemOf('_HOSTNAME', 'moulin'), itemOf('MESSAGE', 'un')], 1, 1, 1, id);
    const second = file.append([itemOf('_HOSTNAME', 'moulin'), itemOf('MESSAGE', 'deux')], 2, 2, 2, id);
    const host = (record: typeof first) => record.fields.find(([name]) => name === '_HOSTNAME');
    expect(host(second)).toBe(host(first));
    expect(second.fields.map(([name, value]) => `${name}=${new TextDecoder().decode(value)}`)).toContain('MESSAGE=deux');
  });
});

describe('the command tables', () => {
  it('a FortiGate keeps the tables of its last contexts only', async () => {
    const { id } = store().addDevice('firewall-fortinet', 10, 10);
    const firewall = store().deviceInstances.get(id) as FortiGate;
    for (let index = 0; index < 20; index++) {
      for (const line of ['config firewall address', `edit A${index}`, `set subnet 10.0.${index}.0 255.255.255.0`, 'next', 'end']) await firewall.executeCommand(line);
    }
    const { socle } = (firewall as unknown as { shellInstance: { socle: { cache: Map<string, unknown> } } }).shellInstance;
    expect(socle.cache.size).toBeLessThanOrEqual(6);
    expect(await firewall.executeCommand('show firewall address')).toContain('10.0.19.0 255.255.255.0');
  });

  it('a Cisco router rebuilds its table when it needs it again', async () => {
    const { id } = store().addDevice('router-cisco', 10, 10);
    const router = store().deviceInstances.get(id)!;
    const table = (): WeakRef<object> => new WeakRef((router as unknown as { shell: { socleTable(): object } }).shell.socleTable());
    const first = table();
    for (let index = 0; index < 4; index++) store().addDevice('router-cisco', 10, 10);
    await collectGarbage();
    expect(first.deref()).toBeUndefined();
    await router.executeCommand('enable');
    await router.executeCommand('configure terminal');
    await router.executeCommand('ip domain-name moulins.example');
    await router.executeCommand('end');
    expect(await router.executeCommand('show running-config')).toContain('ip domain-name moulins.example');
  });
});
