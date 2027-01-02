/**
 * IPSecTypes — Data structures for IPSec/IKE simulation
 *
 * Covers IKEv1 (ISAKMP), IKEv2, ESP/AH, transform sets,
 * crypto maps, dynamic maps, and SA databases.
 */

import type { IsakmpKeyTable } from './IsakmpKeyTable';
import type { SharedSecret } from '../core/secrets/SharedSecret';
import type { Ikev2LocalEap, Ikev2RemoteEap } from './Ikev2Eap';
import type { Ikev2LocalCriteria } from './Ikev2LocalEnd';
import type { Ikev2IdentityKind, Ikev2LocalIdentity, Ikev2RemoteMatch } from './Ikev2Identity';
import type { IPv4Packet } from '../core/types';
import type { IkeHeader } from './exchange/IkeExchange';
// ─── SPD (Security Policy Database) — RFC 4301 §4.4.1 ───────────────

/**
 * SPD action per RFC 4301: every packet is evaluated against the SPD
 * and one of three actions is taken.
 *   PROTECT — apply IPsec (encrypt/authenticate via SA)
 *   BYPASS  — allow in cleartext (e.g. IKE, OSPF, ICMP)
 *   DISCARD — silently drop
 */
export interface IkeRsaProvider {
  privateKey(): import('@/crypto/rsa').RsaPrivateKey | null;
  peerPublicKey(address: string, hostnames: readonly string[]): import('@/crypto/rsa').RsaPublicKey | null;
}

export type DfBitPolicy = 'copy' | 'set' | 'clear';
export type FragmentationPoint = 'before-encryption' | 'after-encryption';
export type SPDAction = 'PROTECT' | 'BYPASS' | 'DISCARD';

/** Traffic direction to which a security policy applies. */
export type SPDDirection = 'in' | 'out';

/**
 * A single entry in the Security Policy Database (SPD).
 * Selectors follow RFC 4301 §4.4.1.1 (simplified for the simulator).
 */
export interface SecurityPolicy {
  /** Unique numeric ID for ordering (lower = higher priority) */
  id: number;
  /** Human-readable name / label */
  name: string;
  /** Direction: inbound or outbound */
  direction: SPDDirection;
  /** Action to apply */
  action: SPDAction;
  /** Selector: source IP / CIDR ('' = any) */
  srcAddress: string;
  /** Selector: source wildcard mask (Cisco-style, '' = host) */
  srcWildcard: string;
  /** Selector: destination IP / CIDR ('' = any) */
  dstAddress: string;
  /** Selector: destination wildcard mask ('' = host) */
  dstWildcard: string;
  /** Selector: IP protocol number (0 = any) */
  protocol: number;
  /** Selector: source port (0 = any, TCP/UDP only) */
  srcPort: number;
  /** Selector: destination port (0 = any, TCP/UDP only) */
  dstPort: number;
  /**
   * For PROTECT: name of the crypto map / IPsec profile to use.
   * Ignored for BYPASS / DISCARD.
   */
  cryptoMapName?: string;
}

// ─── IKEv1 Configuration ─────────────────────────────────────────────

export interface ISAKMPPolicy {
  priority: number;
  encryption: string;  // 'aes', 'aes 256', '3des', 'des'
  hash: string;        // 'sha', 'sha256', 'sha384', 'sha512', 'md5'
  auth: string;        // 'pre-share', 'rsa-sig'
  group: number;       // DH group number
  lifetime: number;    // seconds (default 86400)
  prf?: string;
}

export interface TransformSet {
  name: string;
  transforms: string[];              // e.g. ['esp-aes', 'esp-sha-hmac']
  mode: 'tunnel' | 'transport';
}

export type NatTraversalPolicy = 'enable' | 'disable' | 'forced';

export interface PostQuantumPresharedKey {
  readonly mode: 'disable' | 'allow' | 'require';
  readonly identity: string;
  readonly secret: string;
}

export type Ikev2PeerMethod = 'pre-share' | 'certificate' | 'eap';

export interface IkePeerFacts {
  readonly address: string;
  readonly identity: import('./Ikev2Identity').Ikev2Identity;
  readonly version: 1 | 2;
  readonly method: Ikev2PeerMethod;
  readonly certificate?: import('../pki/X509Certificate').X509Certificate;
  readonly wantsConfiguration: boolean;
}

export interface CryptoMapEntry {
  tailoredTo?: (peer: IkePeerFacts) => Partial<CryptoMapEntry> | null;
  derivedFrom?: CryptoMapEntry;
  tailoredFor?: IkePeerFacts;
  narrowsToAssigned?: boolean;
  offersAssignedSource?: boolean;
  dfBit?: DfBitPolicy;
  natTDisabled?: boolean;
  validatesIcmpErrors?: boolean;
  connectionProfile?: string;
  ikev2Keys?: { readonly local: import('./Ikev2Keyring').Ikev2KeyText; readonly remote: import('./Ikev2Keyring').Ikev2KeyText };
  ppk?: PostQuantumPresharedKey;
  seq: number;
  type: 'ipsec-isakmp';
  peers: string[];                   // configured peer IP addresses
  transformSets: string[];           // transform set names
  aclName: string;
  pfsGroup?: string;                 // e.g. 'group14'
  saLifetimeSeconds?: number;
  saLifetimeKilobytes?: number;
  ikev2ProfileName?: string;
  isakmpProfileName?: string;
  description?: string;
  ikeVersion?: 1 | 2;
  initiatedIkeVersion?: 1 | 2;
  localAddress?: string;
  exchangeMode?: 'main' | 'aggressive';
  requireXauth?: boolean;
  eapClient?: EapClientCredentials;
  eapServer?: (peerIdentity: string) => import('./Ikev2Eap').EapResponder | null;
  peerList?: import('./CryptoPeers').CryptoPeerList;
  reverseRoute?: import('./ReverseRoute').ReverseRouteSettings;
  /** Huawei `ike-peer NAME` — named peer whose remote-address feeds `peers`. */
  ikePeerName?: string;
  isakmpPolicyPriority?: number;
  ikev2ProposalNames?: readonly string[];
  localIdentity?: string;
  acceptedPeerIdentities?: readonly string[];
  requirePeerIdentity?: boolean;
  ikeAuthentication?: 'pre-share' | 'signature';
  ikeCertAuth?: import('./IkeCertAuthConfig').IkeCertAuthConfig;
  versionCertAuth?: Readonly<Partial<Record<1 | 2, import('./IkeCertAuthConfig').IkeCertAuthConfig>>>;
  ikev2Methods?: readonly Ikev2PeerMethod[];
  ikev2PeerVerifier?: import('./IkeCertAuthConfig').IkePeerVerifier;
  trafficSelectors?: SATrafficSelector;
  identityName?: string;
  managedBy?: 'ezvpn';
  presharedKey?: string;
  matcher?: (packet: IPv4Packet) => boolean;
  initiatedExchangeMode?: 'main' | 'aggressive';
  versionTransformSets?: Readonly<Partial<Record<1 | 2, readonly string[]>>>;
  connectionType?: 'bidirectional' | 'answer-only' | 'originate-only';
  liveness?: DPDConfig | null;
  idleTimeSeconds?: number;
  sessionTimeSeconds?: number;
  routeBased?: boolean;
}

export interface CryptoIdentityList {
  readonly name: string;
  description?: string;
  fqdn?: string;
  dn: string[];
}

// ─── IKEv1 keyring + ISAKMP profile (crypto keyring / crypto isakmp profile) ──

/** `crypto keyring NAME` — peer address (or '0.0.0.0' wildcard) → pre-shared key. */
export interface ISAKMPKeyring {
  name: string;
  peers: IsakmpKeyTable;
}

/** `crypto isakmp profile NAME` — binds a keyring + peer-identity match criteria. */
export interface ISAKMPProfile {
  name: string;
  keyring?: string;
  matchAddress?: string;
  matchAddressMask?: string;
  matchHostname?: string;
  selfIdentity?: string;
  vrf?: string;
}

export interface DynamicCryptoMapEntry extends Partial<Pick<CryptoMapEntry,
  'versionTransformSets' | 'localIdentity' | 'liveness' | 'idleTimeSeconds' | 'sessionTimeSeconds' | 'peers' | 'ikeAuthentication' | 'ikeCertAuth'
  | 'dfBit' | 'natTDisabled' | 'validatesIcmpErrors' | 'tailoredTo' | 'narrowsToAssigned' | 'connectionProfile' | 'ikev2Keys' | 'presharedKey' | 'versionCertAuth' | 'ikev2Methods' | 'ikev2PeerVerifier' | 'eapServer' | 'requireXauth'>> {
  seq: number;
  identityName?: string;
  transformSets: string[];
  aclName?: string;
  pfsGroup?: string;
  description?: string;
  saLifetimeSeconds?: number;
  saLifetimeKilobytes?: number;
  ikev2ProfileName?: string;
  isakmpProfileName?: string;
  reverseRoute?: import('./ReverseRoute').ReverseRouteSettings;
}

export interface CryptoMap {
  name: string;
  /** Static entries: seq → entry */
  staticEntries: Map<number, CryptoMapEntry>;
  /** Dynamic map references: seq → dynamic map name */
  dynamicEntries: Map<number, string>;
}

export interface DynamicCryptoMap {
  name: string;
  entries: Map<number, DynamicCryptoMapEntry>;
}

// ─── IKEv2 Configuration ─────────────────────────────────────────────

export interface IKEv2Proposal {
  name: string;
  encryption: string[];  // e.g. ['aes-cbc-128', 'aes-cbc-256', '3des']
  integrity: string[];   // e.g. ['sha256', 'sha384', 'sha512']
  dhGroup: number[];     // e.g. [14, 19, 20]
  prf?: string[];
  lifetime?: number;
}

export interface IKEv2Policy extends Ikev2LocalCriteria {
  priority: string | number;
  proposalNames: string[];
}

export type { IKEv2Keyring, IKEv2KeyringPeer } from './Ikev2Keyring';

export interface IKEv2Profile extends Ikev2LocalCriteria {
  name: string;
  remoteIdentities?: Ikev2RemoteMatch[];
  certificateMaps?: string[];
  authLocal: string;
  authRemote: string[];
  localKey?: SharedSecret;
  remoteKey?: SharedSecret;
  localEap?: Ikev2LocalEap;
  remoteEap?: Ikev2RemoteEap;
  eapAuthenticationList?: string;
  keyringName?: string;
  keyringLocalName?: string;
  signTrustpoint?: string;
  verifyTrustpoint?: string;
  identityLocal?: Ikev2LocalIdentity;
  dpd?: DPDConfig;
  lifetime?: number;
}

// ─── IPSec Profile (for GRE over IPSec) ─────────────────────────────

export interface IPSecProfile {
  ikev2Profile?: string;
  pfsGroup?: string;
  name: string;
  transformSetName: string;
  mode: 'tunnel' | 'transport';
  saLifetimeSeconds?: number;
  saLifetimeKilobytes?: number;
  reverseRoute?: import('./ReverseRoute').ReverseRouteSettings;
}

// ─── IKE SA Database ─────────────────────────────────────────────────

export type IKESAStatus =
  | 'MM_NO_STATE'
  | 'MM_SA_SETUP'
  | 'MM_KEY_EXCH'
  | 'MM_KEY_AUTH'
  | 'QM_IDLE'
  | 'AM_ACTIVE'
  | 'AG_NO_STATE'
  | 'AG_INIT_EXCH'
  | 'CONF_XAUTH'
  | 'CONF_ADDR';

export interface IKE_SA {
  peerIP: string;
  localIP: string;
  status: IKESAStatus;
  encryption: string;
  hash: string;
  group: number;
  lifetime: number;
  created: number;       // timestamp ms
  spi: string;           // hex string e.g. '0x1234ABCD'
  role: 'initiator' | 'responder';
  natT: boolean;         // NAT-T detected
  dpdEnabled: boolean;
  dpd?: DPDConfig;
  /** Timestamp of last DPD activity (sent or received) */
  lastDPDActivity?: number;
  /** Number of consecutive DPD timeouts */
  dpdTimeouts?: number;
  /** Monotonic R-U-THERE sequence number (RFC 3706 §5.4) */
  dpdSeq?: number;
  /** True between sending R-U-THERE and receiving the matching ACK */
  dpdAwaitingAck?: boolean;
  /** IKE exchange mode: main (default) or aggressive */
  exchangeMode?: 'main' | 'aggressive';
  failureReason?: string;
  failedPhase?: 1 | 2;
  ikeVersion?: 1 | 2;
}

/** DPD notify carried over UDP 500 — the ACK must echo the probe's seq (RFC 3706). */
export interface IsakmpDpdMessage {
  type: 'isakmp-dpd';
  notify: 'R-U-THERE' | 'R-U-THERE-ACK';
  seq: number;
  header?: IkeHeader;
  natTraversalPort?: boolean;
}

export interface IkePolicyProposal {
  priority: number;
  encryption: string;
  hash: string;
  group: number;
  auth: string;
  lifetime: number;
}

export interface IkeTransformProposal {
  name: string;
  transforms: string[];
  mode: 'tunnel' | 'transport';
}

export interface IkeV2ProposalWire {
  name: string;
  encryption: string[];
  integrity: string[];
  dhGroup: number[];
  prf?: string[];
}

export interface IkeV2Chosen {
  enc: string;
  int: string;
  grp: number;
  propName: string;
  prf?: string;
}

export interface X509CertPayload {
  readonly cert: unknown;
  readonly authSignature: string;
  readonly chain?: readonly unknown[];
}

export interface IkeOfferMessage {
  type: 'ike';
  step: 'offer';
  version: 1 | 2;
  exchangeMode: 'main' | 'aggressive';
  initiatorSpi: string;
  identity: string;
  identityType?: Ikev2IdentityKind;
  destination: string;
  pskProof: string;
  policies: IkePolicyProposal[];
  ikev2Proposals?: IkeV2ProposalWire[];
  transforms: IkeTransformProposal[];
  pfsGroup?: string;
  lifetimeSec: number;
  lifetimeKB: number;
  ipsecSpiIn: number;
  rekeyedSpi?: number;
  additionalChild?: boolean;
  natTHint: boolean;
  natTRefused?: boolean;
  authMode?: 'psk' | 'x509' | 'rsa-encr' | 'eap';
  rsaNonce?: string;
  certPayload?: X509CertPayload;
  keyExchange?: IkeKeyExchangePayload;
  trafficSelectors?: SATrafficSelector;
  configRequest?: IkeConfigRequest;
  ppkIdentity?: string;
  natSource?: string;
}

export interface EapRequestSeen {
  readonly eapType: string;
  readonly identifier: number;
  readonly mschapv2Data?: string;
}

export interface EapClientCredentials {
  readonly identity: string;
  readonly password: string;
  readonly verifyServer?: (certificate: unknown) => string | null;
  readonly onRequest?: (request: EapRequestSeen) => boolean;
}

export interface IkeConfigRequest {
  readonly wantAddress: boolean;
  readonly identity?: string;
  readonly credential?: string;
  readonly authenticatedBy?: 'eap';
  readonly peerIdentity?: string;
  readonly version?: 1 | 2;
}

export interface IkeConfigReply {
  readonly address: string;
  readonly netmask: string;
  readonly splitInclude?: readonly string[];
  readonly dnsServers?: readonly string[];
  readonly winsServers?: readonly string[];
  readonly domain?: string;
  readonly banner?: string;
  readonly configurationUrl?: string;
  readonly configurationVersion?: number;
  readonly backupGateways?: readonly string[];
  readonly includeLocalLan?: boolean;
  readonly savePassword?: boolean;
  readonly browserProxy?: BrowserProxySettings;
}

export interface BrowserProxySettings {
  mode: 'auto-detect' | 'none' | 'server';
  server?: string;
  exceptionList?: string;
  bypassLocal?: boolean;
}

/**
 * RFC 7296 section 1.2 KEi/KEr — the initiator's and responder's public
 * Diffie-Hellman shares. `group` is the IKE group number; `share` is the
 * `groupe:hexadecimal` encoding `tls/keyExchange.ts` already uses, so both
 * ends run the SAME key agreement this repository verified against
 * published vectors.
 */
export interface IkeKeyExchangePayload {
  group: number;
  share: string;
}

export interface IkeAcceptMessage {
  type: 'ike';
  step: 'accept';
  ppkUsed?: boolean;
  childRejected?: string;
  configReply?: IkeConfigReply;
  configRefused?: string;
  responderSpi: string;
  responderIdentity?: string;
  responderIdentityType?: Ikev2IdentityKind;
  pskProof: string;
  rsaNonce?: string;
  certPayload?: X509CertPayload;
  chosenPolicy?: IkePolicyProposal;
  chosenIkev2?: IkeV2Chosen;
  chosenTransform: IkeTransformProposal;
  ipsecSpiIn: number;
  ikeLifetimeSec: number;
  lifetimeSec: number;
  lifetimeKB: number;
  natT: boolean;
  keyExchange?: IkeKeyExchangePayload;
  /** RFC 7296 §2.9 — the selectors the responder narrowed to, seen from
   *  the initiator's side. Absent when the child was refused. */
  narrowedSelectors?: SATrafficSelector;
  identity?: string;
}

export interface IkeRejectMessage {
  type: 'ike';
  step: 'reject';
  reason: string;
}

export interface IkeRekeyMessage {
  type: 'ike';
  step: 'rekey';
}

export interface IkeProcessingMessage {
  type: 'ike';
  step: 'processing';
}

export interface IkeEapMessage {
  type: 'ike';
  step: 'eap';
  eap: string;
  certPayload?: X509CertPayload;
}

export type IkeMessage =
  | IkeOfferMessage | IkeAcceptMessage | IkeRejectMessage | IkeRekeyMessage | IkeProcessingMessage | IkeEapMessage;

export interface GdoiGroupSaInstall {
  type: 'gdoi';
  op: 'install';
  msa: MulticastIPSecSA;
}

export interface GdoiGroupSaRemove {
  type: 'gdoi';
  op: 'remove';
  spi: number;
  groupAddress: string;
}

export interface GdoiGroupRegister {
  type: 'gdoi';
  op: 'register';
  groupName: string;
}

export type GdoiMessage = GdoiGroupSaInstall | GdoiGroupSaRemove | GdoiGroupRegister;

export function isGdoiMessage(p: unknown): p is GdoiMessage {
  if (!p || typeof p !== 'object') return false;
  const c = p as { type?: unknown; op?: unknown };
  return c.type === 'gdoi' && (c.op === 'install' || c.op === 'remove' || c.op === 'register');
}

/**
 * Local CLI configuration for a `crypto gdoi group` — either a key-server
 * role (owns the group SA, pushes it to registering members) or a group
 * member role (registers with a remote key server to receive the SA).
 */
export interface GdoiGroupConfig {
  name: string;
  identityNumber?: number;
  /** Protected multicast group address (`match address ipv4`). */
  groupAddress?: string;
  transformSetName?: string;
  saLifetimeSeconds?: number;
  /** Key server's own address override (`address ipv4`). */
  localAddress?: string;
  /** Group member's configured key server (`server address ipv4`). */
  keyServerAddress?: string;
  isKeyServer: boolean;
}

export interface IsakmpDeleteMessage {
  type: 'isakmp-delete';
  header?: IkeHeader;
  childSpi?: number;
  response?: boolean;
  natTraversalPort?: boolean;
}

export type IkeWirePayload = IsakmpDpdMessage | IsakmpDeleteMessage | IkeMessage | GdoiMessage;

export function isIkeMessage(p: unknown): p is IkeMessage {
  if (!p || typeof p !== 'object') return false;
  const c = p as { type?: unknown; step?: unknown };
  return c.type === 'ike'
    && (c.step === 'offer' || c.step === 'accept' || c.step === 'reject' || c.step === 'rekey' || c.step === 'processing'
      || c.step === 'eap');
}

export interface IKEv2_SA {
  peerIP: string;
  localIP: string;
  fvrf?: string;
  status: 'READY' | 'DELETED';
  spiLocal: string;
  spiRemote: string;
  role: 'Initiator' | 'Responder';
  proposalUsed: string;
  encryptionUsed: string;
  integrityUsed: string;
  prfUsed?: string;
  dhGroupUsed: number;
  created: number;
  natT: boolean;
  /** SA lifetime in seconds (RFC 7296 §2.8) — from the bound profile or the global default. */
  lifetime: number;
  dpdEnabled: boolean;
  dpd?: DPDConfig;
  /** Timestamp of last DPD activity (sent or received) */
  lastDPDActivity?: number;
  /** Number of consecutive DPD timeouts */
  dpdTimeouts?: number;
  /** Monotonic liveness-check sequence number */
  dpdSeq?: number;
  /** True between sending a liveness probe and receiving its ACK */
  dpdAwaitingAck?: boolean;
}

// ─── SA Traffic Selectors (RFC 4301 §4.4.2.1) ────────────────────────

/**
 * Traffic selectors cached inside each SA.
 * These record the negotiated selectors from the SPD policy that
 * triggered SA creation, as required by RFC 4301 §4.4.2 field #12.
 */
export interface SATrafficSelector {
  /** Source IP range — CIDR or single address ('' = any) */
  srcAddress: string;
  /** Source wildcard mask (Cisco-style, '' = host) */
  srcWildcard: string;
  /** Destination IP range ('' = any) */
  dstAddress: string;
  /** Destination wildcard mask ('' = host) */
  dstWildcard: string;
  /** IP protocol number (0 = any) */
  protocol: number;
  /** Source port (0 = any) */
  srcPort: number;
  /** Destination port (0 = any) */
  dstPort: number;
  furtherPairs?: readonly SATrafficSelector[];
}

// ─── Cryptographic Key Material (RFC 4301 §4.4.2 fields #7-9) ────────

/**
 * Simulated cryptographic key material for an SA.
 * In a real implementation these would hold the actual keying material
 * derived from IKE (KEYMAT). In this simulator the keys are generated
 * as random hex strings of the correct length for the algorithm.
 * No real encryption/decryption is performed, but the structure is
 * complete per RFC 4301 §4.4.2.
 */
export interface SACryptoKeys {
  // ── ESP keys (RFC 4303) ──
  /** ESP encryption algorithm name (e.g. 'aes-cbc-128', '3des', 'null') */
  espEncAlgorithm: string;
  /** ESP encryption key — hex string of appropriate length */
  espEncKey: string;
  /** ESP encryption key length in bits */
  espEncKeyLength: number;
  /** ESP authentication (integrity) algorithm (e.g. 'hmac-sha-256', 'hmac-sha-1') */
  espAuthAlgorithm: string;
  /** ESP authentication key — hex string */
  espAuthKey: string;
  /** ESP authentication key length in bits */
  espAuthKeyLength: number;
  /** GCM salt (RFC 4106 §5) — 4-byte hex string, combined with the per-packet explicit IV to form the 12-byte nonce. Only set for AEAD (aes-gcm-*) transforms. */
  espEncSalt?: string;

  // ── AH keys (RFC 4302) ──
  /** AH authentication algorithm (e.g. 'hmac-sha-256', 'hmac-md5') */
  ahAuthAlgorithm: string;
  /** AH authentication key — hex string */
  ahAuthKey: string;
  /** AH authentication key length in bits */
  ahAuthKeyLength: number;
}

// ─── DSCP / ECN Mapping (RFC 4301 §4.4.2 fields #14-15) ──────────────

/**
 * Determines how DSCP and ECN bits in the inner header are handled
 * when constructing the outer (tunnel) header, per RFC 4301 §5.1.2.
 */
export interface SADscpEcnConfig {
  /**
   * How to set the DSCP field in the outer tunnel header:
   *   - 'copy'  : copy inner DSCP to outer (RFC 4301 default)
   *   - 'set'   : use a fixed DSCP value (dscpValue)
   *   - 'map'   : apply a mapping table (dscpMap)
   */
  dscpMode: 'copy' | 'set' | 'map';
  /** Fixed DSCP value when mode='set' (0-63) */
  dscpValue: number;
  /** DSCP mapping table inner→outer when mode='map' */
  dscpMap: ReadonlyMap<number, number>;
  /**
   * ECN handling per RFC 6040:
   *   - true  : copy ECN bits from inner to outer on encap;
   *             on decap, propagate CE marks from outer to inner
   *   - false : clear ECN in outer header
   */
  ecnEnabled: boolean;
}

// ─── IPSec SA Database (RFC 4301 §4.4.2) ─────────────────────────────

export interface IPSec_SA {
  peerIP: string;
  localIP: string;

  // ── Field #1: SPI (RFC 4301 §4.4.2) ──
  spiIn: number;           // SPI for inbound packets (from peer to me)
  spiOut: number;          // SPI for outbound packets (from me to peer)

  // ── Field #2: Sequence Number Counter (RFC 4301 §4.4.2) ──
  outboundSeqNum: number;          // next outbound sequence number (low 32 bits)

  // ── Field #3: Sequence Counter Overflow (RFC 4301 §4.4.2) ──
  /**
   * RFC 4301: "The flag indicating whether overflow of the sequence
   * number counter should generate an auditable event and prevent
   * transmission of additional packets on the SA."
   *
   * When true (default), an SA MUST NOT transmit further packets once
   * the sequence number reaches 2^32−1 (or 2^64−1 with ESN) and
   * MUST trigger a rekey. When false, wrapping is allowed (violates RFC).
   */
  seqOverflowFlag: boolean;

  // ── Field #4: Anti-Replay Window (RFC 4303 §3.4.3) ──
  replayWindowSize: number;        // default 64, max 1024
  replayBitmap: Uint32Array;       // bitmap for replay window (ceil(windowSize/32) words)
  replayWindowLastSeq: number;     // highest sequence number seen

  // ── Field #5: Extended Sequence Numbers (RFC 4303 §2.2.1) ──
  esnEnabled: boolean;             // true if 64-bit sequence numbers are in use
  outboundSeqNumHigh: number;      // high 32 bits of outbound sequence counter
  replayWindowLastSeqHigh: number; // high 32 bits of last received sequence

  // ── Fields #6-9: Cryptographic Keys (RFC 4301 §4.4.2) ──
  /**
   * Simulated key material for ESP/AH algorithms.
   * Keys are random hex strings of the correct length for the negotiated
   * algorithms. No real crypto operations are performed.
   */
  cryptoKeys: SACryptoKeys;
  inboundKeys: SACryptoKeys;

  // ── Field #10: Lifetime (RFC 4301 §4.4.2) ──
  created: number;
  lifetime: number;        // seconds
  lifetimeKB: number;      // kilobytes (0 = unlimited, default 4608000)

  // ── Field #11: IPsec Protocol Mode (RFC 4301 §4.4.2) ──
  mode: 'Tunnel' | 'Transport';

  // ── Field #12: SA Traffic Selectors (RFC 4301 §4.4.2) ──
  trafficSelectors: SATrafficSelector;

  // ── Field #13: Stateful Fragment Checking (RFC 4301 §7) ──
  /**
   * RFC 4301 §7: "Stateful fragment checking — a flag that indicates
   * whether or not stateful fragment checking applies to this SA."
   * When enabled, the system reassembles fragments before applying
   * IPsec processing (tunnel mode) and tracks fragment state.
   */
  statefulFragCheck: boolean;

  // ── Field #14: Bypass DF bit (RFC 4301 §8.1) ──
  /**
   * Controls the DF (Don't Fragment) bit in the outer tunnel header:
   *   - 'copy'  : copy DF from inner packet to outer (default)
   *   - 'set'   : always set DF in outer header
   *   - 'clear' : always clear DF in outer header
   */
  dfBitPolicy: DfBitPolicy;
  validatesIcmpErrors?: boolean;
  checksSource?: boolean;
  idleTimeSec?: number;
  lastActivityMs: number;
  lastSentMs?: number;
  lastReceivedMs?: number;

  // ── Field #15: DSCP / ECN (RFC 4301 §5.1.2 / RFC 6040) ──
  dscpEcnConfig: SADscpEcnConfig;

  // ── Field #16: Path MTU (RFC 4301 §8.2) ──
  /**
   * Discovered Path MTU for this SA. Used to determine whether
   * post-encapsulation fragmentation or ICMP "too big" is needed.
   * Updated dynamically when ICMP "Fragmentation Needed" is received.
   */
  pathMTU: number;
  /** Maximum inner payload size = pathMTU minus ESP/AH overhead */
  ipMTU: number;
  /** Timestamp of last Path MTU update (for aging, RFC 1191 §6.3) */
  pathMTULastUpdated: number;

  // ── Existing operational fields ──
  transforms: string[];
  aclName: string;
  pktsEncaps: number;      // packets encrypted (outbound)
  pktsDecaps: number;      // packets decrypted (inbound)
  sendErrors: number;
  recvErrors: number;
  pktsReplay: number;      // anti-replay drops
  bytesEncaps: number;     // bytes encrypted (for kilobyte lifetime)
  bytesDecaps: number;     // bytes decrypted
  pfsGroup?: string;
  natT: boolean;
  outIface: string;        // outgoing interface name
  hasESP: boolean;
  hasAH: boolean;
}

// ─── Multicast IPsec SA (RFC 4301 §4.1) ──────────────────────────────

/**
 * RFC 4301 §4.1: Multicast SAs are fundamentally different from unicast SAs.
 *   - They are UNIDIRECTIONAL (one sender → multiple receivers)
 *   - The SA is identified by (SPI, destination group address, protocol)
 *     rather than just SPI
 *   - A Group SA (GSA) shares key material among all group members
 *   - Anti-replay is typically not used for multicast (RFC 4301 §4.1)
 *
 * This type extends the unicast SA concept for multicast scenarios
 * such as encrypted OSPF, multicast VPN, or GDOI (Group Domain of
 * Interpretation, RFC 6407).
 */
export interface MulticastIPSecSA {
  /** Multicast group address (e.g. 224.0.0.5 for OSPF) */
  groupAddress: string;
  /** Sender IP — the single source that can encrypt on this SA */
  senderAddress: string;
  /** SPI for the group SA (combined with groupAddress for lookup) */
  spi: number;
  /** IPsec protocol: ESP or AH */
  protocol: 'esp' | 'ah';
  /** Transform used (e.g. ['esp-aes', 'esp-sha-hmac']) */
  transforms: string[];
  /** Tunnel or Transport mode */
  mode: 'Tunnel' | 'Transport';
  /** Cryptographic key material (shared among all group members) */
  cryptoKeys: SACryptoKeys;
  /** Sequence number counter (sender only) */
  outboundSeqNum: number;
  /** SA creation timestamp */
  created: number;
  /** SA lifetime in seconds */
  lifetime: number;
  /** Packets encrypted by sender */
  pktsEncaps: number;
  /** Packets decrypted by receivers */
  pktsDecaps: number;
  /** Send errors */
  sendErrors: number;
  /** Receive errors */
  recvErrors: number;
  /** Bytes encrypted */
  bytesEncaps: number;
  /** Bytes decrypted */
  bytesDecaps: number;
  /**
   * RFC 4301 §4.1: Anti-replay is generally NOT RECOMMENDED for multicast
   * because receivers may get packets out of order from different paths.
   * When false (default for multicast), anti-replay checking is disabled.
   */
  antiReplayEnabled: boolean;
  /** List of receiver IPs that have joined this group SA */
  receivers: string[];
  /** Whether this SA has ESP */
  hasESP: boolean;
  /** Whether this SA has AH */
  hasAH: boolean;
}

// ─── DPD / NAT-T Config ──────────────────────────────────────────────

export interface DPDConfig {
  interval: number;    // seconds
  retries: number;
  mode: 'periodic' | 'on-demand';
  retryInterval?: number;
}

// ─── Tunnel Protection (for GRE over IPSec) ──────────────────────────

export interface TunnelProtection {
  profileName: string;
  shared: boolean;
}
