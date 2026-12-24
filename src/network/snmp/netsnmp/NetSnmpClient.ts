import { IPAddress } from '../../core/types';
import { PortNumber } from '../../core/ports/PortNumber';
import type { SnmpClientSession } from '../SnmpClientSession';
import type { SnmpExchange, SnmpQuery, SnmpQueryPdu } from '../SnmpManager';
import { SNMP_ERROR_STATUS, UDP_PORT_SNMP, type SnmpErrorStatus, type SnmpVarBinding } from '../types';
import type { UsmFault } from '../v3/UsmEngine';
import type { NetSnmpSessionOptions } from './NetSnmpArguments';

export interface NetSnmpHost {
  resolveHostname(name: string): Promise<IPAddress | null>;
  openSession(processName: string): SnmpClientSession | null;
  homeDirectory(): string;
  uptimeTicks(): number;
  localAddress(): IPAddress | null;
}

const ERROR_STATUS_TEXT: readonly string[] = [
  '(noError) No Error',
  '(tooBig) Response message would have been too large.',
  '(noSuchName) There is no such variable name in this MIB.',
  '(badValue) The value given has the wrong type or length.',
  '(readOnly) The two parties used do not have access to use the specified SNMP PDU.',
  '(genError) A general failure occurred',
  'noAccess',
  'wrongType (The set datatype does not match the data type the agent expects)',
  'wrongLength (The set value has an illegal length from what the agent expects)',
  'wrongEncoding',
  'wrongValue (The set value is illegal or unsupported in some way)',
  'noCreation (That table does not support row creation or that object can not ever be created)',
  'inconsistentValue (The set value is illegal or unsupported in some way)',
  'resourceUnavailable (This is likely a out-of-memory failure within the agent)',
  'commitFailed',
  'undoFailed',
  'authorizationError (access denied to that object)',
  'notWritable (That object does not support modification)',
  'inconsistentName (That object can not currently be created)',
];

export function errorStatusText(status: SnmpErrorStatus): string {
  return ERROR_STATUS_TEXT[SNMP_ERROR_STATUS[status]] ?? 'Unknown Error';
}

type PeerAddress =
  | { readonly kind: 'udp'; readonly host: string; readonly port: PortNumber }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'refused'; readonly reason: string };

const OTHER_TRANSPORT_DOMAINS = new Set([
  'tcp', 'udp6', 'tcp6', 'udpv6', 'tcpv6', 'udpipv6', 'tcpipv6', 'unix', 'ipx',
  'aal5pvc', 'pvc', 'tls', 'dtls', 'dtlsudp', 'tlstcp', 'ssh', 'callback', 'alias',
]);

export function parsePeer(peername: string, defaultPort: number = UDP_PORT_SNMP): PeerAddress {
  let address = peername;
  const domain = /^([A-Za-z0-9]+):/.exec(peername)?.[1]?.toLowerCase();
  if (domain === 'udp' || domain === 'udpv4' || domain === 'udpipv4') {
    address = peername.slice(domain.length + 1);
  } else if (domain !== undefined && OTHER_TRANSPORT_DOMAINS.has(domain)) {
    return { kind: 'refused', reason: `the ${domain} transport domain is not simulated (SNMP travels over UDP/IPv4 here)` };
  }
  if (address.startsWith('[')) {
    return { kind: 'refused', reason: 'SNMP over IPv6 is not simulated (the agents listen on IPv4 only)' };
  }
  const colon = address.lastIndexOf(':');
  if (colon === -1) return address === '' ? { kind: 'unreadable' } : { kind: 'udp', host: address, port: PortNumber.of(defaultPort) };
  const port = PortNumber.tryParse(address.slice(colon + 1));
  const host = address.slice(0, colon);
  if (!port || host === '' || host.includes(':')) return { kind: 'unreadable' };
  return { kind: 'udp', host, port };
}


export interface PeerConnection {
  readonly session: SnmpClientSession;
  readonly server: IPAddress;
  readonly port: PortNumber;
}

export async function connectPeer(
  host: NetSnmpHost, application: string, options: NetSnmpSessionOptions, peername: string,
  say: { readonly error: (line: string) => void; readonly log: (line: string) => void },
  where: { readonly defaultPort?: number; readonly hostDiagnostic?: string } = {},
): Promise<PeerConnection | null> {
  const peer = parsePeer(peername, where.defaultPort);
  if (peer.kind === 'refused') {
    say.error(`${application}: ${peer.reason}`);
    return null;
  }
  const server = peer.kind === 'udp' ? await host.resolveHostname(peer.host) : null;
  const session = server && peer.kind === 'udp' ? host.openSession(application) : null;
  if (!server || !session || peer.kind !== 'udp') {
    say.log(`${where.hostDiagnostic ?? application}: Unknown host (${peername})`);
    return null;
  }
  return { session, server, port: peer.port };
}

export function exchangeWith(
  connection: PeerConnection, options: NetSnmpSessionOptions, pduType: SnmpQueryPdu, oids: readonly string[],
  varBindings?: readonly SnmpVarBinding[], bulk?: { readonly nonRepeaters: number; readonly maxRepetitions: number },
): Promise<SnmpExchange> {
  const query: SnmpQuery = {
    server: connection.server, port: connection.port, community: options.community ?? '',
    version: options.version === 'v1' ? 'v1' : 'v2c', pduType, oids,
    ...(varBindings === undefined ? {} : { varBindings }),
    ...(bulk === undefined ? {} : bulk),
    ...(options.security === undefined ? {} : { security: options.security }),
  };
  return connection.session.exchange(query, { timeoutMs: options.timeoutMs, retries: options.retries });
}

const USM_FAULT_TEXT: Readonly<Record<UsmFault, string>> = Object.freeze({
  'unsupported-security-level': 'Unsupported security level',
  'not-in-time-window': 'Not in time window',
  'unknown-user-name': 'Unknown user name',
  'unknown-engine-id': 'Unknown engine ID',
  'wrong-digest': 'Authentication failure (incorrect password, community or key)',
  'decryption-error': 'Decryption error',
});

export function exchangeFailureText(answer: Exclude<SnmpExchange, { kind: 'response' }>): string {
  if (answer.kind === 'refused') return answer.fault === null ? 'Unknown Report message' : USM_FAULT_TEXT[answer.fault];
  return answer.kind === 'engine-unreachable' || answer.kind === 'timeout' ? 'Timeout' : 'Failure in sendto (Network is unreachable)';
}
