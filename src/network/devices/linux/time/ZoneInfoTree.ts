import { bytesToFileText, bytesToHex, fileTextByteLength, fileTextToBytes } from '@/crypto/encoding';
import { deferProperty } from '@/network/core/DeferredContent';
import { TimeZone } from '@/network/core/time/TimeZone';
import { LEAPSECONDS, TZDATA_ZI } from '@/network/core/time/tzdata/TzdataSource';
import { TzifRule } from '@/network/core/time/tzdata/TzifRule';
import { compileZone } from '@/network/core/time/tzdata/ZoneCompiler';
import { parseLeapSeconds, parseZoneSource, type LeapSecond, type ZoneSource } from '@/network/core/time/tzdata/ZoneSource';
import { md5 } from '@/crypto/hash/md5';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import { isInstalledZone, zoneNamedByRule } from './TimezoneDatabase';
import { ISO3166_TAB, LEAP_SECONDS_LIST, ZONE_TAB } from './ZoneTables';

export const ZONE_DIRECTORY = '/usr/share/zoneinfo';
export const LOCALTIME_PATH = '/etc/localtime';
const NEW_LOCALTIME_PATH = '/etc/.#localtime';
const TZDATA_BUILT_AT_MS = 1_793_721_600_000;
const TABLES: Readonly<Record<string, string>> = {
  'iso3166.tab': ISO3166_TAB, 'leap-seconds.list': LEAP_SECONDS_LIST, leapseconds: LEAPSECONDS, 'tzdata.zi': TZDATA_ZI, 'zone.tab': ZONE_TAB,
};

interface Leaps {
  readonly seconds: readonly LeapSecond[];
  readonly expiry: number;
}

const NO_LEAPS: Leaps = { seconds: [], expiry: Infinity };

let parsedSource: ZoneSource | null = null;
let parsedLeaps: Leaps | null = null;
const compiled = new Map<string, string>();

const untouchedTrees = new WeakSet<VirtualFileSystem>();

const zoneSource = (): ZoneSource => (parsedSource ??= parseZoneSource(TZDATA_ZI));
const leapSeconds = (): Leaps => (parsedLeaps ??= { seconds: parseLeapSeconds(LEAPSECONDS), expiry: Number(/^#expires (\d+)/m.exec(LEAPSECONDS)?.[1] ?? Infinity) });

function compiledText(name: string, tree: string): string {
  const key = tree === 'right/' ? `${tree}${name}` : name;
  const known = compiled.get(key);
  if (known !== undefined) return known;
  const { seconds, expiry } = tree === 'right/' ? leapSeconds() : NO_LEAPS;
  const text = bytesToFileText(compileZone(zoneSource().zones.get(name) ?? [], seconds, expiry));
  compiled.set(key, text);
  return text;
}

function textInUntouchedTree(path: string): string | null {
  const [, tree = '', name] = /^\/usr\/share\/zoneinfo\/(posix\/|right\/)?(.+)$/.exec(path) ?? [];
  if (name === undefined) return null;
  const { zones, links } = zoneSource();
  const zone = links.get(name) ?? name;
  return zones.has(zone) ? compiledText(zone, tree) : null;
}

function zoneFileText(vfs: VirtualFileSystem, path: string): string | null {
  if (untouchedTrees.has(vfs) && path.startsWith(`${ZONE_DIRECTORY}/`)) return textInUntouchedTree(path);
  return vfs.getType(path) === 'file' ? vfs.readFile(path, false) : null;
}

function relativeTarget(link: string, target: string): string {
  const from = link.split('/').slice(0, -1);
  const to = target.split('/');
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared++;
  return [...from.slice(shared).map(() => '..'), ...to.slice(shared)].join('/');
}

function installTree(vfs: VirtualFileSystem): void {
  const dated = (path: string): void => {
    const inode = vfs.lstat(path);
    if (inode !== null) inode.mtime = TZDATA_BUILT_AT_MS;
  };
  const { zones, links } = zoneSource();
  const directories = new Set([...zones.keys(), ...links.keys()].map((name) => name.slice(0, Math.max(name.lastIndexOf('/'), 0))));
  for (const tree of ['', 'posix/', 'right/']) {
    const root = `${ZONE_DIRECTORY}/${tree}`;
    for (const directory of directories) vfs.mkdirp(`${root}${directory}`.replace(/\/$/, ''), 0o755, 0, 0);
    for (const name of zones.keys()) {
      const text = (): string => compiledText(name, tree);
      vfs.createDeferredFileAt(`${root}${name}`, text, 0o644, 0, 0, () => fileTextByteLength(text()));
      dated(`${root}${name}`);
    }
    for (const [link, target] of links) {
      vfs.createSymlink(`${root}${link}`, relativeTarget(link, target), 0, 0);
      dated(`${root}${link}`);
    }
  }
  for (const [link, target] of [['localtime', LOCALTIME_PATH], ['posixrules', 'America/New_York']]) {
    vfs.createSymlink(`${ZONE_DIRECTORY}/${link}`, target, 0, 0);
    dated(`${ZONE_DIRECTORY}/${link}`);
  }
  for (const [name, text] of Object.entries(TABLES)) {
    vfs.createFileAt(`${ZONE_DIRECTORY}/${name}`, text, 0o644, 0, 0);
    dated(`${ZONE_DIRECTORY}/${name}`);
  }
}

export function provisionZoneInfo(vfs: VirtualFileSystem): void {
  vfs.mkdirp(ZONE_DIRECTORY, 0o755, 0, 0);
  const directory = vfs.lstat(ZONE_DIRECTORY);
  if (directory === null) return;
  untouchedTrees.add(vfs);
  deferProperty(directory, 'children', directory.children, () => {
    untouchedTrees.delete(vfs);
    installTree(vfs);
  });
}

export function linkLocaltime(vfs: VirtualFileSystem, zone: string): void {
  const target = `..${ZONE_DIRECTORY}/${zone}`;
  const link = vfs.lstat(LOCALTIME_PATH);
  if (link?.type === 'symlink' && link.target === target) return;
  vfs.createSymlink(NEW_LOCALTIME_PATH, target, 0, 0);
  vfs.rename(NEW_LOCALTIME_PATH, LOCALTIME_PATH);
}

export function zoneInFile(vfs: VirtualFileSystem, path: string): string | null {
  const text = zoneFileText(vfs, path);
  if (text === null) return null;
  const bytes = fileTextToBytes(text);
  const rule = TzifRule.parse(bytes);
  return rule === null ? null : TimeZone.withRule(`TZif:${bytesToHex(md5(bytes))}`, () => rule).name;
}

function installedZoneAt(vfs: VirtualFileSystem, path: string): string | null {
  const name = path.startsWith(`${ZONE_DIRECTORY}/`) ? path.slice(ZONE_DIRECTORY.length + 1) : '';
  return isInstalledZone(name) && (untouchedTrees.has(vfs) || vfs.exists(path)) ? name : null;
}

export function zoneOfLocaltime(vfs: VirtualFileSystem): string {
  const link = vfs.lstat(LOCALTIME_PATH);
  if (link === null) return 'UTC';
  const target = link.type === 'symlink' ? vfs.normalizePath(link.target, '/etc') : LOCALTIME_PATH;
  return installedZoneAt(vfs, target) ?? zoneInFile(vfs, target) ?? 'UTC';
}

export function zoneLinkedAsLocaltime(vfs: VirtualFileSystem): string | null {
  const link = vfs.lstat(LOCALTIME_PATH);
  if (link === null) return 'UTC';
  const name = link.type === 'symlink' ? /^(?:\.\.)?\/usr\/share\/zoneinfo\/(.+)$/.exec(link.target)?.[1] : undefined;
  return name !== undefined && vfs.getType(`${ZONE_DIRECTORY}/${name}`) === 'file' ? name : null;
}

export function zoneNamedInEnvironment(vfs: VirtualFileSystem, value: string): string {
  const text = value.replace(/^:/, '');
  if (text === '') return 'UTC';
  const path = text.startsWith('/') ? vfs.normalizePath(text) : `${ZONE_DIRECTORY}/${text}`;
  return installedZoneAt(vfs, path) ?? zoneInFile(vfs, path) ?? zoneNamedByRule(text);
}
