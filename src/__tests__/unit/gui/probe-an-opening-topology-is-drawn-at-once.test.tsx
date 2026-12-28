/** @vitest-environment jsdom */

/*
 * Probe — what the canvas shows between the click on Open (or Import) and the end of the construction of the machines.
 *
 * On 6a73db6a4 nothing: the canvas stayed as it was, empty or with the former topology, for as long as the machines took to build (a second for six
 * machines, several for the labs of the Syslog book). The devices and the cables of the file are now drawn first, dimmed like a device asked from the
 * palette, and the construction starts after the paint. Four cases fall there; the fourth of the file passes on both sides: once built, the machines are
 * on the canvas and nothing of the drawing remains.
 *
 * The sixth case falls there too. React 18 renews what a page element remembers of its properties only when one of its attributes changes: a canvas moved
 * once, then emptied, held every machine it had drawn (35 MB for the IPsec book); a first version of the drawing did the same without any move.
 */
import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@/network/devices/platforms/ciscoPlatform';
import { NetworkCanvas } from '@/components/network/NetworkCanvas';
import { Equipment } from '@/network/equipment/Equipment';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { useNetworkStore } from '@/store/networkStore';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';

function twoRouters(): TopologyExport {
  const store = useNetworkStore.getState();
  const left = store.addDevice('router-cisco', 100, 100);
  const right = store.addDevice('router-cisco', 400, 100);
  store.addConnection(left.id, 'GigabitEthernet0/0', right.id, 'GigabitEthernet0/0', 'ethernet');
  store.updateDevice(left.id, { name: 'R-PARIS' });
  store.updateDevice(right.id, { name: 'R-DOUALA' });
  const { deviceInstances, connections } = useNetworkStore.getState();
  const topology = JSON.parse(JSON.stringify(exportTopology('deux', deviceInstances, connections))) as TopologyExport;
  store.clearAll();
  return topology;
}

const arriving = (): string[] => [...document.querySelectorAll('[data-arriving-device]')].map((card) => card.lastElementChild?.textContent ?? '');

function machinesHeldByThePage(): number {
  const held = new Set<Equipment>();
  const seen = new Set<unknown>();
  const visit = (value: unknown): void => {
    if (typeof value !== 'object' || value === null || value instanceof Node || seen.has(value)) return;
    seen.add(value);
    if (value instanceof Equipment) held.add(value);
    else for (const [name, inner] of Object.entries(value)) if (name !== '_owner') visit(inner);
  };
  for (const element of document.querySelectorAll('*')) {
    for (const [name, value] of Object.entries(element)) if (name.startsWith('__reactProps$')) visit(value);
  }
  return held.size;
}

describe('an opening topology is drawn at once', () => {
  beforeEach(() => { useNetworkStore.getState().clearAll(); });

  it('asks for the drawing before it builds the first machine', async () => {
    const topology = twoRouters();
    const known = vi.fn((_: TopologyExport) => Promise.resolve(expect(EquipmentRegistry.getInstance().getAll()).toHaveLength(0)));
    const { deviceInstances } = await importTopology(topology, known);
    expect(known).toHaveBeenCalledExactlyOnceWith(topology);
    expect(deviceInstances.size).toBe(2);
  });

  it('does not draw a file that is not a topology', async () => {
    const drawn = vi.fn();
    await expect(importTopology({ version: 7 } as unknown as TopologyExport, drawn)).rejects.toThrow('Invalid topology file');
    expect(drawn).not.toHaveBeenCalled();
    await importTopology(twoRouters(), drawn);
    expect(drawn).toHaveBeenCalledTimes(1);
  });

  it('shows the devices under their name, and their cable', async () => {
    const topology = twoRouters();
    render(<NetworkCanvas />);
    await act(() => useNetworkStore.getState().drawOpeningTopology(topology));
    expect(arriving()).toEqual(['R-PARIS', 'R-DOUALA']);
    expect(document.querySelectorAll('path[data-arriving-cable][d]')).toHaveLength(1);
  });

  it('gives its place to the topology once it is built', async () => {
    const topology = twoRouters();
    render(<NetworkCanvas />);
    await act(async () => {
      const { deviceInstances, connections } = await importTopology(topology, useNetworkStore.getState().drawOpeningTopology);
      useNetworkStore.getState().replaceTopology(deviceInstances, connections);
    });
    expect(arriving()).toEqual([]);
    expect(document.querySelectorAll('[data-device-id]')).toHaveLength(2);
  });

  it('hides the former topology meanwhile, and gives it back when the opening fails', async () => {
    const topology = twoRouters();
    useNetworkStore.getState().addDevice('router-cisco', 50, 50);
    render(<NetworkCanvas />);
    expect(document.querySelectorAll('[data-device-id]')).toHaveLength(1);
    await act(() => useNetworkStore.getState().drawOpeningTopology(topology));
    expect(document.querySelectorAll('[data-device-id]')).toHaveLength(0);
    act(() => useNetworkStore.getState().endOpening());
    expect(document.querySelectorAll('[data-device-id]')).toHaveLength(1);
    expect(arriving()).toEqual([]);
    expect(screen.queryByText('R-PARIS')).toBeNull();
  });

  it('holds none of its machines once it is emptied, opened or moved', async () => {
    const topology = twoRouters();
    render(<NetworkCanvas />);
    await act(async () => {
      const { deviceInstances, connections } = await importTopology(topology, useNetworkStore.getState().drawOpeningTopology);
      useNetworkStore.getState().replaceTopology(deviceInstances, connections);
    });
    act(() => useNetworkStore.getState().setPan(12, 34));
    expect(machinesHeldByThePage()).toBe(2);
    act(() => useNetworkStore.getState().clearAll());
    expect(machinesHeldByThePage()).toBe(0);
  });
});
