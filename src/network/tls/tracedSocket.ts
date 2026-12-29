import type { TcpSocket } from '../tcp/TcpStack';
import type { HandshakeTracer } from './handshakeTrace';

type TraceableSocket = Pick<TcpSocket, 'write' | 'onData'>;
type DataHandler = Parameters<TcpSocket['onData']>[0];

export function tracedSocket<T extends TraceableSocket>(socket: T, tracer: HandshakeTracer): T {
  return Object.create(socket, {
    write: { value: (data: string): unknown => { tracer.record(true, data); return socket.write(data); } },
    onData: {
      value: (handler: DataHandler) => socket.onData((data, ...rest) => { tracer.record(false, String(data)); handler(data, ...rest); }),
    },
  }) as T;
}
