import { TlsClientChannel } from './TlsClientChannel';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import type { TlsProtocolVersion } from './legacy/legacyCipherSuites';
import { TlsClientSession } from './TlsClientSession';
import { CertificateVerifier } from '../pki/CertificateVerifier';
import type { PeerSignature } from './signature13';
import type { TcpStack } from '../tcp/TcpStack';
import type { SessionTicket } from './sessionTickets';
import type { ResumableLegacySession } from './legacy/legacySessions';
import type { PkiPrivateKey } from '../pki/PkiKeyPair';
import type { X509Certificate } from '../pki/X509Certificate';
import type { OcspResponseMessage } from '../pki/OcspWire';
import { runTlsHandshakeOverSocket } from '../http/https/TlsRecordWire';

export interface TlsHandshakeDetails {
  readonly peerSignature: PeerSignature | null;
  readonly serverTempKey: string | null;
  readonly bytesRead: number;
  readonly bytesWritten: number;
  readonly alpn: string | null;
  readonly verificationReason: string | null;
  readonly legacySession: ResumableLegacySession | null;
  readonly ticket: SessionTicket | null;
  readonly resumed: boolean;
  readonly earlyData: 'accepted' | 'rejected' | 'not-sent';
  readonly requestedClientCertificateAuthorities: readonly string[] | null;
}

export interface TlsProbeOutcome {
  readonly ok: boolean;
  readonly reason?: string;
  readonly certificate: X509Certificate | null;
  readonly cipherSuite: string | null;
  readonly protocolVersion?: string | null;
  readonly alert?: string | null;
  readonly bytesRead?: number;
  readonly bytesWritten?: number;
  readonly verified: boolean;
  readonly staple?: OcspResponseMessage | null;
  readonly received?: Uint8Array;
  readonly chain?: readonly X509Certificate[];
  readonly details?: TlsHandshakeDetails;
  readonly channel?: TlsClientChannel;
}

export interface TlsProbeOptions {
  readonly servername?: string;
  readonly trustAnchors?: readonly X509Certificate[];
  readonly now?: number;
  readonly versions?: readonly TlsProtocolVersion[];
  readonly cipherList?: string;
  readonly requestStatus?: boolean;
  readonly send?: Uint8Array;
  readonly keepOpen?: boolean;
  readonly resumptionTicket?: SessionTicket;
  readonly legacySession?: ResumableLegacySession;
  readonly earlyData?: Uint8Array;
  readonly alpn?: readonly string[];
  readonly supportedGroups?: readonly string[];
  readonly crls?: readonly CertificateRevocationList[];
  readonly revocationCheck?: 'none' | 'crl-strict';
  readonly clientCredential?: { readonly chain: readonly X509Certificate[]; readonly privateKey: PkiPrivateKey };
  readonly startTls?: { readonly protocol: 'smtp' | 'lmtp'; readonly hostname: string };
}

function plainStartTlsDialogue(
  socket: ReturnType<TcpStack['connect']> & object, protocol: 'smtp' | 'lmtp', hostname: string,
): { readonly foundStartTls: boolean; readonly accepted: boolean } {
  let pending = '';
  const unsubscribe = socket.onData((data) => { pending += String(data); });
  const takeReply = (): string[] => {
    const lines = pending.split('\r\n');
    const last = lines.length - 1;
    const complete = lines.slice(0, last).filter((line) => line.length > 0);
    pending = lines[last];
    return complete;
  };
  takeReply();
  socket.write(`${protocol === 'lmtp' ? 'LHLO' : 'EHLO'} ${hostname}\r\n`);
  const capabilities = takeReply();
  const foundStartTls = capabilities.some((line) => line.includes('STARTTLS'));
  socket.write('STARTTLS\r\n');
  const answer = takeReply();
  unsubscribe();
  return { foundStartTls, accepted: answer.some((line) => line.startsWith('220')) };
}

const TLS_RECORD = /^[\x14-\x18]\x03[\x00-\x04]/;

export function probeTlsPeer(
  tcp: TcpStack, ip: string, port: number, options: TlsProbeOptions = {},
): TlsProbeOutcome {
  const socket = tcp.connect(ip, port);
  if (!socket || socket.state !== 'established') {
    return { ok: false, reason: 'connection refused', certificate: null, cipherSuite: null, verified: false };
  }
  if (options.startTls) {
    const dialogue = plainStartTlsDialogue(socket, options.startTls.protocol, options.startTls.hostname);
    if (!dialogue.accepted) {
      socket.close();
      return { ok: false, reason: 'STARTTLS refused', certificate: null, cipherSuite: null, verified: false };
    }
  }

  const anchors = options.trustAnchors ?? [];
  const session = new TlsClientSession({
    verifier: new CertificateVerifier({
      trustAnchors: anchors, clock: () => tcp.nowMs(),
      ...(options.crls ? { crls: options.crls } : {}), ...(options.revocationCheck ? { revocationCheck: options.revocationCheck } : {}),
    }),
    serverName: options.servername,
    ...(options.send !== undefined || options.keepOpen === true ? { allowUntrustedPeer: true } : {}),
    ...(options.clientCredential ? { clientCert: options.clientCredential.chain[0], clientChain: options.clientCredential.chain.slice(1), clientPrivateKey: options.clientCredential.privateKey } : {}),
    ...(options.alpn && options.alpn.length > 0 ? { alpn: options.alpn } : {}),
    ...(options.supportedGroups ? { supportedGroups: options.supportedGroups } : {}),
    ...(options.versions ? { versions: options.versions } : {}),
    ...(options.cipherList ? { cipherList: options.cipherList } : {}),
    ...(options.requestStatus ? { collectOcspStaple: true } : {}),
    ...(options.resumptionTicket ? { resumptionTicket: options.resumptionTicket } : {}),
    ...(options.legacySession ? { legacySession: options.legacySession } : {}),
    ...(options.resumptionTicket && options.earlyData ? { earlyData: options.earlyData } : {}),
  });

  let bytesRead = 0;
  let bytesWritten = 0;
  let answeredInClear = false;
  const counted = {
    write: (data: string): unknown => { bytesWritten += data.length; return socket.write(data); },
    onData: (callback: Parameters<typeof socket.onData>[0]) => socket.onData((data) => { if (bytesRead === 0 && String(data).length > 0) answeredInClear = !TLS_RECORD.test(String(data)); bytesRead += String(data).length; callback(data); }),
    setNoDelay: (value: boolean) => socket.setNoDelay?.(value),
  };
  try {
    runTlsHandshakeOverSocket(counted as unknown as Parameters<typeof runTlsHandshakeOverSocket>[0], session);
  } catch (error) {
    socket.close();
    return {
      ok: false, reason: error instanceof Error ? error.message : 'handshake error',
      certificate: null, cipherSuite: null, verified: false, bytesRead, bytesWritten,
    };
  }

  const certificate = session.peerCertificate;
  const cipherSuite = session.negotiatedCipherSuite ?? null;
  const succeeded = session.result === 'success' && ((options.send === undefined && options.keepOpen !== true) || session.peerVerified);
  const completed = session.result === 'success';
  const protocolVersion = session.negotiatedVersion;
  const alert = session.lastAlert?.description ?? null;
  const channel = new TlsClientChannel(socket, session);
  let received: Uint8Array | undefined;
  if (completed && options.send !== undefined && options.send.length > 0) received = channel.exchange(options.send);
  const keepOpen = completed && options.keepOpen === true;
  if (!keepOpen) socket.close();

  if (certificate === null) {
    return {
      ok: false,
      reason: session.lacksProtocol ? 'no protocols available' : answeredInClear ? 'wrong version number' : session.lastAlert?.description ?? 'no certificate presented',
      certificate: null, cipherSuite, protocolVersion, alert: session.peerAlert?.description ?? null, verified: false, bytesRead, bytesWritten,
    };
  }
  return { ok: true, certificate, cipherSuite, protocolVersion, alert, verified: succeeded, staple: session.receivedStaple, ...(received ? { received } : {}), chain: session.peerCertificateChain,
    ...(keepOpen ? { channel } : {}),
    details: {
      peerSignature: session.peerSignature, serverTempKey: session.serverTempKey, bytesRead, bytesWritten,
      alpn: session.negotiatedAlpnProtocol, verificationReason: session.peerVerificationReason,
      legacySession: session.exportLegacySession(),
      ticket: session.receivedTicket,
      resumed: session.pskResumed || session.legacyResumed,
      requestedClientCertificateAuthorities: session.requestedClientCertificateAuthorities,
      earlyData: session.earlyDataAccepted === true && session.pskResumed ? 'accepted' : session.rejectedEarlyData !== null ? 'rejected' : 'not-sent',
    } };
}

