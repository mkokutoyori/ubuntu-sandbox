import type { IPAddress, IPv6Address } from '../../core/types';
import { PortNumber } from '../../core/ports/PortNumber';
import type { DialAddress } from '../../tcp/dial';
import type { IpFamily } from '../../tcp/TcpStack';
import { parseEndpoint, readPeerHost, scopedAddress, transportTarget } from '../Endpoint';
import type { SnmpClientSession, SnmpClientSocket } from '../SnmpClientSession';
import type { SnmpExchange, SnmpQuery, SnmpQueryPdu } from '../SnmpManager';
import { SNMP_ERROR_STATUS, UDP_PORT_SNMP, type SnmpErrorStatus, type SnmpVarBinding } from '../types';
import type { UsmFault } from '../v3/UsmEngine';
import type { NetSnmpSessionOptions } from './NetSnmpArguments';

export interface NetSnmpHost {
  resolveHostname(name: string): Promise<IPAddress | null>;
  resolveHostname6(name: string): Promise<IPv6Address | null>;
  openSession(processName: string, socket: SnmpClientSocket): SnmpClientSession | null;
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

export type PeerAddress =
  | { readonly kind: 'udp'; readonly families: readonly IpFamily[]; readonly host: string; readonly iface: string | null; readonly port: PortNumber }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'refused'; readonly reason: string };

export function parsePeer(peername: string, defaultPort: number = UDP_PORT_SNMP): PeerAddress {
  const target = transportTarget(peername);
  if (target.kind === 'other') return { kind: 'refused', reason: `the ${target.domain} transport domain is not simulated (SNMP travels over UDP here)` };
  const endpoint = peername === '' ? null : parseEndpoint(target.endpoint);
  const port = endpoint === null ? null : PortNumber.tryParse(String(endpoint.port ?? defaultPort));
  if (endpoint === null || port === null) return { kind: 'unreadable' };
  return { kind: 'udp', families: target.families, host: endpoint.address, iface: endpoint.iface, port };
}

export interface PeerConnection {
  readonly session: SnmpClientSession;
  readonly server: DialAddress;
  readonly port: PortNumber;
}

async function peerAddressIn(host: NetSnmpHost, text: string, family: IpFamily): Promise<DialAddress | null> {
  const read = readPeerHost(text, family);
  if (read.kind !== 'name') return read.kind === 'address' ? read.address : null;
  return family === 'ipv6' ? scopedAddress(await host.resolveHostname6(read.name), read.scope) : host.resolveHostname(read.name);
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
  if (peer.kind === 'udp') {
    for (const family of peer.families) {
      const server = await peerAddressIn(host, peer.host, family);
      if (server === null) continue;
      const session = host.openSession(application, { family, iface: peer.iface });
      if (session !== null) return { session, server, port: peer.port };
      if (peer.iface !== null) say.log(`Binding socket to interface ${peer.iface} failed: No such device`);
    }
  }
  say.log(`${where.hostDiagnostic ?? application}: Unknown host (${peername})`);
  return null;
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
