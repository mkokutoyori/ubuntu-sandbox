import { shellQuote } from '../interaction/ShellWords';
import type { LinuxCommandExecutor } from '../LinuxCommandExecutor';
import type { PackageHost } from './PackageInstaller';
import { DpkgLog } from './DpkgLog';
import { packageRecords, type DpkgRecord } from './PackageState';
import { enabledSources, type AptSource } from './AptSources';
import { upgradeCandidate, type ArchiveVersion } from './AptArchive';

export const READING_LISTS = 'Reading package lists... Done';
export const PREAMBLE = [READING_LISTS, 'Building dependency tree... Done', 'Reading state information... Done'];

export const SIMULATION_FLAGS = new Set(['-s', '--simulate', '--just-print', '--dry-run', '--recon', '--no-act', '-h', '--help', '-v', '--version']);

export function summary(installed: number, removed: number, upgraded = 0, kept = 0): string {
  return `${upgraded} upgraded, ${installed} newly installed, ${removed} to remove and ${kept} not upgraded.`;
}

const SET_BY_THE_SHELL: ReadonlySet<string> = new Set(['BASHOPTS', 'BASH_VERSINFO', 'EUID', 'PPID', 'SHELLOPTS', 'UID']);

const exportsOf = (environment: Readonly<Record<string, string>>): string => Object.entries(environment)
  .filter(([name]) => /^[A-Za-z_]\w*$/.test(name) && !SET_BY_THE_SHELL.has(name)).map(([name, value]) => `export ${name}=${shellQuote(value)}`).join('\n');

export function aptHostOf(executor: LinuxCommandExecutor): PackageHost {
  const { vfs, serviceMgr, userMgr } = executor;
  return {
    vfs, serviceMgr, userMgr,
    shippedFile: (path) => executor.shippedFile(path),
    adduser: (args) => executor.handleAdduser([...args]),
    mapPrograms: () => executor.processMgr.mapMissingImages(),
    runMaintainerScript: (script) => executor.executeChild(`(\n${exportsOf(executor.commandEnvironment())}\n${script}\n)`),
  };
}

export function dpkgLogOf(executor: LinuxCommandExecutor): DpkgLog {
  const { vfs, serviceMgr } = executor;
  return new DpkgLog({ vfs, nowMs: () => serviceMgr.nowUsec() / 1000, zone: () => serviceMgr.zone() });
}

const SHOW_LIST_WIDTH = 76;

export function showList(title: string, names: readonly string[]): string[] {
  const lines = [title];
  let used = 0;
  for (const name of names) {
    if (used === 0 || used + name.length >= SHOW_LIST_WIDTH) {
      lines.push(`  ${name}`);
      used = name.length;
    } else {
      lines[lines.length - 1] += ` ${name}`;
      used += 1 + name.length;
    }
  }
  return lines;
}

export interface Upgrade {
  readonly record: DpkgRecord;
  readonly candidate: ArchiveVersion;
}

export function sourcesOf(host: PackageHost): AptSource[] {
  return enabledSources(host.vfs);
}

export function pendingUpgrades(host: PackageHost, records: readonly DpkgRecord[] = packageRecords(host)): Upgrade[] {
  const sources = sourcesOf(host);
  return records
    .filter((record) => record.state === 'installed')
    .flatMap((record) => {
      const candidate = upgradeCandidate(record.entry.name, record.version, sources);
      return candidate === null ? [] : [{ record, candidate }];
    })
    .sort((a, b) => (a.record.entry.name < b.record.entry.name ? -1 : 1));
}

export function withoutHeld(upgrades: readonly Upgrade[]): { chosen: Upgrade[]; held: Upgrade[] } {
  return {
    chosen: upgrades.filter((upgrade) => upgrade.record.want !== 'hold'),
    held: upgrades.filter((upgrade) => upgrade.record.want === 'hold'),
  };
}

export function upgradeHead(upgrades: readonly Upgrade[], held: readonly Upgrade[] = []): string[] {
  const lines = [...PREAMBLE, 'Calculating upgrade... Done'];
  if (held.length > 0) lines.push(...showList('The following packages have been kept back:', held.map((u) => u.record.entry.name)));
  if (upgrades.length > 0) lines.push(...showList('The following packages will be upgraded:', upgrades.map((u) => u.record.entry.name)));
  lines.push(summary(0, 0, upgrades.length, held.length));
  return lines;
}

export const ASSUME_YES = new Set(['-y', '--yes', '--assume-yes']);
export const UPGRADE_VERBS = new Set(['upgrade', 'full-upgrade', 'dist-upgrade']);
export const CONTINUE_QUESTION = 'Do you want to continue? [Y/n] ';

export function aptConfirmationPrompt(executor: LinuxCommandExecutor, args: readonly string[]): string | null {
  const operands = args.filter((a) => !a.startsWith('-'));
  if (!UPGRADE_VERBS.has(operands[0] ?? '') || executor.userMgr.currentUid !== 0) return null;
  if (args.some((a) => ASSUME_YES.has(a) || SIMULATION_FLAGS.has(a))) return null;
  const { chosen, held } = withoutHeld(pendingUpgrades(aptHostOf(executor)));
  if (chosen.length === 0) return null;
  return [...upgradeHead(chosen, held), CONTINUE_QUESTION].join('\n');
}

export function aptAnswerIsYes(answer: string): boolean {
  return answer.trim() === '' || /^[yY]/.test(answer.trim());
}


export const DOWNLOAD_ONLY = new Set(['-d', '--download-only']);
