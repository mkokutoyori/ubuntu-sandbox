import type { VirtualFileSystem } from '../VirtualFileSystem';
import { fnmatch } from '../fs/Glob';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { Streams, type CoreutilsRun } from '../coreutils/CoreutilsKit';
import type { DpkgRecord, DpkgWant } from './PackageState';
import type { PackageEntry } from './PackageDatabase';
import { controlFields, paragraph } from './PackageParagraph';
import {
  DPKG_INFO_DIRECTORY, infoFilePath, listedPaths, md5OfText, NATIVE_ARCHITECTURE, packageDisplayName, packagedHashes,
} from './PackageInfo';
import { DpkgUsageError, parseDpkgOptions, parsePackageSpecifier, type DpkgOption, type PackageSpecifier } from './DpkgOptions';

export const DPKG_VERSION = '1.21.1';
export const DPKG_QUERY = 'dpkg-query';

export interface DpkgDatabase {
  readonly records: readonly DpkgRecord[];
  readonly vfs: VirtualFileSystem;
  readonly userFiles: VirtualFileSystem;
}

const QUERY_HELP = 'Use --help for help about querying packages.';
const DEFAULT_SHOW_FORMAT = '${binary:Package}\\t${Version}\\n';
const PATTERN_CHARACTERS = /[*[?\\]/;
const NEVER_INSTALLED = '<none>';
const NO_DESCRIPTION = '(no description available)';

const LEGEND = [
  'Desired=Unknown/Install/Remove/Purge/Hold',
  '| Status=Not/Inst/Conf-files/Unpacked/halF-conf/Half-inst/trig-aWait/Trig-pend',
  '|/ Err?=(none)/Reinst-required (Status,Err: uppercase=bad)',
];

interface Listed {
  readonly name: string;
  readonly display: string;
  readonly record: DpkgRecord | null;
}

const WANT_LETTER: Readonly<Record<DpkgWant, string>> = { install: 'i', hold: 'h', deinstall: 'r', purge: 'p' };

function abbreviation(record: DpkgRecord | null): string {
  if (record === null) return 'un ';
  return `${WANT_LETTER[record.want]}${record.state === 'installed' ? 'i' : 'c'} `;
}

function dependencyNames(record: DpkgRecord): string[] {
  return controlFields(record)
    .filter(([name]) => name === 'Depends' || name === 'Pre-Depends')
    .flatMap(([, value]) => value.split(/[,|]/).map((part) => part.trim().split(/[\s:(]/)[0]))
    .filter((name) => name !== '');
}

export function findRecord(db: DpkgDatabase, specifier: PackageSpecifier): DpkgRecord | null {
  const record = db.records.find((known) => known.entry.name === specifier.name);
  if (record === undefined) return null;
  const { architecture } = specifier;
  return architecture === null || architecture === NATIVE_ARCHITECTURE || architecture === record.entry.arch ? record : null;
}

function specifierText(specifier: PackageSpecifier): string {
  return specifier.architecture === null || specifier.architecture === NATIVE_ARCHITECTURE
    ? specifier.name : `${specifier.name}:${specifier.architecture}`;
}

function known(db: DpkgDatabase): Listed[] {
  const byName = new Map<string, Listed>();
  for (const record of db.records) {
    byName.set(record.entry.name, { name: record.entry.name, display: packageDisplayName(record.entry), record });
  }
  for (const record of db.records) {
    for (const name of dependencyNames(record)) {
      if (!byName.has(name)) byName.set(name, { name, display: name, record: null });
    }
  }
  return [...byName.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function matching(db: DpkgDatabase, patterns: readonly string[], streams: Streams): { chosen: Listed[]; missing: () => void } {
  const all = known(db);
  if (patterns.length === 0) return { chosen: all.filter((item) => item.record !== null), missing: () => undefined };
  const matches = (pattern: string, item: Listed): boolean => {
    const colon = pattern.indexOf(':');
    if (colon < 0) return fnmatch(pattern, item.name);
    const architecture = item.record?.entry.arch;
    return architecture !== undefined && fnmatch(pattern.slice(0, colon), item.name) && fnmatch(pattern.slice(colon + 1), architecture);
  };
  return {
    chosen: all.filter((item) => patterns.some((pattern) => matches(pattern, item))),
    missing: () => {
      for (const pattern of patterns) {
        if (all.some((item) => matches(pattern, item))) continue;
        streams.diagnostic(`${DPKG_QUERY}: no packages found matching ${pattern}`);
        streams.exitCode = 1;
      }
    },
  };
}

function listPackages(db: DpkgDatabase, patterns: readonly string[], streams: Streams): void {
  const { chosen, missing } = matching(db, patterns, streams);
  if (chosen.length > 0) {
    const rows = chosen.map(({ display, record }) => ({
      flags: abbreviation(record), name: display, version: record?.version ?? NEVER_INSTALLED,
      arch: record?.entry.arch ?? NEVER_INSTALLED, summary: record?.entry.summary ?? NO_DESCRIPTION,
    }));
    const width = (least: number, texts: readonly string[]): number => Math.max(least, ...texts.map((text) => text.length));
    const widths = {
      name: width(14, rows.map((row) => row.name)), version: width(12, rows.map((row) => row.version)),
      arch: width(12, rows.map((row) => row.arch)), summary: width(33, rows.map((row) => row.summary)),
    };
    const line = (flags: string, name: string, version: string, arch: string, summary: string): string =>
      `${flags} ${padToWidth(name, widths.name)} ${padToWidth(version, widths.version)} ${padToWidth(arch, widths.arch)} ${summary}\n`;
    streams.stdout(`${LEGEND.join('\n')}\n`);
    streams.stdout(line('||/', 'Name', 'Version', 'Architecture', 'Description'));
    streams.stdout(`+++-${[widths.name, widths.version, widths.arch, widths.summary].map((size) => '='.repeat(size)).join('-')}\n`);
    for (const row of rows) streams.stdout(line(row.flags, row.name, row.version, row.arch, row.summary));
  }
  missing();
}

function trimmedPath(path: string): string {
  let text = path;
  for (;;) {
    const shorter = text.replace(/\/+$/, '').replace(/\/\.$/, '');
    if (shorter === text) return text;
    text = shorter;
  }
}

function searchFiles(db: DpkgDatabase, patterns: readonly string[], streams: Streams): void {
  if (patterns.length === 0) throw new DpkgUsageError('--search needs at least one file name pattern argument');
  const owners = new Map<string, string[]>();
  for (const { entry } of [...db.records].sort((a, b) => (a.entry.name < b.entry.name ? -1 : 1))) {
    for (const path of listedPaths(db.vfs, entry)) owners.set(path, [...(owners.get(path) ?? []), packageDisplayName(entry)]);
  }
  const paths = [...owners.keys()].sort();
  for (const word of patterns) {
    const pattern = word === '' || '*[?/'.includes(word[0]) ? word : `*${word}*`;
    const found = PATTERN_CHARACTERS.test(pattern) ? paths.filter((path) => fnmatch(pattern, path)) : [trimmedPath(pattern)].filter((path) => owners.has(path));
    if (found.length === 0) {
      streams.diagnostic(`${DPKG_QUERY}: no path found matching pattern ${pattern}`);
      streams.exitCode = 1;
    }
    for (const path of found) streams.stdout(`${owners.get(path)!.join(', ')}: ${path}\n`);
  }
}

function printStatus(db: DpkgDatabase, names: readonly string[], streams: Streams): void {
  if (names.length === 0) {
    streams.stdout(db.records.map((record) => `${paragraph(controlFields(record))}\n`).join(''));
    return;
  }
  names.forEach((name, index) => {
    const specifier = parsePackageSpecifier('status', name);
    const record = findRecord(db, specifier);
    if (record === null) {
      streams.diagnostic(`${DPKG_QUERY}: package '${specifierText(specifier)}' is not installed and no information is available`);
      streams.exitCode = 1;
    } else {
      streams.stdout(paragraph(controlFields(record)));
    }
    if (index + 1 < names.length) streams.stdout('\n');
  });
  if (streams.exitCode !== 0) streams.diagnostic('Use dpkg --info (= dpkg-deb --info) to examine archive files.');
}

function printAvailable(names: readonly string[], streams: Streams): void {
  names.forEach((name, index) => {
    const specifier = parsePackageSpecifier('print-avail', name);
    streams.diagnostic(`${DPKG_QUERY}: package '${specifierText(specifier)}' is not available`);
    streams.exitCode = 1;
    if (index + 1 < names.length) streams.stdout('\n');
  });
}

function listFiles(db: DpkgDatabase, names: readonly string[], streams: Streams): void {
  if (names.length === 0) throw new DpkgUsageError('--listfiles needs at least one package name argument');
  names.forEach((name, index) => {
    const specifier = parsePackageSpecifier('listfiles', name);
    const record = findRecord(db, specifier);
    if (record === null) {
      streams.diagnostic(`${DPKG_QUERY}: package '${specifierText(specifier)}' is not installed`);
      streams.exitCode = 1;
    } else {
      const paths = listedPaths(db.vfs, record.entry);
      streams.stdout(paths.length === 0
        ? `Package '${packageDisplayName(record.entry)}' does not contain any files (!)\n` : `${paths.join('\n')}\n`);
    }
    if (index + 1 < names.length) streams.stdout('\n');
  });
  if (streams.exitCode !== 0) streams.diagnostic('Use dpkg --contents (= dpkg-deb --contents) to list archive files contents.');
}

type FormatNode = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'field'; readonly name: string; readonly width: number };

class ShowFormatError extends Error {}

const FORMAT_ESCAPES: Readonly<Record<string, string>> = { n: '\n', t: '\t', r: '\r' };
const WIDEST_FIELD = 2 ** 31 - 1;

function parseShowFormat(format: string): FormatNode[] {
  if (format === '') throw new ShowFormatError('may not be empty string');
  const nodes: FormatNode[] = [];
  let rest = format;
  while (rest !== '') {
    if (!rest.startsWith('${')) {
      const next = rest.indexOf('${', 1);
      const text = next < 0 ? rest : rest.slice(0, next);
      nodes.push({ kind: 'text', text: text.replace(/\\(.)/gs, (_, char: string) => FORMAT_ESCAPES[char] ?? char) });
      rest = rest.slice(text.length);
      continue;
    }
    const end = rest.indexOf('}');
    if (end < 0) throw new ShowFormatError('missing closing brace');
    const body = rest.slice(2, end);
    const separator = body.indexOf(';');
    const widthText = separator < 0 ? '' : body.slice(separator + 1);
    const digits = /^\s*[+-]?\d+/.exec(widthText)?.[0] ?? '';
    if (digits !== widthText) throw new ShowFormatError(`invalid character '${widthText[digits.length]}' in field width`);
    const width = Number(digits);
    if (Math.abs(width) > WIDEST_FIELD) throw new ShowFormatError('field width is out of range');
    nodes.push({ kind: 'field', name: separator < 0 ? body : body.slice(0, separator), width });
    rest = rest.slice(end + 1);
  }
  return nodes;
}

function sourceOf(record: DpkgRecord): { name: string; version: string } {
  const source = controlFields(record).find(([name]) => name === 'Source')?.[1];
  const parts = /^(\S+)(?:\s+\((.*)\))?$/.exec(source ?? record.entry.name);
  return { name: parts?.[1] ?? record.entry.name, version: parts?.[2] ?? record.version };
}

function virtualField(db: DpkgDatabase, item: Listed, name: string): string | null {
  const { record } = item;
  switch (name.toLowerCase()) {
    case 'binary:package': return item.display;
    case 'binary:synopsis': case 'binary:summary': return record?.entry.summary ?? NO_DESCRIPTION;
    case 'db:status-abbrev': return abbreviation(record);
    case 'db:status-want': return record === null ? 'unknown' : record.want;
    case 'db:status-status': return record === null ? 'not-installed' : record.state;
    case 'db:status-eflag': return 'ok';
    case 'db-fsys:files': return record === null ? '' : listedPaths(db.vfs, record.entry).map((path) => ` ${path}\n`).join('');
    case 'db-fsys:last-modified': {
      const inode = record === null ? null : db.vfs.lstat(infoFilePath(record.entry, 'list'));
      return inode ? String(Math.floor(inode.mtime / 1000)) : '';
    }
    case 'source:package': return record === null ? '' : sourceOf(record).name;
    case 'source:version': return record === null ? '' : sourceOf(record).version;
    case 'source:upstream-version': return record === null ? '' : sourceOf(record).version.replace(/^\d+:/, '').replace(/-[^-]*$/, '');
    default: return null;
  }
}

function fieldValue(db: DpkgDatabase, item: Listed, name: string): string {
  const fields: ReadonlyArray<readonly [string, string]> = item.record === null
    ? [['Package', item.name], ['Status', 'unknown ok not-installed']] : controlFields(item.record);
  const own = fields.find(([field]) => field.toLowerCase() === name.toLowerCase());
  return own?.[1].replace(/^\n/, '') ?? virtualField(db, item, name) ?? '';
}

function shown(db: DpkgDatabase, item: Listed, nodes: readonly FormatNode[]): string {
  return nodes.map((node) => {
    if (node.kind === 'text') return node.text;
    const value = fieldValue(db, item, node.name);
    if (node.width === 0) return value;
    return node.width < 0 ? value.padEnd(-node.width).slice(0, -node.width) : value.padStart(node.width).slice(0, node.width);
  }).join('');
}

function showPackages(db: DpkgDatabase, patterns: readonly string[], format: string, streams: Streams): void {
  let nodes: FormatNode[];
  try {
    nodes = parseShowFormat(format);
  } catch (error) {
    if (!(error instanceof ShowFormatError)) throw error;
    streams.diagnostic(`${DPKG_QUERY}: error in show format: ${error.message}`);
    streams.exitCode = 1;
    return;
  }
  const { chosen, missing } = matching(db, patterns, streams);
  for (const item of chosen) streams.stdout(shown(db, item, nodes));
  missing();
}

class DpkgFatalError extends Error {}

function installedEntry(db: DpkgDatabase, action: string, name: string): PackageEntry {
  const specifier = parsePackageSpecifier(action, name);
  const record = findRecord(db, specifier);
  if (record === null) throw new DpkgFatalError(`package '${specifierText(specifier)}' is not installed`);
  return record.entry;
}

const INTERNAL_INFO_TYPES = new Set(['list', 'conffiles']);

function controlTypes(db: DpkgDatabase, entry: PackageEntry): string[] {
  const prefix = `${packageDisplayName(entry)}.`;
  return (db.vfs.listDirectory(DPKG_INFO_DIRECTORY) ?? []).map((file) => file.name)
    .filter((name) => name.startsWith(prefix)).map((name) => name.slice(prefix.length))
    .filter((type) => !type.includes('.') && !INTERNAL_INFO_TYPES.has(type));
}

function checkedType(type: string): string {
  const wrong = [...'/.'].find((char) => type.includes(char));
  if (wrong !== undefined) throw new DpkgUsageError(`control file contains ${wrong}`);
  return type;
}

function controlPath(db: DpkgDatabase, words: readonly string[], streams: Streams): void {
  if (words.length === 0) throw new DpkgUsageError('--control-path needs at least one package name argument');
  if (words.length > 2) throw new DpkgUsageError('--control-path takes at most two arguments');
  const wanted = words[1] === undefined ? null : checkedType(words[1]);
  const entry = installedEntry(db, 'control-path', words[0]);
  for (const type of controlTypes(db, entry)) {
    if (wanted === null || wanted === type) streams.stdout(`${infoFilePath(entry, type)}\n`);
  }
}

function controlList(db: DpkgDatabase, words: readonly string[], streams: Streams): void {
  if (words.length !== 1) throw new DpkgUsageError('--control-list takes one package name argument');
  for (const type of controlTypes(db, installedEntry(db, 'control-list', words[0]))) streams.stdout(`${type}\n`);
}

function controlShow(db: DpkgDatabase, words: readonly string[], streams: Streams): void {
  if (words.length !== 2) throw new DpkgUsageError('--control-show takes exactly two arguments');
  const type = checkedType(words[1]);
  const content = db.vfs.readFile(infoFilePath(installedEntry(db, 'control-show', words[0]), type));
  if (content === null) throw new DpkgFatalError(`control file '${type}' does not exist`);
  streams.stdout(content);
}

export function verifyPackage(db: DpkgDatabase, record: DpkgRecord, streams: Streams): void {
  const conffiles = new Map(record.conffiles.map((file) => [file.path, file.md5]));
  const hashes = new Map([...packagedHashes(db.vfs, record.entry).map((file) => [file.path, file.md5] as const), ...conffiles]);
  const isCarried = (path: string): boolean => hashes.has(path) || [...hashes.keys()].some((known) => known.startsWith(`${path}/`));
  for (const path of listedPaths(db.vfs, record.entry)) {
    const mark = conffiles.has(path) ? 'c' : ' ';
    const inode = db.userFiles.lstat(path);
    if (inode === null) {
      if (!isCarried(path)) continue;
      const denied = db.vfs.lstat(path) !== null;
      streams.stdout(`missing   ${mark} ${path}${denied ? ' (Permission denied)' : ''}\n`);
      continue;
    }
    const expected = hashes.get(path);
    if (expected === undefined) continue;
    const irregular = inode.type !== 'file';
    const content = db.userFiles.readFile(path);
    if (!irregular && content !== null && md5OfText(content) === expected) continue;
    const digest = content === null ? '?' : md5OfText(content) === expected ? '.' : '5';
    streams.stdout(`?${irregular ? 'M' : '?'}${digest}?????? ${mark} ${path}\n`);
  }
}

export const QUERY_ACTIONS: readonly DpkgOption[] = [
  { long: 'listfiles', short: 'L', action: true }, { long: 'status', short: 's', action: true },
  { long: 'print-avail', short: 'p', action: true }, { long: 'list', short: 'l', action: true },
  { long: 'search', short: 'S', action: true },
];

const QUERY_OPTIONS: readonly DpkgOption[] = [
  ...QUERY_ACTIONS,
  { long: 'show', short: 'W', action: true }, { long: 'control-path', short: 'c', action: true },
  { long: 'control-list', action: true }, { long: 'control-show', action: true },
  { long: 'load-avail' }, { long: 'showformat', short: 'f', value: 'required' }, { long: 'no-pager' },
  { long: 'help', short: '?', action: true }, { long: 'version', action: true },
];

const COPYING = [
  'This is free software; see the GNU General Public License version 2 or',
  'later for copying conditions. There is NO warranty.',
];

export function versionText(subject: string): string {
  return `${[`Debian ${subject} version ${DPKG_VERSION} (${NATIVE_ARCHITECTURE}).`, ...COPYING].join('\n')}\n`;
}

export function runDpkgQuery(db: DpkgDatabase, args: readonly string[], usage: string): CoreutilsRun {
  const streams = new Streams();
  try {
    const { action, settings, operands } = parseDpkgOptions(args, QUERY_OPTIONS);
    if (action === null) throw new DpkgUsageError('need an action option');
    const format = settings.filter(({ option }) => option.long === 'showformat').at(-1)?.value ?? DEFAULT_SHOW_FORMAT;
    switch (action.long) {
      case 'list': listPackages(db, operands, streams); break;
      case 'search': searchFiles(db, operands, streams); break;
      case 'status': printStatus(db, operands, streams); break;
      case 'print-avail': printAvailable(operands, streams); break;
      case 'listfiles': listFiles(db, operands, streams); break;
      case 'show': showPackages(db, operands, format, streams); break;
      case 'control-path': controlPath(db, operands, streams); break;
      case 'control-list': controlList(db, operands, streams); break;
      case 'control-show': controlShow(db, operands, streams); break;
      case 'version': streams.stdout(versionText(`${DPKG_QUERY} package management program query tool`)); break;
      default: streams.stdout(usage); break;
    }
  } catch (error) {
    if (error instanceof DpkgUsageError) streams.diagnostic(`${DPKG_QUERY}: error: ${error.message}\n\n${QUERY_HELP}`);
    else if (error instanceof DpkgFatalError) streams.diagnostic(`${DPKG_QUERY}: error: ${error.message}`);
    else throw error;
    streams.exitCode = 2;
  }
  return streams.result();
}
