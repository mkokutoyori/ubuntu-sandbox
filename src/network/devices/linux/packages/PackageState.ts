import type { VirtualFileSystem } from '../VirtualFileSystem';
import { PACKAGE_DB, unitsOf, type InstalledPackage, type PackageEntry } from './PackageDatabase';
import { forgetPackageInfo, hasPackageInfo, writePackageInfo, type FileHash, type ShippedFile } from './PackageInfo';
import { controlFields, paragraph } from './PackageParagraph';

export const DPKG_STATUS_PATH = '/var/lib/dpkg/status';
const DPKG_STATE_DIR = '/var/lib/dpkg';

export type DpkgState = 'installed' | 'config-files';
export const DPKG_WANTS = ['install', 'hold', 'deinstall', 'purge'] as const;
export type DpkgWant = typeof DPKG_WANTS[number];

export interface DpkgRecord {
  readonly entry: PackageEntry;
  readonly want: DpkgWant;
  readonly state: DpkgState;
  readonly version: string;
  readonly conffiles: readonly FileHash[];
}

export interface PackageStateHost {
  readonly vfs: VirtualFileSystem;
  shippedFile?(path: string): ShippedFile | undefined;
  readonly serviceMgr: { hasUnitFile(name: string): boolean };
}

const STATUS_LINE = new RegExp(`^(${DPKG_WANTS.join('|')}) ok (installed|config-files)$`);

export function statusField(record: DpkgRecord): string {
  return `${record.want} ok ${record.state}`;
}

function shippedByImage(host: PackageStateHost, entry: InstalledPackage): boolean {
  const units = unitsOf(entry);
  const files = [...(entry.files ?? []), ...(entry.programFiles ?? [])];
  if (units.length === 0 && files.length === 0) return entry.installed;
  return units.every((unit) => host.serviceMgr.hasUnitFile(unit))
    && files.every((file) => host.vfs.exists(file));
}

function renderStatus(records: readonly DpkgRecord[]): string {
  return records.map((record) => `${paragraph(controlFields(record))}\n`).join('');
}

interface KnownState {
  readonly want: DpkgWant;
  readonly state: DpkgState;
  readonly version: string | undefined;
  readonly conffiles: readonly FileHash[];
}

function conffilesOf(stanza: string): FileHash[] {
  const block = /^Conffiles:\n((?: .*\n?)*)/m.exec(stanza)?.[1] ?? '';
  return [...block.matchAll(/^ (\S+) ([0-9a-f]{32})/gm)].map(([, path, hash]) => ({ path, md5: hash }));
}

function parseStatus(text: string): Map<string, KnownState> {
  const states = new Map<string, KnownState>();
  for (const stanza of text.split(/\n\s*\n/)) {
    const name = /^Package:\s*(\S+)/m.exec(stanza)?.[1];
    const status = STATUS_LINE.exec(/^Status:\s*(.+)$/m.exec(stanza)?.[1]?.trim() ?? '');
    const version = /^Version:\s*(\S+)/m.exec(stanza)?.[1];
    if (!name || status === null) continue;
    states.set(name, { want: status[1] as DpkgWant, state: status[2] as DpkgState, version, conffiles: conffilesOf(stanza) });
  }
  return states;
}

export function installedVersionIn(vfs: { readFile(path: string): string | null }, name: string): string | undefined {
  const text = vfs.readFile(DPKG_STATUS_PATH);
  const known = text == null ? undefined : parseStatus(text).get(name);
  return known?.state === 'installed' ? known.version : undefined;
}

function writeStatus(host: PackageStateHost, records: readonly DpkgRecord[]): void {
  if (!host.vfs.exists(DPKG_STATE_DIR)) host.vfs.mkdirp(DPKG_STATE_DIR, 0o755, 0, 0);
  host.vfs.writeFile(DPKG_STATUS_PATH, renderStatus(records), 0, 0, 0o022);
}

export function imagePackageRecords(host: PackageStateHost): DpkgRecord[] {
  return PACKAGE_DB
    .filter((entry) => shippedByImage(host, entry))
    .map((entry) => ({ entry, want: 'install', state: 'installed', version: entry.version, conffiles: [] }));
}

export function packageRecords(host: PackageStateHost): DpkgRecord[] {
  const text = host.vfs.readFile(DPKG_STATUS_PATH);
  if (text == null) {
    const seeded = imagePackageRecords(host).map((record) => ({ ...record, conffiles: writePackageInfo(host, record.entry) }));
    writeStatus(host, seeded);
    return seeded;
  }
  const states = parseStatus(text);
  let completed = false;
  const records = PACKAGE_DB.flatMap((entry): DpkgRecord[] => {
    const known = states.get(entry.name);
    if (known === undefined) return [];
    const record = { entry, want: known.want, state: known.state, version: known.version ?? entry.version, conffiles: known.conffiles };
    if (known.state !== 'installed' || hasPackageInfo(host.vfs, entry)) return [record];
    completed = true;
    return [{ ...record, conffiles: writePackageInfo(host, entry) }];
  });
  if (completed) writeStatus(host, records);
  return records;
}

export function packageStateOf(host: PackageStateHost, name: string): DpkgState | undefined {
  return packageRecords(host).find((record) => record.entry.name === name)?.state;
}

export function leavesConfiguration(entry: PackageEntry, conffiles: readonly FileHash[]): boolean {
  return conffiles.length > 0 || unitsOf(entry).length > 0 || (entry.postrmPurgeRemoves ?? []).length > 0;
}

export function recordPackageState(
  host: PackageStateHost, entry: PackageEntry, requested: DpkgState | undefined, version: string = entry.version,
): void {
  const known = packageRecords(host);
  const previous = known.find((record) => record.entry.name === entry.name);
  const state = requested === 'config-files' && !leavesConfiguration(entry, previous?.conffiles ?? []) ? undefined : requested;
  const others = known.filter((record) => record !== previous);
  const conffiles = state === 'installed'
    ? previous?.state === 'installed' ? previous.conffiles : writePackageInfo(host, entry)
    : requested === undefined ? [] : previous?.conffiles ?? [];
  if (state !== 'installed') forgetPackageInfo(host.vfs, entry, conffiles);
  const want: DpkgWant = state === 'config-files' ? 'deinstall' : previous?.state === 'installed' && previous.want === 'hold' ? 'hold' : 'install';
  const records = state === undefined ? others : [...others, { entry, want, state, version, conffiles }];
  const order = new Map(PACKAGE_DB.map((known, index) => [known.name, index]));
  records.sort((a, b) => (order.get(a.entry.name) ?? 0) - (order.get(b.entry.name) ?? 0));
  writeStatus(host, records);
}

export function setSelection(host: PackageStateHost, name: string, want: DpkgWant): void {
  writeStatus(host, packageRecords(host).map((record) => (record.entry.name === name ? { ...record, want } : record)));
}
