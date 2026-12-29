import { useEffect } from 'react';
import type { DeviceType } from '@/network/core/types';
import { DEVICE_CATEGORIES } from '@/network/core/deviceCatalog';
import { loadDevicePlatform } from '@/network/devices/platformLoaders';
import { idlePreloadEnabled } from '@/lazyPlatforms';
import { IdleQueue } from '@/lib/IdleQueue';
import { listSavedTopologies } from '@/store/localStorageTopology';
import { loadTopologySerializer } from '@/store/loadTopologySerializer';
import { lazyTerminalManager } from '@/terminal/lazyTerminalManager';
import { loadTerminalModal } from './loadTerminalModal';

const PLATFORMS_BY_USE: readonly DeviceType[] = ['linux-pc', 'router-cisco', 'windows-pc'];
const REHEARSED: readonly DeviceType[] = ['linux-pc', 'router-cisco', 'switch-cisco', 'windows-pc', 'linux-server'];

async function prepareWorkspace(queue: IdleQueue): Promise<void> {
  const saved = listSavedTopologies().flatMap(({ deviceTypes }) => deviceTypes);
  const offered = DEVICE_CATEGORIES.flatMap(({ devices }) => devices.map(({ type }) => type));
  const attempt = async (step: () => Promise<unknown>): Promise<void> => {
    await queue.turn();
    await step().catch(() => undefined);
  };
  for (const type of new Set([...saved, ...PLATFORMS_BY_USE, ...offered])) {
    await attempt(() => Promise.all([loadDevicePlatform(type), loadTerminalModal(), lazyTerminalManager.prepareFor(type)]));
  }
  await attempt(loadTopologySerializer);
  const rehearsed = new Set([...saved, ...REHEARSED]);
  for (const type of rehearsed) {
    await attempt(async () => {
      const [{ rehearseDevice }, useTerminal] = await Promise.all([loadTopologySerializer(), lazyTerminalManager.rehearsalFor(type)]);
      rehearseDevice(type, useTerminal);
    });
  }
  for (const type of rehearsed) {
    let reopen = (): void => undefined;
    await attempt(async () => {
      const { rehearseSave, rehearseReopening } = await loadTopologySerializer();
      const device = rehearseSave(type);
      reopen = () => rehearseReopening(device);
    });
    await attempt(async () => reopen());
  }
  let oracleSteps: Iterator<void> | undefined;
  await attempt(async () => {
    oracleSteps = (await (await import('@/adapters/oracle/OraclePlatform')).loadOraclePlatform()).rehearseFactoryDatabase();
  });
  while (oracleSteps !== undefined) {
    const steps: Iterator<void> = oracleSteps;
    oracleSteps = undefined;
    await attempt(async () => {
      if (steps.next().done !== true) oracleSteps = steps;
    });
  }
}

export function useWorkspacePreparation(): void {
  useEffect(() => {
    if (!idlePreloadEnabled()) return undefined;
    const queue = new IdleQueue();
    void prepareWorkspace(queue);
    return () => queue.stop();
  }, []);
}
