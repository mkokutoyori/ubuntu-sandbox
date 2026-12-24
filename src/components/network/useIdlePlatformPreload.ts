import { useEffect } from 'react';
import type { DeviceType } from '@/network/core/types';
import { loadDevicePlatform } from '@/network/devices/platformLoaders';
import { idlePreloadEnabled } from '@/lazyPlatforms';
import { listSavedTopologies } from '@/store/localStorageTopology';
import { loadTopologySerializer } from '@/store/loadTopologySerializer';

const PRELOADED_WHEN_IDLE: readonly DeviceType[] = ['linux-pc'];
const IDLE_DEADLINE_MS = 3_000;
const FALLBACK_DELAY_MS = 1_500;

class IdleQueue {
  private cancelPending: (() => void) | null = null;
  private stopped = false;

  next(task: () => void): void {
    if (this.stopped) return;
    if (typeof globalThis.requestIdleCallback === 'function') {
      const handle = globalThis.requestIdleCallback(task, { timeout: IDLE_DEADLINE_MS });
      this.cancelPending = () => globalThis.cancelIdleCallback(handle);
      return;
    }
    const handle = setTimeout(task, FALLBACK_DELAY_MS);
    this.cancelPending = () => clearTimeout(handle);
  }

  stop(): void {
    this.stopped = true;
    this.cancelPending?.();
  }
}

async function prepareSavedTopologies(queue: IdleQueue): Promise<void> {
  const types = new Set(listSavedTopologies().flatMap(({ deviceTypes }) => deviceTypes));
  if (types.size === 0) return;
  const [{ rehearseDevice }] = await Promise.all([loadTopologySerializer(), ...[...types].map((type) => loadDevicePlatform(type))]);
  const waiting = [...types];
  const rehearseNext = (): void => {
    const type = waiting.shift();
    if (type === undefined) return;
    rehearseDevice(type);
    queue.next(rehearseNext);
  };
  queue.next(rehearseNext);
}

export function useIdlePlatformPreload(types: readonly DeviceType[] = PRELOADED_WHEN_IDLE): void {
  useEffect(() => {
    if (!idlePreloadEnabled()) return undefined;
    const queue = new IdleQueue();
    queue.next(() => {
      for (const type of types) loadDevicePlatform(type).catch(() => undefined);
      prepareSavedTopologies(queue).catch(() => undefined);
    });
    return () => queue.stop();
  }, [types]);
}
