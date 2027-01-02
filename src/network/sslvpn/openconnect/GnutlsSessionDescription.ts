import type { TlsClientSession } from '@/network/tls/TlsClientSession';

const CURVES: Readonly<Record<string, string>> = { 'P-256': 'SECP256R1', 'P-384': 'SECP384R1', 'P-521': 'SECP521R1', prime256v1: 'SECP256R1', secp384r1: 'SECP384R1', secp521r1: 'SECP521R1' };

function exchangeOf(temporaryKey: string | null): string {
  if (temporaryKey === null) return 'RSA';
  const ecdh = /^(?:ECDH, )?([^,]+),/.exec(temporaryKey)?.[1] ?? temporaryKey;
  return ecdh === 'DH' ? 'DHE' : `ECDHE-${CURVES[ecdh] ?? ecdh.toUpperCase()}`;
}

function signatureOf(type: string, digest: string | null): string {
  const hash = digest === null ? '' : `-${digest.toUpperCase()}`;
  if (type === 'RSA-PSS') return `RSA-PSS-RSAE${hash}`;
  return type === 'ECDSA' ? `ECDSA-SECP256R1${hash}` : `${type.toUpperCase()}${hash}`;
}

function cipherOf(suite: string): readonly string[] {
  const gcm = /AES_(\d+)_GCM/.exec(suite);
  if (gcm !== null) return [`AES-${gcm[1]}-GCM`];
  if (suite.includes('CHACHA20')) return ['CHACHA20-POLY1305'];
  const cbc = /AES_(\d+)_CBC/.exec(suite);
  const mac = /_(SHA\d*)$/.exec(suite)?.[1] ?? '';
  return [cbc === null ? suite : `AES-${cbc[1]}-CBC`, mac === 'SHA' ? 'SHA1' : mac];
}

export function gnutlsSessionDescription(session: TlsClientSession | null): string {
  if (session === null || session.negotiatedVersion === null) return 'NULL';
  const { peerSignature } = session;
  return [
    `TLS${session.negotiatedVersion}`, exchangeOf(session.serverTempKey), ...(peerSignature === null ? [] : [signatureOf(peerSignature.type, peerSignature.digest)]), ...cipherOf(session.negotiatedCipherSuite ?? ''),
  ].map((part) => `(${part})`).join('-');
}

export function gnutlsSuiteDescription(version: string, suite: string): string {
  const exchange = /^TLS_([A-Z]+(?:_[A-Z]+)?)_WITH_/.exec(suite)?.[1].replace('_', '-') ?? '';
  return [version, exchange, ...cipherOf(suite)].map((part) => `(${part})`).join('-');
}
