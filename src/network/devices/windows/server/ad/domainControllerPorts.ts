import type { TcpSocket } from '@/network/tcp/TcpStack';

export const KPASSWD_PORT = 464;
export const RPC_OVER_HTTP_ENDPOINT_MAPPER_PORT = 593;
export const AD_WEB_SERVICES_PORT = 9389;

const RPC_OVER_HTTP_GREETING = 'ncacn_http/1.0';

export function closeOnUnreadableRequest(socket: TcpSocket): void {
  socket.onData(() => socket.close());
}

export function greetWithRpcOverHttp(socket: TcpSocket): void {
  socket.send(RPC_OVER_HTTP_GREETING);
  closeOnUnreadableRequest(socket);
}
