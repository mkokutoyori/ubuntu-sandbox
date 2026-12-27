/**
 * `networkStore.requestDevice` is what the palette and the canvas call now
 * that a device platform may still be on its way over the network.
 *
 * A first version added the device inside an async function and handed it to
 * `onAdded` one microtask later, so React rendered the addition and the
 * selection in two commits: the polite live region announced "PC1 added to
 * canvas" and replaced it at once with "PC1 selected", and a screen reader
 * heard only the second (`e2e/canvas-accessibility.spec.ts`, which clicks the
 * palette before the platforms have loaded, caught it). The addition and
 * `onAdded` must be one synchronous step whether or not the platform was
 * loaded.
 *
 * This file imports the store and nothing that registers a platform, so the
 * first case starts with an empty registry (cases run in order). Against the
 * first version two of the three cases fall — the "same synchronous step" one
 * and the failure one (that path did not exist) — and the loaded-platform
 * case passes either way, as the witness that the synchronous path is intact.
 *
 * Added with the drawing of the device at the click: on d05f5e575 nothing was
 * on the canvas between the click and the end of the construction (3,4 s
 * measured for a first Linux PC on a processor four times slower, 20 Mb/s).
 * The five cases fall there: four read `arrivingDevices`, which did not exist,
 * and "synchronously" only falls because the first one stops before the platform
 * is loaded. Here it still passes: without a screen there is no paint to wait for.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useNetworkStore } from '@/store/networkStore';
import { isDevicePlatformLoaded } from '@/network/devices/deviceBuilders';
import { Logger } from '@/network/core/Logger';

function nextMacrotask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('networkStore.requestDevice', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('adds a device whose platform is not loaded, and calls onAdded in the same synchronous step', async () => {
    expect(isDevicePlatformLoaded('linux-pc')).toBe(false);
    const store = useNetworkStore;
    let microtaskPassedSinceAdd = false;
    let added: { id: string; type: string } | null = null;
    const unsubscribe = store.subscribe((state, previous) => {
      if (state.deviceInstances.size > previous.deviceInstances.size) {
        queueMicrotask(() => { microtaskPassedSinceAdd = true; });
      }
    });

    let onAddedSawAGap = true;
    store.getState().requestDevice('linux-pc', 10, 20, (device) => {
      onAddedSawAGap = microtaskPassedSinceAdd;
      added = device;
    });
    expect(store.getState().getDevices()).toHaveLength(0);
    expect(store.getState().arrivingDevices).toMatchObject([{ type: 'linux-pc', x: 10, y: 20 }]);

    await vi.waitFor(() => expect(added).not.toBeNull(), { timeout: 60_000, interval: 20 });
    unsubscribe();

    expect(added).not.toBeNull();
    expect(added!.type).toBe('linux-pc');
    expect(store.getState().getDevices().map((device) => device.id)).toEqual([added!.id]);
    expect(onAddedSawAGap).toBe(false);
    expect(store.getState().arrivingDevices).toEqual([]);
  }, 90_000);

  it('adds synchronously once the platform is loaded', () => {
    expect(isDevicePlatformLoaded('linux-pc')).toBe(true);
    const store = useNetworkStore;
    store.getState().clearAll();
    let added = false;
    store.getState().requestDevice('linux-pc', 1, 2, () => { added = true; });
    expect(added).toBe(true);
    expect(store.getState().getDevices()).toHaveLength(1);
  });

  it('is drawn before it is built, when there is a screen to paint', async () => {
    const frames: Array<() => void> = [];
    vi.stubGlobal('requestAnimationFrame', (frame: () => void) => frames.push(frame));
    const store = useNetworkStore;
    store.getState().clearAll();
    store.getState().requestDevice('linux-pc', 3, 4);
    expect(store.getState().arrivingDevices).toMatchObject([{ type: 'linux-pc', x: 3, y: 4 }]);
    expect(store.getState().getDevices()).toHaveLength(0);
    frames.forEach((frame) => frame());
    await vi.waitFor(() => expect(store.getState().getDevices()).toHaveLength(1));
    expect(store.getState().arrivingDevices).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(store.getState().getDevices()).toHaveLength(1);
  });

  it('does not land on a canvas emptied meanwhile', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    const store = useNetworkStore;
    store.getState().clearAll();
    store.getState().requestDevice('linux-pc', 3, 4);
    store.getState().clearAll();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(store.getState().getDevices()).toHaveLength(0);
    store.getState().requestDevice('linux-pc', 3, 4);
    await vi.waitFor(() => expect(store.getState().getDevices()).toHaveLength(1));
  });

  it('reports a platform that cannot load: nothing is added, onFailed runs, the failure is logged', async () => {
    const store = useNetworkStore;
    store.getState().clearAll();
    let failure: unknown = null;
    let addedCalls = 0;
    store.getState().requestDevice('firewall-generic', 0, 0, () => { addedCalls++; }, (error) => { failure = error; });
    await nextMacrotask();

    expect(addedCalls).toBe(0);
    expect(String(failure)).toContain('Unknown device type: firewall-generic');
    expect(store.getState().getDevices()).toHaveLength(0);
    expect(store.getState().arrivingDevices).toEqual([]);
    const logged = Logger.getLogsBySource('store').filter((log) => log.event === 'device-platform-load-failed');
    expect(logged).toHaveLength(1);
    expect(logged[0].level).toBe('error');
  });
});
