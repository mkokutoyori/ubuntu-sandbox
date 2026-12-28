import { useEffect } from 'react';
import type { DeviceType } from '@/network/core/types';
import { DEVICE_CATEGORIES } from '@/network/core/deviceCatalog';
import { loadDevicePlatform } from '@/network/devices/platformLoaders';
import { idlePreloadEnabled } from '@/lazyPlatforms';
import { listSavedTopologies } from '@/store/localStorageTopology';
import { loadTopologySerializer } from '@/store/loadTopologySerializer';
import { lazyTerminalManager } from '@/terminal/lazyTerminalManager';
import { loadTerminalModal } from './loadTerminalModal';

const PLATFORMS_BY_USE: readonly DeviceType[] = ['linux-pc', 'router-cisco', 'windows-pc'];
const REHEARSED: readonly DeviceType[] = ['linux-pc', 'router-cisco', 'switch-cisco', 'windows-pc'];
const IDLE_DEADLINE_MS = 1_000;
const FALLBACK_DELAY_MS = 200;

class IdleQueue {
  private cancelPending: (() => void) | null = null;
  private stopped = false;

  turn(): Promise<void> {
    return new Promise((resolve) => {
      if (this.stopped) return;
      if (typeof globalThis.requestIdleCallback === 'function') {
        const handle = globalThis.requestIdleCallback(() => resolve(), { timeout: IDLE_DEADLINE_MS });
        this.cancelPending = () => globalThis.cancelIdleCallback(handle);
        return;
      }
      const handle = setTimeout(resolve, FALLBACK_DELAY_MS);
      this.cancelPending = () => clearTimeout(handle);
    });
  }

  stop(): void {
    this.stopped = true;
    this.cancelPending?.();
  }
}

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
  for (const type of new Set([...saved, ...REHEARSED])) {
    await attempt(async () => {
      const [{ rehearseDevice }, useTerminal] = await Promise.all([loadTopologySerializer(), lazyTerminalManager.rehearsalFor(type)]);
      rehearseDevice(type, useTerminal);
    });
  }
  await attempt(async () => (await import('@/adapters/oracle/OraclePlatform')).loadOraclePlatform());
}

export function useWorkspacePreparation(): void {
  useEffect(() => {
    if (!idlePreloadEnabled()) return undefined;
    const queue = new IdleQueue();
    void prepareWorkspace(queue);
    return () => queue.stop();
  }, []);
}
