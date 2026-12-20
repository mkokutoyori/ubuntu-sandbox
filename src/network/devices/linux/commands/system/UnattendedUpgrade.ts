import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { packageHostOf } from './Apt';
import { runUnattendedUpgrade, UnknownMatcherError } from '../../packages/UnattendedUpgrade';
import { AptConfigurationError } from '../../packages/AptConfiguration';

const PROGRAM = 'unattended-upgrade';
const PROGRAM_PATH = `/usr/bin/${PROGRAM}`;
const USAGE = `Usage: ${PROGRAM} [options]`;

const HELP = [
  USAGE,
  '',
  'Options:',
  '  -h, --help            show this help message and exit',
  '  -d, --debug           print debug messages',
  '  --apt-debug           make apt/libapt print verbose debug messages',
  '  -v, --verbose         print info messages',
  '  --dry-run             Simulation, download but do not install',
  '  --download-only       Only download, do not even try to install.',
  '  --minimal-upgrade-steps',
  '                        Upgrade in minimal steps (and allow interrupting with',
  '                        SIGTERM) (default)',
  '  --no-minimal-upgrade-steps',
  '                        Upgrade all packages together instead of in smaller',
  '                        sets',
].join('\n');

const FLAGS: Readonly<Record<string, 'debug' | 'verbose' | 'dryRun' | 'downloadOnly' | 'other'>> = {
  '-d': 'debug', '--debug': 'debug', '-v': 'verbose', '--verbose': 'verbose',
  '--dry-run': 'dryRun', '--download-only': 'downloadOnly', '--apt-debug': 'other',
  '--minimal-upgrade-steps': 'other', '--no-minimal-upgrade-steps': 'other', '--minimal_upgrade_steps': 'other',
};

const LONG_OPTIONS = Object.keys(FLAGS).filter((flag) => flag.startsWith('--')).concat('--help');

function optionError(message: string): { output: string; stderr: string; exitCode: number } {
  return { output: '', stderr: `${USAGE}\n\n${PROGRAM}: error: ${message}`, exitCode: 2 };
}

function expandLong(flag: string): string | 'ambiguous' | null {
  const name = flag.split('=')[0];
  if (LONG_OPTIONS.includes(name)) return name;
  const matches = LONG_OPTIONS.filter((option) => option.startsWith(name));
  if (matches.length === 1) return matches[0];
  return matches.length > 1 ? 'ambiguous' : null;
}

function runCommand(ctx: LinuxCommandContext, args: string[]): { output: string; stderr?: string; exitCode: number } {
  const chosen = new Set<string>();
  const operands: string[] = [];
  for (const arg of args) {
    if (arg.startsWith('--')) {
      const name = expandLong(arg);
      if (name === null) return optionError(`no such option: ${arg.split('=')[0]}`);
      if (name === 'ambiguous') {
        const prefix = arg.split('=')[0];
        const candidates = LONG_OPTIONS.filter((option) => option.startsWith(prefix)).sort();
        return optionError(`ambiguous option: ${prefix} (${candidates.join(', ')}?)`);
      }
      if (arg.includes('=')) return optionError(`${name} option does not take a value`);
      if (name === '--help') return { output: HELP, exitCode: 0 };
      chosen.add(FLAGS[name]);
    } else if (arg.startsWith('-') && arg.length > 1) {
      for (const letter of arg.slice(1)) {
        if (letter === 'h') return { output: HELP, exitCode: 0 };
        const flag = FLAGS[`-${letter}`];
        if (flag === undefined) return optionError(`no such option: -${letter}`);
        chosen.add(flag);
      }
    } else {
      operands.push(arg);
    }
  }
  if (ctx.executor.userMgr.currentUid !== 0) return { output: 'You need to be root to run this application', exitCode: 1 };
  const serviceMgr = ctx.executor.serviceMgr;
  try {
    const run = runUnattendedUpgrade(packageHostOf(ctx), {
      dryRun: chosen.has('dryRun'),
      verbose: chosen.has('verbose') || chosen.has('debug'),
      downloadOnly: chosen.has('downloadOnly'),
      commandLine: [PROGRAM_PATH, ...args].join(' '),
    }, { nowMs: () => serviceMgr.nowUsec() / 1000, zone: () => serviceMgr.zone() });
    return { output: run.stdout.replace(/\n$/, ''), exitCode: run.exitCode };
  } catch (error) {
    if (error instanceof UnknownMatcherError) return { output: '', stderr: error.message, exitCode: 1 };
    if (error instanceof AptConfigurationError) return { output: '', stderr: `SystemError: E:${error.message}`, exitCode: 1 };
    throw error;
  }
}

export const unattendedUpgradeCommand: LinuxCommand = {
  name: PROGRAM,
  package: 'unattended-upgrades',
  needsNetworkContext: true,
  ignoresStdin: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: `${PROGRAM} [options]`,
  help: 'Automatic installation of security upgrades.',
  run: (ctx, args) => runCommand(ctx, args).output,
  runWithStatusSync: (ctx, args) => runCommand(ctx, args),
};
