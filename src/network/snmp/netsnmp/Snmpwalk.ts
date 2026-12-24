import type { SnmpExchange, SnmpQueryPdu } from '../SnmpManager';
import { oidCompare, type SnmpVarBinding } from '../types';
import { formatObjectIdentifier, formatVariable, isExceptionValue } from './NetSnmpOutput';
import { netSnmpMibSearchPath, parseObjectIdentifier } from './NetSnmpOid';
import {
  parseNetSnmpArguments, type NetSnmpApplication, type NetSnmpOutcome,
} from './NetSnmpArguments';
import { connectPeer, errorStatusText, exchangeFailureText, exchangeWith, type NetSnmpHost } from './NetSnmpClient';

export type { NetSnmpHost } from './NetSnmpClient';

const DEFAULT_WALK_ROOT = '1.3.6.1.2.1';

const SNMPWALK_APPLICATION_USAGE: readonly string[] = [
  '  -C APPOPTS\t\tSet various application specific behaviours:',
  '\t\t\t  p:  print the number of variables found',
  '\t\t\t  i:  include given OID in the search range',
  "\t\t\t  I:  don't include the given OID, even if no results are returned",
  '\t\t\t  c:  do not check returned OIDs are increasing',
  '\t\t\t  t:  Display wall-clock time to complete the walk',
  '\t\t\t  T:  Display wall-clock time to complete each request',
  '\t\t\t  E {OID}:  End the walk at the specified OID',
];

interface WalkBehaviour {
  includeRequested: boolean;
  dontGetRequested: boolean;
  printStatistics: boolean;
  dontCheckOrdering: boolean;
  timeResults: boolean;
  timeResultsSingle: boolean;
  endName: string | null;
}

function successorOf(oid: string): string {
  const subIds = oid.split('.');
  subIds[subIds.length - 1] = (BigInt(subIds[subIds.length - 1]) + 1n).toString();
  return subIds.join('.');
}

function seconds(elapsedMs: number): string {
  return (elapsedMs / 1000).toFixed(6);
}

export async function runSnmpwalk(host: NetSnmpHost, argv: readonly string[]): Promise<NetSnmpOutcome> {
  const walk: WalkBehaviour = {
    includeRequested: false, dontGetRequested: false, printStatistics: false,
    dontCheckOrdering: false, timeResults: false, timeResultsSingle: false, endName: null,
  };
  const application: NetSnmpApplication = {
    name: 'snmpwalk',
    operandsUsage: ' [OID]',
    optionLetters: 'C',
    applicationUsage: SNMPWALK_APPLICATION_USAGE,
    applicationOption: (_letter, flags, takeNext) => {
      for (const flag of flags) {
        switch (flag) {
          case 'i': walk.includeRequested = !walk.includeRequested; break;
          case 'I': walk.dontGetRequested = !walk.dontGetRequested; break;
          case 'p': walk.printStatistics = !walk.printStatistics; break;
          case 'c': walk.dontCheckOrdering = !walk.dontCheckOrdering; break;
          case 't': walk.timeResults = !walk.timeResults; break;
          case 'T': walk.timeResultsSingle = !walk.timeResultsSingle; break;
          case 'E': walk.endName = takeNext() ?? null; break;
          default: return `Unknown flag passed to -C: ${flag}`;
        }
      }
      return null;
    },
  };

  const home = host.homeDirectory();
  const parsed = parseNetSnmpArguments(argv, application, home);
  if (parsed.kind === 'finished') return parsed.outcome;
  const { options, peername, operands } = parsed;

  const stdout: string[] = [];
  const stderr: string[] = [];
  const log = (line: string): void => {
    if (options.log === 'stderr') stderr.push(line);
    else if (options.log === 'stdout') stdout.push(line);
  };
  const outcome = (exitCode: number): NetSnmpOutcome =>
    ({ stdout: stdout.join('\n'), stderr: stderr.join('\n'), exitCode });

  const mibSearchPath = netSnmpMibSearchPath(home);
  let root = DEFAULT_WALK_ROOT;
  if (operands.length > 0) {
    const requested = parseObjectIdentifier(operands[0], mibSearchPath);
    if (requested.kind === 'unknown') {
      requested.diagnostics.forEach(log);
      return outcome(1);
    }
    root = requested.oid;
  }
  let end = successorOf(root);
  if (walk.endName !== null) {
    const requested = parseObjectIdentifier(walk.endName, mibSearchPath);
    if (requested.kind === 'unknown') {
      requested.diagnostics.forEach(log);
      return outcome(1);
    }
    end = requested.oid;
  }

  const connection = await connectPeer(host, 'snmpwalk', options, peername, { error: (line) => stderr.push(line), log });
  if (connection === null) return outcome(1);
  const { session } = connection;

  const print = (binding: SnmpVarBinding, prefix = ''): void => {
    stdout.push(prefix + formatVariable(binding, options.output));
  };
  const request = (pduType: SnmpQueryPdu, oid: string): Promise<SnmpExchange> =>
    exchangeWith(connection, options, pduType, [oid]);
  let numberPrinted = 0;
  const getAndPrint = async (oid: string): Promise<void> => {
    const answer = await request('get-request', oid);
    if (answer.kind !== 'response' || answer.packet.errorStatus !== 'no-error') return;
    for (const binding of answer.packet.varBindings) {
      numberPrinted++;
      print(binding);
    }
  };

  let exitCode = 0;
  let last: SnmpExchange['kind'] = 'unsent';
  try {
    if (walk.includeRequested) await getAndPrint(root);
    const startedAt = session.now();
    let name = root;
    let running = true;
    while (running) {
      const askedAt = session.now();
      const answer = await request('get-next-request', name);
      last = answer.kind;
      if (answer.kind === 'timeout') {
        stderr.push(`Timeout: No Response from ${peername}`);
        exitCode = 1;
        break;
      }
      if (answer.kind !== 'response') {
        log(`snmpwalk: ${exchangeFailureText(answer)}`);
        exitCode = 1;
        break;
      }
      const answeredAt = session.now();
      const response = answer.packet;
      if (response.errorStatus !== 'no-error') {
        running = false;
        if (response.errorStatus === 'no-such-name') {
          stdout.push('End of MIB');
        } else {
          stderr.push('Error in packet.');
          stderr.push(`Reason: ${errorStatusText(response.errorStatus)}`);
          if (response.errorIndex !== 0) {
            const failed = response.varBindings[response.errorIndex - 1];
            stderr.push(`Failed object: ${failed ? formatObjectIdentifier(failed.oid, options.output) : ''}`);
          }
          exitCode = 2;
        }
        continue;
      }
      for (const binding of response.varBindings) {
        if (oidCompare(end, binding.oid) <= 0) {
          running = false;
          continue;
        }
        numberPrinted++;
        print(binding, walk.timeResultsSingle ? `${seconds(answeredAt - askedAt)} s: ` : '');
        if (isExceptionValue(binding.value)) {
          running = false;
          continue;
        }
        if (!walk.dontCheckOrdering && oidCompare(name, binding.oid) >= 0) {
          stderr.push(`Error: OID not increasing: ${formatObjectIdentifier(name, options.output)} >= ${formatObjectIdentifier(binding.oid, options.output)}`);
          running = false;
          exitCode = 1;
        }
        name = binding.oid;
      }
    }
    const finishedAt = session.now();
    if (numberPrinted === 0 && last === 'response' && !walk.dontGetRequested) await getAndPrint(root);
    if (walk.printStatistics) stdout.push(`Variables found: ${numberPrinted}`);
    if (walk.timeResults) stderr.push(`Total traversal time = ${seconds(finishedAt - startedAt)} seconds`);
  } finally {
    session.close();
  }
  return outcome(exitCode);
}
