import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import { runSnmptrap } from '@/network/snmp/netsnmp/Snmptrap';
import { linuxNetSnmpHost } from './NetSnmpHost';

function notificationCommand(name: 'snmptrap' | 'snmpinform', help: string): LinuxCommand {
  return {
    name,
    package: 'snmp',
    needsNetworkContext: true,
    foregroundClient: true,
    manSection: 1,
    usage: `${name} [COMMON OPTIONS] AGENT TRAP-PARAMETERS`,
    help,
    complete: makeArgCompleter({
      flags: ['-v', '-c', '-t', '-r', '-O', '-C', '-L', '-V', '-h', '--help', '--version'],
      wordsAfter: { '-v': ['1', '2c', '3'] },
      hostsAtBarePosition: true,
    }),
    options: [
      { flag: '-v', description: 'specifies SNMP version to use (1|2c|3)', takesArg: true, argName: '1|2c|3' },
      { flag: '-c', description: 'set the community string', takesArg: true, argName: 'COMMUNITY' },
      { flag: '-t', description: 'set the request timeout (in seconds)', takesArg: true, argName: 'TIMEOUT' },
      { flag: '-r', description: 'set the number of retries', takesArg: true, argName: 'RETRIES' },
      { flag: '-O', description: 'Toggle various defaults controlling output display', takesArg: true, argName: 'OUTOPTS' },
      { flag: '-C', description: 'Set various application specific behaviour (i)', takesArg: true, argName: 'APPOPTS' },
      { flag: '-L', description: 'Toggle various defaults controlling logging (e, o, n)', takesArg: true, argName: 'LOGOPTS' },
      { flag: '-V', description: 'display package version number', aliases: ['--version'] },
    ],
    async run(ctx: LinuxCommandContext, args: string[]): Promise<string> {
      const outcome = await runSnmptrap(linuxNetSnmpHost(ctx), args, name);
      return [outcome.stdout, outcome.stderr].filter((text) => text.length > 0).join('\n');
    },
    async runWithStatus(ctx: LinuxCommandContext, args: string[]) {
      const outcome = await runSnmptrap(linuxNetSnmpHost(ctx), args, name);
      return { output: outcome.stdout, exitCode: outcome.exitCode, stderr: outcome.stderr };
    },
  };
}

export const snmptrapCommand = notificationCommand('snmptrap', 'snmptrap - sends an SNMP notification to a manager');
export const snmpinformCommand = notificationCommand('snmpinform', 'snmpinform - sends an SNMP notification to a manager and waits for the acknowledgement');
