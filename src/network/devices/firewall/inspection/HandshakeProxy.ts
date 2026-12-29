import type { TcpSocket, TcpStack } from '../../../tcp/TcpStack';
import { TcpInterceptor, type TcpInterceptorHooks, type UpstreamLeg } from './TcpInterceptor';

export interface ProxiedHandshake {
  readonly ports: readonly number[];
  readonly upstream: UpstreamLeg;
  readonly maxSegmentSize?: number;
  readonly onCompleted: () => (() => void) | undefined;
}

export interface HandshakeProxyDeps extends TcpInterceptorHooks {
  readonly tcp: () => TcpStack;
}

export class HandshakeProxy extends TcpInterceptor<ProxiedHandshake> {
  constructor(private readonly deps: HandshakeProxyDeps) {
    super(deps, 'tcp-intercept');
  }

  protected accept(client: TcpSocket, handshake: ProxiedHandshake): void {
    const { address, port, source } = handshake.upstream;
    const server = this.deps.tcp().connect(address, port, { localIp: source });
    if (!server || server.state !== 'established') { client.close(); return; }
    const release = handshake.onCompleted();
    client.onClose(() => { server.close(); release?.(); });
    server.onClose(() => { client.close(); });
    client.onData((chunk) => { server.write(chunk as string); });
    server.onData((chunk) => { client.write(chunk as string); });
  }
}
