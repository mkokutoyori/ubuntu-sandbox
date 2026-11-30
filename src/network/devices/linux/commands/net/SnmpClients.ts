import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import { runSnmpbulkget, runSnmpbulkwalk } from '@/network/snmp/netsnmp/Snmpbulk';
import { runSnmpset } from '@/network/snmp/netsnmp/Snmpset';
import { startSnmpdelta } from '@/network/snmp/netsnmp/Snmpdelta';
import { runSnmpstatus } from '@/network/snmp/netsnmp/Snmpstatus';
import { runSnmptable } from '@/network/snmp/netsnmp/Snmptable';
import type { NetSnmpHost } from '@/network/snmp/netsnmp/NetSnmpClient';
import type { NetSnmpOutcome } from '@/network/snmp/netsnmp/NetSnmpArguments';
import { linuxNetSnmpHost } from './NetSnmpHost';

type Runner = (host: NetSnmpHost, argv: readonly string[]) => Promise<NetSnmpOutcome>;

function clientCommand(name: string, usage: string, help: string, run: Runner): LinuxCommand {
  return {
    name,
    package: 'snmp',
    needsNetworkContext: true,
    foregroundClient: true,
    manSection: 1,
    usage: `${name} ${usage}`,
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
      { flag: '-C', description: 'Set various application specific behaviours', takesArg: true, argName: 'APPOPTS' },
      { flag: '-V', description: 'display package version number', aliases: ['--version'] },
    ],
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

export const snmpsetCommand = clientCommand('snmpset', '[COMMON OPTIONS] AGENT OID TYPE VALUE [OID TYPE VALUE]...', 'snmpset - communicates with a network entity using SNMP SET requests', runSnmpset);
export const snmpbulkgetCommand = clientCommand('snmpbulkget', '[COMMON OPTIONS] AGENT OID [OID]...', 'snmpbulkget - communicates with a network entity using SNMP GETBULK requests', runSnmpbulkget);
export const snmpbulkwalkCommand = clientCommand('snmpbulkwalk', '[COMMON OPTIONS] AGENT [OID]', 'snmpbulkwalk - retrieve a subtree of management values using SNMP GETBULK requests', runSnmpbulkwalk);
export const snmpstatusCommand = clientCommand('snmpstatus', '[COMMON OPTIONS] AGENT', 'snmpstatus - retrieves a fixed set of management information from a network entity', runSnmpstatus);
export const snmptableCommand = clientCommand('snmptable', '[COMMON OPTIONS] AGENT TABLE-OID', 'snmptable - retrieve an SNMP table and display it in tabular form', runSnmptable);
export const snmpdeltaCommand = clientCommand('snmpdelta', '[OPTIONS] AGENT oid [oid ...]', 'snmpdelta - monitor deltas of integer valued SNMP variables', async (host, argv) => {
  const started = await startSnmpdelta(host, argv);
  if ('outcome' in started) return started.outcome;
  started.run.close();
  return { stdout: '', stderr: 'snmpdelta: it polls until interrupted, so it runs only as the foreground command of a terminal (not in a pipeline, a script or a command list)', exitCode: 1 };
});
