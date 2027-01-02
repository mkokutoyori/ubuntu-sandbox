import { IP_PROTO_TCP } from '../../../core/types';
import { decodeMapResponse, type EndpointLookup } from '../../../dcerpc/EndpointMapper';
import { RpcPduType, decodeRpcPdu } from '../../../dcerpc/RpcPdu';
import type { ExpectedFlow } from './ExpectedFlowTable';
import type { FirewallSession } from './SessionTable';
import type { FlowDirection } from './TcpStateMachine';

function announcedEndpoint(segment: Uint8Array): EndpointLookup | null {
  try {
    const pdu = decodeRpcPdu(segment);
    return pdu.type === RpcPduType.RESPONSE ? decodeMapResponse(pdu.stub) : null;
  } catch {
    return null;
  }
}

export function dceRpcExpectedFlow(session: FirewallSession, direction: FlowDirection, segment: Uint8Array): ExpectedFlow | null {
  const { protocol, sourceIP, destIP } = session.c2s;
  if (protocol !== IP_PROTO_TCP || direction !== 's2c') return null;
  if (session.translation && session.translation.translatedDest !== session.translation.originalDest) return null;
  const endpoint = announcedEndpoint(segment);
  if (endpoint?.outcome !== 'mapped') return null;
  return {
    protocol, sourceIP, destIP, destPort: endpoint.port.value,
    parentSessionId: session.id, policyId: session.policyId, helper: 'dcerpc',
  };
}
