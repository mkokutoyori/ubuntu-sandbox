import type { DeviceType } from '@/network/core/types';
import { gunzippedText, gzippedText } from './gzippedText';
import type { TopologyExport } from './topologySerializer';

const STORAGE_PREFIX = 'ubuntu-sandbox:topology:';

export interface SavedTopologyEntry {
  name: string;
  savedAt: string;
  deviceCount: number;
  connectionCount: number;
  deviceTypes: DeviceType[];
}

function storageKey(name: string): string {
  return `${STORAGE_PREFIX}${name}`;
}

type TopologySummary = Omit<SavedTopologyEntry, 'name'>;

interface PackedTopology {
  readonly summary: TopologySummary;
  readonly gzip: string;
}

const GZIPPED_FROM_LENGTH = 1_000_000;

function summaryOf(topology: TopologyExport): TopologySummary {
  return {
    savedAt: topology.exportedAt,
    deviceCount: topology.devices?.length ?? 0,
    connectionCount: topology.connections?.length ?? 0,
    deviceTypes: [...new Set((topology.devices ?? []).map((device) => device.type))],
  };
}

export async function saveTopologyToBrowser(name: string, topology: TopologyExport): Promise<void> {
  if (!name.trim()) throw new Error('Topology name is required');
  const text = JSON.stringify(topology);
  if (text.length < GZIPPED_FROM_LENGTH) {
    localStorage.setItem(storageKey(name), text);
    return;
  }
  const packed: PackedTopology = { summary: summaryOf(topology), gzip: await gzippedText(text) };
  localStorage.setItem(storageKey(name), JSON.stringify(packed));
}

export async function loadTopologyFromBrowser(name: string): Promise<TopologyExport | null> {
  const raw = localStorage.getItem(storageKey(name));
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw) as TopologyExport | PackedTopology;
    return 'gzip' in stored ? JSON.parse(await gunzippedText(stored.gzip)) as TopologyExport : stored;
  } catch {
    return null;
  }
}

export function deleteTopologyFromBrowser(name: string): void {
  localStorage.removeItem(storageKey(name));
}

export function listSavedTopologies(): SavedTopologyEntry[] {
  const entries: SavedTopologyEntry[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith(STORAGE_PREFIX)) continue;
    const name = key.slice(STORAGE_PREFIX.length);
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    try {
      const stored = JSON.parse(raw) as TopologyExport | PackedTopology;
      entries.push({ name, ...('gzip' in stored ? stored.summary : summaryOf(stored)) });
    } catch {
      continue;
    }
  }
  entries.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  return entries;
}
