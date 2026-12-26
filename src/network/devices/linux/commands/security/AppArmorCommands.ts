import { emit, outputOf, type ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { runAaStatus } from '../../apparmor/AaStatus';
import type { ProfileModeVerb } from '../../apparmor/ProfileModeTool';
import type { LearningTool } from '../../apparmor/utils/LearningTools';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { commandResultOf, completeLinesResultOf } from '../ToolOutputShape';

interface AppArmorTool {
  readonly name: string;
  readonly binaryPath: string;
  readonly summary: string;
  readonly usage: string;
  readonly manSection: number;
  readonly readsStdin?: boolean;
  readonly package?: string;
  execute(ctx: LinuxCommandContext, args: readonly string[], stdin: string | undefined): ToolOutput;
}

function appArmorCommand({ execute, summary, ...tool }: AppArmorTool): LinuxCommand {
  return {
    package: 'apparmor', ...tool, help: summary, needsNetworkContext: true, ownsHelpOption: true,
    run: (ctx, args, stdin) => commandResultOf(execute(ctx, args, stdin)).interleaved,
    runWithStatusSync: (ctx, args, stdin) => completeLinesResultOf(execute(ctx, args, stdin)),
    runWithStatus: async (ctx, args, stdin) => completeLinesResultOf(execute(ctx, args, stdin)),
  };
}

function printed(stdout: string, exitCode = 0): ToolOutput {
  const out = outputOf();
  emit(out, 'stdout', stdout);
  out.exitCode = exitCode;
  return out;
}

export const apparmorParserCommand = appArmorCommand({
  name: 'apparmor_parser', binaryPath: '/usr/sbin/apparmor_parser', summary: 'loads AppArmor profiles into the kernel', usage: 'apparmor_parser [options] [profile]',
  manSection: 8, readsStdin: true, execute: ({ executor }, args, stdin) => executor.runApparmorParser('apparmor_parser', args, stdin),
});

const statusCommand = (name: string): LinuxCommand => appArmorCommand({
  name, binaryPath: `/usr/sbin/${name}`, summary: 'display various information about the current AppArmor policy.', usage: `${name} [option]`, manSection: 8,
  execute: ({ executor }, args) => runAaStatus(executor.appArmorStatusHost(), name, args),
});

export const aaStatusCommand = statusCommand('aa-status');
export const apparmorStatusCommand = statusCommand('apparmor_status');

const ENABLED_HELP = `aa-enabled: [options]
  options:
  -x | --exclusive    Shared interfaces must be available
  -q | --quiet        Don't print out any messages
  -h | --help         Print help
`;
const MOST_ENABLED_OPTIONS = 2;

export const aaEnabledCommand = appArmorCommand({
  name: 'aa-enabled', binaryPath: '/usr/bin/aa-enabled', summary: 'test whether AppArmor is enabled', usage: 'aa-enabled [options]', manSection: 1,
  execute: (_ctx, args) => {
    if (args.length > MOST_ENABLED_OPTIONS) return printed(`unknown or incompatible options\n${ENABLED_HELP}`, 1);
    let quiet = false;
    for (const option of args) {
      if (option === '--quiet' || option === '-q') quiet = true;
      else if (option === '--help' || option === '-h') return printed(ENABLED_HELP, 1);
      else if (option !== '--exclusive' && option !== '-x') return printed(`unknown option '${args[0]}'\n${ENABLED_HELP}`, 1);
    }
    return printed(quiet ? '' : 'Yes\n');
  },
});

export const aaTeardownCommand = appArmorCommand({
  name: 'aa-teardown', binaryPath: '/usr/sbin/aa-teardown', summary: 'unload all AppArmor profiles', usage: 'aa-teardown', manSection: 8,
  execute: ({ executor }, args) => {
    if (args.length > 0) return printed('Usage: /usr/sbin/aa-teardown\n\nUnloads all AppArmor profiles\n', 1);
    return executor.runApparmorService('stop');
  },
});

const REMOVE_UNKNOWN_USAGE = `usage: /usr/sbin/aa-remove-unknown [options]

Remove profiles unknown to the system

Options:
 -h, --help	Show this help message and exit
 -n		Dry run; don't remove profiles
`;

export const aaRemoveUnknownCommand = appArmorCommand({
  name: 'aa-remove-unknown', binaryPath: '/usr/sbin/aa-remove-unknown', summary: 'remove unknown AppArmor profiles', usage: 'aa-remove-unknown [option]', manSection: 8,
  execute: ({ executor }, args) => {
    if (args.length === 1 && (args[0] === '-h' || args[0] === '--help')) return printed(REMOVE_UNKNOWN_USAGE);
    if (args.length > 1 || (args.length === 1 && args[0] !== '-n')) {
      const out = outputOf();
      emit(out, 'stderr', REMOVE_UNKNOWN_USAGE);
      out.exitCode = 1;
      return out;
    }
    return executor.removeUnknownApparmorProfiles(args.length === 1);
  },
});

const modeCommand = (verb: ProfileModeVerb, summary: string): LinuxCommand => appArmorCommand({
  name: `aa-${verb}`, binaryPath: `/usr/sbin/aa-${verb}`, package: 'apparmor-utils', summary, usage: `aa-${verb} <executable> [<executable> ...] [-d /path/to/profiles] [--no-reload]`, manSection: 8,
  execute: ({ executor }, args) => executor.changeProfileMode(verb, args),
});

export const aaEnforceCommand = modeCommand('enforce', 'set an AppArmor security profile to enforce mode from being disabled or complain mode.');
export const aaComplainCommand = modeCommand('complain', 'set an AppArmor security profile to complain mode.');
export const aaDisableCommand = modeCommand('disable', 'disable an AppArmor security profile');
export const aaAuditCommand = modeCommand('audit', 'set an AppArmor security profile to audit mode.');

const learningCommand = (tool: LearningTool, summary: string, usage: string): LinuxCommand => appArmorCommand({
  name: `aa-${tool}`, binaryPath: `/usr/sbin/aa-${tool}`, package: 'apparmor-utils', summary, usage: `aa-${tool} ${usage}`, manSection: 8, readsStdin: true,
  execute: ({ executor }, args, stdin) => executor.runLearningTool(tool, args, stdin),
});

export const aaLogprofCommand = learningCommand('logprof', 'utility for updating AppArmor security profiles', '[-d /path/to/profiles] [-f /path/to/logfile] [-m <mark in logfile>]');
export const aaGenprofCommand = learningCommand('genprof', 'profile generation utility for AppArmor', '<executable> [-d /path/to/profiles] [-f /path/to/logfile]');
export const aaAutodepCommand = learningCommand('autodep', 'guess basic AppArmor profile requirements', '<executable> [<executable> ...] [-d /path/to/profiles] [-f]');
export const aaCleanprofCommand = learningCommand('cleanprof', 'clean an existing AppArmor security profile.', '<executable> [<executable> ...] [-d /path/to/profiles] [-s]');
export const aaUnconfinedCommand = learningCommand('unconfined', 'output a list of processes with tcp or udp ports that do not have AppArmor profiles loaded', '[--paranoid] [--with-ss | --with-netstat]');
