import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import { parseSnmptrapdArguments, snmptrapdUsageText } from '@/network/snmp/trapd/SnmptrapdArguments';

const BINARY = '/usr/sbin/snmptrapd';
const UNIT = 'snmptrapd';

interface Outcome {
  output: string;
  exitCode: number;
  stderr?: string;
}

function run(ctx: LinuxCommandContext, args: string[]): Outcome {
  const parsed = parseSnmptrapdArguments(args);
  if (parsed.kind === 'exit') {
    return { output: parsed.stdout, exitCode: parsed.exitCode, ...(parsed.stderr === '' ? {} : { stderr: parsed.stderr }) };
  }
  const service = ctx.executor.snmptrapdService;
  if (service === null) return { output: '', exitCode: 1, stderr: `snmptrapd: ${BINARY}: not available on this machine` };
  if (service.isRunning()) {
    return { output: '', exitCode: 1, stderr: 'snmptrapd: a second instance is not simulated; stop the running one first' };
  }
  service.setCommandLine(parsed.commandLine, ctx.executor.userMgr.currentUid);
  ctx.executor.serviceMgr.launchByHand(UNIT);
  return { output: '', exitCode: service.isRunning() ? 0 : 1 };
}

export const snmptrapdCommand: LinuxCommand = {
  name: 'snmptrapd',
  package: 'snmptrapd',
  needsNetworkContext: true,
  binaryPath: BINARY,
  manSection: 8,
  usage: 'snmptrapd [OPTIONS] [LISTENING ADDRESSES]',
  help: 'snmptrapd - Receive and log SNMP trap messages.',
  helpText: snmptrapdUsageText(),
  complete: makeArgCompleter({
    flags: ['-a', '-A', '-c', '-C', '-d', '-D', '-f', '-F', '-g', '-h', '-H', '-I', '-L', '-m', '-M', '-n', '-O', '-p', '-t', '-u', '-v', '-x', '-X',
      '--help', '--version'],
  }),
  options: [
    { flag: '-a', description: 'ignore authentication failure traps' },
    { flag: '-A', description: 'append to log file rather than truncating it' },
    { flag: '-c', description: 'read FILE as a configuration file', takesArg: true, argName: 'FILE' },
    { flag: '-C', description: 'do not read the default configuration files' },
    { flag: '-f', description: 'do not fork from the shell' },
    { flag: '-F', description: 'use specified format for logging to standard error', takesArg: true, argName: 'FORMAT' },
    { flag: '-n', description: 'use numeric addresses instead of attempting hostname lookups (no DNS)' },
    { flag: '-p', description: 'store process id in FILE', takesArg: true, argName: 'FILE' },
    { flag: '-t', description: 'Prevent traps from being logged to syslog' },
    { flag: '-O', description: 'toggle options controlling output display', takesArg: true, argName: 'OUTOPTS' },
    { flag: '-L', description: 'toggle options controlling where to log to', takesArg: true, argName: 'LOGOPTS' },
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
