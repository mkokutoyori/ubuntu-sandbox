import type { DeviceType } from '@/network/core/types';
import { gunzippedText, gzippedText } from './gzippedText';
import { forgetLargeTopology, keepLargeTopology, largeTopology } from './largeTopologies';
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

interface ListedTopology {
  readonly summary: TopologySummary;
  readonly gzip?: string;
}

const LARGE_FROM_LENGTH = 1_000_000;

function isListed(stored: TopologyExport | ListedTopology): stored is ListedTopology {
  return 'summary' in stored;
}

function storedUnder(name: string): TopologyExport | ListedTopology | null {
  const raw = localStorage.getItem(storageKey(name));
  try {
    return raw === null ? null : JSON.parse(raw) as TopologyExport | ListedTopology;
  } catch {
    return null;
  }
}

function isKeptApart(stored: TopologyExport | ListedTopology | null): boolean {
  return stored !== null && isListed(stored) && stored.gzip === undefined;
}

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
  if (text.length < LARGE_FROM_LENGTH) {
    const replacesLarge = isKeptApart(storedUnder(name));
    localStorage.setItem(storageKey(name), text);
    if (replacesLarge) await forgetLargeTopology(name);
    return;
  }
  const keptApart = await keepLargeTopology(name, text).then(() => true, () => false);
  const listed: ListedTopology = { summary: summaryOf(topology), ...(keptApart ? {} : { gzip: await gzippedText(text) }) };
  localStorage.setItem(storageKey(name), JSON.stringify(listed));
}

export async function loadTopologyFromBrowser(name: string): Promise<TopologyExport | null> {
  const stored = storedUnder(name);
  if (stored === null) return null;
  if (!isListed(stored)) return stored;
  try {
    const text = stored.gzip === undefined ? await largeTopology(name) : await gunzippedText(stored.gzip);
    return text === undefined ? null : JSON.parse(text) as TopologyExport;
  } catch {
    return null;
  }
}

export function deleteTopologyFromBrowser(name: string): void {
  if (isKeptApart(storedUnder(name))) void forgetLargeTopology(name).catch(() => undefined);
  localStorage.removeItem(storageKey(name));
}

export function listSavedTopologies(): SavedTopologyEntry[] {
  const entries: SavedTopologyEntry[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith(STORAGE_PREFIX)) continue;
    const name = key.slice(STORAGE_PREFIX.length);
    const stored = storedUnder(name);
    if (stored !== null) entries.push({ name, ...(isListed(stored) ? stored.summary : summaryOf(stored)) });
  }
  entries.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  return entries;
}
