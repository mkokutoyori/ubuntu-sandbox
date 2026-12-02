import type { TcpStack } from '@/network/tcp/TcpStack';
import type { PortSpec } from '@/network/core/ports/PortNumber';
import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';
import { Http1ServerSession } from '@/network/http/http1/Http1ServerSession';
import { Http2Connection } from '@/network/http/http2/Http2Connection';
import { OtlpSink, otlpHttpHandler, otlpGrpcHandler } from '@/network/otel/OtlpReceiver';
import type { ServiceSocketServer } from '../ports/ServiceSocketServer';

export const OTLP_GRPC_PORT = 4317;
export const OTLP_HTTP_PORT = 4318;
const BACKLOG = 128;

interface Listener { stop(): void }

export class OtelCollectorService implements ServiceSocketServer {
  readonly sink = new OtlpSink();
  private readonly listeners = new Map<number, Listener>();

  constructor(private readonly tcpStack: () => TcpStack) {}

  open(spec: PortSpec, identity?: ListenerIdentity): boolean {
    if (spec.protocol !== 'tcp') return false;
    if (this.listeners.has(spec.port)) return true;
    try {
      if (spec.port === OTLP_GRPC_PORT) {
        const stack = this.tcpStack();
        const handler = otlpGrpcHandler(this.sink);
        stack.listen(spec.port, { onAccept: (socket) => { new Http2Connection(socket, 'server', handler); }, identity, backlog: BACKLOG }, '0.0.0.0');
        this.listeners.set(spec.port, { stop: () => stack.closeListener(spec.port, '0.0.0.0') });
      } else {
        const http = new Http1ServerSession(this.tcpStack(), spec.port, otlpHttpHandler(this.sink));
        http.start(identity, BACKLOG);
        this.listeners.set(spec.port, http);
      }
    } catch {
      return false;
    }
    return true;
  }

  close(spec: PortSpec): void {
    this.listeners.get(spec.port)?.stop();
    this.listeners.delete(spec.port);
  }
}
