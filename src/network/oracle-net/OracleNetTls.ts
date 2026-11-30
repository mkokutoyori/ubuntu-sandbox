import type { TcpSocket, TcpStack } from '../tcp/TcpStack';
import { runTlsHandshakeOverSocket } from '../http/https/TlsRecordWire';
import { TlsClientSession } from '../tls/TlsClientSession';
import { TlsClientChannel } from '../tls/TlsClientChannel';
import { TlsServerSession } from '../tls/TlsServerSession';
import { tlsServerStream } from '../tls/TlsServerStream';
import { CertificateVerifier } from '../pki/CertificateVerifier';
import type { X509Certificate } from '../pki/X509Certificate';
import type { PkiPrivateKey } from '../pki/PkiKeyPair';
import type { TlsRecord } from '../tls/recordLayer';
import { bytesToFileText } from '@/crypto/encoding';
import type { IPAddress } from '../core/types';
import type { OracleNetSocket } from './OracleNetService';
import type { OracleNetTransport, OracleNetTransportSocket } from './OracleNetClient';

export interface WalletCredential {
  readonly certificate: X509Certificate;
  readonly privateKey: PkiPrivateKey;
}

export interface ClientAuthentication {
  readonly trustAnchors: readonly X509Certificate[];
}

export function secureOracleNetSocket(
  socket: TcpSocket, wallet: WalletCredential, clientAuthentication?: ClientAuthentication,
): OracleNetSocket {
  const session = new TlsServerSession({
    serverCert: wallet.certificate, serverPrivateKey: wallet.privateKey,
    ...(clientAuthentication === undefined ? {} : {
      requestClientCert: true, clientCertPolicy: 'strict' as const,
      verifier: new CertificateVerifier({ trustAnchors: clientAuthentication.trustAnchors }),
    }),
  });
  const stream = tlsServerStream(socket, session);
  return {
    remoteIp: stream.remoteIp,
    remotePort: stream.remotePort,
    send: (data) => stream.write(typeof data === 'string' ? data : bytesToFileText(data as Uint8Array)),
    close: () => stream.close(),
    onData: (handler) => stream.onData(handler),
    onClose: (handler) => stream.onClose((reason) => handler(reason)),
  };
}

export function secureOracleNetTransport(
  stack: TcpStack, trustAnchors: readonly X509Certificate[], serverName: string, identity?: WalletCredential,
): OracleNetTransport {
  return {
    connect: (ip: IPAddress, port: number): OracleNetTransportSocket | null => {
      const socket = stack.connect(ip.toString(), port);
      if (!socket || socket.state !== 'established') { socket?.close(); return null; }
      const tls = new TlsClientSession({
        verifier: new CertificateVerifier({ trustAnchors }), serverName, verifyHostname: false,
        ...(identity === undefined ? {} : { clientCert: identity.certificate, clientPrivateKey: identity.privateKey }),
      });
      const trailing: TlsRecord[] = [];
      runTlsHandshakeOverSocket(socket, tls, (records) => { trailing.push(...records); });
      if (tls.result !== 'success') { socket.close(); return null; }
      const channel = new TlsClientChannel(socket, tls);
      if (trailing.length > 0) { try { channel.receiveRecords(trailing); } catch { socket.close(); return null; } }
      const handlers = new Set<(data: unknown) => void>();
      channel.onPushBytes((bytes) => { for (const handler of [...handlers]) handler(bytes); });
      return {
        everEstablished: true,
        send: (data) => channel.send(data instanceof Uint8Array ? data : Uint8Array.from(String(data), (c) => c.charCodeAt(0) & 0xff)),
        close: () => socket.close(),
        onData: (handler) => { handlers.add(handler); return () => { handlers.delete(handler); }; },
      };
    },
  };
}
