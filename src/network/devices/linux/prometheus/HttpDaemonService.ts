import type { TcpStack } from '@/network/tcp/TcpStack';
import type { PortSpec } from '@/network/core/ports/PortNumber';
import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';
import { Http1ServerSession, type Http1RequestHandler } from '@/network/http/http1/Http1ServerSession';
import type { ServiceSocketServer } from '../ports/ServiceSocketServer';

const HTTP_DAEMON_BACKLOG = 128;

export class HttpDaemonService implements ServiceSocketServer {
  private readonly sessions = new Map<number, Http1ServerSession>();

  constructor(
    private readonly tcpStack: () => TcpStack,
    private readonly handler: Http1RequestHandler,
    private readonly beforeOpen: () => boolean = () => true,
    private readonly afterClose: () => void = () => undefined,
  ) {}

  open(spec: PortSpec, identity?: ListenerIdentity): boolean {
    if (spec.protocol !== 'tcp') return false;
    if (this.sessions.has(spec.port)) return true;
    if (!this.beforeOpen()) return false;
    const session = new Http1ServerSession(this.tcpStack(), spec.port, this.handler);
    try {
      session.start(identity, HTTP_DAEMON_BACKLOG);
    } catch {
      return false;
    }
    this.sessions.set(spec.port, session);
    return true;
  }

  close(spec: PortSpec): void {
    this.sessions.get(spec.port)?.stop();
    this.sessions.delete(spec.port);
    this.afterClose();
  }
}
