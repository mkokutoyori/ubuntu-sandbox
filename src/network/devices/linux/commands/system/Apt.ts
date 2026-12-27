import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { PACKAGE_DB, findPackage, searchPackages, type PackageEntry } from '../../packages/PackageDatabase';
import { leavesConfiguration, packageRecords, packageStateOf, type DpkgRecord } from '../../packages/PackageState';
import { configureUpgrade, installPackage, removePackage, unpackAgain, type PackageHost } from '../../packages/PackageInstaller';
import { enabledSources, type AptSource } from '../../packages/AptSources';
import { archiveVersions, upgradeCandidate, type ArchiveVersion } from '../../packages/AptArchive';
import { aptCacheCommand } from './AptCache';
import { markAutomatic } from '../../packages/ExtendedStates';
import { runAptHooks } from '../../packages/AptHooks';
import type { PackageChange } from '../../packages/DpkgLog';
import { appendAptHistory, appendAptTerminal } from '../../packages/AptHistory';
import {
  ASSUME_YES, CONTINUE_QUESTION, DOWNLOAD_ONLY, PREAMBLE, READING_LISTS, SIMULATION_FLAGS, UPGRADE_VERBS,
  aptHostOf, dpkgLogOf, pendingUpgrades, sourcesOf, summary, upgradeHead, withoutHeld, showList, type Upgrade,
} from '../../packages/AptUpgrade';
import { archiveFileName, removeArchives, removeObsoleteArchives, storeArchives } from '../../packages/AptArchives';
import type { LinuxCommandExecutor } from '../../LinuxCommandExecutor';


interface AptResult { output: string; exitCode: number }

export { aptAnswerIsYes, aptConfirmationPrompt, aptHostOf } from '../../packages/AptUpgrade';

export function packageHostOf(ctx: LinuxCommandContext): PackageHost {
  return aptHostOf(ctx.executor);
}


function simulationLine(verb: 'Inst' | 'Conf', upgrade: Upgrade): string {
  const origins = upgrade.candidate.suites.map((suite) => `Ubuntu:22.04/${suite}`).join(', ');
  const current = verb === 'Inst' ? ` [${upgrade.record.version}]` : '';
  return `${verb} ${upgrade.record.entry.name}${current} (${upgrade.candidate.version} ${origins} [${upgrade.record.entry.arch === 'all' ? 'all' : 'amd64'}])`;
}

function upgrade(host: PackageHost, args: readonly string[], commandLine: string, executor: LinuxCommandExecutor): AptResult {
  const { chosen: upgrades, held } = withoutHeld(pendingUpgrades(host));
  const head = upgradeHead(upgrades, held);
  if (upgrades.length === 0) return { output: head.join('\n'), exitCode: 0 };
  if (args.some((a) => SIMULATION_FLAGS.has(a))) {
    const simulated = [...head, ...upgrades.map((u) => simulationLine('Inst', u)), ...upgrades.map((u) => simulationLine('Conf', u))];
    if (executor.userMgr.currentUid !== 0) simulated.unshift(...SIMULATION_NOTE);
    return { output: simulated.join('\n'), exitCode: 0 };
  }
  if (!args.some((a) => ASSUME_YES.has(a))) return { output: `${head.join('\n')}\n${CONTINUE_QUESTION}Abort.`, exitCode: 1 };
  if (args.some((a) => DOWNLOAD_ONLY.has(a))) {
    storeArchives(host, upgrades.map(({ record, candidate }) => ({ name: record.entry.name, version: candidate.version, arch: record.entry.arch })));
    return { output: [...head, DOWNLOAD_COMPLETE].join('\n'), exitCode: 0 };
  }
  const history = { commandLine, executor, startedAtMs: executor.serviceMgr.nowUsec() / 1000 };
  const lines = [...head];
  return throughDpkg(host, lines, history, () => {
    const log = dpkgLogOf(executor);
    log.unpacked(changesOf(upgrades));
    unpackUpgrades(host, upgrades, lines);
    configureUpgrades(host, upgrades, lines);
    log.configured(changesOf(upgrades));
    writeHistory(host, history, { upgrade: upgradeHistory(upgrades) });
  });
}

const changesOf = (upgrades: readonly Upgrade[]): PackageChange[] => (
  upgrades.map(({ record, candidate }) => ({ entry: record.entry, from: record.version, to: candidate.version })));

const upgradeHistory = (upgrades: readonly Upgrade[]): string[] => (
  upgrades.map(({ record, candidate }) => `${archName(record.entry)} (${record.version}, ${candidate.version})`));

function unpackUpgrades(host: PackageHost, upgrades: readonly Upgrade[], lines: string[]): void {
  for (const { record, candidate } of upgrades) {
    lines.push(
      `Preparing to unpack .../${debFileName(record.entry, candidate.version)} ...`,
      `Unpacking ${record.entry.name} (${candidate.version}) over (${record.version}) ...`,
    );
    unpackAgain(host, record.entry, candidate.version);
  }
}

function configureUpgrades(host: PackageHost, upgrades: readonly Upgrade[], lines: string[]): void {
  for (const { record, candidate } of upgrades) {
    lines.push(`Setting up ${record.entry.name} (${candidate.version}) ...`);
    const said = configureUpgrade(host, record.entry, candidate.version);
    if (said !== '') lines.push(said.replace(/\n$/, ''));
  }
}

function throughDpkg(host: PackageHost, lines: string[], history: HistoryContext, work: () => void): AptResult {
  const { serviceMgr, userMgr, vfs } = history.executor;
  const logged = (): void => {
    const [startedAtMs, from] = [serviceMgr.nowUsec() / 1000, lines.length];
    work();
    appendAptTerminal(vfs, {
      startedAtMs, endedAtMs: serviceMgr.nowUsec() / 1000, zone: serviceMgr.zone(), shown: lines.slice(from), group: userMgr.getGroup('adm')?.gid ?? 0,
    });
  };
  const report = (text: string): void => { if (text !== '') lines.push(text.replace(/\n$/, '')); };
  for (const [point, then] of [['DPkg::Pre-Invoke', logged], ['DPkg::Post-Invoke', () => undefined]] as const) {
    const run = runAptHooks(host, point);
    report(run.output);
    if (run.refusal !== null) return { output: [...lines, run.refusal].join('\n'), exitCode: 100 };
    then();
  }
  return { output: lines.join('\n'), exitCode: 0 };
}

const DOWNLOAD_COMPLETE = 'Download complete and in download only mode';

const SIMULATION_NOTE = [
  'NOTE: This is only a simulation!',
  '      apt-get needs root privileges for real execution.',
  '      Keep also in mind that locking is deactivated,',
  "      so don't depend on the relevance to the real current situation!",
];

function update(host: PackageHost, command: string): AptResult {
  const fetched: string[] = [];
  for (const source of sourcesOf(host)) {
    const label = `${source.uri} ${source.suite} InRelease`;
    if (!fetched.includes(label)) fetched.push(label);
  }
  const lines = fetched.map((label, index) => `Hit:${index + 1} ${label}`);
  const before = runAptHooks(host, 'APT::Update::Pre-Invoke');
  if (before.refusal !== null) return { output: before.output + before.refusal, exitCode: 100 };
  const refused = [runAptHooks(host, 'APT::Update::Post-Invoke-Success'), runAptHooks(host, 'APT::Update::Post-Invoke')].find((run) => run.refusal !== null);
  if (refused !== undefined) return { output: [...lines, `${refused.output}${refused.refusal}`].join('\n'), exitCode: 100 };
  if (command === 'apt-get') return { output: [...lines, READING_LISTS].join('\n'), exitCode: 0 };
  const count = pendingUpgrades(host).length;
  const stats = count === 0 ? 'All packages are up to date.'
    : count === 1 ? "1 package can be upgraded. Run 'apt list --upgradable' to see it."
      : `${count} packages can be upgraded. Run 'apt list --upgradable' to see them.`;
  return { output: [...lines, ...PREAMBLE, stats].join('\n'), exitCode: 0 };
}

function installedStatus(host: PackageHost, record: DpkgRecord): { origin: string; status: string } {
  const sources = sourcesOf(host);
  const candidate = upgradeCandidate(record.entry.name, record.version, sources);
  const same = archiveVersions(record.entry.name, sources).find((known) => known.version === record.version);
  const origin = [...(same?.suites ?? []), 'now'].join(',');
  if (candidate !== null) return { origin, status: `[installed,upgradable to: ${candidate.version}]` };
  return { origin, status: same === undefined ? '[installed,local]' : '[installed]' };
}

interface AptColors {
  readonly highlight: string;
  readonly neutral: string;
}

function aptColors(ctx: LinuxCommandContext): AptColors {
  const { executor } = ctx;
  const colored = executor.ctx(ctx.outputPiped).color === true && executor.environmentOfCommand().NO_COLOR === undefined;
  return colored ? { highlight: '\x1b[32m', neutral: '\x1b[0m' } : { highlight: '', neutral: '' };
}

function highlighted(line: string, { highlight, neutral }: AptColors): string {
  const slash = line.indexOf('/');
  return `${highlight}${line.slice(0, slash)}${neutral}${line.slice(slash)}`;
}

function list(host: PackageHost, args: readonly string[], colors: AptColors): AptResult {
  if (args.includes('--upgradable')) {
    const lines = pendingUpgrades(host).map(({ record, candidate }) =>
      `${record.entry.name}/${candidate.suites.join(',')} ${candidate.version} ${record.entry.arch} [upgradable from: ${record.version}]`);
    return { output: ['Listing... Done', ...lines.map((line) => highlighted(line, colors))].join('\n'), exitCode: 0 };
  }
  const patterns = args.slice(args.indexOf('list') + 1).filter((arg) => !arg.startsWith('-')).map(globExpression);
  const installedOnly = args.includes('--installed');
  const lines = knownNames(host)
    .filter((name) => patterns.length === 0 || patterns.some((pattern) => pattern.test(name)))
    .map((name) => packageLine(host, name, installedOnly))
    .filter((line): line is string => line !== null);
  return { output: ['Listing... Done', ...lines.map((line) => highlighted(line, colors))].join('\n'), exitCode: 0 };
}

function globExpression(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`);
}

function knownNames(host: PackageHost): string[] {
  const installed = packageRecords(host).filter((record) => record.state === 'installed').map((record) => record.entry.name);
  const archived = PACKAGE_DB.map((entry) => entry.name).filter((name) => archiveVersions(name, sourcesOf(host)).length > 0);
  return [...new Set([...installed, ...archived])].sort();
}

function packageLine(host: PackageHost, name: string, installedOnly = false): string | null {
  const record = packageRecords(host).find((known) => known.entry.name === name && known.state === 'installed');
  if (record !== undefined) {
    const upgrade = installedOnly ? null : upgradeCandidate(name, record.version, sourcesOf(host));
    if (upgrade !== null) return `${name}/${upgrade.suites.join(',')} ${upgrade.version} ${record.entry.arch} [upgradable from: ${record.version}]`;
    const { origin, status } = installedStatus(host, record);
    return `${name}/${origin} ${record.version} ${record.entry.arch} ${status}`;
  }
  const candidate = archiveVersions(name, sourcesOf(host))[0];
  if (installedOnly || candidate === undefined) return null;
  return `${name}/${candidate.suites.join(',')} ${candidate.version} ${findPackage(name)?.arch ?? 'amd64'}`;
}

function search(host: PackageHost, terms: readonly string[], colors: AptColors): AptResult {
  if (terms.length === 0) return { output: 'E: You must give at least one search pattern', exitCode: 100 };
  const head = ['Sorting... Done', 'Full Text Search... Done'];
  const found = searchPackages(terms.join(' '))
    .map((entry) => ({ entry, line: packageLine(host, entry.name) }))
    .filter((match) => match.line !== null)
    .sort((a, b) => (a.entry.name < b.entry.name ? -1 : 1));
  return { output: [...head, ...found.flatMap(({ entry, line }) => [highlighted(line as string, colors), `  ${entry.summary}`, ''])].join('\n'), exitCode: 0 };
}

function debFileName(entry: PackageEntry, version: string = entry.version): string {
  return archiveFileName({ name: entry.name, version, arch: entry.arch });
}

function unknownPackages(names: readonly string[]): string[] {
  return names.filter((name) => !findPackage(name));
}

interface InstallationPlan {
  readonly order: PackageEntry[];
  readonly additional: PackageEntry[];
  readonly recommended: PackageEntry[];
}

function planInstallation(host: PackageHost, names: readonly string[], installsRecommended: boolean): InstallationPlan {
  const order: PackageEntry[] = [];
  const recommended: PackageEntry[] = [];
  const seen = new Set<string>();
  const missing = (name: string): PackageEntry | null => {
    const entry = findPackage(name);
    return entry === undefined || packageStateOf(host, name) === 'installed' ? null : entry;
  };
  const visit = (name: string): void => {
    const entry = missing(name);
    if (entry === null || seen.has(name)) return;
    seen.add(name);
    for (const dependency of entry.depends ?? []) visit(dependency);
    order.push(entry);
    for (const recommendation of entry.recommends ?? []) {
      if (installsRecommended) visit(recommendation);
      else recommended.push(...[missing(recommendation)].filter((left) => left !== null));
    }
  };
  for (const name of names) visit(name);
  return {
    order, additional: order.filter((entry) => !names.includes(entry.name)), recommended: recommended.filter((entry) => !order.includes(entry)),
  };
}

function candidateVersion(host: PackageHost, entry: PackageEntry): string {
  return upgradeCandidate(entry.name, entry.version, sourcesOf(host))?.version ?? entry.version;
}

function packageList(entries: readonly PackageEntry[]): string {
  return `  ${entries.map((e) => e.name).sort().join(' ')}`;
}

function notUpgraded(host: PackageHost, touched: readonly PackageEntry[]): number {
  return pendingUpgrades(host).filter((upgrade) => !touched.includes(upgrade.record.entry)).length;
}

function reinstall(host: PackageHost, names: readonly string[], history: HistoryContext): AptResult {
  const chosen = packageRecords(host).filter((record) => record.state === 'installed' && names.includes(record.entry.name));
  const lines = [...PREAMBLE, `0 upgraded, 0 newly installed, ${chosen.length} reinstalled, 0 to remove and ${notUpgraded(host, [])} not upgraded.`];
  return throughDpkg(host, lines, history, () => {
    const changes = chosen.map(({ entry, version }) => ({ entry, from: version, to: version }));
    const log = dpkgLogOf(history.executor);
    log.unpacked(changes);
    for (const { entry, version } of chosen) {
      unpackAgain(host, entry, version);
      lines.push(
        `Preparing to unpack .../${debFileName(entry, version)} ...`,
        `Unpacking ${entry.name} (${version}) over (${version}) ...`,
      );
    }
    for (const { entry, version } of chosen) {
      lines.push(`Setting up ${entry.name} (${version}) ...`);
      const said = configureUpgrade(host, entry, version);
      if (said !== '') lines.push(said.replace(/\n$/, ''));
    }
    log.configured(changes);
    writeHistory(host, history, { reinstall: chosen.map(({ entry, version }) => `${archName(entry)} (${version})`) });
  });
}

function install(host: PackageHost, names: readonly string[], history: HistoryContext, flags: readonly string[]): AptResult {
  const lines = [...PREAMBLE];
  const upgrades = flags.includes('--no-upgrade') ? [] : pendingUpgrades(host).filter(({ record }) => names.includes(record.entry.name));
  const installable: string[] = [];
  for (const name of names) {
    const record = packageRecords(host).find((known) => known.entry.name === name && known.state === 'installed');
    if (record === undefined && flags.includes('--only-upgrade')) lines.push(`Skipping ${name}, it is not installed and only upgrades are requested.`);
    else if (record === undefined) installable.push(name);
    else if (flags.includes('--no-upgrade')) lines.push(`Skipping ${name}, it is already installed and upgrade is not set.`);
    else if (!upgrades.some((upgrade) => upgrade.record.entry.name === name)) lines.push(`${name} is already the newest version (${record.version}).`);
  }
  const { order: fresh, additional, recommended } = planInstallation(host, installable, !flags.includes('--no-install-recommends'));
  const versions = new Map(fresh.map((entry) => [entry, candidateVersion(host, entry)]));
  if (additional.length > 0) {
    lines.push('The following additional packages will be installed:', packageList(additional));
  }
  if (recommended.length > 0) lines.push('Recommended packages:', packageList(recommended));
  if (fresh.length > 0) {
    lines.push('The following NEW packages will be installed:', packageList(fresh));
  }
  const held = upgrades.filter(({ record }) => record.want === 'hold').map(({ record }) => record.entry.name);
  if (held.length > 0) lines.push(...showList('The following held packages will be changed:', held));
  if (upgrades.length > 0) lines.push(...showList('The following packages will be upgraded:', upgrades.map(({ record }) => record.entry.name)));
  lines.push(summary(fresh.length, 0, upgrades.length, notUpgraded(host, [...fresh, ...upgrades.map(({ record }) => record.entry)])));
  if (held.length > 0 && flags.some((flag) => ASSUME_YES.has(flag)) && !flags.includes('--allow-change-held-packages')) {
    return { output: [...lines, HELD_REFUSAL].join('\n'), exitCode: 100 };
  }
  if (fresh.length + upgrades.length === 0) return { output: lines.join('\n'), exitCode: 0 };
  return throughDpkg(host, lines, history, () => {
    const log = dpkgLogOf(history.executor);
    const installed = [...versions].map(([entry, to]) => ({ entry, to }));
    log.unpacked([...changesOf(upgrades), ...installed]);
    unpackUpgrades(host, upgrades, lines);
    for (const [entry, version] of versions) {
      lines.push(
        `Selecting previously unselected package ${entry.name}.`,
        `Preparing to unpack .../${debFileName(entry, version)} ...`,
        `Unpacking ${entry.name} (${version}) ...`,
      );
    }
    for (const [entry, version] of versions) {
      installPackage(host, entry, version);
      markAutomatic(host.vfs, entry.name, !names.includes(entry.name));
      lines.push(`Setting up ${entry.name} (${version}) ...`);
    }
    configureUpgrades(host, upgrades, lines);
    log.configured([...installed, ...changesOf(upgrades)]);
    writeHistory(host, history, {
      upgrade: upgradeHistory(upgrades),
      install: [...versions].map(([entry, version]) => `${archName(entry)} (${version}${names.includes(entry.name) ? '' : ', automatic'})`),
    });
  });
}

interface HistoryContext {
  readonly commandLine: string;
  readonly executor: LinuxCommandExecutor;
  readonly startedAtMs: number;
}

function archName(entry: PackageEntry): string {
  return `${entry.name}:${entry.arch === 'all' ? 'amd64' : entry.arch}`;
}

function writeHistory(host: PackageHost, history: HistoryContext, changes: { install?: string[]; reinstall?: string[]; upgrade?: string[]; remove?: string[]; purge?: string[] }): void {
  appendAptHistory(host.vfs, {
    commandLine: history.commandLine, startedAtMs: history.startedAtMs, requestedBy: requestingUser(history.executor),
    endedAtMs: history.executor.serviceMgr.nowUsec() / 1000, zone: history.executor.serviceMgr.zone(), ...changes,
  });
}

function requestingUser(executor: LinuxCommandExecutor): string | undefined {
  const environment = executor.environmentOfCommand();
  return ['SUDO_UID', 'PKEXEC_UID', 'PACKAGEKIT_CALLER_UID'].map((name) => Number.parseInt(environment[name] ?? '', 10))
    .filter((uid) => uid > 0)
    .flatMap((uid) => executor.userMgr.getUserByUid(uid) ?? [])
    .map(({ username, uid }) => `${username} (${uid})`)[0];
}

const HELD_REFUSAL = 'E: Held packages were changed and -y was used without --allow-change-held-packages.';

function remove(host: PackageHost, names: readonly string[], purge: boolean, history: HistoryContext, flags: readonly string[]): AptResult {
  const lines = [...PREAMBLE];
  const leaving: PackageEntry[] = [];
  const versions = new Map(packageRecords(host).map((record) => [record.entry.name, record.version]));
  for (const name of names) {
    const state = packageStateOf(host, name);
    const removable = state === 'installed' || (purge && state === 'config-files');
    if (!removable) lines.push(`Package '${name}' is not installed, so not removed`);
    else leaving.push(findPackage(name)!);
  }
  if (leaving.length > 0) {
    lines.push('The following packages will be REMOVED:',
      `  ${leaving.map((e) => (purge ? `${e.name}*` : e.name)).join(' ')}`);
  }
  const held = packageRecords(host).filter((record) => record.want === 'hold' && leaving.includes(record.entry)).map((record) => record.entry.name);
  if (held.length > 0) lines.push(...showList('The following held packages will be changed:', held));
  lines.push(summary(0, leaving.length, 0, notUpgraded(host, leaving)));
  if (held.length > 0 && flags.some((flag) => ASSUME_YES.has(flag)) && !flags.includes('--allow-change-held-packages')) {
    return { output: [...lines, HELD_REFUSAL].join('\n'), exitCode: 100 };
  }
  if (leaving.length === 0) return { output: lines.join('\n'), exitCode: 0 };
  return throughDpkg(host, lines, history, () => {
    const log = dpkgLogOf(history.executor);
    const removals = packageRecords(host).filter(({ entry }) => leaving.includes(entry)).map((record) => ({
      entry: record.entry, version: record.version, wasInstalled: record.state === 'installed',
      leavesConfiguration: leavesConfiguration(record.entry, record.conffiles),
    }));
    log.removed('remove', removals.filter(({ wasInstalled }) => wasInstalled));
    if (purge) log.purgedPending(removals.filter((removal) => removal.leavesConfiguration));
    log.configured([]);
    for (const entry of leaving) {
      const wasInstalled = packageStateOf(host, entry.name) === 'installed';
      removePackage(host, entry, purge);
      const version = versions.get(entry.name) ?? entry.version;
      if (wasInstalled) lines.push(`Removing ${entry.name} (${version}) ...`);
      if (purge) lines.push(`Purging configuration files for ${entry.name} (${version}) ...`);
    }
    const removed = leaving.map((entry) => `${archName(entry)} (${versions.get(entry.name) ?? entry.version})`);
    writeHistory(host, history, purge ? { purge: removed } : { remove: removed });
  });
}

const ROOT_ONLY = new Set(['install', 'remove', 'purge', 'autoremove', 'upgrade', 'dist-upgrade', 'full-upgrade', 'reinstall', 'check', 'clean', 'autoclean', 'auto-clean', 'update']);
const PACKAGE_WORK = /^(Selecting previously|Preparing to unpack|Unpacking|Setting up|Removing|Purging|E: |W: )/;

function lockRefusal(): AptResult {
  return {
    output: [
      'E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)',
      'E: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), are you root?',
    ].join('\n'),
    exitCode: 100,
  };
}

function quietLevel(args: readonly string[]): number {
  return args.reduce((level, word) => {
    if (/^-q+$/.test(word)) return level + word.length - 1;
    if (/^-q=\d+$/.test(word)) return Number(word.slice(3));
    return word === '--quiet' || word === '--silent' ? level + 1 : level;
  }, 0);
}

function quietened(result: AptResult, level: number): AptResult {
  if (level < 2) return result;
  const lines = result.output.split('\n');
  const from = lines.findIndex((line) => PACKAGE_WORK.test(line));
  return { ...result, output: from < 0 ? '' : lines.slice(from).join('\n') };
}

function maintain(host: PackageHost, verb: string, simulate: boolean): AptResult | null {
  switch (verb) {
    case 'check': return { output: PREAMBLE.join('\n'), exitCode: 0 };
    case 'clean':
      if (!simulate) removeArchives(host);
      return { output: '', exitCode: 0 };
    case 'autoclean':
    case 'auto-clean': {
      const sources = sourcesOf(host);
      const removed = removeObsoleteArchives(host, (name) => archiveVersions(name, sources).map((known) => known.version), simulate);
      return { output: [...PREAMBLE, ...removed].join('\n'), exitCode: 0 };
    }
    default: return null;
  }
}

function runApt(ctx: LinuxCommandContext, args: string[], command: string): AptResult {
  return quietened(performApt(ctx, args, command), quietLevel(args));
}

function performApt(ctx: LinuxCommandContext, args: string[], command: string): AptResult {
  const operands = args.filter((a) => !a.startsWith('-'));
  const sub = operands[0] ?? '';
  if (ROOT_ONLY.has(sub) && ctx.executor.userMgr.currentUid !== 0 && !args.some((a) => SIMULATION_FLAGS.has(a))) {
    return lockRefusal();
  }
  const names = operands.slice(1);
  const host = packageHostOf(ctx);

  const maintained = maintain(host, sub, args.some((a) => SIMULATION_FLAGS.has(a)));
  if (maintained !== null) return maintained;
  if (sub === 'update') return update(host, command);
  if (UPGRADE_VERBS.has(sub)) return upgrade(host, args, [command, ...args].join(' '), ctx.executor);
  if (command === 'apt' && sub === 'list') return list(host, args, aptColors(ctx));
  if (command === 'apt' && sub === 'search') return search(host, names, aptColors(ctx));
  if (command === 'apt' && (sub === 'show' || sub === 'policy')) return aptCacheCommand.runWithStatusSync!(ctx, args);
  if (sub === 'install' || sub === 'remove' || sub === 'purge') {
    if (names.length === 0) return { output: [...PREAMBLE, summary(0, 0, 0, notUpgraded(host, []))].join('\n'), exitCode: 0 };
    const unknown = unknownPackages(names);
    if (unknown.length > 0) {
      return {
        output: [...PREAMBLE, ...unknown.map((n) => `E: Unable to locate package ${n}`)].join('\n'),
        exitCode: 100,
      };
    }
    const history = { commandLine: [command, ...args].join(' '), executor: ctx.executor, startedAtMs: ctx.executor.serviceMgr.nowUsec() / 1000 };
    const present = (name: string): boolean => packageStateOf(host, name) === 'installed';
    if (sub === 'install' && args.includes('--reinstall') && names.every(present)) return reinstall(host, names, history);
    return sub === 'install' ? install(host, names, history, args) : remove(host, names, sub === 'purge', history, args);
  }
  if (sub !== '') return { output: `E: Invalid operation ${sub}`, exitCode: 100 };
  return { output: `Usage: ${command} [update|install|upgrade|remove|purge|list|search|show]`, exitCode: 0 };
}

export const aptCommand: LinuxCommand = {
  name: 'apt',
  needsNetworkContext: true,
  manSection: 8,
  usage: 'apt [options] {update|install|remove|purge|upgrade|list|search|show|policy} [package ...]',
  help: 'Install, remove and list the packages of this machine.',
  run: (ctx, args) => runApt(ctx, args, 'apt').output,
  runWithStatusSync: (ctx, args) => runApt(ctx, args, 'apt'),
};

export const aptGetCommand: LinuxCommand = {
  name: 'apt-get',
  needsNetworkContext: true,
  manSection: 8,
  usage: 'apt-get [options] {update|install|remove|purge|upgrade} [package ...]',
  help: 'Install, remove and list the packages of this machine.',
  run: (ctx, args) => runApt(ctx, args, 'apt-get').output,
  runWithStatusSync: (ctx, args) => runApt(ctx, args, 'apt-get'),
};
