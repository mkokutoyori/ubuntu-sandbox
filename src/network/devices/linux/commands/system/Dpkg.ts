import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import type { PackageRemoval } from '../../packages/DpkgLog';
import { dpkgLogOf } from '../../packages/AptUpgrade';
import { DPKG_WANTS, leavesConfiguration, packageRecords, setSelection, type DpkgRecord, type DpkgWant } from '../../packages/PackageState';
import { packageHostOf } from './Apt';
import { fnmatch } from '../../fs/Glob';
import { Streams, type CoreutilsRun } from '../../coreutils/CoreutilsKit';
import { removePackage } from '../../packages/PackageInstaller';
import { controlFields } from '../../packages/PackageParagraph';
import { listedPaths, NATIVE_ARCHITECTURE, packageDisplayName } from '../../packages/PackageInfo';
import { DPKG_QUERY_USAGE, DPKG_USAGE } from '../../packages/DpkgUsage';
import { DPKG_QUERY, DPKG_VERSION, findRecord, QUERY_ACTIONS, runDpkgQuery, verifyPackage, versionText, type DpkgDatabase } from '../../packages/DpkgQuery';
import { DpkgUsageError, parseDpkgOptions, parsePackageSpecifier, type DpkgOption } from '../../packages/DpkgOptions';
import { FORCE_NAMES } from '../../packages/DpkgForce';
import { compareParsedDebianVersions, parseDebianVersionReporting, type DebianVersion } from '../../packages/DebianVersion';

const PRINT_FOR_HELP = [
  'Type dpkg --help for help about installing and deinstalling packages [*];',
  "Use 'apt' or 'aptitude' for user-friendly package management;",
  'Type dpkg -Dhelp for a list of dpkg debug flag values;',
  'Type dpkg --force-help for a list of forcing options;',
  'Type dpkg-deb --help for help about manipulating *.deb files;',
  '',
  "Options marked [*] produce a lot of output - pipe it through 'less' or 'more' !",
].join('\n');

interface Relation { readonly lesser: number; readonly equal: number; readonly greater: number;
  readonly noneA: number; readonly noneBoth: number; readonly noneB: number; readonly obsolete?: boolean }

function relation(codes: string, obsolete = false): Relation {
  const [lesser, equal, greater, noneA, noneBoth, noneB] = [...codes].map(Number);
  return { lesser, equal, greater, noneA, noneBoth, noneB, obsolete };
}

const RELATIONS: ReadonlyMap<string, Relation> = new Map([
  ['le', relation('001001')], ['lt', relation('011011')], ['eq', relation('101101')],
  ['ne', relation('010010')], ['ge', relation('100100')], ['gt', relation('110110')],
  ['le-nl', relation('001100')], ['lt-nl', relation('011110')], ['ge-nl', relation('100001')],
  ['gt-nl', relation('110011')],
  ['<', relation('001001', true)], ['<=', relation('001001')], ['<<', relation('011011')],
  ['=', relation('101101')], ['>', relation('100100', true)], ['>=', relation('100100')],
  ['>>', relation('110110')],
]);

class DpkgFatal extends Error {}

function badUsage(message: string): never {
  throw new DpkgFatal(`dpkg: error: ${message}\n\n${PRINT_FOR_HELP}`);
}

function comparedVersion(text: string, warnings: string[]): DebianVersion | null {
  if (text === '' || text === '<unknown>') return null;
  const parsed = parseDebianVersionReporting(text);
  if (parsed.problem?.severity === 'error') {
    throw new DpkgFatal(`dpkg: error: version '${text}' has bad syntax: ${parsed.problem.text}`);
  }
  if (parsed.problem) warnings.push(`dpkg: warning: version '${text}' has bad syntax: ${parsed.problem.text}`);
  return parsed.version;
}

function compareVersions(args: readonly string[]): { output: string; stderr?: string; exitCode: number } {
  try {
    if (args.length !== 3) badUsage('--compare-versions takes three arguments: <version> <relation> <version>');
    const chosen = RELATIONS.get(args[1]) ?? badUsage('--compare-versions bad relation');
    const warnings: string[] = [];
    if (chosen.obsolete) warnings.push(`dpkg: warning: --compare-versions used with obsolete relation operator '${args[1]}'`);
    const a = comparedVersion(args[0], warnings);
    const b = comparedVersion(args[2], warnings);
    const stderr = warnings.length > 0 ? warnings.join('\n') : undefined;
    const answered = (exitCode: number) => ({ output: '', stderr, exitCode });
    if (a === null) return answered(b === null ? chosen.noneBoth : chosen.noneA);
    if (b === null) return answered(chosen.noneB);
    const order = compareParsedDebianVersions(a, b);
    return answered(order > 0 ? chosen.greater : order < 0 ? chosen.lesser : chosen.equal);
  } catch (fatal) {
    if (fatal instanceof DpkgFatal) return { output: '', stderr: fatal.message, exitCode: 2 };
    throw fatal;
  }
}

const FOREIGN_ARCHITECTURES = ['i386'];
const ARCHIVE_TOOL = 'dpkg-deb';
const ARCHIVE_HELP = [
  `Type ${ARCHIVE_TOOL} --help for help about manipulating *.deb files;`,
  'Type dpkg --help for help about installing and deinstalling packages.',
].join('\n');

const INSTALL_ACTIONS: readonly DpkgOption[] = [
  { long: 'install', short: 'i', action: true }, { long: 'unpack', action: true }, { long: 'record-avail', short: 'A', action: true },
];

const ARCHIVE_ACTIONS: readonly DpkgOption[] = [
  { long: 'contents', short: 'c', action: true }, { long: 'control', short: 'e', action: true }, { long: 'info', short: 'I', action: true },
  { long: 'field', short: 'f', action: true }, { long: 'extract', short: 'x', action: true }, { long: 'vextract', short: 'X', action: true },
  { long: 'ctrl-tarfile', action: true }, { long: 'fsys-tarfile', action: true },
];

const DPKG_OPTIONS: readonly DpkgOption[] = [
  ...QUERY_ACTIONS, ...INSTALL_ACTIONS, ...ARCHIVE_ACTIONS,
  { long: 'configure', action: true }, { long: 'remove', short: 'r', action: true }, { long: 'purge', short: 'P', action: true },
  { long: 'verify', short: 'V', action: true }, { long: 'audit', short: 'C', action: true },
  { long: 'get-selections', action: true }, { long: 'set-selections', action: true },
  { long: 'print-architecture', action: true }, { long: 'print-foreign-architectures', action: true },
  { long: 'compare-versions', action: true },
  { long: 'help', short: '?', action: true }, { long: 'version', action: true },
  { long: 'pending', short: 'a' }, { long: 'no-act' }, { long: 'dry-run' }, { long: 'simulate' }, { long: 'no-pager' },
  { long: 'robot' }, { long: 'force', value: 'suffix' }, { long: 'no-force', value: 'suffix' }, { long: 'refuse', value: 'suffix' },
];

const SIMULATIONS = new Set(['no-act', 'dry-run', 'simulate']);

interface DpkgRun {
  readonly ctx: LinuxCommandContext;
  readonly streams: Streams;
  readonly forces: ReadonlySet<string>;
  readonly simulated: boolean;
  readonly pending: boolean;
}

class DpkgHalt extends Error {}

function databaseOf(ctx: LinuxCommandContext): DpkgDatabase {
  const host = packageHostOf(ctx);
  return { records: packageRecords(host), vfs: host.vfs, userFiles: ctx.executor.fileAccess() };
}

function requireSuperuser(ctx: LinuxCommandContext): void {
  if (ctx.executor.userMgr.currentUid !== 0) throw new DpkgHalt('requested operation requires superuser privilege');
}

function chosenForces(settings: ReadonlyArray<{ option: DpkgOption; value: string }>): Set<string> {
  const forces = new Set<string>();
  for (const { option, value } of settings) {
    if (option.value !== 'suffix') continue;
    for (const name of (value === '' ? 'all' : value).split(',')) {
      if (!FORCE_NAMES.has(name)) throw new DpkgUsageError(`unknown force/refuse option '${name}'`);
      if (option.long === 'force') forces.add(name); else forces.delete(name);
    }
  }
  return forces;
}

function reportFailures(streams: Streams, failed: readonly string[]): void {
  if (failed.length === 0) return;
  streams.diagnostic('Errors were encountered while processing:');
  for (const name of failed) streams.diagnostic(` ${name}`);
  streams.exitCode = 1;
}

function dependentLines(target: DpkgRecord, records: readonly DpkgRecord[], leaving: ReadonlySet<string>): { lines: string[]; waits: boolean } {
  const lines: string[] = [];
  let waits = false;
  const installed = new Set(records.filter((record) => record.state === 'installed').map((record) => record.entry.name));
  for (const record of [...records].reverse()) {
    if (record.state !== 'installed' || record === target) continue;
    for (const [name, value] of controlFields(record)) {
      if (name !== 'Depends' && name !== 'Pre-Depends') continue;
      for (const group of value.split(/,\s*/)) {
        const alternatives = group.split('|').map((part) => part.trim().split(/[\s:(]/)[0]);
        if (!alternatives.includes(target.entry.name)) continue;
        if (alternatives.some((other) => other !== target.entry.name && installed.has(other))) continue;
        if (leaving.has(record.entry.name)) waits = true;
        else lines.push(` ${packageDisplayName(record.entry)} depends on ${group}.`);
      }
    }
  }
  return { lines, waits };
}

function removePackages(run: DpkgRun, action: 'remove' | 'purge', operands: readonly string[]): void {
  const { ctx, streams, forces } = run;
  requireSuperuser(ctx);
  const host = packageHostOf(ctx);
  if (run.pending && operands.length > 0) throw new DpkgUsageError(`--${action} --pending does not take any non-option arguments`);
  if (!run.pending && operands.length === 0) throw new DpkgUsageError(`--${action} needs at least one package name argument`);
  const forced = (name: string): boolean => forces.has(name) || forces.has('all');
  const names = run.pending
    ? packageRecords(host).filter((record) => record.want === 'purge' || (record.want === 'deinstall' && record.state === 'installed')).map((record) => record.entry.name)
    : operands.map((name) => parsePackageSpecifier(action, name).name);
  const queue = [...new Set(names)];
  const failed: string[] = [];
  const removals: PackageRemoval[] = [];
  let reading = false;
  let deferred = 0;
  const gone = new Set<string>();
  while (queue.length > 0) {
    const name = queue.shift()!;
    const records = packageRecords(host).filter((known) => !gone.has(known.entry.name));
    const record = records.find((known) => known.entry.name === name);
    if (record === undefined) {
      streams.diagnostic(`dpkg: warning: ignoring request to remove ${name} which isn't installed`);
      continue;
    }
    const purging = action === 'purge' || (run.pending && record.want === 'purge');
    const display = packageDisplayName(record.entry);
    if (record.state === 'config-files' && !purging) {
      streams.diagnostic(`dpkg: warning: ignoring request to remove ${display}, only the config`);
      streams.diagnostic(' files of which are on the system; use --purge to remove them too');
      continue;
    }
    if (!run.simulated && !run.pending) setSelection(host, name, purging ? 'purge' : 'deinstall');
    const fail = (reason: string): void => {
      streams.diagnostic(`dpkg: error processing package ${display} (--${action}):\n ${reason}`);
      failed.push(display);
    };
    if (record.state === 'installed') {
      if (controlFields(record).some(([field]) => field === 'Essential')) {
        const refusal = 'this is an essential package; it should not be removed';
        if (!forced('remove-essential')) { fail(refusal); continue; }
        streams.diagnostic('dpkg: warning: overriding problem because --force enabled:');
        streams.diagnostic(`dpkg: warning: ${refusal}`);
      }
      const { lines, waits } = dependentLines(record, records, new Set(queue));
      if (lines.length > 0 && !forced('depends')) {
        streams.diagnostic(`dpkg: dependency problems prevent removal of ${display}:\n${lines.join('\n')}\n`);
        fail('dependency problems - not removing');
        continue;
      }
      if (waits && deferred < queue.length) { queue.push(name); deferred++; continue; }
      if (lines.length > 0) {
        streams.diagnostic(`dpkg: ${display}: dependency problems, but removing anyway as you requested:\n${lines.join('\n')}\n`);
      }
    }
    deferred = 0;
    if (!reading) {
      const paths = new Set(packageRecords(host).flatMap((known) => listedPaths(host.vfs, known.entry)));
      streams.stdout(`(Reading database ... ${paths.size} files and directories currently installed.)\n`);
      reading = true;
    }
    if (run.simulated) { gone.add(name); streams.stdout(`Would remove or purge ${display} (${record.version}) ...\n`); continue; }
    if (record.state === 'installed') streams.stdout(`Removing ${display} (${record.version}) ...\n`);
    if (purging) streams.stdout(`Purging configuration files for ${display} (${record.version}) ...\n`);
    removals.push({
      entry: record.entry, version: record.version, wasInstalled: record.state === 'installed', leavesConfiguration: leavesConfiguration(record.entry, record.conffiles),
    });
    removePackage(host, record.entry, purging);
  }
  dpkgLogOf(ctx.executor).removed(action, removals);
  reportFailures(streams, failed);
}

function configurePackages(run: DpkgRun, operands: readonly string[]): void {
  const { ctx, streams } = run;
  requireSuperuser(ctx);
  if (run.pending) {
    if (operands.length > 0) throw new DpkgUsageError('--configure --pending does not take any non-option arguments');
    return;
  }
  if (operands.length === 0) throw new DpkgUsageError('--configure needs at least one package name argument');
  const db = databaseOf(ctx);
  for (const operand of operands) {
    const record = findRecord(db, parsePackageSpecifier('configure', operand));
    const name = record === null ? operand : packageDisplayName(record.entry);
    streams.diagnostic(`dpkg: error processing package ${name} (--configure):`);
    streams.diagnostic(record?.state === 'installed' ? ` package ${name} is already installed and configured`
      : record === null ? ` no package named '${name}' is installed, cannot configure`
        : ` package ${name} is not ready for configuration\n cannot configure (current status 'config-files')`);
  }
  reportFailures(streams, [...operands]);
}

function openArchive(ctx: LinuxCommandContext, name: string): 'missing' | 'foreign' {
  return ctx.executor.fileAccess().readFile(ctx.executor.vfs.normalizePath(name, ctx.executor.getCwd())) === null ? 'missing' : 'foreign';
}

function installArchives(run: DpkgRun, action: string, operands: readonly string[]): void {
  const { ctx, streams } = run;
  if (operands.length === 0) throw new DpkgUsageError(`--${action} needs at least one package archive file argument`);
  requireSuperuser(ctx);
  const failed: string[] = [];
  for (const name of operands) {
    if (openArchive(ctx, name) === 'missing') throw new DpkgHalt(`cannot access archive '${name}': No such file or directory`);
    streams.diagnostic(`${ARCHIVE_TOOL}: error: '${name}' is not a Debian format archive`);
    streams.diagnostic(`dpkg: error processing archive ${name} (--${action}):\n ${ARCHIVE_TOOL} --control subprocess returned error exit status 2`);
    failed.push(name);
  }
  reportFailures(streams, failed);
}

function readArchive(ctx: LinuxCommandContext, streams: Streams, action: string, operands: readonly string[]): void {
  streams.exitCode = 2;
  const usage = (message: string): void => streams.diagnostic(`${ARCHIVE_TOOL}: error: ${message}\n\n${ARCHIVE_HELP}`);
  const [name, directory] = operands;
  if (name === undefined || (action === 'contents' && operands.length > 1)) {
    usage(action === 'contents' ? `--${action} takes exactly one argument` : `--${action} needs a .deb filename argument`);
  } else if (action.endsWith('extract') && directory === undefined) {
    usage(`--${action} needs a target directory.\nPerhaps you should be using dpkg --install ?`);
  } else {
    streams.diagnostic(openArchive(ctx, name) === 'missing'
      ? `${ARCHIVE_TOOL}: error: failed to read archive '${name}': No such file or directory`
      : `${ARCHIVE_TOOL}: error: '${name}' is not a Debian format archive`);
  }
}

function verifyPackages(run: DpkgRun, operands: readonly string[]): void {
  const db = databaseOf(run.ctx);
  if (operands.length === 0) {
    for (const record of db.records) verifyPackage(db, record, run.streams);
    return;
  }
  for (const operand of operands) {
    const specifier = parsePackageSpecifier('verify', operand);
    const record = findRecord(db, specifier);
    if (record === null) {
      run.streams.diagnostic(`dpkg: package '${operand}' is not installed`);
      run.streams.exitCode = 1;
      continue;
    }
    verifyPackage(db, record, run.streams);
  }
}

const SELECTION_TABS = 6;

function selectionLine(record: DpkgRecord): string {
  const name = packageDisplayName(record.entry);
  return `${name}${'\t'.repeat(Math.max(1, SELECTION_TABS - Math.floor(name.length / 8)))}${record.want}\n`;
}

function printSelections(run: DpkgRun, patterns: readonly string[]): void {
  const { records } = databaseOf(run.ctx);
  if (patterns.length === 0) run.streams.stdout(records.map(selectionLine).join(''));
  for (const pattern of patterns) {
    const found = records.filter((record) => fnmatch(pattern, record.entry.name));
    run.streams.stdout(found.map(selectionLine).join(''));
    if (found.length === 0) run.streams.diagnostic(`dpkg: no packages found matching ${pattern}`);
  }
}

const OUTDATED_DATABASE = [
  'dpkg: warning: found unknown packages; this might mean the available database',
  'is outdated, and needs to be updated through a frontend method;',
  'please see the FAQ <https://wiki.debian.org/Teams/Dpkg/FAQ>',
].join('\n');

function readSelections(run: DpkgRun, operands: readonly string[], input: string): void {
  const { ctx, streams } = run;
  if (operands.length > 0) throw new DpkgUsageError('--set-selections takes no arguments');
  requireSuperuser(ctx);
  const host = packageHostOf(ctx);
  let unknown = false;
  input.split('\n').forEach((text, index) => {
    const line = index + 1;
    const [name, want, ...rest] = text.split(/\s+/).filter((word) => word !== '');
    if (name === undefined || name.startsWith('#')) return;
    if (want === undefined) {
      const place = /\s$/.test(text) ? 'after package name' : 'in package name';
      throw new DpkgHalt(`unexpected end of line ${place} at line ${line}`);
    }
    if (rest.length > 0) throw new DpkgHalt(`unexpected data after package and selection at line ${line}`);
    if (!packageRecords(host).some((record) => record.entry.name === name)) {
      streams.diagnostic(`dpkg: warning: package not in status nor available database at line ${line}: ${name}`);
      unknown = true;
      return;
    }
    if (!(DPKG_WANTS as readonly string[]).includes(want)) throw new DpkgHalt(`unknown wanted status at line ${line}: ${want}`);
    if (!run.simulated) setSelection(host, name, want as DpkgWant);
  });
  if (unknown) streams.diagnostic(OUTDATED_DATABASE);
}

function runDpkg(ctx: LinuxCommandContext, args: readonly string[], input = ''): CoreutilsRun {
  const streams = new Streams();
  try {
    if (args[0] === '--compare-versions') {
      const compared = compareVersions(args.slice(1));
      if (compared.stderr) streams.diagnostic(compared.stderr);
      streams.exitCode = compared.exitCode;
      return streams.result();
    }
    const { action, settings, operands } = parseDpkgOptions(args, DPKG_OPTIONS);
    const given = (name: string): boolean => settings.some(({ option }) => option.long === name);
    const run: DpkgRun = {
      ctx, streams, forces: chosenForces(settings), pending: given('pending'), simulated: [...SIMULATIONS].some(given),
    };
    if (action === null) throw new DpkgUsageError('need an action option');
    const name = action.long ?? '';
    if (QUERY_ACTIONS.includes(action)) return runDpkgQuery(databaseOf(ctx), [`--${name}`, '--', ...operands], DPKG_QUERY_USAGE);
    if (ARCHIVE_ACTIONS.includes(action)) { readArchive(ctx, streams, name, operands); return streams.result(); }
    if (INSTALL_ACTIONS.includes(action)) { installArchives(run, name, operands); return streams.result(); }
    switch (name) {
      case 'remove': case 'purge': removePackages(run, name, operands); break;
      case 'configure': configurePackages(run, operands); break;
      case 'verify': verifyPackages(run, operands); break;
      case 'get-selections': printSelections(run, operands); break;
      case 'set-selections': readSelections(run, operands, input); break;
      case 'print-architecture': streams.stdout(`${NATIVE_ARCHITECTURE}\n`); break;
      case 'print-foreign-architectures': streams.stdout(`${FOREIGN_ARCHITECTURES.join('\n')}\n`); break;
      case 'version': streams.stdout(given('robot') ? DPKG_VERSION : versionText("'dpkg' package management program")); break;
      case 'help': streams.stdout(DPKG_USAGE); break;
      default: break;
    }
  } catch (error) {
    if (error instanceof DpkgUsageError) streams.diagnostic(`dpkg: error: ${error.message}\n\n${PRINT_FOR_HELP}`);
    else if (error instanceof DpkgHalt) streams.diagnostic(`dpkg: error: ${error.message}`);
    else throw error;
    streams.exitCode = 2;
  }
  return streams.result();
}

function commandResult(run: CoreutilsRun): { output: string; stderr: string; interleaved: string; exitCode: number } {
  return { output: run.stdout, stderr: run.stderr, interleaved: run.interleaved, exitCode: run.exitCode };
}

export const dpkgCommand: LinuxCommand = {
  name: 'dpkg',
  needsNetworkContext: true,
  manSection: 1,
  usage: 'dpkg [<option>...] <command>',
  help: 'Package manager for Debian.',
  readsStdin: true,
  run: (ctx, args, stdin) => runDpkg(ctx, args, stdin).interleaved,
  runWithStatusSync: (ctx, args, stdin) => commandResult(runDpkg(ctx, args, stdin)),
};

export const dpkgQueryCommand: LinuxCommand = {
  name: DPKG_QUERY,
  needsNetworkContext: true,
  package: 'dpkg',
  manSection: 1,
  usage: `${DPKG_QUERY} [<option>...] <command>`,
  help: 'A tool to query the dpkg database.',
  run: (ctx, args) => runDpkgQuery(databaseOf(ctx), args, DPKG_QUERY_USAGE).interleaved,
  runWithStatusSync: (ctx, args) => commandResult(runDpkgQuery(databaseOf(ctx), args, DPKG_QUERY_USAGE)),
};
