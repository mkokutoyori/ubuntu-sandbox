import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import { parseSnmpdArguments, snmpdUsageText } from '@/network/snmp/snmpd/SnmpdArguments';

const BINARY = '/usr/sbin/snmpd';
const UNIT = 'snmpd';

interface Outcome {
  output: string;
  exitCode: number;
  stderr?: string;
}

function home(ctx: LinuxCommandContext): string {
  return ctx.executor.userMgr.getUser(ctx.executor.userMgr.currentUser)?.home ?? '/root';
}

function run(ctx: LinuxCommandContext, args: string[]): Outcome {
  const parsed = parseSnmpdArguments(args, home(ctx));
  if (parsed.kind === 'exit') {
    return { output: parsed.stdout, exitCode: parsed.exitCode, ...(parsed.stderr === '' ? {} : { stderr: parsed.stderr }) };
  }
  const service = ctx.executor.snmpdService;
  if (service === null) return { output: '', exitCode: 1, stderr: `snmpd: ${BINARY}: not available on this machine` };
  if (service.isRunning()) {
    return { output: '', exitCode: 1, stderr: 'snmpd: a second instance is not simulated; stop the running one first' };
  }
  service.setCommandLine(parsed.commandLine, ctx.executor.userMgr.currentUid);
  ctx.executor.serviceMgr.launchByHand(UNIT);
  return { output: '', exitCode: service.isRunning() ? 0 : 1 };
}

export const snmpdCommand: LinuxCommand = {
  name: 'snmpd',
  package: 'snmpd',
  needsNetworkContext: true,
  binaryPath: BINARY,
  manSection: 8,
  usage: 'snmpd [OPTIONS] [LISTENING ADDRESSES]',
  help: 'snmpd - daemon to respond to SNMP request packets.',
  helpText: snmpdUsageText('$HOME'),
  complete: makeArgCompleter({
    flags: ['-a', '-A', '-c', '-C', '-d', '-D', '-f', '-g', '-h', '-H', '-I', '-L', '-m', '-M', '-p', '-q', '-r', '-u', '-v', '-V', '-x', '-X', '--help', '--version'],
  }),
  options: [
    { flag: '-A', description: 'append to the logfile rather than truncating it' },
    { flag: '-c', description: 'read FILE(s) as configuration file(s)', takesArg: true, argName: 'FILE[,...]' },
    { flag: '-C', description: 'do not read the default configuration files' },
    { flag: '-f', description: 'do not fork from the shell' },
    { flag: '-L', description: 'toggle options controlling where to log to', takesArg: true, argName: 'LOGOPTS' },
    { flag: '-p', description: 'store process id in FILE', takesArg: true, argName: 'FILE' },
    { flag: '-v', description: 'display version information', aliases: ['--version'] },
    { flag: '-h', description: 'display this usage message', aliases: ['--help'] },
  ],
  run(ctx: LinuxCommandContext, args: string[]): string {
    const outcome = run(ctx, args);
    return [outcome.output, outcome.stderr ?? ''].filter((text) => text.length > 0).join('\n');
  },
  runWithStatusSync(ctx: LinuxCommandContext, args: string[]): Outcome {
    return run(ctx, args);
  },
};
