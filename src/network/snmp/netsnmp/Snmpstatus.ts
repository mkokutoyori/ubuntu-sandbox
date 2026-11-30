import type { SnmpExchange } from '../SnmpManager';
import type { SnmpPacket, SnmpValue } from '../types';
import { oidStartsWith } from '../types';
import { formatObjectIdentifier, formatVariable, isExceptionValue, octetsOf } from './NetSnmpOutput';
import { parseNetSnmpArguments, type NetSnmpApplication, type NetSnmpOutcome } from './NetSnmpArguments';
import { connectPeer, errorStatusText, exchangeWith, type NetSnmpHost } from './NetSnmpClient';

const SYS_DESCR = '1.3.6.1.2.1.1.1.0';
const SYS_UP_TIME = '1.3.6.1.2.1.1.3.0';
const IP_IN_RECEIVES = '1.3.6.1.2.1.4.3.0';
const IP_OUT_REQUESTS = '1.3.6.1.2.1.4.10.0';
const IF_OPER_STATUS = '1.3.6.1.2.1.2.2.1.8';
const IF_IN_UCAST_PKTS = '1.3.6.1.2.1.2.2.1.11';
const IF_IN_NUCAST_PKTS = '1.3.6.1.2.1.2.2.1.12';
const IF_OUT_UCAST_PKTS = '1.3.6.1.2.1.2.2.1.17';
const IF_OUT_NUCAST_PKTS = '1.3.6.1.2.1.2.2.1.18';
const IF_STATUS_UP = 1;

const APPLICATION_USAGE: readonly string[] = [
  '  -C APPOPTS\t\tSet various application specific behaviours:',
  '\t\t\t  f:  do not fix errors and retry the request',
];

export function uptimeString(ticks: number, quickPrint = false): string {
  const centiseconds = ticks % 100;
  let rest = Math.floor(ticks / 100);
  const days = Math.floor(rest / 86400);
  rest %= 86400;
  const hours = Math.floor(rest / 3600);
  rest %= 3600;
  const minutes = Math.floor(rest / 60);
  const seconds = rest % 60;
  const pad = (value: number): string => String(value).padStart(2, '0');
  const clock = `${hours}:${pad(minutes)}:${pad(seconds)}.${pad(centiseconds)}`;
  if (quickPrint) return `${days}:${hours}:${pad(minutes)}:${pad(seconds)}.${pad(centiseconds)}`;
  if (days === 0) return clock;
  return `${days} ${days === 1 ? 'day' : 'days'}, ${clock}`;
}

function integerOf(value: SnmpValue): number {
  return Number(value.value) | 0;
}

export async function runSnmpstatus(host: NetSnmpHost, argv: readonly string[]): Promise<NetSnmpOutcome> {
  let doNotFix = false;
  const application: NetSnmpApplication = {
    name: 'snmpstatus', operandsUsage: '', optionLetters: 'C', applicationUsage: APPLICATION_USAGE,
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
  const { options, peername } = parsed;
  const stdout: string[] = [];
  const stderr: string[] = [];
  const log = (line: string): void => {
    if (options.log === 'stderr') stderr.push(line);
    else if (options.log === 'stdout') stdout.push(line);
  };
  const outcome = (exitCode: number): NetSnmpOutcome => ({ stdout: stdout.join('\n'), stderr: stderr.join('\n'), exitCode });
  const connection = await connectPeer(host, 'snmpstatus', options, peername, { error: (line) => stderr.push(line), log });
  if (connection === null) return outcome(1);
  const reportError = (packet: SnmpPacket): void => {
    stderr.push('Error in packet.', `Reason: ${errorStatusText(packet.errorStatus)}`);
    if (packet.errorIndex !== 0) {
      const failed = packet.varBindings[packet.errorIndex - 1];
      stderr.push(`Failed object: ${failed === undefined ? '' : formatObjectIdentifier(failed.oid, options.output)}`);
    }
  };
  try {
    let asked = [SYS_DESCR, SYS_UP_TIME, IP_IN_RECEIVES, IP_OUT_REQUESTS];
    let description: string | null = null;
    let uptime = 0;
    let ipIn = 0;
    let ipOut = 0;
    for (;;) {
      const answer: SnmpExchange = await exchangeWith(connection, options, 'get-request', asked);
      if (answer.kind === 'timeout') {
        stderr.push(`Timeout: No Response from ${peername}`);
        return outcome(1);
      }
      if (answer.kind !== 'response') {
        log('snmpstatus: Failure in sendto (Network is unreachable)');
        return outcome(2);
      }
      const packet = answer.packet;
      if (packet.errorStatus === 'no-error') {
        for (const binding of packet.varBindings) {
          const exception = isExceptionValue(binding.value);
          if (binding.oid === SYS_DESCR) description = exception ? '' : new TextDecoder().decode(octetsOf(binding.value));
          else if (exception) continue;
          else if (binding.oid === SYS_UP_TIME) uptime = Number(binding.value.value) >>> 0;
          else if (binding.oid === IP_IN_RECEIVES) ipIn = integerOf(binding.value);
          else if (binding.oid === IP_OUT_REQUESTS) ipOut = integerOf(binding.value);
        }
        break;
      }
      reportError(packet);
      if (doNotFix || packet.errorIndex < 1 || packet.errorIndex > asked.length || asked.length === 1) break;
      asked = asked.filter((_oid, index) => index !== packet.errorIndex - 1);
    }
    let exitCode = 0;
    const local = host.localAddress();
    const address = `UDP: [${connection.server}]:${connection.port.value}->[${local === null ? '0.0.0.0' : local}]:${connection.session.localPort}`;
    stdout.push(`[${address}]=>[${description ?? '(null)'}] Up: ${uptimeString(uptime, options.output.quickPrint)}`);

    let query = [IF_OPER_STATUS, IF_IN_UCAST_PKTS, IF_IN_NUCAST_PKTS, IF_OUT_UCAST_PKTS, IF_OUT_NUCAST_PKTS];
    let interfaces = 0;
    let down = 0;
    let received = 0;
    let transmitted = 0;
    let good = 5;
    while (good === 5) {
      good = 0;
      const answer: SnmpExchange = await exchangeWith(connection, options, 'get-next-request', query);
      if (answer.kind === 'timeout') {
        stderr.push(`Timeout: No Response from ${peername}`);
        exitCode = 1;
        break;
      }
      if (answer.kind !== 'response') {
        log('snmpstatus: Failure in sendto (Network is unreachable)');
        exitCode = 1;
        break;
      }
      const packet = answer.packet;
      if (packet.errorStatus !== 'no-error') {
        reportError(packet);
        exitCode = 2;
        break;
      }
      const next: string[] = [];
      for (const binding of packet.varBindings) {
        if (isExceptionValue(binding.value)) {
          stdout.push(formatVariable(binding, options.output));
          continue;
        }
        const type = binding.value.type;
        const column = [IF_OPER_STATUS, IF_IN_UCAST_PKTS, IF_IN_NUCAST_PKTS, IF_OUT_UCAST_PKTS, IF_OUT_NUCAST_PKTS]
          .find((root) => oidStartsWith(binding.oid, root));
        if (column === IF_OPER_STATUS && type === 'integer') {
          if (integerOf(binding.value) !== IF_STATUS_UP) down++;
        } else if ((column === IF_IN_UCAST_PKTS || column === IF_IN_NUCAST_PKTS) && type === 'counter32') {
          received += integerOf(binding.value);
        } else if ((column === IF_OUT_UCAST_PKTS || column === IF_OUT_NUCAST_PKTS) && type === 'counter32') {
          transmitted += integerOf(binding.value);
        } else continue;
        next.push(binding.oid);
        good++;
      }
      if (good === 5) interfaces++;
      query = next;
    }
    stdout.push(`Interfaces: ${interfaces}, Recv/Trans packets: ${received}/${transmitted} | IP: ${ipIn}/${ipOut}`);
    if (down > 0) stdout.push(`${down} interface${down > 1 ? 's are' : ' is'} down!`);
    return outcome(exitCode);
  } finally {
    connection.session.close();
  }
}
