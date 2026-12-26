import type { TcpStack } from '@/network/tcp/TcpStack';
import { bytesToFileText } from '@/crypto/encoding';
import { IPAddress } from '@/network/core/types';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { armourDer, isDerText, pemToCrl } from '@/network/pki/pem';
import { parseDocumentUrl } from '@/network/devices/router/pki/PkiEnrollmentClient';
import { Http1ClientSession } from '../http1/Http1ClientSession';
import { createRequest } from '../semantics/types';

export interface CrlWireDeps {
  tcpStack(): TcpStack;
  resolve(name: string): string | null;
}

export function fetchPublishedCrl(deps: CrlWireDeps, url: string): CertificateRevocationList | null {
  const target = parseDocumentUrl(url);
  if (target === null) return null;
  const address = IPAddress.tryParse(target.host)?.toString() ?? deps.resolve(target.host);
  if (address === null) return null;
  const socket = deps.tcpStack().connect(address, target.port);
  if (!socket || socket.state !== 'established') return null;
  const session = new Http1ClientSession(deps.tcpStack(), address, target.port);
  session.adopt(socket);
  const request = createRequest('GET', target.path);
  request.headers.set('Host', target.host);
  const result = session.send(request);
  session.close();
  if (!result.ok || result.response?.statusCode !== 200) return null;
  const body = bytesToFileText(result.response.body ?? new Uint8Array(0));
  return isDerText(body) ? pemToCrl(armourDer(body, 'X509 CRL')) : null;
}
