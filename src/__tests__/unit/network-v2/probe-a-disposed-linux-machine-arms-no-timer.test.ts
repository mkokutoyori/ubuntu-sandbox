/*
 * linux-lan-sftp-suite.test.ts filled a 2.3 GB heap at the end of its 255 cases: 4 MB more a case, with or without a macrotask between them.
 * chronyd resolves the pools of its configuration in a microtask after the boot. A machine disposed before that microtask still started the
 * lookup, which armed two DNS timers, then a retry of 28 s that doubles and comes back for ever: the scheduler held the machine, and through
 * its cables every machine of its topology.
 *
 * Discriminated on 69e6879c9: 4 of 6 cases fall. The two that pass either way are the witnesses: a machine in service keeps its timers, and
 * its chronyd still looks its pools up.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { setFlagsFromString } from 'v8';
import { runInNewContext } from 'vm';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { RealTimeScheduler, VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

setFlagsFromString('--expose_gc');
const collect = runInNewContext('gc') as () => void;

const MACHINES = {
  'a Linux PC': () => new LinuxPC('linux-pc', 'PC1', 0, 0),
  'a Linux server': () => new LinuxServer('linux-server', 'SRV1', 0, 0),
} as const;

const turn = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 5); });

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

describe.each(Object.entries(MACHINES))('%s', (_name, build) => {
  it('witness: in service, it has timers and its chronyd looks its pools up', async () => {
    build();
    const before = clock.pendingCount();
    await turn();
    expect(before).toBeGreaterThan(0);
    expect(clock.pendingCount()).toBeGreaterThan(before);
  });

  it('disposed right after its boot, it arms no timer', async () => {
    build();
    EquipmentRegistry.getInstance().clear();
    await turn();
    expect(clock.pendingCount()).toBe(0);
  });

  it('disposed right after its boot, it is given back', async () => {
    __setDefaultScheduler(new RealTimeScheduler());
    const reference = (() => new WeakRef(build()))();
    EquipmentRegistry.getInstance().clear();
    for (let round = 0; round < 3; round++) {
      await turn();
      collect();
    }
    expect(reference.deref()).toBeUndefined();
  });
});
