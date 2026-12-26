import type { PackageHost } from './PackageInstaller';
import { upgradePackage } from './PackageInstaller';
import { packageRecords, type DpkgRecord } from './PackageState';
import { storeArchives } from './AptArchives';
import { readAptConfiguration, type AptConfiguration } from './AptConfiguration';
import { archiveVersions, type ArchiveVersion } from './AptArchive';
import { enabledSources } from './AptSources';
import { compareDebianVersions } from './DebianVersion';
import { runAptHooks } from './AptHooks';
import { DpkgLog } from './DpkgLog';
import { appendAptHistory } from './AptHistory';
import { fnmatch } from '../fs/Glob';
import { formatLocalTime } from '../system/SystemInfo';
import { UNATTENDED_UPGRADES_LOG_DIRECTORY, UNATTENDED_UPGRADES_STATE_DIRECTORY } from './UnattendedUpgradesFiles';

export interface UnattendedUpgradeOptions {
  readonly dryRun: boolean;
  readonly verbose: boolean;
  readonly downloadOnly: boolean;
  readonly commandLine: string;
}

export interface UnattendedUpgradeClock {
  nowMs(): number;
  zone(): string | undefined;
}

export interface UnattendedUpgradeRun {
  readonly stdout: string;
  readonly exitCode: number;
}

const DISTRO_ID = 'Ubuntu';
const DISTRO_CODENAME = 'jammy';
const ORIGIN_LABEL = 'Ubuntu';
const DPKG_LOG = `${UNATTENDED_UPGRADES_LOG_DIRECTORY}/unattended-upgrades-dpkg.log`;
const MAIN_LOG_NAME = 'unattended-upgrades.log';
const KEPT_PACKAGES_FILE = `${UNATTENDED_UPGRADES_STATE_DIRECTORY}/kept-back`;
const STAMP_FILE = '/var/lib/apt/periodic/unattended-upgrades-stamp';
const ADM_GID = 4;

const BATTERY_CHECK_SKIPPED = 'Checking if system is running on battery is skipped. Please install powermgmt-base package to check '
  + 'power status and skip installing updates when the system is running on battery.';

interface Origin {
  readonly origin: string;
  readonly label: string;
  readonly archive: string;
  readonly codename: string;
  readonly component: string;
  readonly site: string;
}

class UnknownMatcherError extends Error {}

function substitute(text: string): string {
  return text.replace(/\$\{(distro_id|distro_codename)\}|\$(distro_id|distro_codename)\b/g, (_whole, braced, bare) =>
    ((braced ?? bare) === 'distro_id' ? DISTRO_ID : DISTRO_CODENAME));
}

function legacyAllowedOrigins(configuration: AptConfiguration): string[] {
  return configuration.valueList('Unattended-Upgrade::Allowed-Origins').map((entry) => {
    const parts = /(?<!\\):/.test(entry) ? entry.split(/(?<!\\):/) : entry.split(/\s+/);
    const distroId = parts[0].replace(/\\:/g, ':').replace(/([^\\]),/g, '$1\\,');
    const distroCodename = (parts[1] ?? '').replace(/([^\\]),/g, '$1\\,');
    return `o=${substitute(distroId)},a=${substitute(distroCodename)}`;
  });
}

export function allowedOrigins(configuration: AptConfiguration): string[] {
  return [
    ...legacyAllowedOrigins(configuration),
    ...configuration.valueList('Unattended-Upgrade::Origins-Pattern').map(substitute),
  ];
}

function matchesWhitelistString(pattern: string, origin: Origin): boolean {
  const trimmed = pattern.trim();
  if (trimmed === '') return false;
  return trimmed.replace(/\\,/g, '%2C').split(',').every((token) => {
    const [what, rawValue = ''] = token.split('=').map((part) => part.trim().replace(/%2C/g, ','));
    const value = substitute(rawValue);
    const field = ({
      o: origin.origin, origin: origin.origin, l: origin.label, label: origin.label,
      a: origin.archive, suite: origin.archive, archive: origin.archive,
      c: origin.component, component: origin.component, site: origin.site,
      n: origin.codename, codename: origin.codename,
    } as Record<string, string>)[what];
    if (field === undefined) throw new UnknownMatcherError(`Unknown whitelist entry for matcher ${what} (token ${token})`);
    return fnmatch(value, field);
  });
}

function versionOrigins(version: ArchiveVersion, sites: ReadonlyMap<string, string>): Origin[] {
  return version.suites.map((suite) => ({
    origin: DISTRO_ID, label: ORIGIN_LABEL, archive: suite, codename: DISTRO_CODENAME,
    component: version.component, site: sites.get(suite) ?? '',
  }));
}

function inAllowedOrigin(origins: readonly Origin[], allowed: readonly string[]): boolean {
  return origins.some((origin) => allowed.some((pattern) => matchesWhitelistString(pattern, origin)));
}

function matchesAnyRegexp(name: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => {
    try {
      return new RegExp(`^(?:${pattern})`).test(name);
    } catch {
      return false;
    }
  });
}

interface PlannedUpgrade {
  readonly record: DpkgRecord;
  readonly version: string;
}

interface Logger {
  info(message: string): void;
  warning(message: string): void;
}

function siteOfSuites(host: PackageHost): Map<string, string> {
  const sites = new Map<string, string>();
  for (const source of enabledSources(host.vfs)) {
    if (!sites.has(source.suite)) sites.set(source.suite, source.uri.replace(/^[a-z]+:\/\//, '').replace(/\/.*$/, ''));
  }
  return sites;
}

function allowedVersionAbove(record: DpkgRecord, host: PackageHost, allowed: readonly string[], sites: ReadonlyMap<string, string>): string | null {
  for (const version of archiveVersions(record.entry.name, enabledSources(host.vfs))) {
    if (compareDebianVersions(version.version, record.version) <= 0) return null;
    if (inAllowedOrigin(versionOrigins(version, sites), allowed)) return version.version;
  }
  return null;
}

function debFileName(record: DpkgRecord, version: string): string {
  return `${record.entry.name}_${version.replace(/:/g, '%3a')}_${record.entry.arch}.deb`;
}

function archName(record: DpkgRecord): string {
  return `${record.entry.name}:${record.entry.arch === 'all' ? 'amd64' : record.entry.arch}`;
}

function appendFile(host: PackageHost, path: string, text: string, gid = 0): void {
  host.vfs.writeFile(path, `${host.vfs.readFile(path) ?? ''}${text}`, 0, gid, 0o027);
}

function ensureLogDirectory(host: PackageHost): void {
  if (!host.vfs.exists(UNATTENDED_UPGRADES_LOG_DIRECTORY)) host.vfs.mkdirp(UNATTENDED_UPGRADES_LOG_DIRECTORY, 0o750, 0, ADM_GID);
}

const REBOOT_REQUIRED_FILE = '/var/run/reboot-required';

function rebootIfRequestedAndNeeded(host: PackageHost, configuration: AptConfiguration, log: Logger): void {
  if (!host.vfs.exists(REBOOT_REQUIRED_FILE) || !configuration.findBoolean('Unattended-Upgrade::Automatic-Reboot', false)) return;
  if (!configuration.findBoolean('Unattended-Upgrade::Automatic-Reboot-WithUsers', true)) {
    const users = [...new Set(host.runMaintainerScript('users').output.split(/\s+/).filter(Boolean))];
    if (users.length > 0) {
      const named = `{${users.map((user) => `'${user}'`).join(', ')}}`;
      log.warning(`Found ${REBOOT_REQUIRED_FILE}, but not rebooting because ${named} ${users.length === 1 ? 'is' : 'are'} logged in.`);
      return;
    }
  }
  log.warning(`Found ${REBOOT_REQUIRED_FILE}, rebooting`);
  const { output } = host.runMaintainerScript(`/sbin/shutdown -r ${configuration.find('Unattended-Upgrade::Automatic-Reboot-Time', 'now')}`);
  const message = output.trim();
  if (message !== '') log.warning(`Shutdown msg: b'${message}'`);
}

export function runUnattendedUpgrade(host: PackageHost, options: UnattendedUpgradeOptions, clock: UnattendedUpgradeClock): UnattendedUpgradeRun {
  const configuration = readAptConfiguration(host.vfs);
  const logDirectory = configuration.find('Unattended-Upgrade::LogDir', UNATTENDED_UPGRADES_LOG_DIRECTORY).replace(/\/+$/, '');
  const logFile = `${logDirectory}/${configuration.find('Unattended-Upgrade::LogFile', MAIN_LOG_NAME)}`;
  ensureLogDirectory(host);
  if (!host.vfs.exists(DPKG_LOG)) host.vfs.writeFile(DPKG_LOG, '', 0, 0, 0o022);
  const stdout: string[] = [];
  const verbose = options.verbose || configuration.findBoolean('Unattended-Upgrade::Verbose', false)
    || configuration.findBoolean('Unattended-Upgrade::Debug', false);
  const asctime = (): string => {
    const ms = clock.nowMs();
    return `${formatLocalTime('%F %T', ms, clock.zone())},${String(Math.floor(ms) % 1000).padStart(3, '0')}`;
  };
  const record = (level: string, message: string): void => {
    appendFile(host, logFile, `${asctime()} ${level} ${message}\n`);
    if (verbose) stdout.push(`${message}\n`);
  };
  const log: Logger = { info: (message) => record('INFO', message), warning: (message) => record('WARNING', message) };
  const dpkgStamp = (): string => formatLocalTime('%F  %T', clock.nowMs(), clock.zone());

  const patchDays = configuration.valueList('Unattended-Upgrade::Update-Days');
  if (patchDays.length > 0) {
    const today = ['%a', '%A', '%w'].map((format) => formatLocalTime(format, clock.nowMs(), clock.zone()));
    if (!today.some((day) => patchDays.includes(day))) {
      log.info(`Skipping update check: today is ${today[2]},${today[0]},${today[1]} but patch days are ${patchDays.join(', ')}`);
      return { stdout: stdout.join(''), exitCode: 0 };
    }
  }
  if (configuration.findBoolean('Unattended-Upgrade::OnlyOnACPower', true)) log.info(BATTERY_CHECK_SKIPPED);
  log.info('Starting unattended upgrades script');
  const allowed = allowedOrigins(configuration);
  log.info(`Allowed origins are: ${allowed.join(', ')}`);
  const blacklist = configuration.valueList('Unattended-Upgrade::Package-Blacklist');
  log.info(`Initial blacklist: ${blacklist.join(' ')}`);
  const whitelist = configuration.valueList('Unattended-Upgrade::Package-Whitelist');
  const strictWhitelist = configuration.findBoolean('Unattended-Upgrade::Package-Whitelist-Strict', false);
  log.info(`Initial whitelist (${strictWhitelist ? 'strict' : 'not strict'}): ${whitelist.join(' ')}`);

  const sites = siteOfSuites(host);
  const installed = packageRecords(host).filter((candidate) => candidate.state === 'installed' && candidate.want !== 'hold');
  const planned: PlannedUpgrade[] = [];
  const kept: Array<{ readonly name: string; readonly excuse: string }> = [];
  for (const current of installed) {
    const version = allowedVersionAbove(current, host, allowed, sites);
    if (version === null) continue;
    const name = current.entry.name;
    if (matchesAnyRegexp(name, blacklist)) kept.push({ name, excuse: `Package ${name} is blacklisted.` });
    else if (strictWhitelist && !matchesAnyRegexp(name, whitelist)) kept.push({ name, excuse: `Package ${name} is not on the strict whitelist.` });
    else planned.push({ record: current, version });
  }
  planned.sort((a, b) => (a.record.entry.name < b.record.entry.name ? -1 : 1));

  const finish = (): UnattendedUpgradeRun => {
    host.vfs.mkdirp('/var/lib/apt/periodic', 0o755, 0, 0);
    host.vfs.writeFile(STAMP_FILE, '', 0, 0, 0o022);
    if (!options.dryRun) rebootIfRequestedAndNeeded(host, configuration, log);
    return { stdout: stdout.join(''), exitCode: 0 };
  };
  const reportKept = (): void => {
    if (options.dryRun) {
      log.info("The list of kept packages can't be calculated in dry-run mode.");
      return;
    }
    for (const { excuse } of kept) log.info(excuse);
    if (kept.length > 0) {
      host.vfs.mkdirp(UNATTENDED_UPGRADES_STATE_DIRECTORY, 0o755, 0, 0);
      host.vfs.writeFile(KEPT_PACKAGES_FILE, kept.map(({ name }) => name).sort().join(' '), 0, 0, 0o022);
    } else if (host.vfs.exists(KEPT_PACKAGES_FILE)) {
      host.vfs.deleteFile(KEPT_PACKAGES_FILE);
    }
  };

  if (options.downloadOnly) {
    storeArchives(host, planned.map(({ record: current, version }) => ({ name: current.entry.name, version, arch: current.entry.arch })));
    return { stdout: stdout.join(''), exitCode: 0 };
  }
  if (planned.length === 0) {
    log.info('No packages found that can be upgraded unattended and no pending auto-removals');
    reportKept();
    return finish();
  }
  if (options.dryRun) log.info('Option --dry-run given, *not* performing real actions');
  log.info(`Packages that will be upgraded: ${planned.map((upgrade) => upgrade.record.entry.name).join(' ')}`);
  log.info(`Writing dpkg log to ${DPKG_LOG}`);
  const dpkgLog = new DpkgLog({ vfs: host.vfs, nowMs: () => clock.nowMs(), zone: () => clock.zone() });
  for (const { record: current, version } of planned) {
    if (options.dryRun) continue;
    const startedAtMs = clock.nowMs();
    const dpkgOutput = [
      `Preparing to unpack .../${debFileName(current, version)} ...`,
      `Unpacking ${current.entry.name} (${version}) over (${current.version}) ...`,
      `Setting up ${current.entry.name} (${version}) ...`,
    ].map((line) => `${line}\n`).join('');
    appendFile(host, DPKG_LOG, `Log started: ${dpkgStamp()}\n${dpkgOutput}`, ADM_GID);
    if (verbose) stdout.push(dpkgOutput);
    runAptHooks(host, 'DPkg::Pre-Invoke');
    const change = [{ entry: current.entry, from: current.version, to: version }];
    dpkgLog.unpacked(change);
    upgradePackage(host, current.entry, version);
    dpkgLog.configured(change);
    runAptHooks(host, 'DPkg::Post-Invoke');
    appendFile(host, DPKG_LOG, `Log ended: ${dpkgStamp()}\n\n`, ADM_GID);
    appendAptHistory(host.vfs, {
      commandLine: options.commandLine, startedAtMs, endedAtMs: clock.nowMs(), zone: clock.zone(),
      upgrade: [`${archName(current)} (${current.version}, ${version})`],
    });
  }
  log.info('All upgrades installed');
  reportKept();
  return finish();
}

export { UnknownMatcherError };
