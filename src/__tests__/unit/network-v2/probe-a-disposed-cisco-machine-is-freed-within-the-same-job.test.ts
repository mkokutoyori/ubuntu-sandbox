/*
 * wan-vpn-tests.test.ts filled a 2.6 GB heap after about 60 of its 150 cases. Nothing in the simulator held the machines of the finished cases:
 * the command table of a Cisco shell sits behind a WeakRef, and an engine keeps the target of a WeakRef alive until the current job ends
 * (ECMA-262 9.10 ClearKeptObjects and 9.11 AddToKeptObjects). A suite whose cases only await settled promises never ends its job, so every table,
 * then its shell, then its router stayed. With one macrotask between two cases the same file stayed flat at 0.9 GB.
 *
 * Each case below works inside one job, without a timer, and measures the heap after a forced collection.
 * Discriminated on 0d97b7f0d: 4 of 5 cases fall (growths of 46, 75 and 78 MB for 12 rounds). The one that passes either way is the witness, the
 * table of a machine in service, built once.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { setFlagsFromString } from 'v8';
import { runInNewContext } from 'vm';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { forgetValuesInUse } from '@/lib/Reclaimable';

setFlagsFromString('--expose_gc');
const collect = runInNewContext('gc') as () => void;

const ROUNDS = 12;
const ALLOWED_GROWTH = 15_000_000;

function heapAfterCollection(): number {
  forgetValuesInUse();
  collect();
  return process.memoryUsage().heapUsed;
}

async function growthOver(round: () => Promise<void>): Promise<number> {
  for (let warm = 0; warm < 3; warm++) await round();
  const before = heapAfterCollection();
  for (let index = 0; index < ROUNDS; index++) await round();
  return heapAfterCollection() - before;
}

type WithTable = { shell: { socleTable(): object } };
const tableOf = (machine: object): object => (machine as WithTable).shell.socleTable();

beforeAll(async () => {
  await new CiscoRouter('warm').executeCommand('enable');
  EquipmentRegistry.getInstance().clear();
});

describe('a Cisco machine removed inside a job that has not ended', () => {
  it('witness: the table of a machine in service is built once', () => {
    const router = new CiscoRouter('R1');
    expect(tableOf(router)).toBe(tableOf(router));
  });

  it('a router gives its memory back when it is disposed', async () => {
    const growth = await growthOver(async () => {
      await new CiscoRouter('R1').executeCommand('enable');
      EquipmentRegistry.getInstance().clear();
    });
    expect(growth).toBeLessThan(ALLOWED_GROWTH);
  });

  it('a switch gives its memory back when it is disposed', async () => {
    const growth = await growthOver(async () => {
      await new CiscoSwitch('switch-cisco', 'S1').executeCommand('enable');
      EquipmentRegistry.getInstance().clear();
    });
    expect(growth).toBeLessThan(ALLOWED_GROWTH);
  });

  it('a VTY session gives its table back when it closes, on a router that stays', async () => {
    const router = new CiscoRouter('R1');
    const growth = await growthOver(async () => {
      const session = router.createVtyShell('admin');
      await session.execute('show version');
      session.dispose();
    });
    expect(growth).toBeLessThan(ALLOWED_GROWTH);
  });

  it('a machine brought back after its disposal rebuilds its table and answers', async () => {
    const router = new CiscoRouter('R1');
    const first = tableOf(router);
    router.dispose();
    expect(tableOf(router)).not.toBe(first);
    expect(await router.executeCommand('enable')).toBe('');
    expect(await router.executeCommand('show running-config')).toContain('hostname');
  });
});
