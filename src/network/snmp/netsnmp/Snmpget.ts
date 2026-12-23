import type { SnmpExchange, SnmpQueryPdu } from '../SnmpManager';
import type { SnmpPacket } from '../types';
import { formatObjectIdentifier, formatVariable } from './NetSnmpOutput';
import { netSnmpMibSearchPath, parseObjectIdentifier } from './NetSnmpOid';
import {
  netSnmpUsage, parseNetSnmpArguments, type NetSnmpApplication, type NetSnmpOutcome,
} from './NetSnmpArguments';
import { connectPeer, errorStatusText, exchangeFailureText, exchangeWith, type NetSnmpHost } from './NetSnmpClient';

const SNMP_MAX_CMDLINE_OIDS = 128;

const SNMPGET_APPLICATION_USAGE: readonly string[] = [
  '  -C APPOPTS\t\tSet various application specific behaviours:',
  '\t\t\t  f:  do not fix errors and retry the request',
];

interface RequestFlavour {
  readonly name: 'snmpget' | 'snmpgetnext';
  readonly pduType: SnmpQueryPdu;
  readonly errorHeader: string;
}

const SNMPGET: RequestFlavour = { name: 'snmpget', pduType: 'get-request', errorHeader: 'Error in packet' };
const SNMPGETNEXT: RequestFlavour = { name: 'snmpgetnext', pduType: 'get-next-request', errorHeader: 'Error in packet.' };

async function runRequest(flavour: RequestFlavour, host: NetSnmpHost, argv: readonly string[]): Promise<NetSnmpOutcome> {
  let doNotFix = false;
  const application: NetSnmpApplication = {
    name: flavour.name,
    operandsUsage: ' OID [OID]...',
    optionLetters: 'C',
    applicationUsage: SNMPGET_APPLICATION_USAGE,
    applicationOption: (_letter, flags) => {
      for (const flag of flags) {
        if (flag !== 'f') return `Unknown flag passed to -C: ${flag}`;
        doNotFix = !doNotFix;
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
  const usage = (): NetSnmpOutcome => {
    stderr.push(netSnmpUsage(application, home));
    return outcome(1);
  };

  if (operands.length === 0) {
    stderr.push('Missing object name');
    return usage();
  }
  if (operands.length > SNMP_MAX_CMDLINE_OIDS) {
    stderr.push(`Too many object identifiers specified. Only ${SNMP_MAX_CMDLINE_OIDS} allowed in one request.`);
    return usage();
  }

  const connection = await connectPeer(host, flavour.name, options, peername, { error: (line) => stderr.push(line), log });
  if (connection === null) return outcome(1);

  const mibSearchPath = netSnmpMibSearchPath(home);
  try {
    let asked: string[] = [];
    let failures = 0;
    for (const name of operands) {
      const requested = parseObjectIdentifier(name, mibSearchPath);
      if (requested.kind === 'unknown') {
        requested.diagnostics.forEach(log);
        failures++;
      } else asked.push(requested.oid);
    }
    if (failures > 0) return outcome(1);

    let exitCode = 0;
    for (;;) {
      const answer: SnmpExchange = await exchangeWith(connection, options, flavour.pduType, asked);
      if (answer.kind === 'timeout') {
        stderr.push(`Timeout: No Response from ${peername}.`);
        return outcome(1);
      }
      if (answer.kind !== 'response') {
        log(`${flavour.name}: ${exchangeFailureText(answer)}`);
        return outcome(1);
      }
      const packet: SnmpPacket = answer.packet;
      if (packet.errorStatus === 'no-error') {
        for (const binding of packet.varBindings) stdout.push(formatVariable(binding, options.output));
        return outcome(exitCode);
      }
      stderr.push(flavour.errorHeader);
      stderr.push(`Reason: ${errorStatusText(packet.errorStatus)}`);
      if (packet.errorIndex !== 0) {
        const failed = packet.varBindings[packet.errorIndex - 1];
        stderr.push(`Failed object: ${failed ? formatObjectIdentifier(failed.oid, options.output) : ''}`);
        exitCode = 2;
      } else if (flavour.name === 'snmpget') exitCode = 2;
      if (doNotFix || packet.errorIndex < 1 || packet.errorIndex > asked.length || asked.length === 1) return outcome(exitCode);
      asked = asked.filter((_oid, index) => index !== packet.errorIndex - 1);
    }
  } finally {
    connection.session.close();
  }
}

export function runSnmpget(host: NetSnmpHost, argv: readonly string[]): Promise<NetSnmpOutcome> {
  return runRequest(SNMPGET, host, argv);
}

export function runSnmpgetnext(host: NetSnmpHost, argv: readonly string[]): Promise<NetSnmpOutcome> {
  return runRequest(SNMPGETNEXT, host, argv);
}
