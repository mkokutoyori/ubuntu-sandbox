import { formatObjectIdentifier } from './NetSnmpOutput';
import { netSnmpMibSearchPath, parseObjectIdentifier } from './NetSnmpOid';
import {
  netSnmpUsage, parseNetSnmpArguments, type NetSnmpApplication, type NetSnmpOutcome,
} from './NetSnmpArguments';
import type { NetSnmpHost } from './NetSnmpClient';

const APPLICATION_USAGE: readonly string[] = [
  '  -C APPOPTS\t\tSet various application specific behaviours:',
  '\t\t\t  b:       brief field names',
  '\t\t\t  B:       do not use GETBULK requests',
  '\t\t\t  c<NUM>:  print table in columns of <NUM> chars width',
  '\t\t\t  f<STR>:  print table delimitied with <STR>',
  '\t\t\t  h:       print only the column headers',
  '\t\t\t  H:       print no column headers',
  '\t\t\t  i:       print index values',
  '\t\t\t  l:       left justify output',
  '\t\t\t  r<NUM>:  for GETBULK: set max-repeaters to <NUM>',
  '\t\t\t           for GETNEXT: retrieve <NUM> entries at a time',
  '\t\t\t  w<NUM>:  print table in parts of <NUM> chars width',
];

export async function runSnmptable(host: NetSnmpHost, argv: readonly string[]): Promise<NetSnmpOutcome> {
  const home = host.homeDirectory();
  const stdout: string[] = [];
  const stderr: string[] = [];
  const outcome = (exitCode: number): NetSnmpOutcome => ({ stdout: stdout.join('\n'), stderr: stderr.join('\n'), exitCode });
  const application: NetSnmpApplication = {
    name: 'snmptable', operandsUsage: ' TABLE-OID', optionLetters: 'C', applicationUsage: APPLICATION_USAGE,
    applicationOption: (_letter, flags, takeNext) => {
      const refuse = (option: string, value: string | undefined): string =>
        `${netSnmpUsage(application, home)}\nBad -C${option} option: ${value ?? 'no argument given'}`;
      for (const flag of flags) {
        if ('bBhHil'.includes(flag)) continue;
        if (flag === 'f') {
          if (takeNext() === undefined) return refuse('f', undefined);
        } else if (flag === 'w' || flag === 'r' || flag === 'c') {
          const value = takeNext();
          const number = value === undefined ? undefined : Number.parseInt(value, 10) || 0;
          if (value === undefined || number === 0 || (flag === 'c' && (number as number) <= 2)) return refuse(flag, value);
        } else return `Bad option after -C: ${flag}\n${netSnmpUsage(application, home)}`;
      }
      return null;
    },
  };
  const parsed = parseNetSnmpArguments(argv, application, home);
  if (parsed.kind === 'finished') return parsed.outcome;
  const { options, operands } = parsed;
  if (operands.length !== 1) {
    stderr.push('Must have exactly one table name', netSnmpUsage(application, home));
    return outcome(1);
  }
  const requested = parseObjectIdentifier(operands[0], netSnmpMibSearchPath(home));
  if (requested.kind === 'unknown') {
    requested.diagnostics.forEach((line) => stderr.push(line));
    return outcome(1);
  }
  const arcs = requested.oid.split('.');
  const tableName = arcs.length < 2 ? '' : formatObjectIdentifier(arcs.slice(0, -1).join('.'), options.output);
  stderr.push(`Was that a table? ${tableName}`);
  return outcome(1);
}
