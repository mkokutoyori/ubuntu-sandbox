/**
 * TLS 1.3 (RFC 8446 §4) client-side handshake — see `TlsServerSession.ts`
 * for the server side and the overall design note, including mTLS
 * (`CertificateRequest`/`Certificate`/`CertificateVerify` in the client ->
 * server direction, §4.3.2/§4.4.2) and `HelloRetryRequest` (§4.1.4): if the
 * server responds with an HRR instead of a `ServerHello`, this session
 * regenerates its `ClientHello` with a key_share for the requested group
 * and resends, staying in the same state (the caller's driving loop sees
 * one extra round trip, exactly as a real client/server pair would).
 * Verifies the server's certificate chain via the real (project-standard)
 * `CertificateVerifier`, the `CertificateVerify` signature via
 * `PkiKeyPair.verify`, and the server's `Finished` before ever trusting
 * the connection — failure at any of these three checks happens before
 * any `application_data` is exchanged.
 */
import { simulationNowMs } from '@/network/core/SystemClock';

import type { IEventBus } from '@/events/EventBus';
import { simulatedDigest } from '@/network/dns/dnssec/Digest';
import { generateKeyExchange, sharedSecret, isImplementedGroup, temporaryKeyText, type KeyExchangeKeyPair } from './keyExchange';
import { PkiKeyPair, type PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import type { CertificateVerifier, VerificationReason } from '@/network/pki/CertificateVerifier';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { MAX_TLS_RECORD_LENGTH, type CipherSuite } from './types';
import type { TlsDomainEvent } from './events';
import {
  type ClientHello, type ServerHello, type LegacyClientExtensions, type EncryptedExtensionsMessage,
  type CertificateRequest, type CertificateMessage, type CertificateVerify, type Finished,
  type NewSessionTicket, type KeyUpdate, type TlsHandshakeMessage,
  encodeHandshakeMessage, decodeHandshakeMessage, encodeMessages, decodeMessages, decodeMessagesRaw, randomNonce,
} from './messages';
import { sealKeyUpdate, openKeyUpdate } from './keyUpdateRecords';
import { fragmentAsRecords, reassembleRecords, splitLeadingContentType, type TlsRecord } from './recordLayer';
import { hashLength } from './hkdf';
import { exportKeyingMaterial, collapseFirstClientHello, deriveKeySchedule, computePskBinder, computeFinished, transcriptHash, nextTrafficSecret, expandLabel, certificateVerifyContent, ZERO_IKM } from './keySchedule';
import { signCertificateVerify, verifyCertificateVerify, CLIENT_HELLO_SIGNATURE_SCHEMES, peerSignatureOf, sharedSchemes, type PeerSignature } from './signature13';
import { schemeFitsKey } from './signatureSchemes';
import { alertFromRecord, alertToRecord, certificateAlert, fatalAlert, type AlertDescription, type TlsAlert } from './alerts';
import { DEFAULT_CIPHER_SUITES, parseTls13Ciphersuites } from './cipherSuites';
import { tls13CipherPermitted } from './legacy/securityPolicy';
import { type ExternalPsk, type SessionTicket, deriveResumptionPsk } from './sessionTickets';
import {
  FALLBACK_SCSV, PROTOCOL_VERSION_WIRE, legacySuiteByName, permittedVersions, resolveLegacyPolicy,
  type LegacySuiteDefinition, type ResolvedLegacyPolicy, type LegacyVersion, type TlsProtocolVersion,
} from './legacy/legacyCipherSuites';
import { LegacyClientHandshake, newHelloRandom, type LegacyMaster, type LegacyPskClient } from './legacy/LegacyHandshake';
import { cipherKeyBits, tlsUnique } from './channelBinding';
import { hexToBytes } from '@/crypto/encoding';
import type { LegacyRecordProtection } from './legacy/legacyCrypto';
import type { TrafficProtection } from './trafficProtection';
import { suiteInfo } from './suite13';
import type { Tls13Hash } from './hkdf';
import { stapleAlert } from './ocspStapling';
import type { OcspResponseMessage } from '@/network/pki/OcspWire';
import { isValidMaxFragmentLength, DEFAULT_MAX_FRAGMENT } from './maxFragment';
import type { ResumableLegacySession } from './legacy/legacySessions';
import { randomHex } from './legacy/LegacyHandshake';
import { earlyTrafficSecret, sealEarlyData, sealEndOfEarlyData } from './earlyData';
import { COMPATIBILITY_CHANGE_CIPHER_SPEC, sealFlight, openFlight, openLeadingHandshake, withoutChangeCipherSpec } from './handshakeProtection';

export interface TlsClientConfig {
  readonly verifier: CertificateVerifier;
  /**
   * Continue the handshake when the peer certificate does not verify,
   * recording the outcome on `peerVerified` instead of aborting. Off by
   * default: only an inspecting middlebox, which must terminate the
   * session before it can decide what to do with an untrusted peer, has
   * any business turning it on.
   */
  readonly allowUntrustedPeer?: boolean;
  /** Suites offered, in preference order; defaults to all 5 mandatory suites (RFC 8446 §B.4). */
  readonly cipherSuites?: readonly CipherSuite[];
  /** Presented only if the server actually sends a CertificateRequest (mTLS). */
  readonly clientCert?: X509Certificate;
  /** Intermediates sent after `clientCert` in the Certificate message. */
  readonly clientChain?: readonly X509Certificate[];
  readonly clientPrivateKey?: PkiPrivateKey;
  readonly selectClientCertificate?: CertificateSelection;
  readonly certificateAuthorities?: readonly string[];
  readonly additionalExtensions?: readonly number[];
  readonly sendsFallbackSignal?: boolean;
  /** Groups this client can offer a key_share for; defaults to `['x25519']`. The first entry is offered up front. */
  readonly supportedGroups?: readonly string[];
  /** RFC 7301 — protocols offered, in preference order (e.g. `['h2', 'http/1.1']`). */
  readonly alpn?: readonly string[];
  /** RFC 6066 §3 — the host_name this client is asking for. */
  readonly serverName?: string;
  readonly verifyHostname?: boolean;
  /** A ticket from a prior session's NewSessionTicket — offers PSK resumption (§4.2.11). */
  readonly resumptionTicket?: SessionTicket;
  readonly externalPsk?: ExternalPsk;
  readonly legacyPsk?: LegacyPskClient;
  /** Sent as 0-RTT data alongside ClientHello (§2.3) — only honored together with `resumptionTicket`. */
  readonly earlyData?: Uint8Array;
  /** RFC 8446 §2.1.12 observability — publishes `tls.*` events (`events.ts`) if set. */
  readonly eventBus?: IEventBus;
  /** Protocol versions offered; RFC 8996 removes 1.0/1.1 from the default. */
  readonly versions?: readonly TlsProtocolVersion[];
  /** TLS ≤ 1.2 suites (by IANA name) offered, in preference order. */
  readonly legacyCipherSuites?: readonly string[];
  /** OpenSSL cipher string for TLS ≤ 1.2 (`ssl/ssl_ciph.c` grammar, `@SECLEVEL=n` included). */
  readonly cipherList?: string;
  /** OpenSSL security level 0..5 (`ssl/ssl_cert.c`); default 1. */
  readonly securityLevel?: number;
  /** TLS 1.3 suites in OpenSSL's colon syntax (`SSL_CTX_set_ciphersuites`). */
  readonly tls13Ciphersuites?: string;
  /** RFC 7627 — offer `extended_master_secret` for TLS ≤ 1.2 (default true). */
  readonly extendedMasterSecret?: boolean;
  readonly encryptThenMac?: boolean;
  readonly opensslHello?: boolean;
  readonly allowPskWithoutDhe?: boolean;
  /** A session exported by `exportLegacySession()` to resume (RFC 5246 §7.3, RFC 5077). */
  readonly legacySession?: ResumableLegacySession;
  /** `SSL_OP_LEGACY_SERVER_CONNECT` : talk to a server lacking RFC 5746 secure renegotiation. */
  readonly allowUnsafeLegacyRenegotiation?: boolean;
  /** RFC 6066 §8 — send status_request and verify a stapled OCSP response. */
  readonly requestOcspStaple?: boolean;
  /** RFC 7633 must-staple behaviour: a missing or invalid staple fails with bad_certificate_status_response. */
  readonly requireOcspStaple?: boolean;
  /** Send status_request and keep the staple for the caller to judge (curl --cert-status, s_client -status) instead of aborting. */
  readonly collectOcspStaple?: boolean;
  /** RFC 6066 §4 — ask the server to limit records to this many bytes. */
  readonly maxFragmentLength?: number;
  /** RFC 8701 — inject GREASE values into the ClientHello lists. */
  readonly grease?: boolean;
  /** RFC 8446 §4.2.3 — signature schemes announced, in preference order; defaults to `CLIENT_HELLO_SIGNATURE_SCHEMES`. */
  readonly signatureSchemes?: readonly string[];
  readonly clientSignatureSchemes?: readonly string[];
  /** Smallest finite-field DH prime (bits) accepted from a TLS ≤ 1.2 server; replaces the OpenSSL security level rule when set. */
  readonly minimumDhBits?: number;
  readonly keyLog?: (line: string) => void;
  readonly maxSendFragment?: number;
  readonly recordPadding?: number;
  readonly middleboxCompatibility?: boolean;
  readonly offersSessionTicket?: boolean;
}

export interface RequestedClientCertificate {
  readonly authorities: readonly string[];
  readonly signatureSchemes: readonly string[];
  readonly types: readonly string[];
  readonly shared: readonly string[];
  readonly tls13: boolean;
}

export interface ClientCredential {
  readonly chain: readonly X509Certificate[];
  readonly privateKey: PkiPrivateKey;
}

interface OfferedPsk {
  readonly identity: string;
  readonly obfuscatedAge: number;
  readonly psk: string;
  readonly hash: Tls13Hash;
  readonly kind: 'res' | 'ext';
}

const FIRST_RECORD_VERSION = 0x0301;

export type CertificateSelection = (request: RequestedClientCertificate) => ClientCredential | null;

export class CertificateSelectionFailure extends Error {}

const GREASE_VALUE = 0x0a0a;
const GREASE_NAME = 'grease_0a0a';
const GREASE_CIPHER_SUITE = 'TLS_GREASE_0A0A';

const MAX_TICKET_LIFETIME_SECONDS = 604800;
const MAX_PROTECTED_FRAGMENT = MAX_TLS_RECORD_LENGTH + 2048;

export const DEFAULT_CLIENT_VERSIONS: readonly TlsProtocolVersion[] = ['1.3', '1.2'];

type ClientState = 'idle' | 'awaiting-server-flight' | 'done';

export class TlsClientSession {
  result: 'success' | 'failure' | null = null;
  /** RFC 8446 §6 alert explaining the last failure, if any. */
  lastAlert: TlsAlert | null = null;
  /** The cipher suite the server actually chose, once ServerHello is processed. */
  negotiatedCipherSuite: string | null = null;
  negotiatedVersion: TlsProtocolVersion | null = null;
  /** RFC 7301 — the protocol the server actually chose, if any. */
  negotiatedAlpnProtocol: string | null = null;
  /** RFC 8446 §2.3 — whether the server accepted the 0-RTT data offered, if any was sent. */
  earlyDataAccepted: boolean | null = null;
  get rejectedEarlyData(): Uint8Array | null {
    return this.earlySecret !== null && this.earlyDataAccepted === false ? this.config.earlyData ?? null : null;
  }
  private earlySecret: string | null = null;
  private earlySequence = 0;
  /** A ticket received via `receiveSessionTicket()`, ready to resume a future session. */
  receivedTicket: SessionTicket | null = null;
  peerCertificate: X509Certificate | null = null;
  peerCertificateChain: readonly X509Certificate[] = [];
  clientCertificateSent: X509Certificate | null = null;
  certificateRequest: RequestedClientCertificate | null = null;

  get requestedClientCertificateAuthorities(): readonly string[] | null {
    return this.certificateRequest?.authorities ?? null;
  }

  get legacyMaster(): LegacyMaster | null {
    const secret = this.legacy?.masterSecret ?? null;
    return secret === null ? null : { secret, extended: this.legacy!.usesExtendedMasterSecret, ...this.legacy!.preSharedNames };
  }

  receivedStaple: OcspResponseMessage | null = null;
  peerVerified = false;
  peerSignature: PeerSignature | null = null;
  serverTempKey: string | null = null;
  peerVerificationReason: VerificationReason | null = null;
  /**
   * RFC 8446 §7.2 — this side's current application traffic secrets, set
   * once the handshake succeeds and ratcheted independently per direction
   * by `sendKeyUpdate`/`receiveKeyUpdate` (§4.6.3).
   */
  private exporterMasterSecret: string | null = null;

  /** RFC 8446 §7.5 — keying material bound to this connection; null before a TLS 1.3 handshake completes. */
  exportKeyingMaterial(label: string, context: Uint8Array, length: number): Uint8Array | null {
    if (this.exporterMasterSecret === null) return this.legacy?.exportKeyingMaterial(label, length) ?? null;
    return exportKeyingMaterial(this.exporterMasterSecret, label, context, length, this.hash);
  }

  clientApplicationTrafficSecret: string | null = null;
  serverApplicationTrafficSecret: string | null = null;
  /**
   * RFC 9001 §5.3 — the Handshake-space secrets (`client_handshake_traffic_secret`/
   * `server_handshake_traffic_secret`), set once the server flight is
   * processed. Exposed for consumers deriving Handshake-space keys on top
   * of this engine (e.g. QUIC's `PacketProtection.ts`), not just this
   * module's own Finished computation.
   */
  clientHandshakeTrafficSecret: string | null = null;
  serverHandshakeTrafficSecret: string | null = null;
  /** Stable per-connection correlator for `events.ts` payloads (§2.1.12). */
  readonly sessionId = randomNonce('tls-session');

  private state: ClientState = 'idle';
  private readonly supportedGroups: readonly string[];
  private readonly pskInput: string;
  private readonly offeredPsks: readonly OfferedPsk[];
  private clientRandom = '';
  private clientKeyShare = '';
  private keyExchange: KeyExchangeKeyPair | null = null;
  private resumptionMasterSecret: string | null = null;
  private readonly transcript: Uint8Array[] = [];
  private versions: readonly TlsProtocolVersion[];
  private suiteOverride: readonly CipherSuite[] | null = null;
  private readonly policy: ResolvedLegacyPolicy;
  private legacy: LegacyClientHandshake | null = null;
  private renegotiationHandshake: LegacyClientHandshake | null = null;
  private renegotiationCompleted = false;
  renegotiations = 0;
  private lastClientHelloBytes: Uint8Array = new Uint8Array(0);
  private hash: Tls13Hash = 'sha256';
  private retried = false;
  negotiatedMaxFragmentLength: number | null = null;

  constructor(private readonly config: TlsClientConfig) {
    this.policy = resolveLegacyPolicy(config);
    this.versions = permittedVersions(config.versions ?? DEFAULT_CLIENT_VERSIONS, this.policy.versionSecurityLevel);
    // Un vrai client n'annonce pas un groupe dont il n'a pas le code : le
    // serveur le choisirait, et il faudrait alors soit abandonner plus
    // tard, soit fabriquer un secret. Le filtre est là pour que la
    // question ne se pose jamais.
    this.supportedGroups = (config.supportedGroups ?? ['x25519', 'secp256r1']).filter(isImplementedGroup);
    this.pskInput = config.resumptionTicket ? deriveResumptionPsk(config.resumptionTicket) : ZERO_IKM;
    this.offeredPsks = this.offersTls13() ? this.pskOffers() : [];
  }

  clientTraffic(): TrafficProtection {
    const chosen = this.config.maxSendFragment ?? DEFAULT_MAX_FRAGMENT;
    const outbound = this.legacy?.traffic?.outbound;
    if (outbound !== undefined) {
      outbound.maxFragment = Math.min(outbound.maxFragment, chosen);
      return outbound;
    }
    return {
      secret: this.clientApplicationTrafficSecret!, suite: this.negotiatedCipherSuite as CipherSuite,
      maxFragment: Math.min(this.negotiatedMaxFragmentLength ?? DEFAULT_MAX_FRAGMENT, chosen),
      ...(this.config.recordPadding ? { paddingBlock: this.config.recordPadding } : {}),
    };
  }

  private logSecret(label: string, secret: string): void {
    this.config.keyLog?.(`${label} ${this.clientRandom} ${secret}`);
  }

  private serverApplicationSequenceBase = 0;
  private ticketAttempted = false;

  serverTraffic(): TrafficProtection {
    return this.legacy?.traffic?.inbound ?? {
      secret: this.serverApplicationTrafficSecret!, suite: this.negotiatedCipherSuite as CipherSuite,
      maxFragment: this.negotiatedMaxFragmentLength ?? DEFAULT_MAX_FRAGMENT, sequenceBase: this.serverApplicationSequenceBase,
    };
  }

  legacyProtection(sent: boolean): LegacyRecordProtection | null {
    const traffic = this.legacy?.traffic ?? null;
    return traffic === null ? null : sent ? traffic.outbound : traffic.inbound;
  }

  private legacyExt: LegacyClientExtensions | null = null;

  private get middleboxCompatible(): boolean {
    return this.config.middleboxCompatibility === true && this.offersTls13();
  }

  private recordExtensions(): Pick<LegacyClientExtensions, 'encryptThenMac' | 'offersCompressedPoints'> {
    return { encryptThenMac: this.config.encryptThenMac !== false, ...(this.config.opensslHello === true ? { offersCompressedPoints: true } : {}) };
  }

  private legacyExtensions(): LegacyClientExtensions {
    if (this.legacyExt === null) {
      const session = this.config.legacySession ?? null;
      const resumable = session !== null && this.legacyVersions().includes(session.state.version);
      this.legacyExt = {
        sessionId: resumable ? (session!.state.id !== '' ? session!.state.id : randomHex(32)) : this.middleboxCompatible ? randomHex(32) : '',
        extendedMasterSecret: this.config.extendedMasterSecret !== false,
        renegotiationInfo: '', ...this.recordExtensions(), ...(this.config.opensslHello === true ? { signalsRenegotiationBySuite: true } : {}),
        sessionTicket: this.config.offersSessionTicket === false ? null : resumable ? (session!.ticket ?? '') : '',
      };
    }
    return this.legacyExt;
  }

  exportLegacySession(): ResumableLegacySession | null {
    return this.legacy?.exportedSession ?? null;
  }

  get legacyResumed(): boolean {
    return this.legacy?.resumed ?? false;
  }

  private get hostnameToVerify(): string | undefined {
    return this.config.verifyHostname === false ? undefined : this.config.serverName;
  }

  get sessionKeyBits(): number | null {
    return cipherKeyBits({ version: this.negotiatedVersion, suite: this.negotiatedCipherSuite });
  }

  get uniqueChannelBinding(): Uint8Array | null {
    if (this.legacy === null) return null;
    const verifyData = this.legacy.resumed ? this.legacy.serverVerifyData : this.legacy.clientVerifyData;
    return verifyData === '' ? null : tlsUnique(hexToBytes(verifyData));
  }

  pskResumed = false;

  private get offeredSchemes(): readonly string[] {
    return this.config.signatureSchemes ?? CLIENT_HELLO_SIGNATURE_SCHEMES;
  }

  private get certificateSchemes(): readonly string[] {
    return this.config.clientSignatureSchemes ?? this.offeredSchemes;
  }

  private clientCredential(request: RequestedClientCertificate): ClientCredential | null {
    const { selectClientCertificate, clientCert, clientChain = [], clientPrivateKey } = this.config;
    if (selectClientCertificate !== undefined) return selectClientCertificate(request);
    return clientCert === undefined || clientPrivateKey === undefined ? null : { chain: [clientCert, ...clientChain], privateKey: clientPrivateKey };
  }

  private withGrease<T>(values: readonly T[], grease: T): readonly T[] {
    return this.config.grease === true ? [grease, ...values] : values;
  }

  private tls13Offer(): readonly CipherSuite[] {
    const base = this.suiteOverride ?? this.config.cipherSuites
      ?? (this.config.tls13Ciphersuites !== undefined ? parseTls13Ciphersuites(this.config.tls13Ciphersuites) : DEFAULT_CIPHER_SUITES);
    return base.filter((suite) => tls13CipherPermitted(this.policy.securityLevel, suiteInfo(suite).strengthBits));
  }

  restrictToQuic(): void {
    this.versions = ['1.3'];
    this.suiteOverride = ['TLS_AES_128_GCM_SHA256'];
  }

  private offersTls13(): boolean {
    return this.versions.includes('1.3');
  }

  private legacyVersions(): LegacyVersion[] {
    return (['1.0', '1.1', '1.2'] as const).filter((version) => this.versions.includes(version));
  }

  private legacySuiteDefinitions(): readonly LegacySuiteDefinition[] {
    return this.legacyVersions().length === 0 ? [] : this.policy.suites;
  }

  /** Produces the initial `ClientHello` flight, offering a key_share for the first supported group. */
  start(): readonly TlsRecord[] {
    this.emit({ topic: 'tls.handshake.started', payload: { sessionId: this.sessionId, role: 'client' } });
    // Aucun groupe calculable : rien ne part sur le fil. C'est ce que
    // fait une vraie pile configurée avec des groupes qu'elle ne sait pas
    // faire — elle échoue avant d'écrire, plutôt que d'ouvrir une
    // conversation qu'elle ne peut pas conclure.
    if (this.supportedGroups.length === 0 && this.offersTls13()) { this.fail('handshake_failure'); return []; }
    if (this.versions.length === 0) { this.fail('protocol_version'); return [alertToRecord(this.lastAlert!)]; }
    if (this.policy.error !== null) { this.fail('handshake_failure'); return []; }
    this.clientRandom = newHelloRandom();
    const records = this.sendClientHello(this.supportedGroups[0] ?? '');
    const ticket = this.config.resumptionTicket;
    if (!ticket || !this.config.earlyData) return records;
    const hash = suiteInfo(ticket.cipherSuite).hash;
    this.earlySecret = earlyTrafficSecret(this.pskInput, transcriptHash([this.lastClientHelloBytes], hash), hash);
    const early = sealEarlyData(this.earlySecret, ticket.cipherSuite, this.config.earlyData, 0);
    this.earlySequence = early.nextSequence;
    return [...records, ...(this.middleboxCompatible ? [COMPATIBILITY_CHANGE_CIPHER_SPEC] : []), ...early.records];
  }

  private sendClientHello(group: string): readonly TlsRecord[] {
    this.keyExchange = this.offersTls13() ? generateKeyExchange(group) : null;
    this.clientKeyShare = this.keyExchange?.share ?? '';
    const legacyOffered = this.legacyVersions();
    const legacyCeiling: LegacyVersion = legacyOffered[legacyOffered.length - 1] ?? '1.2';
    const ticket = this.config.resumptionTicket;
    const clientHello: ClientHello = {
      kind: 'client_hello', legacyVersion: legacyCeiling, random: this.clientRandom,
      cipherSuites: this.offersTls13() ? this.withGrease(this.tls13Offer(), GREASE_CIPHER_SUITE as CipherSuite) : [],
      legacyCipherSuites: [
        ...this.withGrease(this.legacySuiteDefinitions().map((definition) => definition.code), GREASE_VALUE), ...(this.config.sendsFallbackSignal ? [FALLBACK_SCSV] : []),
      ],
      legacyExtensions: this.legacyExtensions(),
      extensions: {
        supportedVersions: this.offersTls13() ? this.withGrease(this.versions, GREASE_NAME) : [], keyShare: this.clientKeyShare,
        supportedGroups: this.withGrease(this.supportedGroups, GREASE_NAME),
        signatureAlgorithms: this.withGrease(this.offeredSchemes, GREASE_NAME),
        alpn: this.config.alpn ? this.withGrease(this.config.alpn, GREASE_NAME) : undefined,
        serverName: this.config.serverName,
        ...(this.config.requestOcspStaple || this.config.requireOcspStaple || this.config.collectOcspStaple ? { statusRequest: true } : {}),
        ...(isValidMaxFragmentLength(this.config.maxFragmentLength) ? { maxFragmentLength: this.config.maxFragmentLength } : {}),
        ...(this.config.certificateAuthorities ? { certificateAuthorities: this.config.certificateAuthorities } : {}),
        ...(this.config.additionalExtensions ? { additional: this.config.additionalExtensions } : {}),
        preSharedKey: ticket?.ticket,
        ...(this.offeredPsks.length > 0 ? { pskOffers: this.offeredPsks.map(({ identity, obfuscatedAge, hash }) => ({ identity, obfuscatedAge, binder: '00'.repeat(hashLength(hash)) })) } : {}),
        pskKeyExchangeModes: this.offeredPsks.length > 0 ? ['psk_dhe_ke', ...(this.config.allowPskWithoutDhe === true ? ['psk_ke'] : [])] : undefined,
        earlyData: ticket && this.config.earlyData ? true : undefined,
      },
    };
    const clientHelloBytes = this.offeredPsks.length > 0 ? this.bindClientHello(clientHello) : encodeHandshakeMessage(clientHello);
    this.lastClientHelloBytes = clientHelloBytes;
    this.transcript.push(clientHelloBytes);
    this.state = 'awaiting-server-flight';
    const records = fragmentAsRecords('handshake', clientHelloBytes, false);
    if (!this.retried) return records.map((record) => ({ ...record, legacyVersion: FIRST_RECORD_VERSION }));
    return this.middleboxCompatible ? [COMPATIBILITY_CHANGE_CIPHER_SPEC, ...records] : records;
  }

  private obfuscatedTicketAge(ticket: SessionTicket): number {
    const ageAdd = Number.parseInt(ticket.ticketAgeAdd ?? '0', 16);
    return (Math.max(0, simulationNowMs() - ticket.issuedAt) + ageAdd) >>> 0;
  }

  private pskOffers(): readonly OfferedPsk[] {
    const { resumptionTicket: ticket, externalPsk } = this.config;
    return [
      ...(ticket ? [{ identity: ticket.ticket, obfuscatedAge: this.obfuscatedTicketAge(ticket), psk: this.pskInput, hash: suiteInfo(ticket.cipherSuite).hash, kind: 'res' as const }] : []),
      ...(externalPsk ? [{ identity: externalPsk.identity, obfuscatedAge: 0, psk: externalPsk.key, hash: suiteInfo(externalPsk.cipherSuite).hash, kind: 'ext' as const }] : []),
    ];
  }

  private bindClientHello(clientHello: ClientHello): Uint8Array {
    const placeholder = encodeHandshakeMessage(clientHello);
    const bindersLength = 2 + this.offeredPsks.reduce((total, { hash }) => total + 1 + hashLength(hash), 0);
    const partial = placeholder.subarray(0, placeholder.length - bindersLength);
    const bound = clientHello.extensions.pskOffers!.map((offer, index) => {
      const { psk, hash, kind } = this.offeredPsks[index];
      const prefix = [...this.transcript];
      if (this.retried) collapseFirstClientHello(prefix, hash);
      return { ...offer, binder: computePskBinder(psk, transcriptHash([...prefix, partial], hash), hash, kind) };
    });
    return encodeHandshakeMessage({ ...clientHello, extensions: { ...clientHello.extensions, pskOffers: bound } });
  }

  /** Feeds the server's flight in; returns the client's next flight, or null on failure. */
  peerAlert: TlsAlert | null = null;

  get lacksProtocol(): boolean {
    return this.versions.length === 0;
  }


  handle(incoming: readonly TlsRecord[]): readonly TlsRecord[] | null {
    const received = incoming.length > 0 ? alertFromRecord(incoming[0]) : null;
    if (received !== null) return this.receiveAlert(received);
    const before = this.lastAlert;
    const flight = incoming.some((record) => record.fragment.length > MAX_PROTECTED_FRAGMENT)
      ? this.fail('record_overflow')
      : this.process(incoming);
    if (flight === null && this.result === 'failure' && this.lastAlert !== before && this.lastAlert !== null) {
      return [alertToRecord(this.lastAlert)];
    }
    return flight;
  }

  refusedByPeer(record: TlsRecord): void {
    const alert = alertFromRecord(record);
    if (alert === null || alert.level !== 'fatal') return;
    this.result = null;
    this.receiveAlert(alert);
  }

  private receiveAlert(alert: TlsAlert): null {
    if (this.result !== null) return null;
    this.peerAlert = alert;
    this.lastAlert = alert;
    this.state = 'done';
    this.result = 'failure';
    this.emit({ topic: 'tls.handshake.failed', payload: { sessionId: this.sessionId, role: 'client', alert } });
    return null;
  }

  private process(incoming: readonly TlsRecord[]): readonly TlsRecord[] | null {
    if (this.state !== 'awaiting-server-flight') return null;
    try {
      return this.handleServerMessage(incoming);
    } catch (error) {
      return this.fail(error instanceof CertificateSelectionFailure ? 'internal_error' : 'decode_error');
    }
  }

  private emit(event: TlsDomainEvent): void {
    this.config.eventBus?.publish(event);
  }

  private fail(description: AlertDescription = 'handshake_failure'): null {
    this.lastAlert = fatalAlert(description);
    this.state = 'done';
    this.result = 'failure';
    this.emit({ topic: 'tls.handshake.failed', payload: { sessionId: this.sessionId, role: 'client', alert: this.lastAlert } });
    this.emit({ topic: 'tls.alert.sent', payload: { sessionId: this.sessionId, role: 'client', alert: this.lastAlert } });
    return null;
  }

  private handleServerMessage(incoming: readonly TlsRecord[]): readonly TlsRecord[] | null {
    if (this.legacy !== null) return this.handleLegacy(incoming);
    const { leading, rest } = splitLeadingContentType(incoming, 'handshake');
    const { contentType: leadType, plaintext: leadBytes } = reassembleRecords(leading, false);
    if (leadType !== 'handshake') return this.fail('decode_error');
    const leadMessage = decodeHandshakeMessage(leadBytes);
    if (leadMessage.kind === 'server_hello' && leadMessage.extensions.supportedVersions !== '1.3') return this.startLegacy(incoming);

    if (leadMessage.kind === 'hello_retry_request') {
      if (withoutChangeCipherSpec(rest).length > 0) return this.fail('unexpected_message');
      if (!this.supportedGroups.includes(leadMessage.selectedGroup)) return this.fail('handshake_failure');
      this.transcript.push(leadBytes);
      this.retried = true;
      return this.sendClientHello(leadMessage.selectedGroup);
    }
    if (leadMessage.kind !== 'server_hello') return this.fail('unexpected_message');

    return this.handleServerFlight(leadMessage, leadBytes, rest);
  }

  private startLegacy(incoming: readonly TlsRecord[]): readonly TlsRecord[] | null {
    const legacyOffered = this.legacyVersions();
    if (legacyOffered.length === 0) return this.fail('protocol_version');
    const ceiling = legacyOffered[legacyOffered.length - 1];
    this.legacy = new LegacyClientHandshake({
      offeredVersions: legacyOffered,
      offeredSuites: this.legacySuiteDefinitions().map((definition) => definition.name),
      offeredGroups: this.supportedGroups, clientHelloBytes: this.lastClientHelloBytes,
      clientRandom: this.clientRandom, clientVersionWire: PROTOCOL_VERSION_WIRE[ceiling],
      offersTls13: this.offersTls13(), verifier: this.config.verifier,
      allowUntrustedPeer: this.config.allowUntrustedPeer === true, serverName: this.hostnameToVerify,
      clientCredential: (request) => this.clientCredential(request), preShared: this.config.legacyPsk ?? null,
      securityLevel: this.policy.securityLevel, resolveSuite: legacySuiteByName,
      ...(this.config.minimumDhBits !== undefined ? { minimumDhBits: this.config.minimumDhBits } : {}),
      signatureSchemes: this.offeredSchemes, certificateSchemes: this.certificateSchemes,
      clientExtensions: this.legacyExtensions(),
      session: this.config.legacySession ?? null,
      allowUnsafeRenegotiation: this.config.allowUnsafeLegacyRenegotiation === true,
      requestStatus: this.config.requestOcspStaple === true || this.config.requireOcspStaple === true || this.config.collectOcspStaple === true,
      enforceStaple: this.config.requestOcspStaple === true || this.config.requireOcspStaple === true,
      requireStaple: this.config.requireOcspStaple === true,
      requestedMaxFragment: isValidMaxFragmentLength(this.config.maxFragmentLength) ? this.config.maxFragmentLength : null,
      now: simulationNowMs,
    });
    return this.handleLegacy(incoming);
  }

  get renegotiating(): boolean {
    return this.renegotiationHandshake !== null;
  }

  takeRenegotiationCompleted(): boolean {
    const completed = this.renegotiationCompleted;
    this.renegotiationCompleted = false;
    return completed;
  }

  startRenegotiation(receiveSequence: number, sendSequence: number): readonly TlsRecord[] | null {
    const current = this.legacy;
    if (current === null || current.traffic === null || this.result !== 'success' || this.renegotiationHandshake !== null) return null;
    const version = current.negotiatedVersion!;
    this.clientRandom = newHelloRandom();
    const extensions: LegacyClientExtensions = {
      sessionId: '', extendedMasterSecret: this.config.extendedMasterSecret !== false,
      renegotiationInfo: current.clientVerifyData, sessionTicket: '', ...this.recordExtensions(),
    };
    const hello: ClientHello = {
      kind: 'client_hello', legacyVersion: version, random: this.clientRandom, cipherSuites: [],
      legacyCipherSuites: this.legacySuiteDefinitions().map((definition) => definition.code),
      legacyExtensions: extensions,
      extensions: {
        supportedVersions: [], keyShare: '', supportedGroups: this.supportedGroups,
        signatureAlgorithms: this.offeredSchemes,
        alpn: this.config.alpn, serverName: this.config.serverName,
      },
    };
    const helloBytes = encodeHandshakeMessage(hello);
    this.lastClientHelloBytes = helloBytes;
    const records = fragmentAsRecords('handshake', helloBytes, false).map((record) => ({ ...record, legacyVersion: PROTOCOL_VERSION_WIRE[version] }));
    const sealed = records.map((record, index) => current.traffic!.outbound.seal(sendSequence + index, record));
    this.renegotiationHandshake = new LegacyClientHandshake({
      offeredVersions: [version], offeredSuites: this.legacySuiteDefinitions().map((definition) => definition.name),
      offeredGroups: this.supportedGroups, clientHelloBytes: helloBytes,
      clientRandom: this.clientRandom, clientVersionWire: PROTOCOL_VERSION_WIRE[version],
      offersTls13: false, verifier: this.config.verifier,
      allowUntrustedPeer: this.config.allowUntrustedPeer === true, serverName: this.hostnameToVerify,
      clientCredential: (request) => this.clientCredential(request), preShared: this.config.legacyPsk ?? null,
      securityLevel: this.policy.securityLevel, resolveSuite: legacySuiteByName,
      ...(this.config.minimumDhBits !== undefined ? { minimumDhBits: this.config.minimumDhBits } : {}),
      signatureSchemes: this.offeredSchemes, certificateSchemes: this.certificateSchemes,
      clientExtensions: extensions, session: null,
      allowUnsafeRenegotiation: false,
      requestStatus: false, enforceStaple: false, requireStaple: false,
      requestedMaxFragment: isValidMaxFragmentLength(this.config.maxFragmentLength) ? this.config.maxFragmentLength : null,
      now: simulationNowMs,
      renegotiation: {
        inbound: current.traffic.inbound, outbound: current.traffic.outbound,
        inboundSequence: receiveSequence, outboundSequence: sendSequence + sealed.length,
        clientVerifyData: current.clientVerifyData, serverVerifyData: current.serverVerifyData,
      },
    });
    return sealed;
  }

  handleRenegotiation(
    records: readonly TlsRecord[], receiveSequence: number, sendSequence: number,
  ): readonly TlsRecord[] | null {
    const handshake = this.renegotiationHandshake;
    if (handshake === null) {
      const current = this.legacy;
      if (current === null || current.traffic === null || this.result !== 'success' || records.length === 0) return null;
      const plain = current.traffic.inbound.open(receiveSequence, records[0]);
      if (plain === null) return this.fail('bad_record_mac');
      const isHelloRequest = plain.contentType === 'handshake' && plain.fragment.length === 4 && plain.fragment.every((byte) => byte === 0);
      return isHelloRequest ? this.startRenegotiation(receiveSequence + 1, sendSequence) : null;
    }
    const flight = handshake.handle(records);
    if (handshake.result === 'success') {
      this.legacy = handshake;
      this.renegotiationHandshake = null;
      this.renegotiationCompleted = true;
      this.renegotiations++;
      this.peerCertificate = handshake.peerCertificate;
      this.peerCertificateChain = handshake.peerCertificateChain;
      this.peerVerified = handshake.peerVerified;
      this.peerVerificationReason = handshake.peerVerificationReason;
      this.negotiatedCipherSuite = handshake.negotiatedSuite?.name ?? this.negotiatedCipherSuite;
    } else if (handshake.result === 'failure') {
      this.renegotiationHandshake = null;
      this.lastAlert = handshake.lastAlert;
      this.peerAlert = handshake.peerAlert;
      this.state = 'done';
      this.result = 'failure';
    }
    return flight;
  }

  private handleLegacy(incoming: readonly TlsRecord[]): readonly TlsRecord[] | null {
    const legacy = this.legacy!;
    const flight = legacy.handle(incoming);
    this.peerCertificate = legacy.peerCertificate;
    this.peerCertificateChain = legacy.peerCertificateChain;
    this.clientCertificateSent = legacy.clientCertificateSent;
    this.receivedStaple = legacy.receivedStaple;
    this.peerVerified = legacy.peerVerified;
    this.peerVerificationReason = legacy.peerVerificationReason;
    this.peerSignature = legacy.peerSignature;
    this.serverTempKey = legacy.serverTempKey;
    this.certificateRequest = legacy.certificateRequest;
    this.negotiatedVersion = legacy.negotiatedVersion;
    this.negotiatedCipherSuite = legacy.negotiatedSuite?.name ?? null;
    this.negotiatedAlpnProtocol = legacy.negotiatedAlpn;
    this.negotiatedMaxFragmentLength = legacy.negotiatedMaxFragment;
    if (legacy.result === 'failure') {
      this.lastAlert = legacy.lastAlert;
      this.state = 'done';
      this.result = 'failure';
      this.emit({ topic: 'tls.handshake.failed', payload: { sessionId: this.sessionId, role: 'client', alert: this.lastAlert! } });
      this.emit({ topic: 'tls.alert.sent', payload: { sessionId: this.sessionId, role: 'client', alert: this.lastAlert! } });
    } else if (legacy.result === 'success') {
      this.state = 'done';
      this.result = 'success';
      this.logSecret('CLIENT_RANDOM', legacy.masterSecret ?? '');
      this.emit({
        topic: 'tls.handshake.completed',
        payload: {
          sessionId: this.sessionId, role: 'client', cipherSuite: this.negotiatedCipherSuite!,
          protocolVersion: this.negotiatedVersion!, alpnProtocol: this.negotiatedAlpnProtocol, resumed: legacy.resumed,
        },
      });
    }
    return flight;
  }

  private handleServerFlight(
    serverHello: ServerHello, serverHelloBytes: Uint8Array, rest: readonly TlsRecord[],
  ): readonly TlsRecord[] | null {
    this.transcript.push(serverHelloBytes);

    const offeredSuites = this.tls13Offer();
    if ((serverHello.cipherSuite as string) === GREASE_CIPHER_SUITE) return this.fail('illegal_parameter');
    if (!offeredSuites.includes(serverHello.cipherSuite)) return this.fail('handshake_failure');
    this.negotiatedCipherSuite = serverHello.cipherSuite;
    this.negotiatedVersion = '1.3';
    this.hash = suiteInfo(serverHello.cipherSuite).hash;
    if (this.retried) collapseFirstClientHello(this.transcript, this.hash);

    this.serverTempKey = this.keyExchange === null || !serverHello.extensions.keyShare ? null : temporaryKeyText(this.keyExchange.group);
    const answersWithoutShare = this.config.allowPskWithoutDhe === true && Boolean(serverHello.extensions.preSharedKey) && !serverHello.extensions.keyShare;
    const dheSharedSecret = this.keyExchange === null || answersWithoutShare
      ? answersWithoutShare ? '00'.repeat(hashLength(this.hash)) : null
      : sharedSecret(this.keyExchange, serverHello.extensions.keyShare ?? '');
    if (dheSharedSecret === null) return this.fail('illegal_parameter');
    const selectedPsk = serverHello.extensions.preSharedKey ? this.offeredPsks[serverHello.extensions.pskSelectedIdentity ?? 0] : null;
    if (selectedPsk === undefined || (selectedPsk !== null && selectedPsk.hash !== this.hash)) return this.fail('illegal_parameter');
    const effectivePsk = selectedPsk?.psk ?? ZERO_IKM;
    const shTranscript = transcriptHash(this.transcript, this.hash);
    const handshakePhase = deriveKeySchedule(
      { clientHello: transcriptHash([this.transcript[0]], this.hash), serverHello: shTranscript, serverFinished: shTranscript, clientFinished: shTranscript },
      effectivePsk, dheSharedSecret, this.hash,
    );
    this.clientHandshakeTrafficSecret = handshakePhase.clientHandshakeTrafficSecret;
    this.serverHandshakeTrafficSecret = handshakePhase.serverHandshakeTrafficSecret;
    this.logSecret('SERVER_HANDSHAKE_TRAFFIC_SECRET', handshakePhase.serverHandshakeTrafficSecret);
    const sessionResumed = Boolean(serverHello.extensions.preSharedKey);
    this.pskResumed = sessionResumed;
    if (sessionResumed) {
      this.emit({
        topic: 'tls.session.resumed',
        payload: { sessionId: this.sessionId, role: 'client', ticket: selectedPsk!.identity },
      });
    }

    const opened = openFlight(handshakePhase.serverHandshakeTrafficSecret, serverHello.cipherSuite, 0, withoutChangeCipherSpec(rest));
    if (opened === null) return this.fail('bad_record_mac');
    if (opened.contentType !== 'handshake') return this.fail('decode_error');
    const received = decodeMessagesRaw(opened.plaintext);
    const messages = received.map((entry) => entry.message);
    const rawOf = (message: TlsHandshakeMessage): Uint8Array => received.find((entry) => entry.message === message)!.raw;

    const encryptedExtensions = messages.find((m): m is EncryptedExtensionsMessage => m.kind === 'encrypted_extensions');
    const certificateRequest = messages.find((m): m is CertificateRequest => m.kind === 'certificate_request');
    const certificate = messages.find((m): m is CertificateMessage => m.kind === 'certificate');
    const certificateVerify = messages.find((m): m is CertificateVerify => m.kind === 'certificate_verify');
    const serverFinished = messages.find((m): m is Finished => m.kind === 'finished');
    if (!encryptedExtensions || !serverFinished) return this.fail('unexpected_message');
    if (sessionResumed ? certificate || certificateVerify : !certificate || !certificateVerify) return this.fail('unexpected_message');

    if (encryptedExtensions.extensions.alpn === GREASE_NAME) return this.fail('illegal_parameter');
    this.negotiatedAlpnProtocol = encryptedExtensions.extensions.alpn ?? null;
    const echoedFragment = encryptedExtensions.extensions.maxFragmentLength;
    if (echoedFragment !== undefined) {
      if (this.config.maxFragmentLength === undefined) return this.fail('unsupported_extension');
      if (echoedFragment !== this.config.maxFragmentLength) return this.fail('illegal_parameter');
      this.negotiatedMaxFragmentLength = echoedFragment;
    }
    this.earlyDataAccepted = encryptedExtensions.extensions.earlyData ?? false;

    if (!sessionResumed) {
      const leafCert = certificate!.certificateList[0];
      if (!leafCert) return this.fail('certificate_unknown');
      this.peerCertificate = leafCert;
      this.peerCertificateChain = certificate!.certificateList;
      this.receivedStaple = certificate!.ocspStaple ?? null;
      const verification = this.config.verifier.verify(
        leafCert, this.hostnameToVerify, certificate!.certificateList.slice(1), 'serverAuth', this.policy.securityLevel,
      );
      this.peerVerified = verification.ok !== false;
      if (verification.ok === false) {
        this.peerVerificationReason = verification.reason;
        if (!this.config.allowUntrustedPeer) {
          this.lastAlert = certificateAlert(verification.reason);
          this.state = 'done';
          this.result = 'failure';
          this.emit({ topic: 'tls.handshake.failed', payload: { sessionId: this.sessionId, role: 'client', alert: this.lastAlert } });
          this.emit({ topic: 'tls.alert.sent', payload: { sessionId: this.sessionId, role: 'client', alert: this.lastAlert } });
          return null;
        }
      }

      const stapleProblem = stapleAlert(
        this.config.verifier, leafCert, certificate!.certificateList.slice(1), certificate!.ocspStaple,
        this.config.requireOcspStaple === true,
      );
      if (stapleProblem !== null && (this.config.requestOcspStaple || this.config.requireOcspStaple)) return this.fail(stapleProblem);
      this.transcript.push(rawOf(encryptedExtensions));
      if (certificateRequest) this.transcript.push(rawOf(certificateRequest));
      this.transcript.push(rawOf(certificate!));

      const preVerify = certificateVerifyContent('server', transcriptHash(this.transcript, this.hash));
      if (!this.offeredSchemes.includes(certificateVerify!.signatureAlgorithm)) return this.fail('illegal_parameter');
      if (!schemeFitsKey(leafCert.publicKey, certificateVerify!.signatureAlgorithm, true)) return this.fail('illegal_parameter');
      if (!verifyCertificateVerify(leafCert.publicKey, preVerify, certificateVerify!.signatureAlgorithm, certificateVerify!.signature)) return this.fail('decrypt_error');
      this.transcript.push(rawOf(certificateVerify!));
      this.peerSignature = peerSignatureOf(certificateVerify!.signatureAlgorithm);

    } else {
      this.transcript.push(rawOf(encryptedExtensions));
      const earlier = this.config.resumptionTicket?.peerCertificates;
      if (earlier !== undefined && earlier.length > 0) {
        this.peerCertificate = earlier[0];
        this.peerCertificateChain = earlier;
        const stored = this.config.resumptionTicket?.verifyResult;
        this.peerVerified = stored === undefined || stored === 0;
      }
    }

    const preFinished = transcriptHash(this.transcript, this.hash);
    const expectedServerFinished = computeFinished(handshakePhase.serverHandshakeTrafficSecret, preFinished, this.hash);
    if (serverFinished.verifyData !== expectedServerFinished) return this.fail('decrypt_error');
    this.transcript.push(rawOf(serverFinished));
    const throughServerFinished = transcriptHash(this.transcript, this.hash);
    const applicationPhase = deriveKeySchedule(
      { clientHello: transcriptHash([this.transcript[0]], this.hash), serverHello: shTranscript, serverFinished: throughServerFinished, clientFinished: throughServerFinished },
      effectivePsk, dheSharedSecret, this.hash,
    );
    this.clientApplicationTrafficSecret = applicationPhase.clientApplicationTrafficSecret;
    this.serverApplicationTrafficSecret = applicationPhase.serverApplicationTrafficSecret;
    this.exporterMasterSecret = applicationPhase.exporterMasterSecret;
    this.logSecret('EXPORTER_SECRET', applicationPhase.exporterMasterSecret);
    this.logSecret('SERVER_TRAFFIC_SECRET_0', applicationPhase.serverApplicationTrafficSecret);
    this.logSecret('CLIENT_HANDSHAKE_TRAFFIC_SECRET', handshakePhase.clientHandshakeTrafficSecret);
    this.logSecret('CLIENT_TRAFFIC_SECRET_0', applicationPhase.clientApplicationTrafficSecret);

    const finalBundle: TlsHandshakeMessage[] = [];
    if (certificateRequest) {
      const shared = sharedSchemes(certificateRequest.signatureAlgorithms, this.certificateSchemes).filter((scheme) => !/sha(1|224)$|^dsa_/.test(scheme));
      this.certificateRequest = {
        authorities: certificateRequest.certificateAuthorities ?? [], signatureSchemes: certificateRequest.signatureAlgorithms, types: [], shared, tls13: true,
      };
      const credential = this.clientCredential(this.certificateRequest);
      const clientCertificate: CertificateMessage = {
        kind: 'certificate', certificateList: credential?.chain ?? [],
      };
      finalBundle.push(clientCertificate);
      this.transcript.push(encodeHandshakeMessage(clientCertificate));
      this.clientCertificateSent = credential?.chain[0] ?? null;

      if (credential !== null) {
        const clientSignature = signCertificateVerify(
          credential.privateKey, certificateVerifyContent('client', transcriptHash(this.transcript, this.hash)), shared,
        );
        if (clientSignature === null) return this.fail('handshake_failure');
        const clientCertificateVerify: CertificateVerify = {
          kind: 'certificate_verify', signatureAlgorithm: clientSignature.scheme, signature: clientSignature.signature,
        };
        finalBundle.push(clientCertificateVerify);
        this.transcript.push(encodeHandshakeMessage(clientCertificateVerify));
      }
    }

    const endOfEarlyData: TlsRecord[] = [];
    if (this.earlySecret !== null && this.earlyDataAccepted === true) {
      const ticketSuite = this.config.resumptionTicket!.cipherSuite;
      if (serverHello.cipherSuite !== ticketSuite) return this.fail('illegal_parameter');
      this.transcript.push(encodeHandshakeMessage({ kind: 'end_of_early_data' }));
      endOfEarlyData.push(...sealEndOfEarlyData(this.earlySecret, ticketSuite, this.earlySequence));
    }
    const clientFinished: Finished = {
      kind: 'finished',
      verifyData: computeFinished(handshakePhase.clientHandshakeTrafficSecret, transcriptHash(this.transcript, this.hash), this.hash),
    };
    finalBundle.push(clientFinished);
    this.transcript.push(encodeHandshakeMessage(clientFinished));
    this.resumptionMasterSecret = expandLabel(applicationPhase.masterSecret, 'res master', transcriptHash(this.transcript, this.hash), this.hash);

    this.state = 'done';
    this.result = 'success';
    this.emit({
      topic: 'tls.handshake.completed',
      payload: {
        sessionId: this.sessionId, role: 'client', cipherSuite: this.negotiatedCipherSuite!,
        protocolVersion: '1.3', alpnProtocol: this.negotiatedAlpnProtocol, resumed: sessionResumed,
      },
    });
    const announced = this.middleboxCompatible && !this.retried && this.earlySecret === null;
    return [...endOfEarlyData, ...(announced ? [COMPATIBILITY_CHANGE_CIPHER_SPEC] : []), ...sealFlight(handshakePhase.clientHandshakeTrafficSecret, serverHello.cipherSuite, 0, encodeMessages(finalBundle), undefined, this.config.recordPadding).records];
  }

  /**
   * Decodes a post-handshake `NewSessionTicket` flight (only meaningful
   * after `result === 'success'`, once `resumptionMasterSecret` is known)
   * and stores it in `receivedTicket`, ready to configure a future
   * `TlsClientSession`'s `resumptionTicket`.
   */
  receiveSessionTicket(records: readonly TlsRecord[]): number {
    if (this.result !== 'success' || !this.resumptionMasterSecret || !this.negotiatedCipherSuite || this.ticketAttempted) return 0;
    const opened = openLeadingHandshake(this.serverApplicationTrafficSecret!, this.negotiatedCipherSuite as CipherSuite, this.serverApplicationSequenceBase, records);
    if (opened === null) return 0;
    this.ticketAttempted = true;
    this.serverApplicationSequenceBase += opened.consumed;
    const arrived = decodeMessagesRaw(opened.plaintext);
    const message = arrived[arrived.length - 1].message as NewSessionTicket;
    if (message.kind !== 'new_session_ticket') return opened.consumed;
    if (message.ticketLifetime > MAX_TICKET_LIFETIME_SECONDS) return opened.consumed;
    this.receivedTicket = {
      ticket: message.ticket,
      resumptionMasterSecret: this.resumptionMasterSecret,
      ticketNonce: message.ticketNonce,
      ticketAgeAdd: message.ticketAgeAdd,
      ...(this.peerCertificate ? { peerCertificates: this.peerCertificateChain.length > 0 ? this.peerCertificateChain : [this.peerCertificate] } : {}),
      cipherSuite: this.negotiatedCipherSuite as CipherSuite,
      ticketLifetime: message.ticketLifetime,
      issuedAt: simulationNowMs(),
      ...(message.extensions.maxEarlyDataSize !== undefined ? { maxEarlyDataSize: message.extensions.maxEarlyDataSize } : {}),
      ...(this.config.serverName !== undefined ? { serverName: this.config.serverName } : {}),
      consumed: false,
    };
    return opened.consumed;
  }

  /**
   * RFC 8446 §4.6.3 — ratchets this side's own sending secret
   * (`clientApplicationTrafficSecret`) and returns the wire flight; the peer
   * must feed it into `receiveKeyUpdate` to stay in sync. `requestUpdate`
   * asks the peer to reciprocate with its own KeyUpdate.
   */
  sendKeyUpdate(requestUpdate = false, sequence = 0): readonly TlsRecord[] {
    const records = sealKeyUpdate(this.clientApplicationTrafficSecret!, this.negotiatedCipherSuite as CipherSuite, 0, sequence, requestUpdate);
    this.clientApplicationTrafficSecret = nextTrafficSecret(this.clientApplicationTrafficSecret!, this.hash);
    this.emit({
      topic: 'tls.key_update',
      payload: { sessionId: this.sessionId, role: 'client', direction: 'client-to-server', requestUpdate },
    });
    return records;
  }

  receiveKeyUpdate(records: readonly TlsRecord[], receiveSequence = 0, sendSequence = 0): readonly TlsRecord[] | null {
    const message = openKeyUpdate(this.serverApplicationTrafficSecret!, this.negotiatedCipherSuite as CipherSuite, 0, receiveSequence, records);
    if (message === null) return null;
    this.ratchetReceiving();
    return message.requestUpdate ? this.sendKeyUpdate(false, sendSequence) : null;
  }

  applyPeerKeyUpdates(count: number, replyRequested: boolean, sendSequence: number): readonly TlsRecord[] {
    for (let index = 0; index < count; index++) this.ratchetReceiving();
    return replyRequested ? this.sendKeyUpdate(false, sendSequence) : [];
  }

  ratchetReceiving(): void {
    this.serverApplicationTrafficSecret = nextTrafficSecret(this.serverApplicationTrafficSecret!, this.hash);
    this.serverApplicationSequenceBase = 0;
    this.emit({
      topic: 'tls.key_update',
      payload: { sessionId: this.sessionId, role: 'client', direction: 'server-to-client', requestUpdate: false },
    });
  }
}
