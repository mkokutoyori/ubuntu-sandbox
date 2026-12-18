import { vi } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { importTopology, type TopologyExport } from '@/store/topologySerializer';
import type { Equipment } from '@/network';
import type { TutorialRun } from '@/labs/tutorial/engine';

export const STEP_REFERENCE = /\{\{step:([a-z0-9-]+)\}\}/g;

export function bookChapters(sourceDirectory: string): { name: string; text: string }[] {
  return readdirSync(sourceDirectory).filter((name) => name.endsWith('.md')).sort().map((name) => ({ name, text: readFileSync(join(sourceDirectory, name), 'utf8') }));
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
