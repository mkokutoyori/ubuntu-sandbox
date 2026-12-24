import type { LinuxCommand } from '../LinuxCommand';
import { packageHostOf } from './Apt';
import { sourcesOf, pendingUpgrades, withoutHeld } from '../../packages/AptUpgrade';
import { archiveVersions } from '../../packages/AptArchive';
import { compareDebianVersions } from '../../packages/DebianVersion';
import type { PackageHost } from '../../packages/PackageInstaller';
import { packageRecords, type DpkgRecord } from '../../packages/PackageState';
import { readAptConfiguration } from '../../packages/AptConfiguration';

const PROGRAM = 'apt-check';
const SECURITY_SUITE = 'jammy-security';

export interface UpdateCount {
  readonly names: readonly string[];
  readonly security: number;
}

export function countUpdates(host: PackageHost, records: readonly DpkgRecord[] = packageRecords(host)): UpdateCount {
  const sources = sourcesOf(host);
  const { chosen } = withoutHeld(pendingUpgrades(host, records));
  const security = chosen.filter(({ record }) => archiveVersions(record.entry.name, sources)
    .some((known) => known.suites.includes(SECURITY_SUITE) && compareDebianVersions(known.version, record.version) > 0));
  return { names: chosen.map(({ record }) => record.entry.name), security: security.length };
}

export function humanReadableSummary({ names, security }: UpdateCount, showsEsm: boolean): string {
  const lines = showsEsm ? ['Expanded Security Maintenance for Applications is not enabled.', ''] : [];
  lines.push(`${names.length} ${names.length === 1 ? 'update' : 'updates'} can be applied immediately.`);
  if (security > 0) lines.push(security === 1 ? '1 of these updates is a standard security update.' : `${security} of these updates are standard security updates.`);
  if (names.length > 0) lines.push('To see these additional updates run: apt list --upgradable');
  if (showsEsm) lines.push('', 'Enable ESM Apps to receive additional future security updates.', 'See https://ubuntu.com/esm or run: sudo pro status');
  return `${lines.join('\n')}\n`;
}

const HELP = [
  `Usage: ${PROGRAM} [options]`, '', 'Options:',
  '  -h, --help            show this help message and exit',
  '  -p, --package-names   Show the packages that are going to be',
  '                        installed/upgraded',
  '  --human-readable      Show human readable output on stdout',
  '  --no-esm-messages     Do not show esm related messages in human readable',
  '                        output',
  '  --security-updates-unattended',
  '                        Return the time in days when security updates are',
  '                        installed unattended (0 means disabled)', '',
].join('\n');

const OPTIONS = ['--help', '--package-names', '--human-readable', '--no-esm-messages', '--security-updates-unattended'];
const LETTERS: Readonly<Record<string, string>> = { h: '--help', p: '--package-names' };

function runAptCheck(host: PackageHost, args: readonly string[]): { output: string; stderr?: string; exitCode: number } {
  const refused = (message: string) => ({ output: '', stderr: `Usage: ${PROGRAM} [options]\n\n${PROGRAM}: error: ${message}\n`, exitCode: 2 });
  const chosen = new Set<string>();
  for (const word of args.filter((arg) => arg.startsWith('-') && arg !== '-')) {
    const names = word.startsWith('--') ? [word] : [...word.slice(1)].map((letter) => LETTERS[letter] ?? `-${letter}`);
    for (const name of names) {
      const matches = OPTIONS.includes(name) ? [name] : OPTIONS.filter((option) => name.startsWith('--') && option.startsWith(name));
      if (matches.length === 0) return refused(`no such option: ${name}`);
      if (matches.length > 1) return refused(`ambiguous option: ${name} (${[...matches].sort().join(', ')}?)`);
      chosen.add(matches[0]);
    }
  }
  if (chosen.has('--help')) return { output: HELP, exitCode: 0 };
  if (chosen.has('--security-updates-unattended')) return { output: '', exitCode: readAptConfiguration(host.vfs).findInteger('APT::Periodic::Unattended-Upgrade', 0) };
  const updates = countUpdates(host);
  if (chosen.has('--package-names')) return { output: '', stderr: updates.names.join('\n'), exitCode: 0 };
  if (chosen.has('--human-readable')) return { output: humanReadableSummary(updates, !chosen.has('--no-esm-messages')), exitCode: 0 };
  return { output: '', stderr: `${updates.names.length};${updates.security}`, exitCode: 0 };
}

export const aptCheckCommand: LinuxCommand = {
  name: PROGRAM,
  package: 'update-notifier-common',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: `${PROGRAM} [options]`,
  help: 'Count the updates that can be applied.',
  run: (ctx, args) => runAptCheck(packageHostOf(ctx), args).output,
  runWithStatusSync: (ctx, args) => runAptCheck(packageHostOf(ctx), args),
};
