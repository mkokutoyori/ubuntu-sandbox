import type { ServerConnection, ServerNetwork } from '@/database/oracle/network/UtlNetworkEngine';
import { Http1ClientSession } from '@/network/http/http1/Http1ClientSession';
import { createRequest, type HttpMessage, type HttpMethod } from '@/network/http/semantics/types';
import type { TcpStack } from '@/network/tcp/TcpStack';
import { IPAddress } from '@/network/core/types';
import { bytesToUtf8 } from '@/crypto/encoding';

export interface NetworkedDevice {
  getHostname?(): string;
  getTcpStack?(): TcpStack;
  resolveHostnameSync?(name: string): IPAddress | null;
  hostNameOfAddress?(address: string): string | null;
}

export function oracleServerNetwork(device: NetworkedDevice): ServerNetwork {
  return {
    hostName: () => device.getHostname?.() ?? '',
    addressOf: (host) => (IPAddress.tryParse(host) ?? device.resolveHostnameSync?.(host) ?? null)?.toString() ?? null,
    nameOf: (address) => device.hostNameOfAddress?.(address) ?? null,
    open: (address, port) => {
      const stack = device.getTcpStack?.();
      const socket = stack?.connect(address, port) ?? null;
      if (stack === undefined || socket === null || socket.state !== 'established') return null;
      const session = new Http1ClientSession(stack, address, port);
      session.adopt(socket);
      const connection: ServerConnection = {
        exchange: ({ method, target, httpVersion, headers }) => {
          const request = createRequest(method as HttpMethod, target, httpVersion as HttpMessage['httpVersion']);
          for (const [name, value] of headers) request.headers.set(name, value);
          const { response } = session.send(request);
          if (response === undefined) return socket.state === 'established' ? 'SILENT' : 'CLOSED';
          return {
            statusCode: response.statusCode ?? 0, reasonPhrase: response.reasonPhrase ?? '', httpVersion: `HTTP/${response.httpVersion}`,
            body: response.body === null ? '' : bytesToUtf8(response.body),
          };
        },
        close: () => session.close(),
      };
      return connection;
    },
  };
}
