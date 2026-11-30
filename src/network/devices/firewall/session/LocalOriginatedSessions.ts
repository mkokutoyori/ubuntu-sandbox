import type { TcpSocket } from '../../../tcp/TcpStack';
import { IP_PROTO_TCP } from '../../../core/types';
import type { FirewallSession } from './SessionTable';
import type { ObservedTcpState } from './TcpStateMachine';

export interface LocalSessionContext {
  readonly sockets: () => readonly TcpSocket[];
  readonly now: () => number;
  readonly egressInterface: (destination: string) => string;
  readonly tcpTimeoutSec: number;
}

const BASE_ID = 0x40000000;

export function localOriginatedSessions(context: LocalSessionContext): FirewallSession[] {
  const now = context.now();
  return context.sockets()
    .filter((socket) => !socket.passive && socket.family === 'ipv4' && socket.state !== 'closed' && socket.state !== 'listen')
    .map((socket, index) => {
      const forward = { sourceIP: socket.localIp, sourcePort: socket.localPort, destIP: socket.remoteIp, destPort: socket.remotePort, protocol: IP_PROTO_TCP };
      const reply = { sourceIP: socket.remoteIp, sourcePort: socket.remotePort, destIP: socket.localIp, destPort: socket.localPort, protocol: IP_PROTO_TCP };
      return {
        id: BASE_ID + index,
        createdAt: now,
        lastSeenAt: now,
        c2s: forward,
        s2c: reply,
        ingressZone: 'local',
        egressZone: 'local',
        ingressInterface: 'local',
        egressInterface: context.egressInterface(socket.remoteIp),
        state: 'active',
        tcpState: socket.state as ObservedTcpState,
        counters: { packetsC2S: 0, bytesC2S: 0, packetsS2C: 0, bytesS2C: 0 },
        timeoutSec: context.tcpTimeoutSec,
        expiresAt: now + context.tcpTimeoutSec * 1000,
        isPinhole: false,
      } as FirewallSession;
    });
}
