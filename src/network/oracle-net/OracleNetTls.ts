import type { TcpSocket, TcpStack } from '../tcp/TcpStack';
import { TlsClientSession } from '../tls/TlsClientSession';
import { tlsClientStream } from '../tls/TlsClientStream';
import { TlsServerSession } from '../tls/TlsServerSession';
import { tlsServerStream } from '../tls/TlsServerStream';
import { CertificateVerifier } from '../pki/CertificateVerifier';
import type { X509Certificate } from '../pki/X509Certificate';
import type { PkiPrivateKey } from '../pki/PkiKeyPair';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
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
      verifier: new CertificateVerifier({ trustAnchors: clientAuthentication.trustAnchors, unconstrainedAnchors: true }),
    }),
  });
  const stream = tlsServerStream(socket, session);
  return {
    remoteIp: stream.remoteIp,
    remotePort: stream.remotePort,
    encrypted: true,
    send: (data) => stream.write(typeof data === 'string' ? data : bytesToFileText(data as Uint8Array)),
    close: () => stream.close(),
    onData: (handler) => stream.onData((text) => handler(fileTextToBytes(text))),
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
        verifier: new CertificateVerifier({ trustAnchors, unconstrainedAnchors: true }), serverName, verifyHostname: false,
        ...(identity === undefined ? {} : { clientCert: identity.certificate, clientPrivateKey: identity.privateKey }),
      });
      const stream = tlsClientStream(socket, tls);
      if (stream === null) return null;
      return {
        everEstablished: true,
        send: (data) => stream.write(data instanceof Uint8Array ? bytesToFileText(data) : String(data)),
        close: () => stream.close(),
        onData: (handler) => stream.onBytes(handler),
      };
    },
  };
}
