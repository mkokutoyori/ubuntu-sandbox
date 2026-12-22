import type { TcpSocket } from '@/network/tcp/TcpStack';
import type { TcpStream } from '@/network/tcp/types';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { runTlsHandshakeOverSocket } from '../http/https/TlsRecordWire';
import { TlsClientChannel } from './TlsClientChannel';
import type { TlsClientSession } from './TlsClientSession';
import type { TlsRecord } from './recordLayer';

export interface TlsClientStream extends TcpStream {
  onBytes(handler: (data: Uint8Array) => void): () => void;
}

export function tlsClientStream(socket: TcpSocket, session: TlsClientSession): TlsClientStream | null {
  const trailing: TlsRecord[] = [];
  runTlsHandshakeOverSocket(socket, session, (records) => { trailing.push(...records); });
  if (session.result !== 'success') { socket.close(); return null; }
  const channel = new TlsClientChannel(socket, session);
  if (trailing.length > 0) {
    try { channel.receiveRecords(trailing); } catch { socket.close(); return null; }
  }
  const handlers = new Set<(data: Uint8Array) => void>();
  channel.onPushBytes((bytes) => { for (const handler of [...handlers]) handler(bytes); });
  const onBytes = (handler: (data: Uint8Array) => void): (() => void) => {
    handlers.add(handler);
    return () => { handlers.delete(handler); };
  };
  return {
    localIp: socket.localIp,
    localPort: socket.localPort,
    remoteIp: socket.remoteIp,
    remotePort: socket.remotePort,
    write: (data) => { channel.send(fileTextToBytes(data)); },
    close: () => { socket.close(); },
    onBytes,
    onData: (handler) => onBytes((bytes) => handler(bytesToFileText(bytes))),
    onClose: (handler) => socket.onClose((reason: string) => handler(reason)),
  };
}
