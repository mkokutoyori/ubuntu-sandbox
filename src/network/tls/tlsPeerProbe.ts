import { TlsClientChannel } from './TlsClientChannel';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import type { TlsProtocolVersion } from './legacy/legacyCipherSuites';
import { TlsClientSession, type CertificateSelection, type RequestedClientCertificate } from './TlsClientSession';
import { CertificateVerifier } from '../pki/CertificateVerifier';
import type { PeerSignature } from './signature13';
import type { TcpStack } from '../tcp/TcpStack';
import type { LegacyMaster, LegacyPskClient } from './legacy/LegacyHandshake';
import type { ExternalPsk, SessionTicket } from './sessionTickets';
import type { ResumableLegacySession } from './legacy/legacySessions';
import type { PkiPrivateKey } from '../pki/PkiKeyPair';
import type { X509Certificate } from '../pki/X509Certificate';
import type { OcspResponseMessage } from '../pki/OcspWire';
import { runTlsHandshakeOverSocket } from '../http/https/TlsRecordWire';
import type { PortNumber } from '../core/ports/PortNumber';
import type { IPAddress, IPv6Address } from '../core/types';
import { HandshakeTracer } from './handshakeTrace';
import { negotiateStartTls, openProxyTunnel, type ProxyTunnel, type StartTlsOutcome, type StartTlsRequest } from './startTls';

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
  readonly certificateRequest: RequestedClientCertificate | null;
  readonly legacyMaster: LegacyMaster | null;
  readonly sentServerName: string | null;
  readonly keyingMaterial: Uint8Array | null;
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
  readonly completed?: boolean;
  readonly peerAccepted?: boolean;
  readonly clearText?: StartTlsOutcome;
  readonly tracer?: HandshakeTracer;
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
  readonly externalPsk?: ExternalPsk;
  readonly legacyPsk?: LegacyPskClient;
  readonly legacySession?: ResumableLegacySession;
  readonly earlyData?: Uint8Array;
  readonly alpn?: readonly string[];
  readonly supportedGroups?: readonly string[];
  readonly crls?: readonly CertificateRevocationList[];
  readonly revocationCheck?: 'none' | 'crl-strict';
  readonly clientCredential?: { readonly chain: readonly X509Certificate[]; readonly privateKey: PkiPrivateKey };
  readonly startTls?: StartTlsRequest;
  readonly proxy?: ProxyTunnel & { readonly program: string };
  readonly source?: { readonly address?: IPAddress | IPv6Address; readonly port?: PortNumber };
  readonly verifier?: CertificateVerifier;
  readonly abortsOnUntrustedPeer?: boolean;
  readonly tls13Ciphersuites?: string;
  readonly signatureSchemes?: readonly string[];
  readonly clientSignatureSchemes?: readonly string[];
  readonly recordPadding?: number;
  readonly middleboxCompatibility?: boolean;
  readonly selectClientCertificate?: CertificateSelection;
  readonly certificateAuthorities?: readonly string[];
  readonly additionalExtensions?: readonly number[];
  readonly sendsFallbackSignal?: boolean;
  readonly offersSessionTicket?: boolean;
  readonly encryptThenMac?: boolean;
  readonly opensslHello?: boolean;
  readonly allowPskWithoutDhe?: boolean;
  readonly allowsUnsafeLegacyRenegotiation?: boolean;
  readonly maxFragmentLength?: number;
  readonly maxSendFragment?: number;
  readonly traces?: boolean;
  readonly keyLog?: (line: string) => void;
  readonly exporter?: { readonly label: string; readonly length: number };
}

const [FIRST_CONTENT_TYPE, LAST_CONTENT_TYPE, MAJOR_VERSION, LAST_MINOR_VERSION] = [0x14, 0x18, 3, 4];

function isTlsRecord(data: string): boolean {
  const type = data.charCodeAt(0);
  return type >= FIRST_CONTENT_TYPE && type <= LAST_CONTENT_TYPE && data.charCodeAt(1) === MAJOR_VERSION && data.charCodeAt(2) <= LAST_MINOR_VERSION;
}

export function probeTlsPeer(
  tcp: TcpStack, ip: string, port: number, options: TlsProbeOptions = {},
): TlsProbeOutcome {
  const { address, port: sourcePort } = options.source ?? {};
  const socket = tcp.connect(ip, port, {
    ...(address === undefined ? {} : { localIp: address.toString() }), ...(sourcePort === undefined ? {} : { localPort: sourcePort }),
  });
  if (!socket || socket.state !== 'established') {
    return { ok: false, reason: 'connection refused', certificate: null, cipherSuite: null, verified: false };
  }
  const clearText = options.proxy !== undefined ? openProxyTunnel(socket, options.proxy, options.proxy.program)
    : options.startTls !== undefined ? negotiateStartTls(socket, options.startTls) : undefined;
  if (clearText?.accepted === false) {
    socket.close();
    return { ok: false, reason: 'STARTTLS refused', certificate: null, cipherSuite: null, verified: false, clearText };
  }

  const anchors = options.trustAnchors ?? [];
  const session = new TlsClientSession({
    verifier: options.verifier ?? new CertificateVerifier({
      trustAnchors: anchors, clock: () => tcp.nowMs(),
      ...(options.crls ? { crls: options.crls } : {}), ...(options.revocationCheck ? { revocationCheck: options.revocationCheck } : {}),
    }),
    serverName: options.servername,
    ...((options.send !== undefined || options.keepOpen === true || options.verifier !== undefined) && options.abortsOnUntrustedPeer !== true
      ? { allowUntrustedPeer: true } : {}),
    ...(options.tls13Ciphersuites !== undefined ? { tls13Ciphersuites: options.tls13Ciphersuites } : {}),
    ...(options.signatureSchemes !== undefined ? { signatureSchemes: options.signatureSchemes } : {}),
    ...(options.clientSignatureSchemes !== undefined ? { clientSignatureSchemes: options.clientSignatureSchemes } : {}),
    ...(options.selectClientCertificate !== undefined ? { selectClientCertificate: options.selectClientCertificate } : {}),
    ...(options.certificateAuthorities !== undefined ? { certificateAuthorities: options.certificateAuthorities } : {}),
    ...(options.additionalExtensions !== undefined ? { additionalExtensions: options.additionalExtensions } : {}),
    ...(options.sendsFallbackSignal === true ? { sendsFallbackSignal: true } : {}),
    ...(options.middleboxCompatibility === true ? { middleboxCompatibility: true } : {}),
    ...(options.recordPadding ? { recordPadding: options.recordPadding } : {}),
    ...(options.allowPskWithoutDhe === true ? { allowPskWithoutDhe: true } : {}),
    ...(options.encryptThenMac === false ? { encryptThenMac: false } : {}), ...(options.opensslHello === true ? { opensslHello: true } : {}),
    ...(options.offersSessionTicket === false ? { offersSessionTicket: false } : {}),
    ...(options.allowsUnsafeLegacyRenegotiation === true ? { allowUnsafeLegacyRenegotiation: true } : {}),
    ...(options.maxFragmentLength !== undefined ? { maxFragmentLength: options.maxFragmentLength } : {}),
    ...(options.maxSendFragment !== undefined ? { maxSendFragment: options.maxSendFragment } : {}),
    ...(options.keyLog !== undefined ? { keyLog: options.keyLog } : {}),
    ...(options.clientCredential ? { clientCert: options.clientCredential.chain[0], clientChain: options.clientCredential.chain.slice(1), clientPrivateKey: options.clientCredential.privateKey } : {}),
    ...(options.alpn && options.alpn.length > 0 ? { alpn: options.alpn } : {}),
    ...(options.supportedGroups ? { supportedGroups: options.supportedGroups } : {}),
    ...(options.versions ? { versions: options.versions } : {}),
    ...(options.cipherList ? { cipherList: options.cipherList } : {}),
    ...(options.requestStatus ? { collectOcspStaple: true } : {}),
    ...(options.resumptionTicket ? { resumptionTicket: options.resumptionTicket } : {}),
    ...(options.externalPsk ? { externalPsk: options.externalPsk } : {}),
    ...(options.legacyPsk ? { legacyPsk: options.legacyPsk } : {}),
    ...(options.legacySession ? { legacySession: options.legacySession } : {}),
    ...(options.resumptionTicket && options.earlyData ? { earlyData: options.earlyData } : {}),
  });

  const tracer = options.traces === true ? new HandshakeTracer(session) : null;
  let bytesRead = 0;
  let bytesWritten = 0;
  let answeredInClear = false;
  const counted = {
    write: (data: string): unknown => { tracer?.record(true, data); bytesWritten += data.length; return socket.write(data); },
    onData: (callback: Parameters<typeof socket.onData>[0]) => socket.onData((data) => { tracer?.record(false, String(data)); if (bytesRead === 0 && String(data).length > 0) answeredInClear = !isTlsRecord(String(data)); bytesRead += String(data).length; callback(data); }),
    setNoDelay: (value: boolean) => socket.setNoDelay?.(value),
    close: () => socket.close(),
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
  const channel = new TlsClientChannel(counted as unknown as typeof socket, session);
  let received: Uint8Array | undefined;
  if (completed && options.send !== undefined && options.send.length > 0) received = channel.exchange(options.send);
  const keepOpen = completed && options.keepOpen === true;
  if (!keepOpen) socket.close();

  const { exporter } = options;
  const details: TlsProbeOutcome['details'] = {
    peerSignature: session.peerSignature, serverTempKey: session.serverTempKey, bytesRead, bytesWritten,
    alpn: session.negotiatedAlpnProtocol, verificationReason: session.peerVerificationReason,
    legacySession: session.exportLegacySession(),
    ticket: session.receivedTicket,
    resumed: session.pskResumed || session.legacyResumed,
    certificateRequest: session.certificateRequest, legacyMaster: session.legacyMaster, sentServerName: options.servername ?? null,
    keyingMaterial: exporter === undefined ? null : session.exportKeyingMaterial(exporter.label, new Uint8Array(0), exporter.length),
    earlyData: session.earlyDataAccepted === true && session.pskResumed ? 'accepted' : session.rejectedEarlyData !== null ? 'rejected' : 'not-sent',
  };
  if (certificate === null && !completed) {
    return {
      ok: false,
      reason: session.lacksProtocol ? 'no protocols available' : answeredInClear ? 'wrong version number' : session.lastAlert?.description ?? 'no certificate presented',
      certificate: null, cipherSuite, protocolVersion, ...(clearText === undefined ? {} : { clearText }), ...(tracer === null ? {} : { tracer }), alert: session.peerAlert?.description ?? null, verified: false, bytesRead, bytesWritten,
      ...(details.legacyMaster === null ? {} : { details }),
    };
  }
  return { ok: true, completed, peerAccepted: session.peerVerified || options.abortsOnUntrustedPeer !== true, ...(clearText === undefined ? {} : { clearText }), ...(tracer === null ? {} : { tracer }), certificate, cipherSuite, protocolVersion, alert, verified: succeeded, staple: session.receivedStaple, ...(received ? { received } : {}), chain: session.peerCertificateChain,
    ...(keepOpen ? { channel } : {}),
    details,
  };
}

