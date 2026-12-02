import { oidCompare, oidStartsWith } from '../types';
import { formatObjectIdentifier, formatVariable, isExceptionValue } from './NetSnmpOutput';
import { netSnmpMibSearchPath, parseObjectIdentifier } from './NetSnmpOid';
import {
  netSnmpUsage, parseNetSnmpArguments, type NetSnmpApplication, type NetSnmpOutcome,
} from './NetSnmpArguments';
import { connectPeer, errorStatusText, exchangeWith, type NetSnmpHost } from './NetSnmpClient';

const DEFAULT_WALK_ROOT = '1.3.6.1.2.1';
const DEFAULT_REPETITIONS = 10;

const BULKGET_USAGE: readonly string[] = [
  '  -C APPOPTS\t\tSet various application specific behaviours:',
  '\t\t\t  n<NUM>:  set non-repeaters to <NUM>',
  '\t\t\t  r<NUM>:  set max-repeaters to <NUM>',
];

const BULKWALK_USAGE: readonly string[] = [
  '  -C APPOPTS\t\tSet various application specific behaviours:',
  '\t\t\t  c:       do not check returned OIDs are increasing',
  '\t\t\t  i:       include given OIDs in the search range',
  '\t\t\t  n<NUM>:  set non-repeaters to <NUM>',
  '\t\t\t  p:       print the number of variables found',
  '\t\t\t  r<NUM>:  set max-repeaters to <NUM>',
];

interface BulkSettings {
  nonRepeaters: number;
  maxRepetitions: number;
  dontCheckOrdering: boolean;
  includeRequested: boolean;
  printStatistics: boolean;
}

function strtol(text: string): { value: number; consumed: number } {
  const match = /^\s*([+-]?)(0[xX][0-9a-fA-F]+|0[0-7]*|[1-9]\d*)/.exec(text);
  if (match === null) return { value: 0, consumed: 0 };
  const digits = match[2];
  const value = /^0[xX]/.test(digits) ? Number.parseInt(digits, 16) : digits.length > 1 && digits.startsWith('0') ? Number.parseInt(digits, 8) : Number(digits);
  return { value: match[1] === '-' ? -value : value, consumed: match[0].length };
}

function bulkOption(settings: BulkSettings, walk: boolean, usage: () => string): (letter: string, flags: string) => string | null {
  return (_letter, flags) => {
    let rest = flags;
    while (rest.length > 0) {
      const flag = rest[0];
      rest = rest.slice(1);
      if (flag === 'n' || flag === 'r') {
        const number = strtol(rest);
        if (number.consumed === 0) return usage();
        if (flag === 'r') settings.maxRepetitions = number.value;
        else settings.nonRepeaters = number.value;
        rest = rest.slice(number.consumed);
        if (/^\s/.test(rest)) return null;
      } else if (walk && flag === 'c') settings.dontCheckOrdering = !settings.dontCheckOrdering;
      else if (walk && flag === 'i') settings.includeRequested = !settings.includeRequested;
      else if (walk && flag === 'p') settings.printStatistics = !settings.printStatistics;
      else return `Unknown flag passed to -C: ${flag}`;
    }
    return null;
  };
}

function refusal(name: string, version: string, settings: BulkSettings): string | null {
  if (version === 'v1') return `${name}: Cannot send V2 PDU on V1 session`;
  if (settings.maxRepetitions < 0) return `${name}: Bad value for max-repetitions`;
  if (settings.nonRepeaters < 0) return `${name}: Bad value for non-repeaters`;
  return null;
}

function newSettings(): BulkSettings {
  return { nonRepeaters: 0, maxRepetitions: DEFAULT_REPETITIONS, dontCheckOrdering: false, includeRequested: false, printStatistics: false };
}

export async function runSnmpbulkget(host: NetSnmpHost, argv: readonly string[]): Promise<NetSnmpOutcome> {
  const settings = newSettings();
  const home = host.homeDirectory();
  const application: NetSnmpApplication = {
    name: 'snmpbulkget', operandsUsage: ' OID [OID]...', optionLetters: 'C', applicationUsage: BULKGET_USAGE,
    applicationOption: (letter, flags) => bulkOption(settings, false, () => netSnmpUsage(application, home))(letter, flags),
  };
  const parsed = parseNetSnmpArguments(argv, application, home);
  if (parsed.kind === 'finished') return parsed.outcome;
  const { options, peername, operands } = parsed;
  const stdout: string[] = [];
  const stderr: string[] = [];
  const outcome = (exitCode: number): NetSnmpOutcome => ({ stdout: stdout.join('\n'), stderr: stderr.join('\n'), exitCode });
  if (operands.length < settings.nonRepeaters) {
    stderr.push('snmpbulkget: need more objects than <nonrep>');
    return outcome(1);
  }
  const mibSearchPath = netSnmpMibSearchPath(home);
  const asked: string[] = [];
  for (const name of operands) {
    const requested = parseObjectIdentifier(name, mibSearchPath);
    if (requested.kind === 'unknown') {
      stderr.push(...requested.diagnostics);
      return outcome(1);
    }
    asked.push(requested.oid);
  }
  const connection = await connectPeer(host, 'snmpbulkget', options, peername, {
    error: (line) => stderr.push(line),
    log: (line) => { if (options.log === 'stderr') stderr.push(line); else if (options.log === 'stdout') stdout.push(line); },
  });
  if (connection === null) return outcome(1);
  try {
    const refused = refusal('snmpbulkget', options.version, settings);
    if (refused !== null) {
      stderr.push(refused);
      return outcome(1);
    }
    const answer = await exchangeWith(connection, options, 'get-bulk-request', asked, undefined,
      { nonRepeaters: settings.nonRepeaters, maxRepetitions: settings.maxRepetitions });
    if (answer.kind === 'timeout') {
      stderr.push(`Timeout: No Response from ${peername}`);
      return outcome(1);
    }
    if (answer.kind !== 'response') {
      stderr.push('snmpbulkget: Failure in sendto (Network is unreachable)');
      return outcome(1);
    }
    const packet = answer.packet;
    if (packet.errorStatus === 'no-error') {
      for (const binding of packet.varBindings) stdout.push(formatVariable(binding, options.output));
      return outcome(0);
    }
    if (packet.errorStatus === 'no-such-name') {
      stdout.push('End of MIB.');
      return outcome(0);
    }
    stderr.push('Error in packet.', `Reason: ${errorStatusText(packet.errorStatus)}`);
    if (packet.errorIndex !== 0) {
      const failed = packet.varBindings[packet.errorIndex - 1];
      stderr.push(`Failed object: ${failed ? formatObjectIdentifier(failed.oid, options.output) : ''}`);
    }
    return outcome(2);
  } finally {
    connection.session.close();
  }
}

export async function runSnmpbulkwalk(host: NetSnmpHost, argv: readonly string[]): Promise<NetSnmpOutcome> {
  const settings = newSettings();
  const home = host.homeDirectory();
  const application: NetSnmpApplication = {
    name: 'snmpbulkwalk', operandsUsage: ' [OID]', optionLetters: 'C', applicationUsage: BULKWALK_USAGE,
    applicationOption: (letter, flags) => bulkOption(settings, true, () => netSnmpUsage(application, home))(letter, flags),
  };
  const parsed = parseNetSnmpArguments(argv, application, home);
  if (parsed.kind === 'finished') return parsed.outcome;
  const { options, peername, operands } = parsed;
  const stdout: string[] = [];
  const stderr: string[] = [];
  const log = (line: string): void => {
    if (options.log === 'stderr') stderr.push(line);
    else if (options.log === 'stdout') stdout.push(line);
  };
  const outcome = (exitCode: number): NetSnmpOutcome => ({ stdout: stdout.join('\n'), stderr: stderr.join('\n'), exitCode });
  let root = DEFAULT_WALK_ROOT;
  if (operands.length > 0) {
    const requested = parseObjectIdentifier(operands[0], netSnmpMibSearchPath(home));
    if (requested.kind === 'unknown') {
      stderr.push(...requested.diagnostics);
      return outcome(1);
    }
    root = requested.oid;
  }
  const connection = await connectPeer(host, 'snmpbulkwalk', options, peername, { error: (line) => stderr.push(line), log });
  if (connection === null) return outcome(1);
  let printed = 0;
  let exitCode = 0;
  let succeeded = false;
  try {
    const getAndPrint = async (): Promise<void> => {
      const answer = await exchangeWith(connection, options, 'get-request', [root]);
      if (answer.kind !== 'response' || answer.packet.errorStatus !== 'no-error') return;
      for (const binding of answer.packet.varBindings) {
        printed++;
        stdout.push(formatVariable(binding, options.output));
      }
    };
    if (settings.includeRequested) await getAndPrint();
    const refused = refusal('snmpbulkwalk', options.version, settings);
    if (refused !== null) {
      stderr.push(refused);
      return outcome(1);
    }
    let name = root;
    let running = true;
    while (running) {
      const answer = await exchangeWith(connection, options, 'get-bulk-request', [name], undefined,
        { nonRepeaters: settings.nonRepeaters, maxRepetitions: settings.maxRepetitions });
      succeeded = answer.kind === 'response';
      if (answer.kind === 'timeout') {
        stderr.push(`Timeout: No Response from ${peername}`);
        exitCode = 1;
        break;
      }
      if (answer.kind !== 'response') {
        log('snmpbulkwalk: Failure in sendto (Network is unreachable)');
        exitCode = 1;
        break;
      }
      const response = answer.packet;
      if (response.errorStatus !== 'no-error') {
        running = false;
        if (response.errorStatus === 'no-such-name') stdout.push('End of MIB');
        else {
          stderr.push('Error in packet.', `Reason: ${errorStatusText(response.errorStatus)}`);
          if (response.errorIndex !== 0) {
            const failed = response.varBindings[response.errorIndex - 1];
            stderr.push(`Failed object: ${failed ? formatObjectIdentifier(failed.oid, options.output) : ''}`);
          }
          exitCode = 2;
        }
        continue;
      }
      response.varBindings.forEach((binding, position) => {
        if (!oidStartsWith(binding.oid, root)) {
          running = false;
          return;
        }
        printed++;
        stdout.push(formatVariable(binding, options.output));
        if (isExceptionValue(binding.value)) {
          running = false;
          return;
        }
        if (!settings.dontCheckOrdering && oidCompare(name, binding.oid) >= 0) {
          stderr.push(`Error: OID not increasing: ${formatObjectIdentifier(name, options.output)} >= ${formatObjectIdentifier(binding.oid, options.output)}`);
          running = false;
          exitCode = 1;
        }
        if (position === response.varBindings.length - 1) name = binding.oid;
      });
    }
    if (printed === 0 && succeeded) await getAndPrint();
    if (settings.printStatistics) stdout.push(`Variables found: ${printed}`);
  } finally {
    connection.session.close();
  }
  return outcome(exitCode);
}
