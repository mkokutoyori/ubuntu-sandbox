import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import { runSnmpget, runSnmpgetnext } from '@/network/snmp/netsnmp/Snmpget';
import type { NetSnmpOutcome } from '@/network/snmp/netsnmp/NetSnmpArguments';
import { linuxNetSnmpHost } from './NetSnmpHost';

const OPTIONS: LinuxCommand['options'] = [
  { flag: '-v', description: 'specifies SNMP version to use (1|2c|3)', takesArg: true, argName: '1|2c|3' },
  { flag: '-c', description: 'set the community string', takesArg: true, argName: 'COMMUNITY' },
  { flag: '-t', description: 'set the request timeout (in seconds)', takesArg: true, argName: 'TIMEOUT' },
  { flag: '-r', description: 'set the number of retries', takesArg: true, argName: 'RETRIES' },
  { flag: '-O', description: 'Toggle various defaults controlling output display', takesArg: true, argName: 'OUTOPTS' },
  { flag: '-C', description: 'Set various application specific behaviours (f)', takesArg: true, argName: 'APPOPTS' },
  { flag: '-L', description: 'Toggle various defaults controlling logging (e, o, n)', takesArg: true, argName: 'LOGOPTS' },
  { flag: '-V', description: 'display package version number', aliases: ['--version'] },
];

function netSnmpRequestCommand(
  name: string, help: string, run: (host: ReturnType<typeof linuxNetSnmpHost>, args: string[]) => Promise<NetSnmpOutcome>,
): LinuxCommand {
  return {
    name,
    package: 'snmp',
    needsNetworkContext: true,
    foregroundClient: true,
    manSection: 1,
    usage: `${name} [APPLICATION OPTIONS] [COMMON OPTIONS] AGENT OID [OID]...`,
    help,
    complete: makeArgCompleter({
      flags: ['-v', '-c', '-t', '-r', '-O', '-C', '-L', '-V', '-h', '--help', '--version'],
      wordsAfter: { '-v': ['1', '2c', '3'] },
      hostsAtBarePosition: true,
    }),
    options: OPTIONS,
    async run(ctx: LinuxCommandContext, args: string[]): Promise<string> {
      const outcome = await run(linuxNetSnmpHost(ctx), args);
      return [outcome.stdout, outcome.stderr].filter((text) => text.length > 0).join('\n');
    },
    async runWithStatus(ctx: LinuxCommandContext, args: string[]) {
      const outcome = await run(linuxNetSnmpHost(ctx), args);
      return { output: outcome.stdout, exitCode: outcome.exitCode, stderr: outcome.stderr };
    },
  };
}

export const snmpgetCommand = netSnmpRequestCommand(
  'snmpget', 'snmpget - communicates with a network entity using SNMP GET requests', runSnmpget);
export const snmpgetnextCommand = netSnmpRequestCommand(
  'snmpgetnext', 'snmpgetnext - communicates with a network entity using SNMP GETNEXT requests', runSnmpgetnext);
