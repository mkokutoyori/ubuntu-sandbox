import type { IPv4Packet } from '../../../core/types';
import { datagramOfIpv4 } from './FlowProgress';
import type { FirewallSession, SessionTable } from './SessionTable';
import { flowKeyFromPacket, flowKeyToString } from './FlowKey';

interface ProxiedSession {
  readonly session: FirewallSession;
  readonly table: SessionTable;
  readonly direction: 'c2s' | 's2c';
}

export class ProxiedSessions {
  private readonly byFlow = new Map<string, ProxiedSession>();

  track(request: IPv4Packet, session: FirewallSession, table: SessionTable): () => void {
    const key = flowKeyFromPacket(request);
    const forward = flowKeyToString(key);
    const backward = flowKeyToString({
      ...key, sourceIP: key.destIP, sourcePort: key.destPort, destIP: key.sourceIP, destPort: key.sourcePort,
    });
    this.byFlow.set(forward, { session, table, direction: 'c2s' });
    this.byFlow.set(backward, { session, table, direction: 's2c' });
    return () => {
      this.byFlow.delete(forward);
      this.byFlow.delete(backward);
      table.close(session, 'tcp-fin');
    };
  }

  account(packet: IPv4Packet): void {
    if (this.byFlow.size === 0) return;
    const proxied = this.byFlow.get(flowKeyToString(flowKeyFromPacket(packet)));
    proxied?.table.recordTraffic(proxied.session, proxied.direction, packet.totalLength);
    proxied?.session.progress.observe(proxied.direction, datagramOfIpv4(packet));
  }
}
