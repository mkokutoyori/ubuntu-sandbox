import type { IScheduler } from '@/events/Scheduler';
import type { TcpSocket } from './TcpStack';

const RECHECK_MS = 50;
const HOPELESS_RETRANSMISSIONS = 5;

export async function whileUnacknowledged(socket: TcpSocket, clock: IScheduler, settled: () => boolean): Promise<void> {
  const pending = (): boolean => {
    const head = socket.unackedQueue[0];
    return head !== undefined && head.retransmitCount < HOPELESS_RETRANSMISSIONS;
  };
  while (!settled() && pending() && socket.state !== 'closed') {
    await clock.delay(RECHECK_MS);
  }
}
