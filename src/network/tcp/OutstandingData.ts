import type { IScheduler } from '@/events/Scheduler';
import type { TcpSocket } from './TcpStack';

const RECHECK_MS = 50;

export async function whileUnacknowledged(socket: TcpSocket, clock: IScheduler, settled: () => boolean): Promise<void> {
  while (!settled() && socket.unackedQueue.length > 0 && socket.state !== 'closed') {
    await clock.delay(RECHECK_MS);
  }
}
