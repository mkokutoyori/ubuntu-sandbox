import { vb, type SnmpVarBinding } from '../types';
import { formatObjectIdentifier, formatVariable } from './NetSnmpOutput';
import { netSnmpMibSearchPath, parseObjectIdentifier } from './NetSnmpOid';
import {
  netSnmpUsage, parseNetSnmpArguments, type NetSnmpApplication, type NetSnmpOutcome,
} from './NetSnmpArguments';
import { connectPeer, errorStatusText, exchangeFailureText, exchangeWith, type NetSnmpHost } from './NetSnmpClient';
import { parseVariable } from './NetSnmpVariable';

const SNMP_MAX_CMDLINE_OIDS = 128;
const TYPE_LETTERS = '=iu3taosxdb';

const SNMPSET_APPLICATION_USAGE: readonly string[] = [
  '  -C APPOPTS\t\tSet various application specific behaviours:',
  "\t\t\t  q:  don't print results on success",
  '',
  '  TYPE: one of i, u, t, a, o, s, x, d, b',
  '\ti: INTEGER, u: unsigned INTEGER, t: TIMETICKS, a: IPADDRESS',
  '\to: OBJID, s: STRING, x: HEX STRING, d: DECIMAL STRING, b: BITS',
  '\tU: unsigned int64, I: signed int64, F: float, D: double',
];

export async function runSnmpset(host: NetSnmpHost, argv: readonly string[]): Promise<NetSnmpOutcome> {
  let quiet = false;
  const application: NetSnmpApplication = {
    name: 'snmpset',
    operandsUsage: ' OID TYPE VALUE [OID TYPE VALUE]...',
    optionLetters: 'C',
    applicationUsage: SNMPSET_APPLICATION_USAGE,
    applicationOption: (_letter, flags) => {
      for (const flag of flags) {
        if (flag !== 'q') return `Unknown flag passed to -C: ${flag}`;
        quiet = true;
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
  const outcome = (exitCode: number): NetSnmpOutcome => ({ stdout: stdout.join('\n'), stderr: stderr.join('\n'), exitCode });
  const withUsage = (message: string): NetSnmpOutcome => {
    stderr.push(message, netSnmpUsage(application, home));
    return outcome(1);
  };

  if (operands.length === 0) return withUsage('Missing object name');
  if (operands.length > 3 * SNMP_MAX_CMDLINE_OIDS) {
    return withUsage(`Too many assignments specified. Only ${SNMP_MAX_CMDLINE_OIDS} allowed in one request.`);
  }
  const triples: Array<{ name: string; type: string; value: string }> = [];
  for (let at = 0; at < operands.length; at++) {
    const name = operands[at++];
    if (at >= operands.length) {
      stderr.push(`${name}: Needs type and value`);
      return outcome(1);
    }
    const type = operands[at++];
    if (!TYPE_LETTERS.includes(type[0] ?? '') && !'IUFD'.includes(type[0] ?? '')) {
      stderr.push(`${name}: Bad object type: ${type[0] ?? ''}`);
      return outcome(1);
    }
    if (at >= operands.length) {
      stderr.push(`${name}: Needs value`);
      return outcome(1);
    }
    triples.push({ name, type: type[0], value: operands[at] });
  }

  const connection = await connectPeer(host, 'snmpset', options, peername, {
    error: (line) => stderr.push(line),
    log: (line) => { if (options.log !== 'none') stderr.push(line); },
  });
  if (connection === null) return outcome(1);
  try {
    const mibSearchPath = netSnmpMibSearchPath(home);
    const bindings: SnmpVarBinding[] = [];
    let failures = 0;
    for (const triple of triples) {
      const oid = parseObjectIdentifier(triple.name, mibSearchPath);
      if (oid.kind === 'unknown') {
        stderr.push(...oid.diagnostics);
        failures++;
        continue;
      }
      const added = parseVariable(triple.name, triple.type, triple.value, mibSearchPath);
      if (added.kind === 'error') {
        stderr.push(...added.lines);
        failures++;
      } else bindings.push(vb(oid.oid, added.value));
    }
    if (failures > 0) return outcome(1);
    const answer = await exchangeWith(connection, options, 'set-request', [], bindings);
    if (answer.kind === 'timeout') {
      stderr.push(`Timeout: No Response from ${peername}`);
      return outcome(1);
    }
    if (answer.kind !== 'response') {
      stderr.push(`snmpset: ${exchangeFailureText(answer)}`);
      return outcome(1);
    }
    const packet = answer.packet;
    if (packet.errorStatus === 'no-error') {
      if (!quiet) for (const binding of packet.varBindings) stdout.push(formatVariable(binding, options.output));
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
