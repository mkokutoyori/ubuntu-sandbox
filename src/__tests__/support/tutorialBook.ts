import { vi } from 'vitest';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import type { Equipment } from '@/network';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { restoreProductionDefaults } from './productionDefaults';
import type { TutorialRun } from '@/labs/tutorial/engine';

export const STEP_REFERENCE = /\{\{step:([a-z0-9-]+)\}\}/g;

export function bookChapters(sourceDirectory: string): { name: string; text: string }[] {
  return readdirSync(sourceDirectory).filter((name) => name.endsWith('.md')).sort().map((name) => ({ name, text: readFileSync(join(sourceDirectory, name), 'utf8') }));
}

export function blankCanvas(): void {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.reset();
  useNetworkStore.getState().clearAll();
}

export function openBookAt(epochMs: number): void {
  const clock = new VirtualTimeScheduler();
  clock.setEpochOrigin(epochMs);
  __setDefaultScheduler(clock);
  restoreProductionDefaults();
  blankCanvas();
}

export function exportCanvas(projectName: string, file: string, options: Parameters<typeof exportTopology>[3] = {}): void {
  const { deviceInstances, connections } = useNetworkStore.getState();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(exportTopology(projectName, deviceInstances, connections, options), null, 2)}\n`);
}

export async function openedLikeTheImportButton(file: string): Promise<{ devices: Map<string, Equipment>; topology: TopologyExport; warnings: string[]; errors: string[] }> {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const topology = JSON.parse(readFileSync(file, 'utf8')) as TopologyExport;
  const result = await importTopology(topology);
  useNetworkStore.getState().replaceTopology(result.deviceInstances, result.connections);
  errors.mockRestore();
  const devices = new Map([...useNetworkStore.getState().deviceInstances.values()].map((device) => [device.getName(), device]));
  return { devices, topology, warnings: result.warnings, errors: errors.mock.calls.map((call) => call.map(String).join(' ')) };
}

export function stepFailures(run: TutorialRun): string[] {
  return run.records
    .filter((record) => record.missing.length > 0 || record.forbidden.length > 0)
    .map((record) => `${record.step.id} @${record.step.device}: missing ${record.missing.join(' ')} forbidden ${record.forbidden.join(' ')}\n${record.command}\n${record.output}`);
}
