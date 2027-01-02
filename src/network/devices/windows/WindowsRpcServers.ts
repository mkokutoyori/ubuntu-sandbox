import { DUAL_STACK, type TcpAcceptHandler } from '../../tcp/TcpStack';
import { PortNumber } from '../../core/ports/PortNumber';
import { serveRpcInterfaces } from '../../dcerpc/RpcServer';
import { sameSyntax, type RpcSyntaxId } from '../../dcerpc/RpcPdu';
import type { ListenerOwner, WindowsListenerDeclaration } from './WindowsServicePortProjection';

export const LSASS_IMAGE = 'lsass.exe';

export const LSASS_RPC_PORT = PortNumber.of(49664);

const SYSTEM_RPC_SERVERS: ReadonlyArray<{ readonly port: PortNumber; readonly owner: ListenerOwner }> = [
  { port: PortNumber.of(49665), owner: { image: 'wininit.exe' } },
  { port: PortNumber.of(49666), owner: { service: 'EventLog' } },
  { port: PortNumber.of(49667), owner: { service: 'Schedule' } },
  { port: PortNumber.of(49668), owner: { service: 'Spooler' } },
  { port: PortNumber.of(49669), owner: { image: 'services.exe' } },
];

export function systemRpcServers(isServiceStarted: (service: string) => boolean): readonly WindowsRpcServer[] {
  return SYSTEM_RPC_SERVERS.map(({ port, owner }) => ({
    port, owner,
    active: () => !('service' in owner) || isServiceStarted(owner.service),
    interfaces: () => [],
    accept: (socket) => serveRpcInterfaces(socket, []),
  }));
}

export interface WindowsRpcServer {
  readonly port: PortNumber;
  readonly owner: ListenerOwner;
  readonly active: () => boolean;
  readonly interfaces: () => readonly RpcSyntaxId[];
  readonly accept: TcpAcceptHandler;
}

export class WindowsRpcServers {
  constructor(private readonly servers: readonly WindowsRpcServer[]) {}

  listeners(): readonly WindowsListenerDeclaration[] {
    return this.servers.map((server) => ({
      ports: [server.port.value], owner: server.owner, active: server.active, accept: () => server.accept, families: DUAL_STACK,
    }));
  }

  listeningPorts(): readonly number[] {
    return this.running().map((server) => server.port.value);
  }

  endpointOf(interfaceId: RpcSyntaxId): PortNumber | null {
    return this.running().find((server) => server.interfaces().some((offered) => sameSyntax(offered, interfaceId)))?.port ?? null;
  }

  private running(): readonly WindowsRpcServer[] {
    return this.servers.filter((server) => server.active());
  }
}
