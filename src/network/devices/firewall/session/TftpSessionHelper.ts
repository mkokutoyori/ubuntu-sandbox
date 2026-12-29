import { IP_PROTO_UDP } from '../../../core/types';
import type { ExpectedFlow } from './ExpectedFlowTable';
import type { FirewallSession } from './SessionTable';

export function tftpExpectedTransfer(session: FirewallSession): ExpectedFlow | null {
  if (session.c2s.protocol !== IP_PROTO_UDP) return null;
  const { translation } = session;
  const client = { address: session.c2s.sourceIP, port: session.c2s.sourcePort };
  return {
    protocol: IP_PROTO_UDP,
    sourceIP: session.s2c.sourceIP,
    destIP: translation?.translatedSource ?? client.address,
    destPort: translation?.translatedSourcePort ?? client.port,
    parentSessionId: session.id,
    policyId: session.policyId,
    helper: 'tftp',
    ...(translation === undefined ? {} : { deliverTo: client }),
  };
}
