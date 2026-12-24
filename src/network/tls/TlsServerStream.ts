import type { TcpSocket } from '@/network/tcp/TcpStack';
import type { TcpStream } from '@/network/tcp/types';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { TlsServerChannel } from './TlsServerChannel';
import type { TlsServerSession } from './TlsServerSession';

export function tlsServerStream(socket: TcpSocket, session: TlsServerSession): TcpStream {
  const dataHandlers = new Set<(data: string) => void>();
  const channel: TlsServerChannel = new TlsServerChannel(socket, session, {
    onHandshakeRejected: () => socket.close(),
    onData: (plaintext) => {
      const text = bytesToFileText(plaintext);
      for (const handler of [...dataHandlers]) handler(text);
    },
  });
  return {
    localIp: socket.localIp,
    localPort: socket.localPort,
    remoteIp: socket.remoteIp,
    remotePort: socket.remotePort,
    write: (data: string) => { channel.write(fileTextToBytes(data)); },
    close: () => { channel.close(); },
    onData: (handler) => { dataHandlers.add(handler); return () => { dataHandlers.delete(handler); }; },
    onClose: (handler) => socket.onClose((reason: string) => handler(reason)),
  };
}
