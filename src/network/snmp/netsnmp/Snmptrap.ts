import { IPAddress } from '../../core/types';
import { OID_SYS_UPTIME, vb, UDP_PORT_SNMP_TRAP, type SnmpPacket, type SnmpTrapV1Packet, type SnmpVarBinding } from '../types';
import { OID_SNMP_TRAP_OID } from '../SnmpNotification';
import { netSnmpMibSearchPath, parseObjectIdentifier } from './NetSnmpOid';
import {
  netSnmpUsage, parseNetSnmpArguments, type NetSnmpApplication, type NetSnmpOutcome,
} from './NetSnmpArguments';
import { connectPeer, exchangeFailureText, exchangeWith, type NetSnmpHost } from './NetSnmpClient';
import { parseVariable } from './NetSnmpVariable';

const DEFAULT_ENTERPRISE = '1.3.6.1.4.1.3.1.1';

const TRAP_APPLICATION_USAGE: readonly string[] = [
  '  -C APPOPTS\t\tSet various application specific behaviour:',
  '\t\t\t  i:  send an INFORM instead of a TRAP',
  '',
  '  -v 1 TRAP-PARAMETERS:',
  '\t enterprise-oid agent trap-type specific-type uptime [OID TYPE VALUE]...',
  '  or',
  '  -v 2 TRAP-PARAMETERS:',
  '\t uptime trapoid [OID TYPE VALUE] ...',
];

function leadingInteger(text: string): number {
  const match = /^\s*[+-]?\d+/.exec(text);
  return match === null ? 0 : Number(BigInt.asIntN(64, BigInt(match[0].trim())));
}

export async function runSnmptrap(
  host: NetSnmpHost, argv: readonly string[], program: 'snmptrap' | 'snmpinform',
): Promise<NetSnmpOutcome> {
  let inform = program === 'snmpinform';
  const application: NetSnmpApplication = {
    name: program,
    operandsUsage: ' TRAP-PARAMETERS',
    optionLetters: 'C',
    applicationUsage: TRAP_APPLICATION_USAGE,
    applicationOption: (_letter, flags) => {
      for (const flag of flags) {
        if (flag !== 'i') return `Unknown flag passed to -C: ${flag}`;
        inform = true;
      }
      return null;
    },
  };

  const home = host.homeDirectory();
  const parsed = parseNetSnmpArguments(argv, application, home);
  if (parsed.kind === 'finished') return parsed.outcome;
  const { options, peername, operands } = parsed;
  const name = inform ? 'snmpinform' : 'snmptrap';

  const stdout: string[] = [];
  const stderr: string[] = [];
  const log = (line: string): void => {
    if (options.log === 'stderr') stderr.push(line);
    else if (options.log === 'stdout') stdout.push(line);
  };
  const outcome = (exitCode: number): NetSnmpOutcome =>
    ({ stdout: stdout.join('\n'), stderr: stderr.join('\n'), exitCode });
  const withUsage = (message: string): NetSnmpOutcome => {
    stderr.push(message, netSnmpUsage({ ...application, name }, home));
    return outcome(1);
  };

  if (options.version === 'v3') {
    stderr.push(`${name}: sending an SNMPv3 notification from this command is not simulated; use -v 1 or -v 2c`);
    return outcome(1);
  }
  const connection = await connectPeer(host, name, options, peername,
    { error: (line) => stderr.push(line), log }, { defaultPort: UDP_PORT_SNMP_TRAP, hostDiagnostic: 'snmptrap' });
  if (connection === null) return outcome(1);

  try {
    const mibSearchPath = netSnmpMibSearchPath(home);
    const bindings: SnmpVarBinding[] = [];
    let cursor = 0;
    const next = (): string | undefined => operands[cursor++];
    let v1: Omit<SnmpTrapV1Packet, 'varBindings'> | null = null;

    if (options.version === 'v1') {
      if (inform) {
        stderr.push('Cannot send INFORM as SNMPv1 PDU');
        return outcome(1);
      }
      const enterpriseText = next();
      if (enterpriseText === undefined) return withUsage('No enterprise oid');
      let enterprise = DEFAULT_ENTERPRISE;
      if (enterpriseText !== '') {
        const parsedOid = parseObjectIdentifier(enterpriseText, mibSearchPath);
        if (parsedOid.kind === 'unknown') {
          stderr.push(...parsedOid.diagnostics, netSnmpUsage({ ...application, name }, home));
          return outcome(1);
        }
        enterprise = parsedOid.oid;
      }
      const agentText = next();
      if (agentText === undefined) return withUsage('Missing agent parameter');
      let agentAddress: IPAddress | null;
      if (agentText.length > 0) {
        agentAddress = IPAddress.tryParse(agentText) ?? await host.resolveHostname(agentText);
        if (agentAddress === null) {
          stderr.push(`unknown host: ${agentText}`);
          return outcome(1);
        }
      } else agentAddress = host.localAddress() ?? new IPAddress('0.0.0.0');
      const genericText = next();
      if (genericText === undefined) return withUsage('Missing generic-trap parameter');
      const specificText = next();
      if (specificText === undefined) return withUsage('Missing specific-trap parameter');
      const uptimeText = next();
      if (uptimeText === undefined) return withUsage('Missing uptime parameter');
      v1 = {
        type: 'snmp', version: 'v1', community: options.community ?? '', pduType: 'trap-v1',
        enterprise, agentAddress, genericTrap: leadingInteger(genericText), specificTrap: leadingInteger(specificText),
        timestamp: uptimeText === '' ? host.uptimeTicks() : leadingInteger(uptimeText),
      };
    } else {
      const uptimeText = next();
      if (uptimeText === undefined) return withUsage('Missing up-time parameter');
      const uptime = parseVariable(OID_SYS_UPTIME, 't', uptimeText === '' ? String(host.uptimeTicks()) : uptimeText, mibSearchPath);
      if (uptime.kind === 'value') bindings.push(vb(OID_SYS_UPTIME, uptime.value));
      const trapText = next();
      if (trapText === undefined) return withUsage('Missing trap-oid parameter');
      const trap = parseVariable(trapText, 'o', trapText, mibSearchPath);
      if (trap.kind === 'error') {
        stderr.push(...trap.lines);
        return outcome(1);
      }
      bindings.push(vb(OID_SNMP_TRAP_OID, trap.value));
    }

    while (cursor < operands.length) {
      const start = cursor;
      cursor += 3;
      if (cursor > operands.length) {
        stderr.push(`${operands[start]}: Missing type/value for variable`);
        return outcome(1);
      }
      const variable = operands[start];
      const oid = parseObjectIdentifier(variable, mibSearchPath);
      if (oid.kind === 'unknown') {
        stderr.push(...oid.diagnostics);
        return outcome(1);
      }
      const added = parseVariable(variable, operands[start + 1][0] ?? '', operands[start + 2], mibSearchPath);
      if (added.kind === 'error') {
        stderr.push(...added.lines);
        return outcome(1);
      }
      bindings.push(vb(oid.oid, added.value));
    }

    if (inform) {
      const answer = await exchangeWith(connection, options, 'inform-request', [], bindings);
      if (answer.kind === 'response') return outcome(0);
      stderr.push(`snmpinform: ${exchangeFailureText(answer)}`);
      return outcome(1);
    }

    const message: SnmpPacket | SnmpTrapV1Packet = v1 !== null
      ? { ...v1, varBindings: bindings }
      : {
        type: 'snmp', version: 'v2c', community: options.community ?? '', pduType: 'trap-v2',
        requestId: connection.session.now() & 0x7fffffff, errorStatus: 'no-error', errorIndex: 0, varBindings: bindings,
      };
    if (!connection.session.notify(connection.server, connection.port, message)) {
      stderr.push('snmptrap: Failure in sendto (Network is unreachable)');
      return outcome(1);
    }
    return outcome(0);
  } finally {
    connection.session.close();
  }
}
