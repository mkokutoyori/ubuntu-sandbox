import { IP_PROTO_TCP } from '../../../core/types';
import {
  decodeEprtArgument, decodeEpsvReplyArgument, decodePortArgument, encodeEprtArgument, encodePortArgument,
} from '../../../ftp/DataChannel';
import type { ExpectedFlow } from './ExpectedFlowTable';
import type { FirewallSession } from './SessionTable';
import type { FlowDirection } from './TcpStateMachine';

const PASV_REPLY = /^227 [^(]*\(([\d,]+)\)/m;
const EPSV_REPLY = /^229 .*$/m;
const PORT_COMMAND = /^PORT\s+([^\r\n]+)/im;
const EPRT_COMMAND = /^EPRT\s+([^\r\n]+)/im;

export interface FtpDataAnnouncement {
  readonly flow: ExpectedFlow;
  readonly rewritten?: string;
}

export type PortTaken = (flow: ExpectedFlow) => boolean;

interface Endpoint { readonly address: string; readonly port: number }

const LAST_PORT = 65535;

function base(session: FirewallSession) {
  return { protocol: IP_PROTO_TCP, parentSessionId: session.id, policyId: session.policyId, helper: 'ftp' };
}

function passiveEndpoint(session: FirewallSession, payload: string): { readonly endpoint: Endpoint; readonly quoted?: string } | null {
  const pasv = PASV_REPLY.exec(payload);
  if (pasv) {
    const endpoint = decodePortArgument(pasv[1]);
    return endpoint && { endpoint, quoted: pasv[1] };
  }
  const epsv = EPSV_REPLY.exec(payload);
  const port = epsv && decodeEpsvReplyArgument(epsv[0]);
  return port === null ? null : { endpoint: { address: session.translation?.translatedDest ?? session.c2s.destIP, port } };
}

function passiveDataFlow(session: FirewallSession, payload: string): FtpDataAnnouncement | null {
  const announced = passiveEndpoint(session, payload);
  if (announced === null) return null;
  const { endpoint, quoted } = announced;
  const { translation } = session;
  const flow = { ...base(session), sourceIP: session.c2s.sourceIP, destIP: endpoint.address, destPort: endpoint.port };
  if (translation === undefined || translation.translatedDest === translation.originalDest || endpoint.address !== translation.translatedDest) return { flow };
  const seenAs = translation.translatedSource === translation.originalSource ? undefined : translation.translatedSource;
  return {
    flow: { ...flow, destIP: translation.originalDest, deliverTo: endpoint, seenAs },
    ...(quoted === undefined ? {} : { rewritten: payload.replace(quoted, encodePortArgument(translation.originalDest, endpoint.port)) }),
  };
}

function activeEndpoint(payload: string): { readonly endpoint: Endpoint; readonly quoted: string; readonly encode: (address: string, port: number) => string } | null {
  const port = PORT_COMMAND.exec(payload)?.[1].trim();
  if (port !== undefined) {
    const endpoint = decodePortArgument(port);
    return endpoint && { endpoint, quoted: port, encode: encodePortArgument };
  }
  const eprt = EPRT_COMMAND.exec(payload)?.[1].trim();
  const endpoint = eprt === undefined ? null : decodeEprtArgument(eprt);
  return endpoint?.protocol === 1 ? { endpoint, quoted: eprt!, encode: (address, chosen) => encodeEprtArgument(1, address, chosen, eprt![0]) } : null;
}

function activeDataFlow(session: FirewallSession, payload: string, taken: PortTaken): FtpDataAnnouncement | null {
  const announced = activeEndpoint(payload);
  if (announced === null) return null;
  const { endpoint, quoted, encode } = announced;
  const { translation } = session;
  const flow = { ...base(session), sourceIP: translation?.translatedDest ?? session.c2s.destIP, destIP: endpoint.address, destPort: endpoint.port };
  if (translation === undefined || endpoint.address !== translation.originalSource) return { flow };
  const seenAs = translation.translatedDest === translation.originalDest ? undefined : translation.originalDest;
  let expected: ExpectedFlow = { ...flow, destIP: translation.translatedSource, deliverTo: endpoint, seenAs };
  while (taken(expected) && expected.destPort < LAST_PORT) expected = { ...expected, destPort: expected.destPort + 1 };
  const text = encode(translation.translatedSource, expected.destPort);
  return { flow: expected, ...(text === quoted ? {} : { rewritten: payload.replace(quoted, text) }) };
}

export function ftpDataAnnouncement(
  session: FirewallSession, direction: FlowDirection, payload: string, taken: PortTaken,
): FtpDataAnnouncement | null {
  if (session.c2s.protocol !== IP_PROTO_TCP) return null;
  return direction === 's2c' ? passiveDataFlow(session, payload) : activeDataFlow(session, payload, taken);
}
