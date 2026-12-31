/**
 * IPSecEngine — Core IPSec/IKE simulation engine
 *
 * Attached to each Router. Manages:
 *   - IKEv1/IKEv2 SA negotiation (direct engine-to-engine, synchronous)
 *   - ESP encapsulation/decapsulation
 *   - SA database (IKE SA + IPSec SA)
 *   - show crypto commands
 *   - DPD (Dead Peer Detection via link-down events)
 */

import { slotOf, type SecretSlot } from '../core/secrets/SecretVault';
import { isSealed, secretField, type SharedSecret } from '../core/secrets/SharedSecret';
import { isakmpProfileLines, isakmpProfileMatches } from './IsakmpProfile';
import { describeLocalIdentity, describeRemoteMatch, ikev2IdentityOf, remoteMatches, remoteMatchLine, type Ikev2Identity } from './Ikev2Identity';
import { IsakmpKeyTable } from './IsakmpKeyTable';
import { keyPairOf, ikev2KeySlots, holdsKey, findIkev2Keys, keyringPeerLines, sharedKeySeed, type Ikev2KeyPair } from './Ikev2Keyring';
import { ikev2ProfileView } from './views/Ikev2ProfileView';
import { simulationNowMs } from '@/network/core/SystemClock';
import { EzvpnServer, type MapClientPolicy } from './ezvpn/EzvpnServer';
import { EzvpnClient } from './ezvpn/EzvpnClient';

import { findIpsecTransform, isCombinedModeAuthentication, sameIpsecTransforms } from './transforms';
import {
  IPAddress, SubnetMask,
  IPv4Packet, ESPPacket, AHPacket, UDPPacket,
  IP_PROTO_ESP, IP_PROTO_AH, IP_PROTO_ICMP, IP_PROTO_UDP, type ICMPPacket,
  UDP_PORT_IKE, UDP_PORT_IKE_NAT_T,
  createIPv4Packet, computeIPv4Checksum, nextIPv4Id,
} from '../core/types';
import {
  ISAKMPPolicy, TransformSet, CryptoMapEntry, CryptoMap, DynamicCryptoMap,
  DynamicCryptoMapEntry, IKEv2Proposal, IKEv2Policy, IKEv2Keyring, IKEv2Profile,
  ISAKMPKeyring, ISAKMPProfile,
  IPSecProfile, TunnelProtection,
  IKE_SA, IKEv2_SA, IPSec_SA, DPDConfig, IsakmpDpdMessage, IsakmpDeleteMessage, NatTraversalPolicy,
  SecurityPolicy, SPDAction, SPDDirection,
  SACryptoKeys, SATrafficSelector, SADscpEcnConfig,
  MulticastIPSecSA,
  IkeOfferMessage, EapClientCredentials, IkeKeyExchangePayload, X509CertPayload, IKESAStatus,
  IkePolicyProposal, IkeTransformProposal,
  IkeV2ProposalWire, IkeV2Chosen,
  GdoiMessage, GdoiGroupRegister, GdoiGroupConfig, isGdoiMessage,
} from './IPSecTypes';
import {
  UNSET_SPI, isIkeDatagram, isIkeExchange, type IkeAcceptPart, type IkeDatagram, type IkeExchangeMessage, type IkeHeader, type IkeOfferPart,
} from './exchange/IkeExchange';
import { selectorOfPairs, selectorPairs } from './SelectorPairs';
import { encapsulatedLength, largestInnerLength, type Encapsulation } from './EncapsulatedSize';
import { PathClock } from '../core/time/PathClock';
import { VENDOR_ID } from './exchange/IkeWire';
import { Logger } from '../core/Logger';
import { tryIpToUint32 } from '../core/ip';
import type { InnerAuthPeer } from '../radius/eaptls/InnerAuth';
import { EapPasswordPeer, type EapCredentials } from '../radius/EapPasswordMethod';
import {
  EAP_CREDENTIALS_TIMEOUT_S, EAP_METHOD, localEapLine, remoteEapLines,
  type EapAnswer, type EapCredentialsRequest, type EapInitiator, type EapResponder,
} from './Ikev2Eap';
import { PeapMsChapV2InnerAuthPeer } from '../radius/eaptls/PeapMsChapV2InnerAuth';
import { decodeEapPacket, encodeEapPacket } from '../radius/eap';
import {
  prfPlus, hmac, type HashAlgorithm, MD5, SHA1, SHA256, SHA384, SHA512, sha256,
  utf8ToBytes, bytesToHex, hexToBytes,
  aesGcmEncrypt, aesGcmDecrypt, chacha20Poly1305Encrypt, chacha20Poly1305Decrypt,
} from '@/crypto';
import { encodePacket, decodePacket } from './packetCodec';
import { dummyPacket, isDummyPacket } from './TfcDummy';
import { IP_PROTO_GRE } from '../gre/types';
import { computeOuterTos, ecnOnDecapsulatedTos } from './DscpTunnelMarker';
import type { IProtocolEngine } from '../core/interfaces';
import { IPSEC_CONSTANTS } from '../core/constants';
import { type IEventBus } from '@/events/EventBus';
import { BusHolder } from '@/events/BusHolder';
import { getDefaultScheduler, type IScheduler } from '@/events/Scheduler';
import { TimerSet } from '@/events/TimerSet';
import { REPLICA_SEQUENCE_LEAP, type CryptoEntryReference, type TunnelReplica } from './TunnelReplica';
import { type Signal } from '@/events/Signal';
import {
  FilterChain,
  type Filter,
  type FilterChainOutcome,
  Continue,
  Accept,
  Drop,
  Reject,
} from '../core/FilterChain';
import {
  AES_FAMILY, ARIA_FAMILY, DES_FAMILY, SEED_FAMILY, TRIPLE_DES_FAMILY, type BlockCipherFamily,
} from '../../crypto/cipher/blockCiphers';
import { createModeTransform, pkcs7Pad, pkcs7Unpad } from '../../crypto/cipher/blockModes';
import { generateIkeKeyShare, ikeSharedSecret } from './IkeKeyExchange';
import type { IkeKeyPair } from './IkeKeyExchange';
import { DEFAULT_SA_LIFETIME_KILOBYTES, DEFAULT_SA_LIFETIME_SECONDS, formatSaLifetime } from './SaLifetime';
import type { CryptoIdentityList, IkePeerFacts, IkeConfigRequest, IkeConfigReply, DfBitPolicy, FragmentationPoint, IkeRsaProvider } from './IPSecTypes';
import { rsaEncryptPkcs1, rsaDecryptPkcs1 } from '@/crypto/rsa';
import { systemRandom } from '../../crypto/random';
import { renderCryptoSessions, type CryptoSession, type CryptoSessionMode } from './CryptoSessionView';
import {
  ISAKMP_CONN_ID_BASE, renderIosCryptoMaps, renderIosEngineConnections, renderIosIkev2Sas, renderIosIkev2Sessions,
  renderIosIpsecSas, renderIosIsakmpDetail, type AccessListRules,
} from './views/CiscoCryptoViews';
import { ikev2PacketLines } from './views/Ikev2DebugLines';
import { dhGroupBits } from './views/IkeAlgorithms';
import type {
  IkeAuthentication, IkeSaView, IkeVersion, IpsecDefaultsView, NegotiationFailure, IpsecPolicyView, IpsecSaView, LivenessView,
} from './views/IpsecReadModel';
import { localEnd, remoteEnd, type SelectorEnd } from './views/SelectorText';
import {
  IPSecSignalStore,
  makeReadonlyIPSecObservables,
  projectIkeSAs,
  projectIpsecSAs,
  projectFragmentGroups,
  projectIPSecStats,
  type IPSecObservables,
} from './observables';
import { IPSecSignalRefreshActor } from './actors';
import { PkiKeyPair } from '../pki/PkiKeyPair';
import { verificationToIkeReason, type IkeCertAuthConfig, type IkePeerVerifier, type PeerAuthorization } from './IkeCertAuthConfig';
import { bestLocalMatch, localCriteriaLines, localEndMatches, type Ikev2LocalEnd } from './Ikev2LocalEnd';
import { ikev2PolicyView } from './views/Ikev2PolicyView';
import type { X509Certificate } from '../pki/X509Certificate';
import type { VerificationFailure } from '../pki/CertificateVerifier';
import { displayedSerial } from '../devices/router/pki/CertificateDisplay';
import { CryptoPeerList } from './CryptoPeers';
import { renderCryptoRoutes, reverseRouteLines, reverseRoutesOf, type ReverseRoute } from './ReverseRoute';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';


// Forward reference — resolved at runtime to avoid circular imports
type Router = import('./IpsecHost').IpsecHost;

/**
 * Pipeline context carried through the inbound IPSec FilterChain.
 *
 * Pluggable filters inspect / transform this context as a packet
 * traverses anti-replay → authentication → decryption → policy.
 * The fields are minimal on purpose: real processing still happens
 * in `processInboundESP`; the chain provides the observability +
 * extension surface.
 */
export interface IPSecInboundContext {
  /** SPI of the inbound SA. */
  readonly spi: number;
  /** ESP / AH sequence number. */
  readonly seqNum: number;
  /** Payload size in bytes. */
  readonly payloadLen: number;
  /** Outer source IP. */
  readonly fromIp: string;
  /** Outer destination IP. */
  readonly toIp: string;
  /** SA mode if known at this stage. */
  readonly mode?: 'tunnel' | 'transport';
  /** Free-form tags for plug-in filters. */
  readonly tags?: Record<string, unknown>;
}

/** Read-only view of IPSec runtime statistics (legacy alias — full
 *  read-models live in `./observables.ts`). */
export interface IPSecStatsVM {
  readonly running: boolean;
  readonly activeIkeSAs: number;
  readonly activeIPSecSAs: number;
  readonly fragGroupsInFlight: number;
  readonly inboundProcessed: number;
  readonly inboundDropped: number;
  readonly inboundRejected: number;
  readonly outboundProcessed?: number;
  readonly outboundDropped?: number;
  readonly outboundRejected?: number;
}

/**
 * Pipeline context carried through the outbound IPSec FilterChain.
 *
 * Same role as `IPSecInboundContext` but for the egress direction:
 * SPD lookup → SA select → fragmentation → encapsulation → routing.
 * Default mode is observability-only; the real encapsulation logic
 * stays in `processOutboundIPv4` for now.
 */
export interface IPSecOutboundContext {
  /** Outer source IP (the local router). */
  readonly fromIp: string;
  /** Outer destination IP. */
  readonly toIp: string;
  /** Inner protocol number (TCP=6, UDP=17, ICMP=1, …). */
  readonly innerProtocol?: number;
  /** Decoded packet size in bytes (pre-encap). */
  readonly payloadLen: number;
  /** SPD verdict if known at this stage. */
  readonly spdVerdict?: 'discard' | 'protect' | 'bypass';
  /** Selected outbound SPI when an SA is matched. */
  readonly outboundSpi?: number;
  /** Free-form tags for plug-in filters. */
  readonly tags?: Record<string, unknown>;
}

/**
 * Generate a random SPI in the valid range [256, 0xFFFFFFFF].
 * SPIs 0-255 are reserved by IANA (RFC 4303 §2.1).
 */
function randomSPI(): number {
  // Use Math.random to produce a 32-bit value, then clamp to [256, 0xFFFFFFFF]
  const raw = (Math.random() * 0xFFFFFF00 + 0x100) >>> 0;
  return raw || 0x100; // ensure never 0
}

function spiHex(spi: number): string {
  return `0x${(spi >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

/** Allocate a Uint32Array bitmap large enough for the given window size. */
function createReplayBitmap(windowSize: number): Uint32Array {
  if (windowSize <= 0) return new Uint32Array(0);
  const words = Math.ceil(windowSize / 32);
  return new Uint32Array(words);
}

/** Maximum sequence number before overflow (2^32 - 1). */
const SEQ_NUM_MAX = IPSEC_CONSTANTS.SEQ_NUM_MAX;

/** Default Path MTU (Ethernet). */
const IPV4_HEADER_BYTES = 20;
const DEFAULT_PATH_MTU = IPSEC_CONSTANTS.DEFAULT_PATH_MTU;

/**
 * Derive `bits` of hex key material from a shared secret + a per-key label,
 * using the real IKEv2 PRF+ (HMAC-SHA256) instead of `Math.random()`. Because
 * the derivation is deterministic, both ends of an SA that feed it the same
 * seed obtain identical KEYMAT — the prerequisite for verifiable ESP ICVs.
 */
export function ikeKeymatSeed(
  psk: string, dhSecret: string | null, loSpi: number, hiSpi: number,
  transforms: readonly string[], ppk?: string,
): string {
  const agreed = dhSecret ?? 'no-dh';
  const mixed = ppk === undefined ? '' : `|ppk:${ppk}`;
  return `ipsec-keymat|${psk}|${agreed}|${loSpi}|${hiSpi}|${transforms.join(',')}${mixed}`;
}

function deriveKeymatHex(secret: string, label: string, bits: number): string {
  if (bits <= 0) return '';
  const bytes = Math.ceil(bits / 8);
  return bytesToHex(prfPlus(SHA256, utf8ToBytes(secret), utf8ToBytes(label), bytes));
}

/**
 * Derive key lengths and algorithm names from a transform set's transforms array.
 * Key material is derived deterministically from `keymatSeed` via PRF+ so that
 * peers sharing the seed share the keys (RFC 4301 §4.4.2 fields #7-9).
 */
function deriveCryptoKeys(transforms: string[], keymatSeed: string): SACryptoKeys {
  let espEncAlgorithm = 'null';
  let espEncKeyLength = 0;
  let espAuthAlgorithm = 'none';
  let espAuthKeyLength = 0;
  let ahAuthAlgorithm = 'none';
  let ahAuthKeyLength = 0;

  for (const t of transforms) {
    const transform = findIpsecTransform(t);
    if (!transform) continue;

    if (transform.role === 'esp-encryption') {
      espEncAlgorithm = transform.algorithm;
      espEncKeyLength = transform.keyLength;
      if (transform.impliedEspAuth) {
        espAuthAlgorithm = transform.impliedEspAuth.algorithm;
        espAuthKeyLength = transform.impliedEspAuth.keyLength;
      }
    } else if (transform.role === 'esp-authentication') {
      espAuthAlgorithm = transform.algorithm;
      espAuthKeyLength = transform.keyLength;
    } else if (transform.role === 'ah-authentication') {
      ahAuthAlgorithm = transform.algorithm;
      ahAuthKeyLength = transform.keyLength;
    }
  }

  return {
    espEncAlgorithm,
    espEncKey: espEncKeyLength > 0 ? deriveKeymatHex(keymatSeed, 'esp-enc', espEncKeyLength) : '',
    espEncKeyLength,
    espAuthAlgorithm,
    espAuthKey: espAuthKeyLength > 0 ? deriveKeymatHex(keymatSeed, 'esp-auth', espAuthKeyLength) : '',
    espAuthKeyLength,
    espEncSalt: espAeadFor(espEncAlgorithm) !== undefined ? deriveKeymatHex(keymatSeed, 'esp-gcm-salt', 32) : undefined,
    ahAuthAlgorithm,
    ahAuthKey: ahAuthKeyLength > 0 ? deriveKeymatHex(keymatSeed, 'ah-auth', ahAuthKeyLength) : '',
    ahAuthKeyLength,
  };
}

const ISAKMP_SYNONYMS: Readonly<Record<string, string>> = Object.freeze({ sha: 'sha1', 'aes 128': 'aes' });

function canonicalIsakmpWord(word: string): string {
  const lower = word.toLowerCase();
  return ISAKMP_SYNONYMS[lower] ?? lower;
}

function espIcvHash(authAlgorithm: string): HashAlgorithm | null {
  switch (authAlgorithm) {
    case 'hmac-md5': return MD5;
    case 'hmac-sha-1': return SHA1;
    case 'hmac-sha-256': return SHA256;
    case 'hmac-sha-384': return SHA384;
    case 'hmac-sha-512': return SHA512;
    default: return null;
  }
}

/**
 * Canonical byte-message an ESP ICV is computed over: the ESP header fields
 * plus the immutable identity of the inner packet. Stable across transit so
 * sender and receiver hash exactly the same bytes.
 */
export function espIcvMessage(esp: ESPPacket): string {
  // Encrypt-then-MAC: when the payload is encrypted, the ICV covers the
  // ciphertext. Otherwise it covers the inner packet's stable identity.
  if (esp.ciphertext !== undefined) {
    return `${esp.spi}|${esp.sequenceNumber}|${esp.ciphertext}`;
  }
  const p = esp.innerPacket;
  return [
    esp.spi, esp.sequenceNumber,
    String(p?.sourceIP ?? ''), String(p?.destinationIP ?? ''),
    p?.protocol ?? 0, p?.identification ?? 0, p?.totalLength ?? 0,
  ].join('|');
}

/**
 * Compute the ESP ICV (RFC 4303 §2.8) for `esp` under the SA's auth key,
 * using the real HMAC in `@/crypto`. Returns undefined when no integrity
 * transform is modelled (then there is nothing to sign or verify).
 */
export function computeEspIcv(cryptoKeys: SACryptoKeys, esp: ESPPacket): string | undefined {
  const hash = espIcvHash(cryptoKeys.espAuthAlgorithm);
  if (!hash || !cryptoKeys.espAuthKey) return undefined;
  return bytesToHex(hmac(hash, hexToBytes(cryptoKeys.espAuthKey), utf8ToBytes(espIcvMessage(esp))));
}

function ikeEncryptionLabel(enc: string): string {
  const e = enc.toLowerCase();
  if (e.includes('gcm')) return 'AES-GCM';
  if (e.includes('aes')) return 'AES-CBC';
  if (e.includes('3des')) return '3DES-CBC';
  if (e.includes('des')) return 'DES-CBC';
  return enc.toUpperCase();
}

function ikeKeyLength(enc: string): number | null {
  const m = /(\d{3})/.exec(enc);
  return m ? Number(m[1]) : null;
}

const ESP_AEAD_TAG_DIGITS = 32;

interface EspAead {
  seal(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, plaintext: Uint8Array): { ciphertext: Uint8Array; tag: Uint8Array };
  open(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, ciphertext: Uint8Array, tag: Uint8Array): Uint8Array | null;
}

const ESP_AEADS: ReadonlyArray<readonly [string, EspAead]> = [
  ['aes-gcm', { seal: aesGcmEncrypt, open: aesGcmDecrypt }],
  ['chacha20-poly1305', { seal: chacha20Poly1305Encrypt, open: chacha20Poly1305Decrypt }],
];

const ESP_CBC_FAMILIES: ReadonlyArray<readonly [string, BlockCipherFamily]> = [
  ['aes-cbc', AES_FAMILY],
  ['3des-cbc', TRIPLE_DES_FAMILY],
  ['des-cbc', DES_FAMILY],
  ['aria-cbc', ARIA_FAMILY],
  ['seed-cbc', SEED_FAMILY],
];

function espAeadFor(algorithm: string): EspAead | undefined {
  return ESP_AEADS.find(([prefix]) => algorithm.startsWith(prefix))?.[1];
}

function espCbcFamily(cryptoKeys: SACryptoKeys): BlockCipherFamily | undefined {
  if (cryptoKeys.espEncKey.length === 0) return undefined;
  return ESP_CBC_FAMILIES.find(([prefix]) => cryptoKeys.espEncAlgorithm.startsWith(prefix))?.[1];
}

function cbcSeal(family: BlockCipherFamily, key: Uint8Array, iv: Uint8Array, plaintext: Uint8Array): Uint8Array {
  return createModeTransform('cbc', family.create(key), 'encrypt', iv).update(pkcs7Pad(plaintext, family.blockSize));
}

function cbcOpen(family: BlockCipherFamily, key: Uint8Array, iv: Uint8Array, ciphertext: Uint8Array): Uint8Array {
  return pkcs7Unpad(createModeTransform('cbc', family.create(key), 'decrypt', iv).update(ciphertext), family.blockSize);
}

/** Per-packet IV, derived deterministically (carried in the ciphertext). */
function deterministicEspIV(spi: number, seq: number, keyHex: string): Uint8Array {
  return sha256(utf8ToBytes(`esp-iv:${spi}:${seq}:${keyHex}`)).subarray(0, 16);
}

/** RFC 4106 §5 ESP-GCM AAD: SPI || Sequence Number, both 32-bit big-endian. */
function espGcmAAD(spi: number, sequenceNumber: number): Uint8Array {
  const out = new Uint8Array(8);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, spi >>> 0, false);
  dv.setUint32(4, sequenceNumber >>> 0, false);
  return out;
}

/** 12-byte GCM nonce: 4-byte per-SA salt (RFC 4106 §5) || 8-byte per-packet explicit IV. */
function gcmNonce(salt: string | undefined, explicitIV: Uint8Array): Uint8Array {
  const nonce = new Uint8Array(12);
  nonce.set(hexToBytes(salt || '00000000'), 0);
  nonce.set(explicitIV, 4);
  return nonce;
}

/** Opaque inner packet placed in transit so the cleartext is hidden. */
function sealedInner(p: IPv4Packet): IPv4Packet {
  return { ...p, sourceIP: new IPAddress('0.0.0.0'), destinationIP: new IPAddress('0.0.0.0'), payload: { type: 'esp-encrypted' } };
}

export function sealAndSignEsp(cryptoKeys: SACryptoKeys, esp: ESPPacket): void {
  const aead = espAeadFor(cryptoKeys.espEncAlgorithm);
  if (aead !== undefined && cryptoKeys.espEncKey.length > 0) {
    const key = hexToBytes(cryptoKeys.espEncKey);
    const explicitIV = deterministicEspIV(esp.spi, esp.sequenceNumber, cryptoKeys.espEncKey).subarray(0, 8);
    const nonce = gcmNonce(cryptoKeys.espEncSalt, explicitIV);
    const aad = espGcmAAD(esp.spi, esp.sequenceNumber);
    const { ciphertext, tag } = aead.seal(key, nonce, aad, encodePacket(esp.innerPacket));
    esp.ciphertext = bytesToHex(explicitIV) + bytesToHex(ciphertext);
    esp.innerPacket = sealedInner(esp.innerPacket);
    esp.icv = bytesToHex(tag);
    return;
  }
  const family = espCbcFamily(cryptoKeys);
  if (family !== undefined) {
    const iv = deterministicEspIV(esp.spi, esp.sequenceNumber, cryptoKeys.espEncKey).subarray(0, family.blockSize);
    const ct = cbcSeal(family, hexToBytes(cryptoKeys.espEncKey), iv, encodePacket(esp.innerPacket));
    esp.ciphertext = bytesToHex(iv) + bytesToHex(ct);
    esp.innerPacket = sealedInner(esp.innerPacket);
  }
  esp.icv = computeEspIcv(cryptoKeys, esp);
}

function withDetachedIcv(cryptoKeys: SACryptoKeys, esp: ESPPacket): ESPPacket {
  if (esp.icv !== undefined || esp.ciphertext === undefined) return esp;
  const digits = espAeadFor(cryptoKeys.espEncAlgorithm) === undefined ? computeEspIcv(cryptoKeys, esp)?.length ?? 0 : ESP_AEAD_TAG_DIGITS;
  if (digits === 0 || esp.ciphertext.length <= digits) return esp;
  return { ...esp, ciphertext: esp.ciphertext.slice(0, -digits), icv: esp.ciphertext.slice(-digits) };
}

/** Decrypt an inbound ESP payload, rebuilding the real inner packet, or null. */
export function openEsp(cryptoKeys: SACryptoKeys, esp: ESPPacket): IPv4Packet | null {
  if (esp.ciphertext === undefined) return esp.innerPacket;
  try {
    const aead = espAeadFor(cryptoKeys.espEncAlgorithm);
    if (aead !== undefined) {
      const key = hexToBytes(cryptoKeys.espEncKey);
      const explicitIV = hexToBytes(esp.ciphertext.slice(0, 16));
      const ct = hexToBytes(esp.ciphertext.slice(16));
      const nonce = gcmNonce(cryptoKeys.espEncSalt, explicitIV);
      const aad = espGcmAAD(esp.spi, esp.sequenceNumber);
      const tag = hexToBytes(esp.icv ?? '');
      const pt = aead.open(key, nonce, aad, ct, tag);
      return pt ? decodePacket(pt) : null;
    }
    const family = espCbcFamily(cryptoKeys);
    if (family === undefined) return null;
    const ivHex = family.blockSize * 2;
    const iv = hexToBytes(esp.ciphertext.slice(0, ivHex));
    const ct = hexToBytes(esp.ciphertext.slice(ivHex));
    return decodePacket(cbcOpen(family, hexToBytes(cryptoKeys.espEncKey), iv, ct));
  } catch {
    return null;
  }
}

function encapsulationOf(sa: IPSec_SA): Encapsulation {
  return { keys: sa.cryptoKeys, hasESP: sa.hasESP, hasAH: sa.hasAH, natT: sa.natT, transport: sa.mode === 'Transport' };
}

/** Create default DSCP/ECN config per RFC 4301 §5.1.2 defaults. */
function defaultDscpEcnConfig(): SADscpEcnConfig {
  return {
    dscpMode: 'copy',
    dscpValue: 0,
    dscpMap: new Map(),
    ecnEnabled: true, // RFC 6040 recommends ECN support
  };
}

// ─── Fragment Reassembly Buffer (RFC 4301 §7) ────────────────────────

/** Minimum IPv4 MTU per RFC 791 — never fragment below this. */
const MIN_IPV4_MTU = 576;
/** Fragment reassembly timeout in milliseconds (RFC 791 recommends 15-120s). */
const FRAG_REASSEMBLY_TIMEOUT_MS = 30_000;
/** Maximum number of fragment groups tracked (memory guard). */
const MAX_FRAG_GROUPS = 256;

/** A single buffered fragment awaiting reassembly. */
interface FragmentEntry {
  /** The fragment packet */
  packet: IPv4Packet;
  /** Fragment offset in bytes (fragmentOffset * 8) */
  offsetBytes: number;
  /** Data length = totalLength - ihl*4 */
  dataLength: number;
  /** True if MF (More Fragments) flag is clear → this is the last fragment. */
  isLast: boolean;
}

/** Key for grouping fragments: srcIP|dstIP|identification|protocol */
function fragGroupKey(pkt: IPv4Packet): string {
  return `${pkt.sourceIP}|${pkt.destinationIP}|${pkt.identification}|${pkt.protocol}`;
}

/**
 * Fragment an IPv4 packet into pieces that fit within the given MTU.
 * RFC 791 §2.3: fragment offset is in units of 8 bytes.
 * Returns the array of fragment packets, or the original packet if no
 * fragmentation is needed.
 */
function fragmentIPv4Packet(pkt: IPv4Packet, mtu: number): IPv4Packet[] {
  if (pkt.totalLength <= mtu) return [pkt];

  const headerLen = pkt.ihl * 4; // typically 20
  const maxPayloadPerFrag = Math.floor((mtu - headerLen) / 8) * 8; // must be multiple of 8
  if (maxPayloadPerFrag <= 0) return [pkt]; // MTU too small, cannot fragment

  const totalPayload = pkt.totalLength - headerLen;
  const fragments: IPv4Packet[] = [];
  let offset = 0;

  while (offset < totalPayload) {
    const remaining = totalPayload - offset;
    const isLast = remaining <= maxPayloadPerFrag;
    const fragPayloadSize = isLast ? remaining : maxPayloadPerFrag;

    // Build fragment flags: preserve reserved bit, set MF if not last
    const fragFlags = isLast
      ? (pkt.flags & ~0b100) // clear MF for last fragment
      : (pkt.flags | 0b100); // set MF for non-last fragments

    const frag: IPv4Packet = {
      ...pkt,
      identification: pkt.identification,
      flags: fragFlags,
      fragmentOffset: (pkt.fragmentOffset * 8 + offset) / 8, // in 8-byte units
      totalLength: headerLen + fragPayloadSize,
      headerChecksum: 0,
    };
    // Only the first fragment carries the real payload; subsequent fragments
    // carry a simulated "fragment payload" marker.
    if (offset > 0) {
      frag.payload = { type: 'fragment', offset, size: fragPayloadSize } as any;
    }
    frag.headerChecksum = computeIPv4Checksum(frag);
    fragments.push(frag);

    offset += fragPayloadSize;
  }

  return fragments;
}

interface SelectorSide {
  readonly address: string;
  readonly wildcard: string;
}

const SIDE_ANY: SelectorSide = { address: '', wildcard: '' };

function sideCoversAll(side: SelectorSide): boolean {
  return side.address === '';
}

function careMask(wildcard: string): number {
  if (wildcard === '') return 0xffffffff;
  const parsed = tryIpToUint32(wildcard);
  return parsed === null ? 0xffffffff : ((~parsed) >>> 0);
}

function sideContains(large: SelectorSide, small: SelectorSide): boolean {
  if (sideCoversAll(large)) return true;
  if (sideCoversAll(small)) return false;
  const care = careMask(large.wildcard);
  const a = tryIpToUint32(large.address);
  const b = tryIpToUint32(small.address);
  if (a === null || b === null) return false;
  if (((careMask(small.wildcard) & care) >>> 0) !== care) return false;
  return ((a & care) >>> 0) === ((b & care) >>> 0);
}

function intersectSide(a: SelectorSide, b: SelectorSide): SelectorSide | null {
  if (sideContains(a, b)) return sideCoversAll(b) ? a : b;
  if (sideContains(b, a)) return a;
  return null;
}

/**
 * RFC 7296 §2.9 — the responder answers with the intersection of what was
 * proposed and what it holds, and the child rises on that. `null` is the
 * empty intersection, the one case that is TS_UNACCEPTABLE.
 */
function narrowSelectors(
  proposed: SATrafficSelector | undefined, local: SATrafficSelector | undefined,
): SATrafficSelector | null {
  if (!local) return proposed ?? defaultTrafficSelectors();
  if (!proposed) return local;
  const narrowed = selectorPairs(local).flatMap((own) =>
    selectorPairs(proposed).flatMap((offered) => narrowPair(offered, own) ?? []));
  return local.furtherPairs === undefined ? narrowed[0] ?? null : selectorOfPairs(narrowed);
}

function narrowNumber(proposed: number, local: number): number | null {
  if (proposed === ANY_SELECTOR_NUMBER || proposed === local) return local;
  return local === ANY_SELECTOR_NUMBER ? proposed : null;
}

const ANY_SELECTOR_NUMBER = 0;

function narrowPair(proposed: SATrafficSelector, local: SATrafficSelector): SATrafficSelector | null {
  const src = intersectSide(
    { address: proposed.dstAddress, wildcard: proposed.dstWildcard },
    { address: local.srcAddress, wildcard: local.srcWildcard });
  const dst = intersectSide(
    { address: proposed.srcAddress, wildcard: proposed.srcWildcard },
    { address: local.dstAddress, wildcard: local.dstWildcard });
  const protocol = narrowNumber(proposed.protocol, local.protocol);
  const srcPort = narrowNumber(proposed.dstPort, local.srcPort);
  const dstPort = narrowNumber(proposed.srcPort, local.dstPort);
  if (!src || !dst || protocol === null || srcPort === null || dstPort === null) return null;
  return {
    ...local, furtherPairs: undefined, protocol, srcPort, dstPort,
    srcAddress: src.address, srcWildcard: src.wildcard,
    dstAddress: dst.address, dstWildcard: dst.wildcard,
  };
}

/** The same selectors seen from the other end of the tunnel. */
function mirrorSelectors(selector: SATrafficSelector): SATrafficSelector {
  return {
    ...selector,
    srcAddress: selector.dstAddress, srcWildcard: selector.dstWildcard,
    dstAddress: selector.srcAddress, dstWildcard: selector.srcWildcard,
    srcPort: selector.dstPort, dstPort: selector.srcPort,
    furtherPairs: selector.furtherPairs?.map(mirrorSelectors),
  };
}

function sideRange(address: string, wildcard: string): { base: number; wildcard: number } {
  const base = tryIpToUint32(address);
  if (base === null || base === undefined) return { base: 0, wildcard: 0xffffffff };
  return { base, wildcard: tryIpToUint32(wildcard) ?? 0 };
}

function sideCovers(address: string, wildcard: string, ip: string): boolean {
  const range = sideRange(address, wildcard);
  const value = tryIpToUint32(ip) ?? 0;
  return ((range.base ^ value) & ~range.wildcard) === 0;
}

function selectorsCover(selector: SATrafficSelector, pkt: IPv4Packet): boolean {
  return selectorPairs(selector).some((pair) => pairCovers(pair, pkt));
}

function pairCovers(selector: SATrafficSelector, pkt: IPv4Packet): boolean {
  return sideCovers(selector.srcAddress, selector.srcWildcard, pkt.sourceIP.toString())
    && sideCovers(selector.dstAddress, selector.dstWildcard, pkt.destinationIP.toString())
    && (selector.protocol === 0 || selector.protocol === pkt.protocol);
}

function reportsProtectedPacket({ trafficSelectors }: IPSec_SA, packet: IPv4Packet): boolean {
  const error = packet.payload as ICMPPacket | undefined;
  if (packet.protocol !== IP_PROTO_ICMP || error?.originalPacket === undefined) return true;
  return selectorsCover(trafficSelectors, error.originalPacket) && error.originalPacket.sourceIP.equals(packet.destinationIP);
}

function sameSide(a: { base: number; wildcard: number }, b: { base: number; wildcard: number }): boolean {
  return a.wildcard === b.wildcard && ((a.base ^ b.base) & ~a.wildcard) === 0;
}

function sameSelectors(a: SATrafficSelector, b: SATrafficSelector): boolean {
  const others = selectorPairs(b);
  const pairs = selectorPairs(a);
  return pairs.length === others.length && pairs.every((pair) => others.some((other) => samePair(pair, other)));
}

function samePair(a: SATrafficSelector, b: SATrafficSelector): boolean {
  return sameSide(sideRange(a.srcAddress, a.srcWildcard), sideRange(b.srcAddress, b.srcWildcard))
    && sameSide(sideRange(a.dstAddress, a.dstWildcard), sideRange(b.dstAddress, b.dstWildcard))
    && a.protocol === b.protocol;
}

function selectorsOverlap(a: SATrafficSelector, b: SATrafficSelector): boolean {
  return narrowSelectors(mirrorSelectors(a), b) !== null;
}

function sameProposal(proposed: SATrafficSelector | undefined, accepted: SATrafficSelector): boolean {
  if (proposed === undefined) return true;
  const seen = mirrorSelectors(proposed);
  return sameSide(sideRange(seen.srcAddress, seen.srcWildcard), sideRange(accepted.srcAddress, accepted.srcWildcard))
    && sameSide(sideRange(seen.dstAddress, seen.dstWildcard), sideRange(accepted.dstAddress, accepted.dstWildcard));
}

export function peerAddress(peer: string): string {
  const separator = peer.indexOf(':');
  return separator < 0 ? peer : peer.slice(0, separator);
}

function dhGroupNumber(name: string | undefined): number | null {
  const digits = /(\d+)$/.exec(name ?? '');
  return digits === null ? null : Number(digits[1]);
}

export function isCombinedModeIke(encryption: string): boolean {
  return encryption.startsWith('aes-gcm') || encryption.startsWith('chacha20');
}

function ownProposalBehind(chosen: IkeV2Chosen, offered: readonly IkeV2ProposalWire[]): IkeV2ProposalWire | undefined {
  const agreed = { name: chosen.propName, encryption: [chosen.enc], integrity: [chosen.int], dhGroup: [chosen.grp], prf: chosen.prf === undefined ? [] : [chosen.prf] };
  return offered.find((mine) => mine.dhGroup.includes(chosen.grp) && agreedIkev2Algorithms(mine, agreed) !== null);
}

function smallerVolume(theirs: number, ours: number): number {
  if (theirs <= 0 || ours <= 0) return Math.max(theirs, ours, 0);
  return Math.min(theirs, ours);
}

function agreedIkev2Algorithms(mine: IKEv2Proposal, off: IkeV2ProposalWire): Pick<IkeV2Chosen, 'enc' | 'int' | 'prf'> | null {
  const functionsOf = (proposal: { prf?: string[]; integrity: string[] }): string[] =>
    (proposal.prf !== undefined && proposal.prf.length > 0 ? proposal.prf : proposal.integrity);
  const prf = functionsOf(mine).find((name) => functionsOf(off).includes(name));
  const int = mine.integrity.find((name) => off.integrity.includes(name));
  for (const enc of mine.encryption.filter((name) => off.encryption.includes(name))) {
    if (prf === undefined) return null;
    if (isCombinedModeIke(enc)) return { enc, int: '', prf };
    if (int !== undefined) return { enc, int, prf };
  }
  return null;
}

function randomIkeSpi(): string {
  return `0x${bytesToHex(systemRandom(8))}`;
}

const DYNAMIC_ENTRY_SEQUENCE = -1;

const CERTIFICATE_KEY_SEED = 'cert-auth-key';

const IOS_DPD_RETRY_SECONDS = 2;

function awaitsAnAnswer(sa: IPSec_SA): boolean {
  return (sa.lastSentMs ?? 0) > (sa.lastReceivedMs ?? 0);
}

function livenessViewOf(dpd: DPDConfig): LivenessView {
  return {
    intervalSeconds: dpd.interval, retryIntervalSeconds: dpd.retryInterval ?? null,
    retries: dpd.retries, onDemand: dpd.mode === 'on-demand',
  };
}

function isakmpKeepaliveArguments(dpd: DPDConfig): string {
  const words = [String(dpd.interval)];
  if (dpd.retryInterval !== undefined && dpd.retryInterval !== IOS_DPD_RETRY_SECONDS) words.push(String(dpd.retryInterval));
  if (dpd.mode === 'periodic') words.push('periodic');
  return words.join(' ');
}

function completeDpdArguments(dpd: DPDConfig): string {
  return `${dpd.interval} ${dpd.retryInterval ?? dpd.interval} ${dpd.mode}`;
}

type SaRemovalReason = 'manual' | 'lifetime' | 'dpd' | 'replaced' | 'shutdown' | 'peer';

const ANNOUNCED_REMOVALS: ReadonlySet<SaRemovalReason> = new Set(['manual', 'lifetime']);

type IkeNegotiationScope = 'full' | 'ike' | 'child';

const ANY_PEER = '0.0.0.0';
const PROFILE_ENTRY_SEQUENCE = 0;
const PUBLIC_KEY_AUTHENTICATION = /^(?:rsa|ecdsa)-sig/;
const proofSeed = (initiatorKey: string | undefined, responderKey: string | undefined): string => (
  initiatorKey === undefined && responderKey === undefined ? CERTIFICATE_KEY_SEED : sharedKeySeed(initiatorKey ?? CERTIFICATE_KEY_SEED, responderKey ?? CERTIFICATE_KEY_SEED));

interface CertificateAuthorizing {
  askingAuthorization?: boolean;
  peerAuthorization?: PeerAuthorization;
}

interface InitiatorNegotiation extends CertificateAuthorizing {
  readonly entry: CryptoMapEntry;
  readonly egressIface: string;
  readonly localIP: string;
  readonly apparentSrcIP: string;
  readonly spiInitIn: number;
  readonly offer: IkeOfferMessage;
  readonly rsaNonce?: string;
  readonly scope: IkeNegotiationScope;
  readonly eap?: EapInitiator;
  eapPeer?: InnerAuthPeer | null;
  heldEap?: IkeExchangeMessage;
  identityRequested?: boolean;
  serverCertificate?: X509Certificate;
  keyPair?: IkeKeyPair;
  childKeyPair?: IkeKeyPair;
  pfsSecret?: string;
  psk: string;
  stage: IKESAStatus;
  responderSpi: string;
  messageId: number;
  natT: boolean;
  dhSecret: string | null;
  chosenPolicy?: IkePolicyProposal;
  chosenIkev2?: IkeV2Chosen;
  ikeLifetimeSec?: number;
  eapSucceeded?: boolean;
  serverAuthenticated?: boolean;
  answered: boolean;
  over: boolean;
}

interface ResponderNegotiation extends CertificateAuthorizing {
  readonly offer: IkeOfferMessage;
  readonly responderSpi: string;
  readonly dstIp: string;
  dhSecret: string | null;
  keyExchange?: IkeKeyExchangePayload;
  natT: boolean;
  psk: string;
  ownPsk?: string;
  peerEntry: CryptoMapEntry | null;
  chosenPolicy?: IkePolicyProposal;
  chosenIkev2?: IkeV2Chosen;
  ikeLifetime: number;
  rsaReplyNonce?: string;
  ppkSecret?: string;
  eapServer?: EapResponder;
  eapBusy?: boolean;
  eapAnswered?: number;
  eapTimer?: unknown;
  eapUser?: string;
  eapRefusalAnnounced?: boolean;
  configured?: IkeConfigReply;
}

interface IkeContext {
  readonly version: 1 | 2;
  readonly initiatorSpi: string;
  readonly responderSpi: string;
  readonly weInitiated: boolean;
  readonly psk: string;
  readonly dhSecret: string | null;
  readonly ppkSecret?: string;
  readonly natT: boolean;
  readonly natHere: boolean;
  readonly localIP: string;
  readonly entry?: CryptoMapEntry;
  readonly identity: string;
  readonly localId?: string;
  readonly remoteId?: string;
  readonly eap?: { readonly proves: 'local' | 'remote'; readonly identity?: string; readonly serverSigns: boolean };
  nextMessageId: number;
}

export type IpsecTunnelReplica = TunnelReplica<Omit<IkeContext, 'entry'>, IkePeerFacts>;

/** Create default traffic selectors (any/any). */
function defaultTrafficSelectors(): SATrafficSelector {
  return {
    srcAddress: '', srcWildcard: '',
    dstAddress: '', dstWildcard: '',
    protocol: 0, srcPort: 0, dstPort: 0,
  };
}

/**
 * RFC 5771: Check if an IPv4 address is a multicast address (224.0.0.0/4).
 * Multicast range: 224.0.0.0 – 239.255.255.255 (first octet 224-239).
 */
function isMulticastAddress(ip: string): boolean {
  const firstOctet = parseInt(ip.split('.')[0], 10);
  return firstOctet >= 224 && firstOctet <= 239;
}

/**
 * Build a lookup key for multicast SA: (SPI, group address).
 * Per RFC 4301 §4.1, multicast SAs are identified by (SPI, dest group, protocol).
 */
function multicastSAKey(spi: number, groupAddress: string): string {
  return `${spi}|${groupAddress}`;
}

export interface StaticSaSpec {
  readonly key: string;
  readonly source: IPAddress;
  readonly destination: IPAddress;
  readonly spi: number;
  readonly mode: 'Tunnel' | 'Transport';
  readonly cryptoKeys: SACryptoKeys;
  readonly replayWindow: number;
  readonly extendedSequence: boolean;
  readonly inboundSequence: number;
  readonly outboundSequence: number;
  readonly udpEncapsulated: boolean;
}

export type IkeConfigVerdict = IkeConfigReply | string | undefined;

export type IkeConfigMethod = (
  peerIP: string, request: IkeConfigRequest, negotiated?: CryptoMapEntry | null,
) => IkeConfigVerdict | Promise<IkeConfigVerdict>;

const DEFAULT_ISAKMP_POLICIES: readonly ISAKMPPolicy[] = Object.freeze([
  { priority: 65507, encryption: 'aes', hash: 'sha', auth: 'rsa-sig', group: 5, lifetime: 86400 },
  { priority: 65508, encryption: 'aes', hash: 'sha', auth: 'pre-share', group: 5, lifetime: 86400 },
  { priority: 65509, encryption: 'aes', hash: 'md5', auth: 'rsa-sig', group: 5, lifetime: 86400 },
  { priority: 65510, encryption: 'aes', hash: 'md5', auth: 'pre-share', group: 5, lifetime: 86400 },
  { priority: 65511, encryption: '3des', hash: 'sha', auth: 'rsa-sig', group: 2, lifetime: 86400 },
  { priority: 65512, encryption: '3des', hash: 'sha', auth: 'pre-share', group: 2, lifetime: 86400 },
  { priority: 65513, encryption: '3des', hash: 'md5', auth: 'rsa-sig', group: 2, lifetime: 86400 },
  { priority: 65514, encryption: '3des', hash: 'md5', auth: 'pre-share', group: 2, lifetime: 86400 },
]);

const DEFAULT_TRANSFORM_SETS: readonly TransformSet[] = Object.freeze([
  { name: '#$!default_transform_set_1', transforms: ['esp-aes', 'esp-sha-hmac'], mode: 'transport' as const },
  { name: '#$!default_transform_set_0', transforms: ['esp-3des', 'esp-sha-hmac'], mode: 'transport' as const },
]);

export const DEFAULT_OPTIONAL_RETRY_SECONDS = 300;
const IKE_DEFERRED_TIMEOUT_MS = 30_000;
export const EZVPN_TRANSFORM_PREFIX = '#$!ezvpn-';

export interface CryptoMapScope {
  readonly tag?: string;
  readonly interfaceName?: string;
}

export class IPSecEngine implements IProtocolEngine {
  readonly ezvpn = new EzvpnServer();
  readonly ezvpnClient = new EzvpnClient();
  readonly identityLists = new Map<string, CryptoIdentityList>();
  private readonly mapClientPolicies = new Map<string, MapClientPolicy>();
  private configMethod: IkeConfigMethod | null = null;
  private readonly negotiatedEntries = new Map<string, CryptoMapEntry>();
  private readonly assignedAddresses = new Map<string, string>();
  private readonly configRequests = new Map<string, IkeConfigRequest>();
  private readonly configReplies = new Map<string, IkeConfigReply>();

  private readonly router: Router;
  private running = false;

  // ── IKEv1 Configuration ──────────────────────────────────────────
  private isakmpPolicies: Map<number, ISAKMPPolicy> = new Map();
  private defaultIkePolicyEnabled = true;
  private defaultTransformSetEnabled = true;

  setDefaultIkePolicyEnabled(enabled: boolean): void { this.defaultIkePolicyEnabled = enabled; }
  setDefaultTransformSetEnabled(enabled: boolean): void { this.defaultTransformSetEnabled = enabled; }

  private usingDefaultIkePolicies(): boolean {
    return this.isakmpPolicies.size === 0 && this.defaultIkePolicyEnabled;
  }

  private effectiveIsakmpPolicies(): ISAKMPPolicy[] {
    const configured = [...this.isakmpPolicies.values()];
    return (this.usingDefaultIkePolicies() ? [...DEFAULT_ISAKMP_POLICIES] : configured)
      .sort((a, b) => a.priority - b.priority);
  }

  private isakmpPoliciesFor(entries: readonly CryptoMapEntry[]): ISAKMPPolicy[] {
    const all = this.effectiveIsakmpPolicies();
    if (entries.length === 0 || entries.some((entry) => entry.isakmpPolicyPriority === undefined)) return all;
    const referenced = new Set(entries.map((entry) => entry.isakmpPolicyPriority));
    return all.filter((policy) => referenced.has(policy.priority));
  }

  private transformSetsOf(entry: Pick<CryptoMapEntry, 'transformSets' | 'versionTransformSets'>, version?: IkeVersion): TransformSet[] {
    if (entry.versionTransformSets !== undefined) {
      const names = version === undefined ? Object.values(entry.versionTransformSets).flat() : entry.versionTransformSets[version] ?? [];
      return names.flatMap((name) => this.transformSets.get(name) ?? []);
    }
    const named = entry.transformSets.map((n) => this.transformSets.get(n)).filter(Boolean) as TransformSet[];
    if (named.length > 0 || entry.transformSets.length > 0) return named;
    return this.defaultTransformSetEnabled ? [...DEFAULT_TRANSFORM_SETS] : [];
  }
  private readonly preSharedKeys = new IsakmpKeyTable();
  private transformSets: Map<string, TransformSet> = new Map();
  private cryptoMaps: Map<string, CryptoMap> = new Map();
  private readonly dynamicTemplates = new WeakMap<DynamicCryptoMapEntry, CryptoMapEntry>();
  private reverseRoutesInstalled: readonly ReverseRoute[] = [];
  private dynamicCryptoMaps: Map<string, DynamicCryptoMap> = new Map();
  /** interface name → crypto map name */
  private ifaceCryptoMap: Map<string, string> = new Map();
  private ikeEnabled = true;
  private passiveMode = false;
  private optionalRetrySeconds = DEFAULT_OPTIONAL_RETRY_SECONDS;
  private readonly clearTextUntilMs = new Map<string, number>();
  private clearTextFallback = false;
  private replayCheckingDisabled = false;
  private idleTimeGlobalSec: number | null = null;
  private dfBitGlobal: DfBitPolicy = 'copy';
  private readonly dfBitByInterface = new Map<string, DfBitPolicy>();
  private fragmentationGlobal: FragmentationPoint = 'before-encryption';
  private readonly fragmentationByInterface = new Map<string, FragmentationPoint>();
  private readonly deferredIke = new Set<string>();
  private readonly sessionStarts = new Map<string, number>();
  private readonly ikeWaiters = new Map<string, Array<(up: boolean) => void>>();
  private readonly pendingIke = new Map<string, InitiatorNegotiation>();
  private readonly respondingIke = new Map<string, ResponderNegotiation>();
  private readonly ikeContexts = new Map<string, IkeContext>();
  private readonly childFailures = new Map<string, { readonly reason: string; readonly atMs: number }>();
  private readonly translatedPorts = new Map<string, number>();
  private readonly spokenAddresses = new Map<string, string>();
  private readonly peerBySpi = new Map<string, string>();
  private readonly openingPorts = new Map<string, number>();
  private natKeepaliveInterval: number = 0;
  private idleNatKeepaliveSeconds = 0;
  private readonly lastRequests: Map<string, Omit<IkeExchangeMessage, 'type' | 'step'>> = new Map();
  private readonly natKeepaliveTimers: Map<string, symbol> = new Map();
  private dpdConfig: DPDConfig | null = null;
  private natTraversalPolicy: NatTraversalPolicy = 'enable';
  private globalSALifetimeSeconds: number = DEFAULT_SA_LIFETIME_SECONDS;
  private globalSALifetimeKB: number = DEFAULT_SA_LIFETIME_KILOBYTES;
  private replayWindowSize: number = 64;       // RFC 4303 default
  private debugIsakmp: boolean = false;
  private debugIpsec: boolean = false;
  private debugIkev2: boolean = false;
  private isakmpKeyrings: Map<string, ISAKMPKeyring> = new Map();
  private isakmpProfiles: Map<string, ISAKMPProfile> = new Map();
  private isakmpIdentity: string | null = null;
  private invalidSpiRecovery: boolean = false;

  // ── IKEv2 Configuration ──────────────────────────────────────────
  private ikev2Proposals: Map<string, IKEv2Proposal> = new Map();
  private ikev2Policies: Map<string, IKEv2Policy> = new Map();
  private ikev2Keyrings: Map<string, IKEv2Keyring> = new Map();
  private ikev2Profiles: Map<string, IKEv2Profile> = new Map();
  private ikev2GlobalDpd: DPDConfig | null = null;
  private sessionLogging = false;
  private ikev2NatKeepalive?: number;
  private ikev2CookieChallenge?: number;
  private ikev2WindowSize?: number;

  // ── IPSec Profiles (GRE/tunnel protection) ───────────────────────
  private ipsecProfiles: Map<string, IPSecProfile> = new Map();
  private tunnelProtection: Map<string, TunnelProtection> = new Map();

  // ── SPD (Security Policy Database) — RFC 4301 §4.4.1 ───────────
  private spd: SecurityPolicy[] = [];
  private spdNextId: number = 1;

  // ── SA Database ──────────────────────────────────────────────────
  /** peerIP → IKE_SA */
  private ikeSADB: Map<string, IKE_SA> = new Map();
  private readonly trustpointVerifiers = new Map<string, IkePeerVerifier>();
  private readonly trustpointCertAuth: Map<string, import('./IkeCertAuthConfig').IkeCertAuthConfig> = new Map();
  private ikeCertAuth: import('./IkeCertAuthConfig').IkeCertAuthConfig | null = null;
  /** peerIP → IKEv2_SA */
  private ikev2SADB: Map<string, IKEv2_SA> = new Map();
  /** peerIP → IPSec_SA[] */
  private ipsecSADB: Map<string, IPSec_SA[]> = new Map();
  /** inbound SPI → IPSec_SA (for fast lookup during decryption) */
  private spiToSA: Map<number, IPSec_SA> = new Map();

  // ── Multicast SA Database (RFC 4301 §4.1) ─────────────────────────
  /**
   * Multicast SAs keyed by "SPI|groupAddress".
   * Per RFC 4301 §4.1, multicast SAs are unidirectional and identified
   * by (SPI, destination group address, protocol).
   */
  private multicastSADB: Map<string, MulticastIPSecSA> = new Map();
  /** groupAddress → list of multicast SA keys for fast lookup by group */
  private multicastGroupIndex: Map<string, string[]> = new Map();
  /** GDOI GET-VPN group configs (`crypto gdoi group NAME`), keyed by name */
  private gdoiGroups: Map<string, GdoiGroupConfig> = new Map();

  // ── Fragment Reassembly Buffer (RFC 4301 §7) ─────────────────────
  /**
   * Pre-IPsec fragment reassembly buffer for tunnel mode.
   * Key: fragGroupKey(srcIP|dstIP|identification|protocol)
   * Value: { fragments, totalLength (if known), timer, created }
   */
  private fragBuffer: Map<string, {
    fragments: FragmentEntry[];
    totalDataLength: number; // -1 until last fragment received
    /** TimerSet token (Phase 4b2-IPSec migration). */
    timer: symbol;
    created: number;
  }> = new Map();

  /**
   * After encapsulate() returns null due to MTU exceeded with DF set,
   * this field holds the info needed to generate ICMP Fragmentation Needed.
   * The caller (Router) should check this and send the ICMP error.
   */
  lastEncapICMP: { mtu: number; originalPkt: IPv4Packet } | null = null;

  // ─── Reactive plumbing (Phase 4b2-IPSec) ───────────────────────────
  /** Optional bus override. Falls back to the default singleton. */
  private readonly busHolder = new BusHolder();
  /** Optional scheduler override. Falls back to the default singleton. */
  private schedulerOverride: IScheduler | null = null;
  /** Owns every scheduler timer (fragment reassembly today, more later). */
  private readonly timers = new TimerSet(() => this.getScheduler());
  /** Engine-private writable signal store (deeper Phase 4b2-IPSec). */
  private readonly signalStore = new IPSecSignalStore();
  /** Read-only IPSec observables (ikeSAs, ipsecSAs, fragGroups, stats). */
  readonly observables: IPSecObservables = makeReadonlyIPSecObservables(this.signalStore);
  /** Convenience: stats signal exposed at engine root for backward compat. */
  readonly stats: Signal<IPSecStatsVM> = this.signalStore.stats;
  /** Bundled signal-refresh actor (Phase 4b2-IPSec.deeper). */
  private signalRefreshActor: IPSecSignalRefreshActor | null = null;
  private maintenanceTimer: symbol | null = null;

  /** Pluggable inbound packet pipeline (Phase 4b2-IPSec FilterChain). */
  readonly inboundChain: FilterChain<IPSecInboundContext>;
  /** Pluggable outbound packet pipeline. */
  readonly outboundChain: FilterChain<IPSecOutboundContext>;

  /** Test-only / multi-topology bus injection. */
  setIkeCertAuth(config: import('./IkeCertAuthConfig').IkeCertAuthConfig, trustpoint?: string): void {
    this.ikeCertAuth = config;
    if (trustpoint === undefined) return;
    this.trustpointCertAuth.set(trustpoint, config);
    this.setIkePeerVerifier(config, trustpoint);
  }

  setIkePeerVerifier(verifier: IkePeerVerifier, trustpoint: string): void { this.trustpointVerifiers.set(trustpoint, verifier); }

  private servesEap(entry: CryptoMapEntry | null | undefined): boolean {
    return entry?.eapServer !== undefined || this.ikev2ProfileOf(entry)?.authRemote.includes(EAP_METHOD) === true;
  }

  private servesOnlyEap(entry: CryptoMapEntry | null | undefined): boolean {
    if (entry?.ikev2Methods !== undefined) return entry.ikev2Methods.every((method) => method === EAP_METHOD);
    return entry?.eapServer !== undefined || (this.servesEap(entry) && this.ikev2ProfileOf(entry)?.authRemote.length === 1);
  }

  private eapResponderFor(entry: CryptoMapEntry | null, offer: IkeOfferMessage): EapResponder | null {
    if (entry?.eapServer !== undefined) return entry.eapServer(offer.identity);
    const profile = this.ikev2ProfileOf(entry);
    return profile === undefined ? null : this.router._eapResponderFor?.({
      list: profile.eapAuthenticationList, identity: ikev2IdentityOf(offer.identity, offer.identityType), queryIdentity: profile.remoteEap?.queryIdentity === true,
    }) ?? null;
  }

  private serverVerifierOf(profile: IKEv2Profile, certificate: X509Certificate | undefined): IkePeerVerifier | null {
    const named = profile.verifyTrustpoint ?? profile.signTrustpoint;
    const candidates = named === undefined ? [...this.trustpointVerifiers.values()] : [this.trustpointVerifiers.get(named)].filter((verifier) => verifier !== undefined);
    const trusting = certificate === undefined ? undefined
      : candidates.find((verifier) => (verifier.verifyPeer?.(certificate, { granted: true }) ?? verifier.verifier.verify(certificate)).ok);
    return trusting ?? candidates[0] ?? null;
  }

  private peerVerifierOf(entry: CryptoMapEntry | null | undefined, certificate: X509Certificate | undefined, version: IkeVersion): IkePeerVerifier | null {
    if (version === 2 && entry?.ikev2Methods !== undefined) return entry.ikev2PeerVerifier ?? null;
    const own = this.certAuthOf(entry, version);
    const profile = this.programmedByIos(entry) ? this.ikev2ProfileOf(entry) : undefined;
    return profile === undefined ? own : this.serverVerifierOf(profile, certificate) ?? own ?? this.ikeCertAuth;
  }

  private remoteMethodRefusal(entry: CryptoMapEntry | null | undefined, shown: X509Certificate | undefined): string | null {
    if (entry?.ikev2Methods !== undefined) return entry.ikev2Methods.includes(shown === undefined ? 'pre-share' : 'certificate') ? null : 'AUTHENTICATION_FAILED';
    const allowed = this.programmedByIos(entry) ? this.ikev2ProfileOf(entry)?.authRemote ?? [] : [];
    const method = shown === undefined ? 'pre-share' : `${shown.publicKey.algorithm === 'rsa' ? 'rsa' : 'ecdsa'}-sig`;
    return allowed.length === 0 || allowed.includes(method) ? null : 'AUTHENTICATION_FAILED';
  }

  private eapInitiatorOf(entry: CryptoMapEntry, peerIP: string, ownIdentity: string): EapInitiator | undefined {
    const { eapClient } = entry;
    if (eapClient !== undefined) return { ...eapClient, openPeer: () => new PeapMsChapV2InnerAuthPeer(eapClient.identity, eapClient.password) };
    const profile = this.ikev2ProfileOf(entry);
    if (profile?.authLocal !== EAP_METHOD) return undefined;
    const { method, username, password } = profile.localEap ?? {};
    return {
      verifyServer: (certificate, authorization) => {
        const verifier = this.serverVerifierOf(profile, certificate as X509Certificate);
        return verifier === null ? 'Certificate unknown' : this.peerCertificateRefusal(peerIP, verifier, certificate as X509Certificate, authorization);
      },
      openPeer: (identityRequested) => (password === undefined || (identityRequested && username === undefined) ? null
        : new EapPasswordPeer({ identity: username ?? ownIdentity, password: this.revealSecret(password) }, method)),
    };
  }

  private eapInitiationRefusal(entry: CryptoMapEntry): string | null {
    const profile = this.ikev2ProfileOf(entry);
    if (profile === undefined) return null;
    const certified = profile.authRemote.some((method) => PUBLIC_KEY_AUTHENTICATION.test(method));
    if (profile.authLocal === EAP_METHOD && !certified) return 'EAP local authentication needs a certificate-based remote authentication method';
    return this.servesOnlyEap(entry) && entry.eapServer === undefined ? 'EAP remote authentication is supported only on the IKEv2 responder' : null;
  }

  eapCredentialsRequested(profileName: string): EapCredentialsRequest | null {
    const held = this.negotiationHeldFor(profileName)?.pending;
    if (held === undefined) return null;
    const configured = this.ikev2ProfileOf(held.entry)?.localEap?.username;
    return { asksUsername: held.identityRequested === true && configured === undefined, identity: configured ?? held.offer.identity };
  }

  submitEapCredentials(profileName: string, credentials: EapCredentials): void {
    const held = this.negotiationHeldFor(profileName);
    if (held === undefined || held.pending.heldEap === undefined) return;
    const { peerIP, pending } = held;
    const { heldEap } = pending;
    pending.heldEap = undefined;
    pending.eapPeer = new EapPasswordPeer(credentials, this.ikev2ProfileOf(pending.entry)?.localEap?.method);
    this.deferredIke.add(peerIP);
    this.continueEap(peerIP, pending, heldEap as IkeExchangeMessage);
    if (this.deferredIke.has(peerIP)) void this.awaitIke(peerIP);
  }

  private negotiationHeldFor(profileName: string): { peerIP: string; pending: InitiatorNegotiation } | undefined {
    for (const [peerIP, pending] of this.pendingIke) {
      if (pending.heldEap !== undefined && !pending.over && pending.entry.ikev2ProfileName === profileName) return { peerIP, pending };
    }
    return undefined;
  }

  private certAuthOf(entry: CryptoMapEntry | null | undefined, version: IkeVersion): import('./IkeCertAuthConfig').IkeCertAuthConfig | null {
    if (entry?.versionCertAuth !== undefined) return entry.versionCertAuth[version] ?? null;
    if (entry?.ikeAuthentication !== undefined) return entry.ikeCertAuth ?? null;
    const profile = this.ikev2Profiles.get(entry?.ikev2ProfileName ?? '');
    if (profile === undefined) return this.isakmpAsksForPreSharedKeysOnly(entry) ? null : this.ikeCertAuth;
    if (!PUBLIC_KEY_AUTHENTICATION.test(profile.authLocal)) return null;
    const signing = this.trustpointCertAuth.get(profile.signTrustpoint ?? '') ?? this.ikeCertAuth;
    const verifying = this.trustpointCertAuth.get(profile.verifyTrustpoint ?? '') ?? signing;
    return signing === null || verifying === null ? signing
      : { ...verifying, localCert: signing.localCert, localKey: signing.localKey };
  }

  private isakmpAsksForPreSharedKeysOnly(entry: CryptoMapEntry | null | undefined): boolean {
    const policies = [...this.isakmpPolicies.values()];
    return entry !== null && entry !== undefined && !this.dialsIkev2(entry)
      && policies.length > 0 && policies.every((policy) => policy.auth === 'pre-share');
  }

  private tailoredEntries(entries: readonly CryptoMapEntry[], offer: IkeOfferMessage, srcIp: string): CryptoMapEntry[] {
    const facts: IkePeerFacts = {
      address: peerAddress(srcIp), identity: ikev2IdentityOf(offer.identity, offer.identityType), version: offer.version,
      method: offer.authMode === 'eap' ? 'eap' : offer.authMode === 'x509' ? 'certificate' : 'pre-share',
      certificate: offer.certPayload?.cert as X509Certificate | undefined, wantsConfiguration: offer.configRequest !== undefined,
    };
    return entries.map((entry) => {
      const patch = entry.tailoredTo?.(facts) ?? null;
      return patch === null ? entry : { ...entry, ...patch, derivedFrom: entry, tailoredFor: facts };
    });
  }

  private entryServing(compatible: readonly CryptoMapEntry[], offer: IkeOfferMessage, srcIp: string): CryptoMapEntry | null {
    const authenticating = compatible.filter(entry => this.authenticatesAs(entry, offer));
    const certificate = offer.certPayload?.cert as X509Certificate | undefined;
    const accepting = certificate === undefined || authenticating.length < 2 ? undefined
      : authenticating.find(entry => ((entry.ikev2PeerVerifier ?? this.certAuthOf(entry, offer.version))?.peerAcceptable?.(srcIp, certificate) ?? null) === null);
    return accepting ?? authenticating[0] ?? compatible[0] ?? null;
  }

  private authenticatesAs(entry: CryptoMapEntry, offer: IkeOfferMessage): boolean {
    if (offer.authMode === 'eap') return this.servesEap(entry);
    if (offer.version === 2 && entry.ikev2Methods !== undefined) return entry.ikev2Methods.includes(offer.authMode === 'x509' ? 'certificate' : 'pre-share');
    if (entry.versionCertAuth !== undefined) return (entry.versionCertAuth[offer.version] !== undefined) === (offer.authMode === 'x509');
    if (entry.eapServer !== undefined) return false;
    return entry.ikeAuthentication === undefined || (entry.ikeAuthentication === 'signature') === (offer.authMode === 'x509');
  }

  clearIkeCertAuth(): void {
    this.ikeCertAuth = null;
    this.trustpointCertAuth.clear();
    this.trustpointVerifiers.clear();
  }

  setEventBus(bus: IEventBus | null): void {
    this.busHolder.set(bus);
    this.attachActors();
  }
  /** Test-only scheduler injection. */
  setScheduler(scheduler: IScheduler | null): void { this.schedulerOverride = scheduler; }
  private getBus(): IEventBus { return this.busHolder.get(); }
  private getScheduler(): IScheduler { return this.schedulerOverride ?? getDefaultScheduler(); }
  /** Public read of the device id, used by `IPSecSignalRefreshActor`
   *  to filter events from this engine instance only. */
  getDeviceId(): string | undefined { return this.router?.id; }
  private deviceRef() {
    return {
      deviceId: this.router?.id ?? '',
      routerName: this.router?.getName?.() ?? '',
    };
  }

  private attachActors(): void {
    this.signalRefreshActor?.stop();
    this.signalRefreshActor = new IPSecSignalRefreshActor(this.getBus(), this);
    this.signalRefreshActor.start();
  }

  constructor(router: Router) {
    this.router = router;
    this.router?._secretVault?.()?.register('ipsec', () => this.secretSlots());
    this.inboundChain = new FilterChain<IPSecInboundContext>({
      chainId: `ipsec.in:${this.router?.id ?? '?'}`,
      // Lazy provider so `setEventBus(otherBus)` after construction
      // is honoured for chain observability events.
      busProvider: () => this.getBus(),
      emitEvents: true,
    });
    this.outboundChain = new FilterChain<IPSecOutboundContext>({
      chainId: `ipsec.out:${this.router?.id ?? '?'}`,
      busProvider: () => this.getBus(),
      emitEvents: true,
    });
    this.installDefaultInboundFilters();
    this.installDefaultOutboundFilters();
    this.attachActors();
  }

  /**
   * Default outbound filter sequence (observability mode).
   *
   * Mirrors the IPSec egress pipeline: SPD lookup → SA selection →
   * fragmentation → encapsulation. Default behaviour is
   * observability-only; plug-ins can transform / replace any step.
   */
  private installDefaultOutboundFilters(): void {
    this.outboundChain
      .add(this.makeSpdLookupFilter())
      .add(this.makeSaSelectFilter())
      .add(this.makeFragmentationFilter())
      .add(this.makeEncapAuditFilter());
  }

  private makeSpdLookupFilter(): Filter<IPSecOutboundContext> {
    return {
      name: 'spd-lookup',
      apply: (ctx) => {
        if (ctx.spdVerdict === 'discard') return Drop('SPD discard');
        return Continue();
      },
    };
  }

  private makeSaSelectFilter(): Filter<IPSecOutboundContext> {
    return {
      name: 'sa-select',
      apply: (ctx) => {
        // If the SPD said 'protect' but no SPI was selected → reject.
        if (ctx.spdVerdict === 'protect' && !ctx.outboundSpi) {
          return Reject('NO_SA', 'SPD requires protection but no SA matched');
        }
        return Continue();
      },
    };
  }

  private makeFragmentationFilter(): Filter<IPSecOutboundContext> {
    return {
      name: 'fragmentation',
      apply: (ctx) => {
        // Real fragmentation lives in encapsulate(); this filter is a
        // hook for capture / metrics / PMTU experiments.
        if (ctx.payloadLen <= 0) return Drop('empty payload');
        return Continue();
      },
    };
  }

  private makeEncapAuditFilter(): Filter<IPSecOutboundContext> {
    return {
      name: 'encap-audit',
      apply: (ctx) => Accept(ctx),
    };
  }

  /**
   * Default inbound filter sequence.
   *
   * The chain is **observability-only** by default: it traces every
   * packet through pluggable steps without changing the existing
   * data-path behaviour. Each step is a hook a plugin can replace,
   * insert before/after, or remove entirely.
   */
  private installDefaultInboundFilters(): void {
    this.inboundChain
      .add(this.makeAntiReplayFilter())
      .add(this.makeAuthenticationFilter())
      .add(this.makeDecryptionFilter())
      .add(this.makePolicyAuditFilter());
  }

  private makeAntiReplayFilter(): Filter<IPSecInboundContext> {
    return {
      name: 'anti-replay',
      apply: (ctx) => {
        if (ctx.seqNum <= 0) return Reject('REPLAY', `invalid seq ${ctx.seqNum}`);
        // The real anti-replay check lives in processInboundESP for
        // historical reasons; this filter is currently observability
        // only. Plug-ins can replace it with a stricter implementation.
        return Continue();
      },
    };
  }

  private makeAuthenticationFilter(): Filter<IPSecInboundContext> {
    return {
      name: 'authentication',
      apply: (ctx) => {
        // ICV verification is currently in processInboundESP; this
        // filter is a hook for capture / metrics / experimental
        // alternative auth schemes.
        if (ctx.spi <= 0) return Reject('BAD_SPI', 'SPI must be > 0');
        return Continue();
      },
    };
  }

  private makeDecryptionFilter(): Filter<IPSecInboundContext> {
    return {
      name: 'decryption',
      apply: (ctx) => {
        // Decryption itself remains in processInboundESP for now —
        // this filter just checks the precondition.
        if (ctx.payloadLen <= 0) return Drop('empty payload');
        return Continue();
      },
    };
  }

  private makePolicyAuditFilter(): Filter<IPSecInboundContext> {
    return {
      name: 'policy-audit',
      apply: (ctx) => Accept(ctx),
    };
  }

  // ─── IProtocolEngine ──────────────────────────────────────────────

  start(): void {
    this.running = true;
    this.signalRefreshActor?.start();
    this.startMaintenanceTimer();
    this.refreshStats();
    this.getBus().publish({
      topic: 'ipsec.engine.started',
      payload: this.deviceRef(),
    });
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    // Clear all scheduler-owned timers (fragment reassembly etc.).
    this.timers.clearAll();
    this.maintenanceTimer = null;
    this.fragBuffer.clear();
    this.signalRefreshActor?.stop();
    this.refreshStats();
    this.getBus().publish({
      topic: 'ipsec.engine.stopped',
      payload: this.deviceRef(),
    });
  }

  private startMaintenanceTimer(): void {
    if (this.maintenanceTimer !== null) return;
    this.maintenanceTimer = this.timers.setInterval(() => {
      if (!this.running || this.standingBy) return;
      this.recheckIKESALifetimes();
      this.rekeyExpiredChildren();
      this.runDPDCheck();
      this.expireIdleSAs();
      this.expireSessions();
    }, 1000);
  }

  // ─── Read-model refresh ────────────────────────────────────────────

  private inboundProcessed = 0;
  private inboundDropped = 0;
  private inboundRejected = 0;
  private outboundProcessed = 0;
  private outboundDropped = 0;
  private outboundRejected = 0;

  // ── Actor-API: read-model refresh helpers ──────────────────────────

  /** [actor-API] Refresh the stats signal only. */
  _refreshStatsSignal(): void {
    if (!this.signalStore) { this.refreshStats(); return; }
    this.signalStore.stats.set(projectIPSecStats({
      running: this.running,
      ikeSADB: this.ikeSADB ?? new Map(),
      ikev2SADB: this.ikev2SADB ?? new Map(),
      ipsecSADB: this.ipsecSADB ?? new Map(),
      fragBufferSize: this.fragBuffer?.size ?? 0,
      inboundProcessed: this.inboundProcessed,
      inboundDropped: this.inboundDropped,
      inboundRejected: this.inboundRejected,
      outboundProcessed: this.outboundProcessed,
      outboundDropped: this.outboundDropped,
      outboundRejected: this.outboundRejected,
    }));
  }

  /** [actor-API] Refresh ikeSAs + ipsecSAs + fragGroups + stats. */
  _refreshAllSignals(): void {
    if (!this.signalStore) { this.refreshStats(); return; }
    this.signalStore.ikeSAs.set(projectIkeSAs(this.ikeSADB ?? new Map(), this.ikev2SADB ?? new Map()));
    this.signalStore.ipsecSAs.set(projectIpsecSAs(this.ipsecSADB ?? new Map()));
    this.signalStore.fragGroups.set(projectFragmentGroups(this.fragBuffer ?? new Map()));
    this._refreshStatsSignal();
  }

  /** [actor-API] Refresh fragGroups + stats (after fragment timeout). */
  _refreshFragGroupsAndStats(): void {
    if (!this.signalStore) { this.refreshStats(); return; }
    this.signalStore.fragGroups.set(projectFragmentGroups(this.fragBuffer ?? new Map()));
    this._refreshStatsSignal();
  }

  /** Legacy refresh entry — kept for the `_stats` field which is also
   *  exposed via `engine.stats`. Just delegates to _refreshStatsSignal. */
  private refreshStats(): void {
    this._refreshStatsSignal();
  }

  /**
   * Run the inbound filter chain on a packet context. Updates the
   * stats counters and emits `ipsec.inbound.outcome` (consumed by
   * `IPSecSignalRefreshActor`).
   */
  runInboundChain(ctx: IPSecInboundContext): FilterChainOutcome<IPSecInboundContext> {
    const outcome = this.inboundChain.process(ctx);
    if (outcome.verdict === 'accepted') this.inboundProcessed++;
    else if (outcome.verdict === 'dropped') this.inboundDropped++;
    else this.inboundRejected++;
    this.getBus().publish({
      topic: 'ipsec.inbound.outcome',
      payload: {
        ...this.deviceRef(),
        spi: ctx.spi,
        fromIp: ctx.fromIp,
        outcome: outcome.verdict,
        reason: outcome.reason,
        code: outcome.code,
        decidedBy: outcome.decidedBy,
      },
    });
    return outcome;
  }

  /**
   * Run the outbound filter chain on a packet context. Same shape as
   * `runInboundChain` but for egress. Default behaviour is
   * observability-only.
   */
  runOutboundChain(ctx: IPSecOutboundContext): FilterChainOutcome<IPSecOutboundContext> {
    const outcome = this.outboundChain.process(ctx);
    if (outcome.verdict === 'accepted') this.outboundProcessed++;
    else if (outcome.verdict === 'dropped') this.outboundDropped++;
    else this.outboundRejected++;
    this.getBus().publish({
      topic: 'ipsec.outbound.outcome',
      payload: {
        ...this.deviceRef(),
        toIp: ctx.toIp,
        outcome: outcome.verdict,
        reason: outcome.reason,
        code: outcome.code,
        decidedBy: outcome.decidedBy,
      },
    });
    return outcome;
  }

  isRunning(): boolean {
    return this.running;
  }

  // ══════════════════════════════════════════════════════════════════
  // Configuration setters
  // ══════════════════════════════════════════════════════════════════

  addISAKMPPolicy(priority: number, policy: Omit<ISAKMPPolicy, 'priority'>): void {
    this.isakmpPolicies.set(priority, { priority, ...policy });
  }

  getOrCreateISAKMPPolicy(priority: number, auth = 'pre-share'): ISAKMPPolicy {
    if (!this.isakmpPolicies.has(priority)) {
      this.isakmpPolicies.set(priority, {
        priority,
        encryption: 'des',
        hash: 'sha',
        auth,
        group: 1,
        lifetime: 86400,
      });
    }
    return this.isakmpPolicies.get(priority)!;
  }

  addPreSharedKey(identity: string, key: SharedSecret, byHostname = false, mask?: SubnetMask): void {
    this.preSharedKeys.set({ identity, key, byHostname, mask });
  }

  openSecret(secret: SharedSecret | undefined): string {
    if (secret === undefined) return '';
    return this.router._secretVault?.()?.open(secret) ?? (isSealed(secret) ? '' : secret);
  }

  private ikev2AuthenticationLines(profile: IKEv2Profile): string[] {
    const key = (secret: SharedSecret | undefined): string => (secret === undefined ? '' : ` key ${secretField(secret)}`);
    const remote = profile.authRemote.flatMap((method) => {
      if (method === EAP_METHOD) return remoteEapLines(profile.remoteEap ?? {});
      return [`${method}${method === 'pre-share' ? key(profile.remoteKey) : ''}`];
    });
    const local = profile.authLocal === EAP_METHOD ? localEapLine(profile.localEap ?? {})
      : `${profile.authLocal}${profile.authLocal === 'pre-share' ? key(profile.localKey) : ''}`;
    return [
      ...(local === '' ? [] : [` authentication local ${local}`]), ...remote.map((line) => ` authentication remote ${line}`),
      ...(profile.eapAuthenticationList === undefined ? [] : [` aaa authentication eap ${profile.eapAuthenticationList}`]),
    ];
  }

  private secretSlots(): SecretSlot[] {
    return [
      ...this.preSharedKeys.secretSlots('isakmp'),
      ...[...this.isakmpKeyrings.values()].flatMap(({ name, peers }) => peers.secretSlots(name)),
      ...[...this.ikev2Keyrings.values()].flatMap(ikev2KeySlots),
      ...[...this.ikev2Profiles.values()].flatMap((profile) => [
        slotOf(`profile:${profile.name}:local`, profile, 'localKey'), slotOf(`profile:${profile.name}:remote`, profile, 'remoteKey'),
        ...(profile.localEap === undefined ? [] : [slotOf(`profile:${profile.name}:eap`, profile.localEap, 'password')]),
      ]),
      ...[...this.ezvpn.groups.values()].map((group) => slotOf(`group:${group.name}`, group, 'key')),
      ...[...this.ezvpnClient.configs.values()].flatMap((config) => [slotOf(`ezvpn:${config.name}`, config, 'key'), slotOf(`xauth:${config.name}`, config, 'password')]),
    ];
  }

  getOrCreateISAKMPKeyring(name: string): ISAKMPKeyring {
    if (!this.isakmpKeyrings.has(name)) {
      this.isakmpKeyrings.set(name, { name, peers: new IsakmpKeyTable() });
    }
    return this.isakmpKeyrings.get(name)!;
  }

  removeISAKMPKeyring(name: string): void {
    this.isakmpKeyrings.delete(name);
  }

  getOrCreateISAKMPProfile(name: string): ISAKMPProfile {
    if (!this.isakmpProfiles.has(name)) {
      this.isakmpProfiles.set(name, { name });
    }
    return this.isakmpProfiles.get(name)!;
  }

  removeISAKMPProfile(name: string): void {
    this.isakmpProfiles.delete(name);
  }

  private identityMatches(list: CryptoIdentityList | undefined, offer: IkeOfferMessage): boolean {
    if (!list) return false;
    const normalise = (text: string): string => text.replace(/\s*=\s*/g, '=').trim().toLowerCase();
    if (list.fqdn !== undefined && offer.identity.toLowerCase() === list.fqdn.toLowerCase()) return true;
    const subject = (offer.certPayload?.cert as X509Certificate | undefined)?.subject;
    if (subject === undefined) return false;
    const rdns = subject.split(',').map(normalise);
    return list.dn.some((dn) => rdns.includes(normalise(dn)));
  }

  private identityListsPermit(peerEntry: CryptoMapEntry | null, srcIp: string, offer: IkeOfferMessage): boolean {
    const names: Array<string | undefined> = [];
    if (peerEntry) names.push(peerEntry.identityName);
    else {
      const mapName = this.ifaceCryptoMap.get(this.findInterfaceForPeer(srcIp) ?? '');
      for (const dynName of this.cryptoMaps.get(mapName ?? '')?.dynamicEntries.values() ?? []) {
        for (const entry of this.dynamicCryptoMaps.get(dynName)?.entries.values() ?? []) names.push(entry.identityName);
      }
    }
    if (names.length === 0 || names.some((n) => n === undefined)) return true;
    return names.some((n) => this.identityMatches(this.identityLists.get(n!), offer));
  }

  getOrCreateIdentityList(name: string): CryptoIdentityList {
    let list = this.identityLists.get(name);
    if (!list) {
      list = { name, dn: [] };
      this.identityLists.set(name, list);
    }
    return list;
  }

  showCryptoIdentity(name?: string): string {
    const lists = [...this.identityLists.values()].filter((l) => name === undefined || l.name === name);
    const out: string[] = [];
    for (const list of lists) {
      out.push(`crypto identity ${list.name}:`);
      if (list.description) out.push(`Description: ${list.description}`);
      if (list.fqdn) out.push(`fqdn ${list.fqdn}`);
      for (const dn of list.dn) out.push(`dn ${dn}`);
    }
    return out.join('\n');
  }

  private ownIdentity(entry: CryptoMapEntry | null, version: IkeVersion, address: string): string {
    if (entry?.localIdentity !== undefined) return entry.localIdentity;
    if (version === 2) return address;
    const profile = entry?.isakmpProfileName ? this.isakmpProfiles.get(entry.isakmpProfileName) : undefined;
    return this.resolveSelfIdentity(profile?.selfIdentity)
      ?? (this.isakmpIdentity === 'hostname' ? this.router._getHostnameInternal() : address);
  }

  private ikev2ProfileOf(entry: CryptoMapEntry | null | undefined): IKEv2Profile | undefined {
    return this.ikev2Profiles.get(entry?.ikev2ProfileName ?? '');
  }

  private announcedIdentity(entry: CryptoMapEntry | null, version: IkeVersion, address: string): Ikev2Identity {
    const profile = version === 2 ? this.ikev2ProfileOf(entry) : undefined;
    if (profile?.remoteIdentities === undefined) return ikev2IdentityOf(this.ownIdentity(entry, version, address));
    const declared = profile.identityLocal;
    if (declared?.kind === 'address') return { kind: 'address', value: declared.address.toString() };
    if (declared !== undefined && declared.kind !== 'dn') return declared;
    const certificate = declared !== undefined || PUBLIC_KEY_AUTHENTICATION.test(profile.authLocal) ? this.certAuthOf(entry, version)?.localCert : undefined;
    return certificate === undefined ? { kind: 'address', value: address } : { kind: 'dn', value: certificate.subject };
  }

  private profileMatches(entry: CryptoMapEntry | null | undefined, peer: Ikev2Identity, certificate?: X509Certificate): boolean {
    const profile = this.ikev2ProfileOf(entry);
    if (profile?.remoteIdentities === undefined) return true;
    return profile.remoteIdentities.some((match) => remoteMatches(match, peer))
      || (certificate !== undefined && (profile.certificateMaps ?? []).some((label) => this.router._ikeCertificateMapPermits?.(label, certificate) === true));
  }

  private profileIsIncomplete(entry: CryptoMapEntry): boolean {
    const profile = this.ikev2ProfileOf(entry);
    return profile?.remoteIdentities?.length === 0 && (profile.certificateMaps ?? []).length === 0;
  }

  private localEndOf(address: string, egressIface?: string): Ikev2LocalEnd {
    return this.router._ipsecLocalEnd?.(address, egressIface) ?? { address, interfaceName: null, fvrf: null };
  }

  private profileServesLocalEnd(entry: CryptoMapEntry | null | undefined, end: Ikev2LocalEnd): boolean {
    const profile = this.ikev2ProfileOf(entry);
    return profile?.remoteIdentities === undefined || localEndMatches(profile, end);
  }

  private tunnelEntryFor(peer: Ikev2Identity, end: Ikev2LocalEnd, certificate?: X509Certificate): CryptoMapEntry | null {
    const entries = [...this.tunnelProtection].map(([ifName, protection]) => this.buildTunnelProtectionEntry(ifName, protection))
      .filter((entry): entry is CryptoMapEntry => entry?.ikev2ProfileName !== undefined);
    const local = entries.filter((entry) => this.profileServesLocalEnd(entry, end));
    return local.find((entry) => this.profileMatches(entry, peer, certificate)) ?? local[0] ?? entries[0] ?? null;
  }

  private peerIdentityAccepted(
    entry: CryptoMapEntry, identity: string, srcIp: string,
  ): boolean {
    const accepted = entry.acceptedPeerIdentities;
    if (!accepted) return true;
    if (identity === srcIp && entry.requirePeerIdentity !== true) return true;
    return accepted.includes(identity);
  }

  setIsakmpIdentity(identity: string): void {
    this.isakmpIdentity = identity;
  }

  setInvalidSpiRecovery(enabled: boolean): void {
    this.invalidSpiRecovery = enabled;
  }

  /**
   * Resolve the real PSK for an IKEv1 exchange with `candidateIPs` (tried in
   * order). When the crypto-map entry references an ISAKMP profile with a
   * keyring, and the profile's identity match (if any) is satisfied by one
   * of the candidates, that keyring's PSK takes precedence — mirroring real
   * IOS's profile-scoped keyring resolution. Falls back to the flat
   * `crypto isakmp key ... address ...` table otherwise.
   */
  /**
   * Les noms d'hôte de la table locale qui désignent cette adresse.
   *
   * L'initiateur ne connaît son pair que par son adresse (`set peer`),
   * alors que la clé a pu être posée sous son NOM. Sans cette
   * résolution inverse, une session `hostname` ne s'authentifierait que
   * dans un sens : le répondeur trouverait la clé par l'identité
   * annoncée, l'initiateur non. On lit la table `ip host` de
   * l'équipement, la même que le reste de ce fichier consulte déjà.
   */
  private hostnamesFor(peer: string): string[] {
    const ip = peerAddress(peer);
    try {
      return this.router._getHostsTable().entries()
        .filter((e) => e.ip === ip).map((e) => e.name);
    } catch { return []; }
  }

  private findISAKMPPSK(entry: CryptoMapEntry | null, ...candidateIPs: string[]): string {
    if (entry?.presharedKey) return entry.presharedKey;
    const profile = entry?.isakmpProfileName ? this.isakmpProfiles.get(entry.isakmpProfileName) : undefined;
    if (profile?.keyring) {
      const key = isakmpProfileMatches(profile, candidateIPs) ? this.isakmpKeyrings.get(profile.keyring)?.peers.find(candidateIPs) : undefined;
      if (key !== undefined) return this.openSecret(key);
    }
    return this.openSecret(this.preSharedKeys.find(candidateIPs.map(peerAddress)));
  }

  /**
   * `self-identity address|fqdn NAME|user-fqdn NAME` (RFC 2408 §3.8): 'address'
   * is the default (use the apparent source IP, i.e. no override — returns
   * null), 'fqdn'/'user-fqdn' present a named identity instead.
   */
  private resolveSelfIdentity(raw: string | undefined): string | null {
    if (!raw) return null;
    const parts = raw.trim().split(/\s+/);
    if ((parts[0] === 'fqdn' || parts[0] === 'user-fqdn') && parts[1]) return parts[1];
    return null;
  }

  setNATKeepalive(interval: number): void {
    this.natKeepaliveInterval = interval;
    for (const [peerIP, sa] of this.ikeSADB) {
      if (sa.natT) this.rearmNatTKeepalive(peerIP);
    }
  }

  setIdleNatKeepalive(intervalSeconds: number): void {
    this.idleNatKeepaliveSeconds = intervalSeconds;
  }

  private watchIdleNatMapping(peerIP: string): void {
    const intervalMs = this.idleNatKeepaliveSeconds * 1000;
    if (intervalMs <= 0 || !this.ikeContexts.get(peerIP)?.natHere) return;
    let lastKeepaliveMs = simulationNowMs();
    const wait = (delayMs: number): void => {
      this.natKeepaliveTimers.set(peerIP, this.timers.setTimeout(() => {
        const context = this.ikeContexts.get(peerIP);
        if (!context?.natHere) {
          this.natKeepaliveTimers.delete(peerIP);
          return;
        }
        const now = simulationNowMs();
        const lastSentMs = Math.max(lastKeepaliveMs, ...(this.ipsecSADB.get(peerIP) ?? []).map((sa) => sa.lastSentMs ?? 0));
        const idleMs = now - lastSentMs;
        if (idleMs < intervalMs) {
          wait(intervalMs - idleMs);
          return;
        }
        this.router._sendNatTKeepalive(peerAddress(peerIP), this.spokenAddressTowards(peerIP));
        lastKeepaliveMs = now;
        wait(intervalMs);
      }, delayMs));
    };
    wait(intervalMs);
  }

  private rearmNatTKeepalive(peerIP: string, version: 1 | 2 = 1): void {
    const existing = this.natKeepaliveTimers.get(peerIP);
    if (existing) {
      this.timers.clear(existing);
      this.natKeepaliveTimers.delete(peerIP);
    }
    if (this.standingBy) return;
    if (this.idleNatKeepaliveSeconds > 0) {
      this.watchIdleNatMapping(peerIP);
      return;
    }
    const interval = version === 2 ? (this.ikev2NatKeepalive ?? this.natKeepaliveInterval) : this.natKeepaliveInterval;
    if (interval <= 0) return;
    const periodMs = interval * 1000;
    const token = this.timers.setInterval(() => {
      const sa = version === 2 ? this.ikev2SADB.get(peerIP) : this.ikeSADB.get(peerIP);
      if (!sa || !sa.natT) {
        this.cancelNatTKeepalive(peerIP);
        return;
      }
      this.router._sendNatTKeepalive(peerAddress(peerIP), this.spokenAddressTowards(peerIP));
    }, periodMs);
    this.natKeepaliveTimers.set(peerIP, token);
  }

  private cancelNatTKeepalive(peerIP: string): void {
    const token = this.natKeepaliveTimers.get(peerIP);
    if (token) {
      this.timers.clear(token);
      this.natKeepaliveTimers.delete(peerIP);
    }
  }

  getNATKeepalive(): number {
    return this.natKeepaliveInterval;
  }

  setDPD(interval: number, retries: number, mode: DPDConfig['mode'], retryInterval?: number): void {
    this.dpdConfig = { interval, retries, mode, retryInterval };
  }

  initiateTunnel(peerIP: string, entry: CryptoMapEntry, egressIface: string): boolean {
    if (this.getBestIPSecSA(peerIP)) return true;
    return this.negotiateTunnel(peerIP, entry, egressIface);
  }

  clearDPD(): void {
    this.dpdConfig = null;
  }

  setNatTraversalPolicy(policy: NatTraversalPolicy): void {
    this.natTraversalPolicy = policy;
  }

  private natTraversalDecision(detected: boolean, entries: readonly CryptoMapEntry[]): boolean {
    if (entries.length > 0 && entries.every(({ natTDisabled }) => natTDisabled === true)) return false;
    if (this.natTraversalPolicy === 'disable') return false;
    if (this.natTraversalPolicy === 'forced') return true;
    return detected;
  }

  getDPDConfig(): DPDConfig | null {
    return this.dpdConfig;
  }

  setGlobalSALifetime(seconds: number): void {
    this.globalSALifetimeSeconds = seconds;
  }

  setGlobalSALifetimeKB(kb: number): void {
    this.globalSALifetimeKB = kb;
  }

  setReplayWindowSize(size: number): void {
    this.replayWindowSize = size;
  }

  private debugEmitFn?: (kind: 'isakmp' | 'ipsec' | 'ikev2', line: string) => void;
  setDebugEmitter(fn: (kind: 'isakmp' | 'ipsec' | 'ikev2', line: string) => void): void { this.debugEmitFn = fn; }

  private dbgIsakmp(line: string): void {
    if (this.debugIsakmp) this.debugEmitFn?.('isakmp', line);
  }

  private traceExchange(action: 'Sending' | 'Received', peerIP: string, localIP: string, message: IkeExchangeMessage): void {
    const port = message.natTraversalPort ? 4500 : 500;
    if (message.header.version === 2) {
      if (!this.debugIkev2) return;
      const [to, from] = action === 'Sending' ? [peerAddress(peerIP), localIP] : [localIP, peerAddress(peerIP)];
      for (const line of ikev2PacketLines(action, message, { to, from, port })) this.debugEmitFn?.('ikev2', line);
      return;
    }
    const { fromInitiator } = message.header;
    if (action === 'Sending') {
      this.dbgIsakmp(`ISAKMP:(0): sending packet to ${peerIP} my_port ${port} peer_port ${port} (${fromInitiator ? 'I' : 'R'}) ${this.ikeStateName(peerIP)}`);
    } else {
      this.dbgIsakmp(`ISAKMP (0): received packet from ${peerIP} dport ${port} sport ${port} Global (${fromInitiator ? 'R' : 'I'}) ${this.ikeStateName(peerIP)}`);
    }
  }

  private dbgIpsec(line: string): void {
    if (this.debugIpsec) this.debugEmitFn?.('ipsec', line);
  }

  setDebug(type: 'isakmp' | 'ipsec' | 'ikev2', enabled: boolean): void {
    if (type === 'isakmp') this.debugIsakmp = enabled;
    else if (type === 'ipsec') this.debugIpsec = enabled;
    else if (type === 'ikev2') this.debugIkev2 = enabled;
  }

  isDebugEnabled(type: 'isakmp' | 'ipsec' | 'ikev2'): boolean {
    if (type === 'isakmp') return this.debugIsakmp;
    if (type === 'ipsec') return this.debugIpsec;
    if (type === 'ikev2') return this.debugIkev2;
    return false;
  }

  addTransformSet(name: string, transforms: string[], mode: 'tunnel' | 'transport' = 'tunnel'): void {
    this.transformSets.set(name, { name, transforms, mode });
  }

  getOrCreateTransformSet(name: string, transforms: string[]): TransformSet {
    if (!this.transformSets.has(name)) {
      this.transformSets.set(name, { name, transforms, mode: 'tunnel' });
    }
    return this.transformSets.get(name)!;
  }

  setTransformSetMode(name: string, mode: 'tunnel' | 'transport'): void {
    const ts = this.transformSets.get(name);
    if (ts) ts.mode = mode;
  }

  getOrCreateCryptoMap(mapName: string): CryptoMap {
    if (!this.cryptoMaps.has(mapName)) {
      this.cryptoMaps.set(mapName, {
        name: mapName,
        staticEntries: new Map(),
        dynamicEntries: new Map(),
      });
    }
    return this.cryptoMaps.get(mapName)!;
  }

  getCryptoMap(mapName: string): CryptoMap | undefined {
    return this.cryptoMaps.get(mapName);
  }

  getOrCreateCryptoMapEntry(mapName: string, seq: number): CryptoMapEntry {
    const map = this.getOrCreateCryptoMap(mapName);
    if (!map.staticEntries.has(seq)) {
      map.staticEntries.set(seq, {
        seq,
        type: 'ipsec-isakmp',
        peers: [],
        transformSets: [],
        aclName: '',
      });
    }
    return map.staticEntries.get(seq)!;
  }

  addCryptoPeer(entry: CryptoMapEntry, address: IPAddress, isDefault: boolean): void {
    this.peerListOf(entry).add({ address, isDefault });
    this.peersChanged(entry);
  }

  addDynamicCryptoPeer(entry: CryptoMapEntry, hostname: string, isDefault: boolean): void {
    this.peerListOf(entry).add({ hostname, address: this.knownAddressOf(hostname), isDefault });
    this.peersChanged(entry);
  }

  removeCryptoPeer(entry: CryptoMapEntry, name?: string): void {
    if (name === undefined) entry.peerList = undefined;
    else this.peerListOf(entry).remove(name);
    this.peersChanged(entry);
  }

  async resolveCryptoPeer(hostname: string): Promise<IPAddress | null> {
    return this.knownAddressOf(hostname) ?? await this.router.resolveHostname?.(hostname) ?? null;
  }

  private knownAddressOf(hostname: string): IPAddress | undefined {
    return IPAddress.tryParse(this.router._getHostsTable().resolve(hostname) ?? '') ?? undefined;
  }

  private peerListOf(entry: CryptoMapEntry): CryptoPeerList {
    entry.peerList ??= new CryptoPeerList();
    return entry.peerList;
  }

  private peersChanged(entry: CryptoMapEntry): void {
    entry.peers = entry.peerList?.addresses() ?? [];
    this.refreshReverseRoutes();
  }

  private resolveDynamicPeers(entry: CryptoMapEntry, hostnames: readonly string[]): void {
    for (const hostname of hostnames) {
      const settle = (address: IPAddress | null | undefined): void => {
        const before = entry.peers;
        entry.peerList?.resolved(hostname, address ?? undefined);
        this.peersChanged(entry);
        if (String(before) !== String(entry.peers)) {
          Logger.info(this.router.id, 'ipsec:peer-resolved', `${this.router.name}: crypto peer ${hostname} resolved to ${address ?? 'nothing'}`);
        }
      };
      const known = this.knownAddressOf(hostname);
      if (known !== undefined) settle(known);
      else void this.router.resolveHostname?.(hostname).then(settle);
    }
  }

  private peerFellSilent(peerIP: string, wasEstablished: boolean): void {
    for (const cmap of this.cryptoMaps.values()) {
      for (const entry of cmap.staticEntries.values()) {
        const hostname = entry.peerList?.hostnameOf(peerIP);
        entry.peerList?.silent(peerIP, wasEstablished);
        if (hostname !== undefined) this.resolveDynamicPeers(entry, [hostname]);
      }
    }
  }

  private servingDynamicEntry(declared: DynamicCryptoMapEntry): CryptoMapEntry {
    const template = this.dynamicTemplates.get(declared) ?? { seq: DYNAMIC_ENTRY_SEQUENCE, type: 'ipsec-isakmp', peers: [ANY_PEER], transformSets: [], aclName: '' };
    this.dynamicTemplates.set(declared, template);
    return Object.assign(template, {
      transformSets: declared.transformSets, aclName: declared.aclName ?? '', pfsGroup: declared.pfsGroup, identityName: declared.identityName,
      saLifetimeSeconds: declared.saLifetimeSeconds, saLifetimeKilobytes: declared.saLifetimeKilobytes,
      ikev2ProfileName: declared.ikev2ProfileName, isakmpProfileName: declared.isakmpProfileName, reverseRoute: declared.reverseRoute,
      dfBit: declared.dfBit, natTDisabled: declared.natTDisabled, validatesIcmpErrors: declared.validatesIcmpErrors, tailoredTo: declared.tailoredTo, narrowsToAssigned: declared.narrowsToAssigned, connectionProfile: declared.connectionProfile, ikev2Keys: declared.ikev2Keys, presharedKey: declared.presharedKey,
      versionCertAuth: declared.versionCertAuth, ikev2Methods: declared.ikev2Methods, ikev2PeerVerifier: declared.ikev2PeerVerifier, eapServer: declared.eapServer,
      requireXauth: declared.requireXauth, versionTransformSets: declared.versionTransformSets, localIdentity: declared.localIdentity, liveness: declared.liveness,
      ikeAuthentication: declared.ikeAuthentication, ikeCertAuth: declared.ikeCertAuth,
      idleTimeSeconds: declared.idleTimeSeconds, sessionTimeSeconds: declared.sessionTimeSeconds,
    });
  }

  private dynamicEntriesTowards(peerIP: string): CryptoMapEntry[] {
    const mapName = this.ifaceCryptoMap.get(this.router._ipsecEgressInterfaceFor(peerAddress(peerIP)) ?? '');
    const references = [...this.cryptoMaps.get(mapName ?? '')?.dynamicEntries ?? []].sort((a, b) => a[0] - b[0]);
    return references.flatMap(([, name]) => [...this.dynamicCryptoMaps.get(name)?.entries ?? []].sort((a, b) => a[0] - b[0]))
      .filter(([, { peers }]) => peers === undefined || peers.length === 0 || peers.includes(peerAddress(peerIP)))
      .map(([, declared]) => this.servingDynamicEntry(declared));
  }

  private entryBehind(peerIP: string, sa: IPSec_SA): CryptoMapEntry | undefined {
    return [this.negotiatedEntries.get(peerIP), ...this.entriesForPeer(peerIP, peerIP)].find((entry) => entry?.aclName === sa.aclName);
  }

  private wantedReverseRoutes(): ReverseRoute[] {
    const wanted: ReverseRoute[] = [];
    const towards = (peer: string): IPAddress | null => IPAddress.tryParse(peerAddress(peer));
    for (const [peerIP, sas] of this.ipsecSADB) {
      const peer = towards(peerIP);
      for (const sa of sas) {
        const settings = this.entryBehind(peerIP, sa)?.reverseRoute;
        if (settings !== undefined && peer !== null) wanted.push(...reverseRoutesOf(settings, peer, [sa.trafficSelectors], false));
      }
    }
    for (const mapName of new Set(this.ifaceCryptoMap.values())) {
      for (const entry of this.cryptoMaps.get(mapName)?.staticEntries.values() ?? []) {
        const peer = towards(entry.peerList?.inTrialOrder()[0] ?? '');
        if (!entry.reverseRoute?.enabled || !entry.reverseRoute.permanent || peer === null) continue;
        wanted.push(...reverseRoutesOf(entry.reverseRoute, peer, this.trafficSelectorsOfACL(entry.aclName), true));
      }
    }
    const text = (route: ReverseRoute): string => `${route.network}/${route.mask}/${route.nextHop}`;
    return wanted.filter((route, i) => wanted.findIndex((other) => text(other) === text(route)) === i);
  }

  refreshReverseRoutes(): void {
    const wanted = this.wantedReverseRoutes();
    if (JSON.stringify(wanted) === JSON.stringify(this.reverseRoutesInstalled)) return;
    this.reverseRoutesInstalled = wanted;
    this.router._installReverseRoutes?.(wanted);
  }

  showCryptoRoute(): string {
    return renderCryptoRoutes(this.reverseRoutesInstalled, (route) => this.router._ipsecEgressInterfaceFor(route.nextHop.toString()));
  }

  rebindIkePeerAddress(peerName: string, address: string): void {
    if (!address || address === '0.0.0.0') return;
    for (const cmap of this.cryptoMaps.values()) {
      for (const entry of cmap.staticEntries.values()) {
        if (entry.ikePeerName === peerName) entry.peers = [address];
      }
    }
  }

  getOrCreateDynamicMapEntry(dynMapName: string, seq: number): DynamicCryptoMapEntry {
    if (!this.dynamicCryptoMaps.has(dynMapName)) {
      this.dynamicCryptoMaps.set(dynMapName, { name: dynMapName, entries: new Map() });
    }
    const dm = this.dynamicCryptoMaps.get(dynMapName)!;
    if (!dm.entries.has(seq)) {
      dm.entries.set(seq, { seq, transformSets: [] });
    }
    return dm.entries.get(seq)!;
  }

  addDynamicRefToCryptoMap(staticMapName: string, seq: number, dynMapName: string): void {
    const map = this.getOrCreateCryptoMap(staticMapName);
    map.dynamicEntries.set(seq, dynMapName);
  }

  setIkeEnabled(enabled: boolean): void {
    this.ikeEnabled = enabled;
  }

  setPassiveMode(enabled: boolean): void {
    this.passiveMode = enabled;
    if (!enabled) {
      this.optionalRetrySeconds = DEFAULT_OPTIONAL_RETRY_SECONDS;
      this.clearTextUntilMs.clear();
    }
  }

  isPassiveMode(): boolean { return this.passiveMode; }

  setOptionalRetry(seconds: number): void { this.optionalRetrySeconds = seconds; }

  getOptionalRetry(): number { return this.optionalRetrySeconds; }

  consumeClearTextFallback(): boolean {
    const taken = this.clearTextFallback;
    this.clearTextFallback = false;
    return taken;
  }

  rejectsClearText(inPort: string, pkt: IPv4Packet): boolean {
    if (this.passiveMode) return false;
    if (pkt.protocol === IP_PROTO_ESP || pkt.protocol === IP_PROTO_AH) return false;
    const mapName = this.ifaceCryptoMap.get(inPort);
    if (!mapName) return false;
    const cmap = this.cryptoMaps.get(mapName);
    if (!cmap) return false;
    const transport = pkt.payload as { type?: string; sourcePort?: number; destinationPort?: number } | undefined;
    if (transport?.type === 'udp' && (transport.sourcePort === 500 || transport.destinationPort === 500
        || transport.sourcePort === 4500 || transport.destinationPort === 4500)) return false;
    const mirrored: IPv4Packet = {
      ...pkt,
      sourceIP: pkt.destinationIP,
      destinationIP: pkt.sourceIP,
      payload: transport && (transport.type === 'udp' || transport.type === 'tcp')
        ? { ...transport, sourcePort: transport.destinationPort, destinationPort: transport.sourcePort } as unknown as IPv4Packet['payload']
        : pkt.payload,
    };
    for (const entry of cmap.staticEntries.values()) {
      if (entry.aclName && this.matchACL(entry.aclName, mirrored)) return true;
    }
    return false;
  }

  setReplayCheckingDisabled(disabled: boolean): void {
    this.replayCheckingDisabled = disabled;
  }

  setIdleTime(seconds: number | null): void {
    this.idleTimeGlobalSec = seconds;
  }

  getIdleTime(): number | null {
    return this.idleTimeGlobalSec;
  }

  expireIdleSAs(): void {
    const now = simulationNowMs();
    for (const [peerIP, sas] of [...this.ipsecSADB.entries()]) {
      const idle = sas.filter((sa) => sa.idleTimeSec !== undefined && now - sa.lastActivityMs >= sa.idleTimeSec * 1000);
      if (idle.length === 0) continue;
      if (idle.length === sas.length) {
        this.clearSAsForPeer(peerIP, 'lifetime');
        continue;
      }
      for (const sa of idle) this.spiToSA.delete(sa.spiIn);
      this.ipsecSADB.set(peerIP, sas.filter((sa) => !idle.includes(sa)));
    }
  }

  private expireSessions(): void {
    const now = simulationNowMs();
    for (const [peerIP, startedMs] of [...this.sessionStarts]) {
      const limit = this.negotiatedEntries.get(peerIP)?.sessionTimeSeconds;
      if (limit !== undefined && now - startedMs >= limit * 1000) this.clearSAsForPeer(peerIP, 'lifetime');
    }
  }

  sessionStartedMs(peerIP: string): number | undefined { return this.sessionStarts.get(peerIP); }

  setDfBit(policy: DfBitPolicy | null, ifName?: string): void {
    if (ifName === undefined) {
      this.dfBitGlobal = policy ?? 'copy';
      return;
    }
    if (policy === null) this.dfBitByInterface.delete(ifName);
    else this.dfBitByInterface.set(ifName, policy);
  }

  resolveDfBit(ifName: string): DfBitPolicy {
    return this.dfBitByInterface.get(ifName) ?? this.dfBitGlobal;
  }

  setFragmentationPoint(point: FragmentationPoint | null, ifName?: string): void {
    if (ifName === undefined) {
      this.fragmentationGlobal = point ?? 'before-encryption';
      return;
    }
    if (point === null) this.fragmentationByInterface.delete(ifName);
    else this.fragmentationByInterface.set(ifName, point);
  }

  resolveFragmentationPoint(ifName: string): FragmentationPoint {
    return this.fragmentationByInterface.get(ifName) ?? this.fragmentationGlobal;
  }

  applyCryptoMapToInterface(ifName: string, mapName: string): void {
    this.ifaceCryptoMap.set(ifName, mapName);
    this.refreshReverseRoutes();
  }

  removeCryptoMapFromInterface(ifName: string): void {
    this.ifaceCryptoMap.delete(ifName);
    this.refreshReverseRoutes();
  }

  // IKEv2
  getOrCreateIKEv2Proposal(name: string): IKEv2Proposal {
    if (!this.ikev2Proposals.has(name)) {
      this.ikev2Proposals.set(name, { name, encryption: [], integrity: [], dhGroup: [] });
    }
    return this.ikev2Proposals.get(name)!;
  }

  getOrCreateIKEv2Policy(name: string | number): IKEv2Policy {
    const key = String(name);
    if (!this.ikev2Policies.has(key)) {
      this.ikev2Policies.set(key, { priority: name, proposalNames: [] });
    }
    return this.ikev2Policies.get(key)!;
  }

  getOrCreateIKEv2Keyring(name: string): IKEv2Keyring {
    if (!this.ikev2Keyrings.has(name)) {
      this.ikev2Keyrings.set(name, { name, peers: new Map() });
    }
    return this.ikev2Keyrings.get(name)!;
  }

  getOrCreateIKEv2Profile(name: string): IKEv2Profile {
    if (!this.ikev2Profiles.has(name)) {
      this.ikev2Profiles.set(name, {
        name, authLocal: '', authRemote: [],
      });
    }
    return this.ikev2Profiles.get(name)!;
  }

  setIkev2GlobalDpd(dpd: DPDConfig | null): void {
    this.ikev2GlobalDpd = dpd;
  }

  setIkev2NatKeepalive(interval: number): void {
    this.ikev2NatKeepalive = interval;
    for (const [peerIP, sa] of this.ikev2SADB) {
      if (sa.natT) this.rearmNatTKeepalive(peerIP, 2);
    }
  }

  setIkev2CookieChallenge(threshold: number): void {
    this.ikev2CookieChallenge = threshold;
  }

  setIkev2WindowSize(size: number): void {
    this.ikev2WindowSize = size;
  }

  /** Resolve the IKEv2 SA lifetime for `entry`: its bound profile's lifetime, else the global default. */
  private resolveIkev2Lifetime(entry: CryptoMapEntry | null, proposalName?: string): number {
    const agreed = this.ikev2Proposals.get(proposalName ?? '')?.lifetime;
    if (agreed !== undefined) return agreed;
    const profile = entry?.ikev2ProfileName ? this.ikev2Profiles.get(entry.ikev2ProfileName) : undefined;
    return profile?.lifetime ?? IPSEC_CONSTANTS.DEFAULT_IKEV2_SA_LIFETIME_S;
  }

  /** Resolve the IKEv2 DPD config for `entry`: its bound profile's dpd, else the global `crypto ikev2 dpd`, else disabled. */
  private resolveIkev2Dpd(entry: CryptoMapEntry | null): DPDConfig | undefined {
    if (entry?.liveness !== undefined) return entry.liveness ?? undefined;
    const profile = entry?.ikev2ProfileName ? this.ikev2Profiles.get(entry.ikev2ProfileName) : undefined;
    return profile?.dpd ?? this.ikev2GlobalDpd ?? undefined;
  }

  getOrCreateIPSecProfile(name: string): IPSecProfile {
    if (!this.ipsecProfiles.has(name)) {
      this.ipsecProfiles.set(name, { name, transformSetName: '', mode: 'tunnel' });
    }
    return this.ipsecProfiles.get(name)!;
  }

  setTunnelProtection(ifName: string, profileName: string, shared: boolean = false): void {
    this.tunnelProtection.set(ifName, { profileName, shared });
  }

  // ── SPD Configuration (RFC 4301 §4.4.1) ─────────────────────────

  /**
   * Add a security policy to the SPD.
   * Policies are evaluated in order of ascending id (lower = higher priority).
   */
  addSecurityPolicy(policy: Omit<SecurityPolicy, 'id'>): SecurityPolicy {
    const sp: SecurityPolicy = { id: this.spdNextId++, ...policy };
    this.spd.push(sp);
    this.spd.sort((a, b) => a.id - b.id);
    return sp;
  }

  removeSecurityPolicy(id: number): void {
    this.spd = this.spd.filter(p => p.id !== id);
  }

  removeSecurityPolicyByName(name: string): void {
    this.spd = this.spd.filter(p => p.name !== name);
  }

  clearSecurityPolicies(): void {
    this.spd = [];
  }

  getSecurityPolicies(): ReadonlyArray<SecurityPolicy> {
    return this.spd;
  }

  /**
   * Evaluate the SPD for a given packet + direction.
   * Returns the matching action (PROTECT / BYPASS / DISCARD).
   * If no explicit policy matches, returns null (caller decides default).
   */
  evaluateSPD(pkt: IPv4Packet, direction: SPDDirection): { action: SPDAction; policy: SecurityPolicy } | null {
    const srcIP = pkt.sourceIP.toString();
    const dstIP = pkt.destinationIP.toString();
    const proto = pkt.protocol;

    for (const sp of this.spd) {
      if (sp.direction !== direction) continue;
      if (!this.spdSelectorMatch(sp, srcIP, dstIP, proto)) continue;
      return { action: sp.action, policy: sp };
    }
    return null;
  }

  private spdSelectorMatch(sp: SecurityPolicy, srcIP: string, dstIP: string, proto: number): boolean {
    // Protocol check
    if (sp.protocol !== 0 && sp.protocol !== proto) return false;
    // Source address check
    if (sp.srcAddress && !this.ipMatchesWithWildcard(srcIP, sp.srcAddress, sp.srcWildcard)) return false;
    // Destination address check
    if (sp.dstAddress && !this.ipMatchesWithWildcard(dstIP, sp.dstAddress, sp.dstWildcard)) return false;
    return true;
  }

  /**
   * Check if `ip` falls within `baseIP` + wildcard mask (Cisco-style).
   * e.g. ip=10.0.0.5, base=10.0.0.0, wildcard=0.0.0.255 → true
   */
  private ipMatchesWithWildcard(ip: string, baseIP: string, wildcard: string): boolean {
    if (!baseIP || baseIP === 'any') return true;
    if (baseIP === 'host') return ip === wildcard; // special case: 'host' + actual IP
    const ipParts = ip.split('.').map(Number);
    const baseParts = baseIP.split('.').map(Number);
    const wcParts = wildcard ? wildcard.split('.').map(Number) : [0, 0, 0, 0];
    if (ipParts.length !== 4 || baseParts.length !== 4) return false;
    for (let i = 0; i < 4; i++) {
      if ((ipParts[i] & ~wcParts[i]) !== (baseParts[i] & ~wcParts[i])) return false;
    }
    return true;
  }

  // ══════════════════════════════════════════════════════════════════
  // Configuration removal
  // ══════════════════════════════════════════════════════════════════

  removeISAKMPPolicy(priority: number): void {
    this.isakmpPolicies.delete(priority);
  }

  removePreSharedKey(identity: string): void {
    this.preSharedKeys.remove(identity);
  }

  removeTransformSet(name: string): void {
    this.transformSets.delete(name);
  }

  removeCryptoMap(mapName: string): void {
    this.cryptoMaps.delete(mapName);
    // Also remove interface associations
    for (const [iface, name] of this.ifaceCryptoMap) {
      if (name === mapName) this.ifaceCryptoMap.delete(iface);
    }
    this.refreshReverseRoutes();
  }

  removeCryptoMapEntry(mapName: string, seq: number): void {
    const cmap = this.cryptoMaps.get(mapName);
    if (cmap) {
      cmap.staticEntries.delete(seq);
      cmap.dynamicEntries.delete(seq);
    }
    this.refreshReverseRoutes();
  }

  removeDynamicCryptoMap(name: string): void {
    this.dynamicCryptoMaps.delete(name);
  }

  keepDynamicMapEntries(wanted: ReadonlyMap<string, ReadonlyMap<number, unknown>>): void {
    for (const [name, { entries }] of this.dynamicCryptoMaps) {
      for (const sequence of entries.keys()) if (!wanted.get(name)?.has(sequence)) entries.delete(sequence);
      if (!wanted.has(name)) this.dynamicCryptoMaps.delete(name);
    }
  }

  removeIKEv2Proposal(name: string): void {
    this.ikev2Proposals.delete(name);
  }

  removeIKEv2Policy(name: string): void {
    this.ikev2Policies.delete(String(name));
  }

  removeIKEv2Keyring(name: string): void {
    this.ikev2Keyrings.delete(name);
  }

  removeIKEv2Profile(name: string): void {
    this.ikev2Profiles.delete(name);
  }

  removeIPSecProfile(name: string): void {
    this.ipsecProfiles.delete(name);
    // Also remove tunnel protection refs
    for (const [iface, tp] of this.tunnelProtection) {
      if (tp.profileName === name) this.tunnelProtection.delete(iface);
    }
  }

  removeTunnelProtection(ifName: string): void {
    this.tunnelProtection.delete(ifName);
  }

  // ══════════════════════════════════════════════════════════════════
  // ── Aggressive Mode IKEv1 ──────────────────────────────────────

  private aggressiveMode: boolean = false;
  private aggressiveModeRefused = false;

  setAggressiveModeRefused(refused: boolean): void {
    this.aggressiveModeRefused = refused;
  }

  setAggressiveMode(enabled: boolean): void {
    this.aggressiveMode = enabled;
  }

  isAggressiveMode(): boolean {
    return this.aggressiveMode;
  }

  // ── Extended Sequence Numbers (RFC 4303 §2.2.1) ────────────────

  private esnDefault: boolean = false;

  /** Enable or disable ESN for newly created SAs */
  setESN(enabled: boolean): void {
    this.esnDefault = enabled;
  }

  isESNEnabled(): boolean {
    return this.esnDefault;
  }

  // ── DPD (RFC 3706) — real R-U-THERE / R-U-THERE-ACK on the wire ───

  /** ISAKMP on UDP 500 — DPD R-U-THERE/ACK notifies (RFC 3706). */
  handleIkeUdp(inPort: string, ipPkt: IPv4Packet, udp: UDPPacket): void {
    const version = isIkeDatagram(udp.payload) ? udp.payload.header?.version : undefined;
    if (version !== undefined && this.router._ikeServes?.(inPort, version) === false) return;
    this.handleIkeDatagram(ipPkt.sourceIP.toString(), ipPkt.destinationIP.toString(), udp.payload, udp.sourcePort);
  }

  handleIkeDatagram(srcIp: string, destinationIp: string, payload: unknown, sourcePort: number = UDP_PORT_IKE): void {
    if (!this.ikeEnabled) return;
    const peer = this.peerBehind(srcIp, sourcePort, payload);
    if (isIkeDatagram(payload) && payload.header !== undefined) this.followTranslatedPort(peer, sourcePort);
    this.spokenAddresses.set(peer, destinationIp);
    this.handleFromPeer(peer, destinationIp, payload);
  }

  private followTranslatedPort(peer: string, sourcePort: number): void {
    if (sourcePort === UDP_PORT_IKE || sourcePort === UDP_PORT_IKE_NAT_T) this.translatedPorts.delete(peer);
    else this.translatedPorts.set(peer, sourcePort);
  }

  private peerBehind(address: string, sourcePort: number, payload: unknown): string {
    if (!isIkeDatagram(payload) || payload.header === undefined) return address;
    const { initiatorSpi } = payload.header;
    const known = this.peerBySpi.get(initiatorSpi);
    if (known !== undefined && peerAddress(known) === address) return known;
    if (this.pendingIke.has(address) || !isIkeExchange(payload) || payload.number !== 1) return address;
    const occupied = this.ikeContexts.get(address)?.natT === true
      && (this.openingPorts.get(address) !== sourcePort || this.negotiatedEntries.get(address)?.peers.includes(ANY_PEER) === true);
    const byPort = `${address}:${sourcePort}`;
    const peer = !occupied ? address : this.ikeContexts.has(byPort) ? `${address}:${initiatorSpi}` : byPort;
    this.peerBySpi.set(initiatorSpi, peer);
    this.openingPorts.set(peer, sourcePort);
    return peer;
  }

  private handleFromPeer(srcIp: string, destinationIp: string, payload: unknown): void {
    if (isIkeExchange(payload)) {
      this.handleIkeMessage(srcIp, destinationIp, payload);
      return;
    }
    if (isGdoiMessage(payload)) {
      this.handleGdoiMessage(payload, srcIp);
      return;
    }
    const received = payload as IsakmpDpdMessage | IsakmpDeleteMessage | undefined;
    if (received?.type === 'isakmp-delete') {
      this.handleIkeDelete(srcIp, received);
      return;
    }
    const msg = received as IsakmpDpdMessage | undefined;
    if (!msg || msg.type !== 'isakmp-dpd') return;

    if (msg.notify === 'R-U-THERE') {
      const sa = this.ikeSADB.get(srcIp) ?? this.ikev2SADB.get(srcIp);
      if (!sa) return;
      sa.lastDPDActivity = simulationNowMs();
      if (this.debugIsakmp || this.debugIkev2) {
        Logger.info(this.deviceRef().deviceId, 'debug:isakmp',
          `ISAKMP: DPD R-U-THERE seq ${msg.seq} from ${srcIp} — sending ACK`);
      }
      const context = this.ikeContexts.get(srcIp);
      this.sendIke(srcIp, {
        type: 'isakmp-dpd', notify: 'R-U-THERE-ACK', seq: msg.seq, natTraversalPort: sa.natT,
        header: msg.header && context ? { ...msg.header, fromInitiator: context.weInitiated } : undefined,
      } satisfies IsakmpDpdMessage);
      return;
    }

    const sa = this.ikeSADB.get(srcIp) ?? this.ikev2SADB.get(srcIp);
    if (!sa || !sa.dpdAwaitingAck || sa.dpdSeq !== msg.seq) return;
    sa.dpdAwaitingAck = false;
  }

  private informationalEnvelope(peerIP: string): { header?: IkeHeader; natTraversalPort?: boolean } {
    const context = this.ikeContexts.get(peerIP);
    return context === undefined ? {} : { header: this.contextHeader(context), natTraversalPort: context.natT };
  }

  private announceDelete(peerIP: string, childSpi?: number): void {
    if (this.standingBy) return;
    this.sendIke(peerIP, {
      type: 'isakmp-delete', childSpi, ...this.informationalEnvelope(peerIP),
    } satisfies IsakmpDeleteMessage);
  }

  private handleIkeDelete(srcIp: string, message: IsakmpDeleteMessage): void {
    if (message.response === true) return;
    const context = this.ikeContexts.get(srcIp);
    if (message.header !== undefined && context !== undefined && context.initiatorSpi !== message.header.initiatorSpi) return;
    if (context?.version === 2 && message.header !== undefined) {
      this.sendIke(srcIp, {
        type: 'isakmp-delete', response: true, header: { ...message.header, fromInitiator: context.weInitiated }, natTraversalPort: context.natT,
      } satisfies IsakmpDeleteMessage);
    }
    if (message.childSpi !== undefined) {
      this.dropChildren(srcIp, (sa) => sa.spiOut === message.childSpi, 'peer');
      return;
    }
    if (context?.version === 1 && (this.ipsecSADB.get(srcIp)?.length ?? 0) > 0) {
      this.dropIkeSA(srcIp, 'peer');
      return;
    }
    this.clearSAsForPeer(srcIp, 'peer');
  }

  private dropIkeSA(peerIP: string, reason: SaRemovalReason): boolean {
    this.cancelNatTKeepalive(peerIP);
    this.peerBySpi.delete(this.ikeContexts.get(peerIP)?.initiatorSpi ?? '');
    this.ikeContexts.delete(peerIP);
    this.sessionStarts.delete(peerIP);
    let removed = false;
    for (const store of [this.ikeSADB, this.ikev2SADB]) {
      if (!store.delete(peerIP)) continue;
      removed = true;
      this.getBus().publish({
        topic: 'ipsec.ike.sa-deleted',
        payload: { ...this.deviceRef(), peerIp: peerIP, reason },
      });
    }
    return removed;
  }

  private dropChildren(peerIP: string, matches: (sa: IPSec_SA) => boolean, reason: SaRemovalReason): number {
    const sas = this.ipsecSADB.get(peerIP) ?? [];
    const leaving = sas.filter(matches);
    const staying = sas.filter((sa) => !leaving.includes(sa));
    if (staying.length > 0) this.ipsecSADB.set(peerIP, staying);
    else this.ipsecSADB.delete(peerIP);
    if (staying.length === 0 && leaving.length > 0) this.logSession(peerIP, leaving[0], 'DOWN.');
    if (leaving.length > 0) this.refreshReverseRoutes();
    for (const sa of leaving) {
      this.spiToSA.delete(sa.spiIn);
      this.getBus().publish({
        topic: 'ipsec.sa.deleted',
        payload: {
          ...this.deviceRef(), peerIp: peerIP, spiInbound: sa.spiIn, spiOutbound: sa.spiOut,
          bytesSent: sa.bytesEncaps, bytesReceived: sa.bytesDecaps, reason,
        },
      });
    }
    return leaving.length;
  }

  /**
   * Periodic DPD: real R-U-THERE probes through the FIB. Cable delivery
   * is synchronous, so a live peer's ACK has been handled when the send
   * returns; `retries` consecutive timeouts clear the peer's SAs.
   */
  runDPDCheck(): string[] {
    const events: string[] = [];
    const now = simulationNowMs();

    for (const [peerIP, sa] of this.ikeSADB) {
      const policy = sa.dpd ?? this.dpdConfig;
      if (policy !== null && sa.dpdEnabled && sa.status === 'QM_IDLE') this.checkLiveness(peerIP, sa, policy, now, events);
    }
    for (const [peerIP, sa] of this.ikev2SADB) {
      if (sa.dpd !== undefined && sa.status === 'READY') this.checkLiveness(peerIP, sa, sa.dpd, now, events);
    }
    return events;
  }

  private checkLiveness(peerIP: string, sa: IKE_SA | IKEv2_SA, policy: DPDConfig, now: number, events: string[]): void {
    sa.lastDPDActivity ??= now;
    const missed = sa.dpdTimeouts ?? 0;
    const waitSeconds = missed > 0 ? policy.retryInterval ?? policy.interval : policy.interval;
    const children = this.ipsecSADB.get(peerIP) ?? [];
    const onDemand = policy.mode === 'on-demand' && missed === 0;
    const lastHeard = onDemand
      ? Math.max(sa.lastDPDActivity, ...children.map((child) => child.lastReceivedMs ?? 0)) : sa.lastDPDActivity;
    if (now - lastHeard < waitSeconds * 1000) return;
    if (onDemand && !children.some(awaitsAnAnswer)) return;
    if (policy.retryInterval !== undefined && missed > policy.retries) {
      this.declarePeerDead(peerIP, missed, events);
      return;
    }

    const seq = (sa.dpdSeq ?? 0) + 1;
    sa.dpdSeq = seq;
    sa.dpdAwaitingAck = true;
    sa.lastDPDActivity = now;
    this.sendIke(peerIP, {
      type: 'isakmp-dpd', notify: 'R-U-THERE', seq, ...this.informationalEnvelope(peerIP),
    } satisfies IsakmpDpdMessage);
    if (!sa.dpdAwaitingAck) {
      sa.dpdTimeouts = 0;
      this.debugLiveness(sa, `R-U-THERE-ACK received from ${peerIP} (seq ${seq})`);
      return;
    }
    sa.dpdAwaitingAck = false;
    sa.dpdTimeouts = missed + 1;
    this.getBus().publish({
      topic: 'ipsec.dpd.request-sent',
      payload: { ...this.deviceRef(), peerIp: peerIP, attempt: sa.dpdTimeouts },
    });
    this.debugLiveness(sa, `R-U-THERE timeout ${sa.dpdTimeouts}/${policy.retries} for peer ${peerIP}`);
    if (policy.retryInterval === undefined && sa.dpdTimeouts >= policy.retries) {
      this.declarePeerDead(peerIP, sa.dpdTimeouts, events);
    }
  }

  private debugLiveness(sa: IKE_SA | IKEv2_SA, text: string): void {
    const version2 = 'spiLocal' in sa;
    if (version2 ? this.debugIkev2 : this.debugIsakmp) {
      const line = `${version2 ? 'IKEv2' : 'ISAKMP'}: DPD ${text}`;
      Logger.info(this.router.id, version2 ? 'debug:ikev2' : 'debug:isakmp', line);
      this.debugEmitFn?.(version2 ? 'ikev2' : 'isakmp', line);
    }
  }

  private declarePeerDead(peerIP: string, missed: number, events: string[]): void {
    events.push(`DPD: peer ${peerIP} declared dead after ${missed} timeouts`);
    Logger.info(this.router.id, 'ipsec:dpd-dead', `${this.router.name}: DPD declared peer ${peerIP} dead — clearing SAs`);
    this.getBus().publish({
      topic: 'ipsec.dpd.peer-down',
      payload: { ...this.deviceRef(), peerIp: peerIP, retries: missed },
    });
    this.clearSAsForPeer(peerIP, 'dpd');
    this.peerFellSilent(peerIP, true);
  }

  // ── IKE SA Rekeying (RFC 7296 §2.8) ─────────────────────────────

  /**
   * Check all IKE SAs for lifetime expiration and rekey if needed.
   * In a real implementation, CREATE_CHILD_SA exchange is used.
   * Here we simply create a new IKE SA and migrate Child SAs.
   */
  recheckIKESALifetimes(): void {
    const now = simulationNowMs();
    const toRekey: string[] = [];

    for (const [peerIP, ikeSA] of this.ikeSADB) {
      if (ikeSA.status !== 'QM_IDLE') continue;
      const elapsedSec = Math.floor((now - ikeSA.created) / 1000);
      if (elapsedSec >= ikeSA.lifetime) {
        toRekey.push(peerIP);
      }
    }

    for (const peerIP of toRekey) {
      this.rekeyIKESA(peerIP);
    }

    const toRekeyV2: string[] = [];
    for (const [peerIP, ikev2SA] of this.ikev2SADB) {
      if (ikev2SA.status !== 'READY') continue;
      const elapsedSec = Math.floor((now - ikev2SA.created) / 1000);
      if (elapsedSec >= ikev2SA.lifetime) {
        toRekeyV2.push(peerIP);
      }
    }

    for (const peerIP of toRekeyV2) {
      this.rekeyIKEv2SA(peerIP);
    }
  }

  private rekeyIKESA(peerIP: string): void {
    const oldSA = this.ikeSADB.get(peerIP);
    if (!oldSA) return;
    if (this.debugIsakmp) {
      Logger.info(this.router.id, 'debug:isakmp',
        `ISAKMP: IKE SA with ${peerIP} expired (lifetime ${oldSA.lifetime}s) — rekeying`);
    }
    const context = this.ikeContexts.get(peerIP);
    const entry = context?.entry ?? this.findEntryForPeer(peerIP, null) ?? undefined;
    const egress = this.findInterfaceForPeer(peerIP) ?? '';
    const canDial = entry !== undefined && entry.peers.includes(peerIP) && this.configRequests.get(peerIP) === undefined;
    if (!canDial) {
      if (oldSA.role === 'initiator') this.clearSAsForPeer(peerIP, 'lifetime');
      return;
    }
    const localIP = this.establishedAddress(oldSA.localIP, egress);
    if (!this.initiateIkeWire(peerIP, entry, localIP, localIP, egress, 1, 'ike')) {
      this.clearSAsForPeer(peerIP, 'lifetime');
      return;
    }
    Logger.info(this.router.id, 'ipsec:rekey-ike',
      `${this.router.name}: IKE SA with ${peerIP} rekeyed successfully`);
  }

  private rekeyIKEv2SA(peerIP: string): void {
    const oldSA = this.ikev2SADB.get(peerIP);
    if (!oldSA) return;
    if (this.debugIkev2) {
      Logger.info(this.router.id, 'debug:ikev2',
        `IKEv2: IKE SA with ${peerIP} expired (lifetime ${oldSA.lifetime}s) — rekeying`);
    }
    if (!this.rekeyIkeInPlace(peerIP)) {
      this.clearSAsForPeer(peerIP, 'lifetime');
      return;
    }
    Logger.info(this.router.id, 'ipsec:rekey-ike',
      `${this.router.name}: IKEv2 SA with ${peerIP} rekeyed successfully`);
  }

  private rekeyExpiredChildren(): void {
    for (const [peerIP, sas] of [...this.ipsecSADB]) {
      for (const sa of sas) {
        if (!this.isSAExpired(sa) || !this.spiToSA.has(sa.spiIn)) continue;
        if (!this.rekeyChild(peerIP, sa)) this.retireChild(peerIP, sa);
      }
    }
  }

  private rekeyChild(peerIP: string, sa: IPSec_SA): boolean {
    const context = this.ikeContexts.get(peerIP);
    const entry = context?.entry;
    const idle = sa.pktsEncaps + sa.pktsDecaps === 0;
    if (idle || context === undefined || entry === undefined || !this.hasIkeSA(peerIP)) return false;
    const localIP = this.establishedAddress(sa.localIP, sa.outIface);
    this.initiateIkeWire(peerIP, entry, localIP, localIP, sa.outIface, context.version, 'child', sa.trafficSelectors);
    const renewed = !this.spiToSA.has(sa.spiIn);
    if (renewed) {
      Logger.info(this.router.id, 'ipsec:rekey-child-sa', `${this.router.name}: Child SA with ${peerIP} rekeyed (new SPIs)`);
    }
    return renewed;
  }

  private retireChild(peerIP: string, sa: IPSec_SA): void {
    if (this.hasIkeSA(peerIP)) this.announceDelete(peerIP, sa.spiIn);
    this.dropChildren(peerIP, (candidate) => candidate === sa, 'lifetime');
  }

  // Port link-down handler (DPD simulation)
  // ══════════════════════════════════════════════════════════════════

  onPortDown(portName: string): void {
    if (this.router._ipsecLocalIp(portName) === null) return;

    const toDelete: string[] = [];
    for (const [peerIP] of this.ikeSADB) {
      const egress = this.router._ipsecEgressInterfaceFor(peerAddress(peerIP));
      if (egress === undefined || egress === portName) toDelete.push(peerIP);
    }
    for (const ip of toDelete) {
      this.clearSAsForPeer(ip);
    }
  }

  clearSAsForPeer(peerIP: string, reason: SaRemovalReason = 'manual'): void {
    const children = this.ipsecSADB.get(peerIP) ?? [];
    if (ANNOUNCED_REMOVALS.has(reason) && this.hasIkeSA(peerIP)) {
      if (this.ikeContexts.get(peerIP)?.version !== 2) for (const sa of children) this.announceDelete(peerIP, sa.spiIn);
      this.announceDelete(peerIP);
    }
    this.negotiatedEntries.delete(peerIP);
    this.childFailures.delete(peerIP);
    this.respondingIke.delete(peerIP);
    this.dropIkeSA(peerIP, reason);
    this.dropChildren(peerIP, () => true, reason);
  }

  /** Clear all SAs associated with a given interface (called when interface goes down) */
  clearSAsForInterface(ifName: string): void {
    for (const peerIP of [...this.ipsecSADB.keys()]) {
      const cleared = this.dropChildren(peerIP, (sa) => sa.outIface === ifName, 'manual');
      if (cleared > 0 && !this.ipsecSADB.has(peerIP)) this.dropIkeSA(peerIP, 'manual');
    }
  }

  // ══════════════════════════════════════════════════════════════════
  // Multicast IPsec SA Management (RFC 4301 §4.1)
  // ══════════════════════════════════════════════════════════════════

  /**
   * Create a multicast Group SA.
   *
   * Per RFC 4301 §4.1:
   * - Multicast SAs are unidirectional: one sender, multiple receivers
   * - Identified by (SPI, destination group address, protocol)
   * - Anti-replay is NOT RECOMMENDED for multicast
   * - All group members share the same keying material
   *
   * @param groupAddress - Multicast destination address (224.0.0.0/4)
   * @param senderAddress - IP of the single authorized sender
   * @param transforms - Transform set (e.g. ['esp-aes', 'esp-sha-hmac'])
   * @param mode - Tunnel or Transport
   * @param lifetime - SA lifetime in seconds
   * @returns The created MulticastIPSecSA, or null if groupAddress is invalid
   */
  createMulticastSA(
    groupAddress: string,
    senderAddress: string,
    transforms: string[],
    mode: 'Tunnel' | 'Transport' = 'Tunnel',
    lifetime: number = 3600,
  ): MulticastIPSecSA | null {
    if (!isMulticastAddress(groupAddress)) {
      Logger.warn(this.router.id, 'ipsec:mcast-invalid',
        `${this.router.name}: ${groupAddress} is not a valid multicast address`);
      return null;
    }

    const spi = randomSPI();
    const hasESP = transforms.some(t => t.startsWith('esp'));
    const hasAH = transforms.some(t => t.startsWith('ah'));
    const keymatSeed = `ipsec-mcast-keymat|${groupAddress}|${senderAddress}|${spi}|${transforms.join(',')}`;
    const cryptoKeys = deriveCryptoKeys(transforms, keymatSeed);

    const msa: MulticastIPSecSA = {
      groupAddress,
      senderAddress,
      spi,
      protocol: hasESP ? 'esp' : 'ah',
      transforms,
      mode,
      cryptoKeys,
      outboundSeqNum: 0,
      created: simulationNowMs(),
      lifetime,
      pktsEncaps: 0,
      pktsDecaps: 0,
      sendErrors: 0,
      recvErrors: 0,
      bytesEncaps: 0,
      bytesDecaps: 0,
      antiReplayEnabled: false, // RFC 4301 §4.1: NOT RECOMMENDED for multicast
      receivers: [],
      hasESP,
      hasAH,
    };

    const key = multicastSAKey(spi, groupAddress);
    this.multicastSADB.set(key, msa);

    // Update group index
    const groupKeys = this.multicastGroupIndex.get(groupAddress) || [];
    groupKeys.push(key);
    this.multicastGroupIndex.set(groupAddress, groupKeys);

    if (this.debugIpsec) {
      Logger.info(this.router.id, 'debug:ipsec',
        `IPSEC: multicast SA created for group ${groupAddress}, sender=${senderAddress}, spi=${spiHex(spi)}`);
    }

    Logger.info(this.router.id, 'ipsec:mcast-sa-up',
      `${this.router.name}: Multicast IPSec SA UP for group ${groupAddress} [${transforms.join(',')}]`);

    return msa;
  }

  /**
   * Add a receiver to a multicast Group SA.
   * The receiver's engine will also get a copy of the SA for decapsulation.
   */
  addMulticastReceiver(groupAddress: string, receiverIP: string): boolean {
    const keys = this.multicastGroupIndex.get(groupAddress);
    if (!keys || keys.length === 0) {
      Logger.warn(this.router.id, 'ipsec:mcast-no-sa',
        `${this.router.name}: No multicast SA for group ${groupAddress}`);
      return false;
    }

    for (const key of keys) {
      const msa = this.multicastSADB.get(key);
      if (!msa) continue;
      if (!msa.receivers.includes(receiverIP)) {
        msa.receivers.push(receiverIP);
      }

      this.router._sendIkeUdp(receiverIP, { type: 'gdoi', op: 'install', msa });
    }

    if (this.debugIpsec) {
      Logger.info(this.router.id, 'debug:ipsec',
        `IPSEC: multicast receiver ${receiverIP} added to group ${groupAddress}`);
    }
    return true;
  }

  /**
   * Remove a receiver from a multicast Group SA.
   */
  removeMulticastReceiver(groupAddress: string, receiverIP: string): boolean {
    const keys = this.multicastGroupIndex.get(groupAddress);
    if (!keys) return false;

    for (const key of keys) {
      const msa = this.multicastSADB.get(key);
      if (!msa) continue;
      msa.receivers = msa.receivers.filter(r => r !== receiverIP);
      this.router._sendIkeUdp(receiverIP, { type: 'gdoi', op: 'remove', spi: msa.spi, groupAddress });
    }
    return true;
  }

  /**
   * Install a multicast SA on a receiver (called by the sender's engine).
   * The receiver stores it in its own multicastSADB for inbound lookup.
   */
  private installMulticastReceiverSA(senderMSA: MulticastIPSecSA): void {
    const key = multicastSAKey(senderMSA.spi, senderMSA.groupAddress);
    // Clone the SA for the receiver (shared keying material)
    const receiverMSA: MulticastIPSecSA = {
      ...senderMSA,
      // Receiver has its own stats
      pktsEncaps: 0,
      pktsDecaps: 0,
      sendErrors: 0,
      recvErrors: 0,
      bytesEncaps: 0,
      bytesDecaps: 0,
    };
    this.multicastSADB.set(key, receiverMSA);

    const groupKeys = this.multicastGroupIndex.get(senderMSA.groupAddress) || [];
    if (!groupKeys.includes(key)) {
      groupKeys.push(key);
      this.multicastGroupIndex.set(senderMSA.groupAddress, groupKeys);
    }
  }

  /**
   * Remove a multicast SA from a receiver.
   */
  private removeMulticastReceiverSA(spi: number, groupAddress: string): void {
    const key = multicastSAKey(spi, groupAddress);
    this.multicastSADB.delete(key);

    const groupKeys = this.multicastGroupIndex.get(groupAddress);
    if (groupKeys) {
      const idx = groupKeys.indexOf(key);
      if (idx >= 0) groupKeys.splice(idx, 1);
      if (groupKeys.length === 0) this.multicastGroupIndex.delete(groupAddress);
    }
  }

  /**
   * Delete a multicast SA entirely (sender-side).
   * Also removes it from all receivers.
   */
  deleteMulticastSA(groupAddress: string): void {
    const keys = this.multicastGroupIndex.get(groupAddress);
    if (!keys) return;

    for (const key of [...keys]) {
      const msa = this.multicastSADB.get(key);
      if (!msa) continue;

      for (const receiverIP of msa.receivers) {
        this.router._sendIkeUdp(receiverIP, { type: 'gdoi', op: 'remove', spi: msa.spi, groupAddress });
      }

      this.multicastSADB.delete(key);
    }
    this.multicastGroupIndex.delete(groupAddress);

    Logger.info(this.router.id, 'ipsec:mcast-sa-down',
      `${this.router.name}: Multicast IPSec SA deleted for group ${groupAddress}`);
  }

  /**
   * Find a multicast SA for outbound encapsulation (sender side).
   * Looks up by destination group address and verifies we are the authorized sender.
   */
  findMulticastSAForOutbound(groupAddress: string): MulticastIPSecSA | null {
    const keys = this.multicastGroupIndex.get(groupAddress);
    if (!keys) return null;

    const localIPs = this.getAllLocalIPs();

    for (const key of keys) {
      const msa = this.multicastSADB.get(key);
      if (!msa) continue;
      // Only the authorized sender can encrypt
      if (localIPs.includes(msa.senderAddress)) {
        // Check lifetime
        const elapsedSec = Math.floor((simulationNowMs() - msa.created) / 1000);
        if (elapsedSec >= msa.lifetime) continue; // expired
        return msa;
      }
    }
    return null;
  }

  /**
   * Find a multicast SA for inbound decapsulation (receiver side).
   * Uses (SPI, group address) as the lookup key per RFC 4301 §4.1.
   */
  findMulticastSAForInbound(spi: number, groupAddress: string): MulticastIPSecSA | null {
    const key = multicastSAKey(spi, groupAddress);
    return this.multicastSADB.get(key) || null;
  }

  /** Get all local IP addresses on this router. */
  private getAllLocalIPs(): string[] {
    return this.router._ipsecLocalIps();
  }

  /** Get all multicast SAs (for show commands). */
  getMulticastSAs(): ReadonlyMap<string, MulticastIPSecSA> {
    return this.multicastSADB;
  }

  // ══════════════════════════════════════════════════════════════════
  // Multicast Data Plane (RFC 4301 §4.1)
  // ══════════════════════════════════════════════════════════════════

  /**
   * Process an outbound packet destined for a multicast group.
   * Only the authorized sender can encapsulate.
   * Returns the encapsulated packet or null if no matching SA.
   */
  processMulticastOutbound(pkt: IPv4Packet, egressIface: string): IPv4Packet | null {
    const dstIP = pkt.destinationIP.toString();
    if (!isMulticastAddress(dstIP)) return null;

    const msa = this.findMulticastSAForOutbound(dstIP);
    if (!msa) return null;

    // Increment sequence number
    msa.outboundSeqNum++;
    msa.pktsEncaps++;
    msa.bytesEncaps += pkt.totalLength;

    // Determine local IP on egress interface
    const localIP = this.getLocalIP(egressIface);
    if (!localIP) {
      msa.sendErrors++;
      return null;
    }

    if (this.debugIpsec) {
      Logger.info(this.router.id, 'debug:ipsec',
        `IPSEC(o): multicast encaps, group=${dstIP}, spi=${spiHex(msa.spi)}, seqnum=${msa.outboundSeqNum}`);
    }

    // Build outer packet — destination is the multicast group address
    const srcAddr = new IPAddress(localIP);
    const dstAddr = new IPAddress(dstIP);

    if (msa.hasESP) {
      const espPayload: ESPPacket = {
        type: 'esp',
        spi: msa.spi,
        sequenceNumber: msa.outboundSeqNum,
        innerPacket: pkt,
      };
      sealAndSignEsp(msa.cryptoKeys, espPayload);
      const outerSize = 20 + 8 + pkt.totalLength;
      const outerPkt = createIPv4Packet(srcAddr, dstAddr, IP_PROTO_ESP, 64, espPayload, outerSize);
      outerPkt.headerChecksum = computeIPv4Checksum(outerPkt);
      return outerPkt;
    } else if (msa.hasAH) {
      const ahPayload: AHPacket = {
        type: 'ah',
        spi: msa.spi,
        sequenceNumber: msa.outboundSeqNum,
        innerPacket: pkt,
      };
      const outerSize = 20 + 12 + pkt.totalLength;
      const outerPkt = createIPv4Packet(srcAddr, dstAddr, IP_PROTO_AH, 64, ahPayload, outerSize);
      outerPkt.headerChecksum = computeIPv4Checksum(outerPkt);
      return outerPkt;
    }

    msa.sendErrors++;
    return null;
  }

  /**
   * Process an inbound ESP packet that has a multicast destination.
   * Uses (SPI, group address) to find the correct multicast SA.
   */
  processMulticastInboundESP(outerPkt: IPv4Packet): IPv4Packet | null {
    const esp = outerPkt.payload as ESPPacket;
    if (!esp || esp.type !== 'esp') return null;

    const groupAddr = outerPkt.destinationIP.toString();
    const msa = this.findMulticastSAForInbound(esp.spi, groupAddr);
    if (!msa) {
      Logger.warn(this.router.id, 'ipsec:mcast-unknown-spi',
        `${this.router.name}: Unknown multicast ESP SPI ${spiHex(esp.spi)} for group ${groupAddr}`);
      return null;
    }

    const expectedIcv = computeEspIcv(msa.cryptoKeys, esp);
    if (expectedIcv !== undefined && esp.icv !== undefined && esp.icv !== expectedIcv) {
      msa.recvErrors++;
      return null;
    }

    const inner = openEsp(msa.cryptoKeys, esp);
    if (inner === null) {
      msa.recvErrors++;
      return null;
    }

    msa.pktsDecaps++;
    msa.bytesDecaps += (inner.totalLength || 0);

    if (this.debugIpsec) {
      Logger.info(this.router.id, 'debug:ipsec',
        `IPSEC(i): multicast decaps ok, group=${groupAddr}, spi=${spiHex(esp.spi)}, seqnum=${esp.sequenceNumber}`);
    }

    return inner;
  }

  /**
   * Process an inbound AH packet that has a multicast destination.
   */
  processMulticastInboundAH(outerPkt: IPv4Packet): IPv4Packet | null {
    const ah = outerPkt.payload as AHPacket;
    if (!ah || ah.type !== 'ah') return null;

    const groupAddr = outerPkt.destinationIP.toString();
    const msa = this.findMulticastSAForInbound(ah.spi, groupAddr);
    if (!msa) return null;

    msa.pktsDecaps++;
    msa.bytesDecaps += (ah.innerPacket?.totalLength || 0);

    return ah.innerPacket;
  }

  /**
   * Check if a packet's destination is multicast and we have an SA for it.
   * Used by the forwarding pipeline to decide if multicast IPsec applies.
   */
  hasMulticastSA(groupAddress: string): boolean {
    return this.multicastGroupIndex.has(groupAddress);
  }

  /**
   * Check if a destination IP is a multicast address.
   */
  isMulticast(ip: string): boolean {
    return isMulticastAddress(ip);
  }

  // ══════════════════════════════════════════════════════════════════
  // GDOI / GET-VPN (RFC 6407) — group key management over the CLI
  // ══════════════════════════════════════════════════════════════════

  getOrCreateGdoiGroup(name: string): GdoiGroupConfig {
    let group = this.gdoiGroups.get(name);
    if (!group) {
      group = { name, isKeyServer: false };
      this.gdoiGroups.set(name, group);
    }
    return group;
  }

  removeGdoiGroup(name: string): void {
    this.gdoiGroups.delete(name);
  }

  getGdoiGroups(): ReadonlyMap<string, GdoiGroupConfig> {
    return this.gdoiGroups;
  }

  /**
   * `server local` — activate this router as the GDOI key server for the
   * group: builds (or returns the already-built) real multicast Group SA.
   */
  activateGdoiKeyServer(name: string): MulticastIPSecSA | null {
    const group = this.gdoiGroups.get(name);
    if (!group) return null;
    group.isKeyServer = true;
    if (!group.groupAddress || !group.transformSetName) return null;

    const existingKeys = this.multicastGroupIndex.get(group.groupAddress);
    if (existingKeys && existingKeys.length > 0) {
      const existing = this.multicastSADB.get(existingKeys[0]);
      if (existing) return existing;
    }

    const ts = this.transformSets.get(group.transformSetName);
    if (!ts) return null;
    const senderAddress = group.localAddress || this.getAllLocalIPs()[0];
    if (!senderAddress) return null;

    return this.createMulticastSA(
      group.groupAddress, senderAddress, ts.transforms, 'Tunnel',
      group.saLifetimeSeconds ?? 3600,
    );
  }

  /**
   * `server address ipv4 IP` — register this router as a group member with
   * a remote GDOI key server over the real wire (UDP/500, routed/ARP'd).
   */
  registerWithGdoiKeyServer(name: string): boolean {
    const group = this.gdoiGroups.get(name);
    if (!group || !group.keyServerAddress) return false;
    return this.router._sendIkeUdp(group.keyServerAddress, {
      type: 'gdoi', op: 'register', groupName: name,
    } satisfies GdoiGroupRegister);
  }

  /** Key-server side: a group member has registered — push it the group SA. */
  private handleGdoiRegister(srcIp: string, groupName: string): void {
    const group = this.gdoiGroups.get(groupName);
    if (!group || !group.isKeyServer || !group.groupAddress) return;
    this.addMulticastReceiver(group.groupAddress, srcIp);
  }

  // ══════════════════════════════════════════════════════════════════
  // Data plane: outbound packet processing
  // ══════════════════════════════════════════════════════════════════

  /**
   * Check if a packet leaving via `egressIface` should be encrypted.
   * Returns the matching CryptoMapEntry (or null if no match).
   */
  findMatchingCryptoEntry(pkt: IPv4Packet, egressIface: string): CryptoMapEntry | null {
    // Already-encapsulated IPSec packets must not be re-encrypted (mirrors real IOS behavior)
    if (pkt.protocol === IP_PROTO_ESP || pkt.protocol === IP_PROTO_AH) return null;

    const mapName = this.ifaceCryptoMap.get(egressIface);
    if (!mapName) return null;
    const cmap = this.cryptoMaps.get(mapName);
    if (!cmap) return null;

    // Check static entries first (lowest seq wins)
    const seqs = [...cmap.staticEntries.keys()].sort((a, b) => a - b);
    for (const seq of seqs) {
      const entry = cmap.staticEntries.get(seq)!;
      if (entry.matcher ? entry.matcher(pkt) : entry.aclName && this.matchACL(entry.aclName, pkt)) {
        return entry;
      }
    }

    // Check dynamic map entries
    const dynSeqs = [...cmap.dynamicEntries.keys()].sort((a, b) => a - b);
    for (const seq of dynSeqs) {
      const dynMapName = cmap.dynamicEntries.get(seq)!;
      const dynMap = this.dynamicCryptoMaps.get(dynMapName);
      if (!dynMap) continue;
      for (const [, dynEntry] of [...dynMap.entries].sort((a, b) => a[0] - b[0])) {
        if (!dynEntry.aclName || this.matchACL(dynEntry.aclName, pkt)) {
          return this.servingDynamicEntry(dynEntry);
        }
      }
    }
    return null;
  }

  awaitsItsPeer(entry: CryptoMapEntry, pkt: IPv4Packet): boolean {
    return entry.seq === DYNAMIC_ENTRY_SEQUENCE && this.peerCovering(entry, pkt) === undefined;
  }

  peerCovering(entry: CryptoMapEntry, pkt: IPv4Packet): string | undefined {
    if (entry.seq !== DYNAMIC_ENTRY_SEQUENCE) return undefined;
    return [...this.ipsecSADB].find(([, sas]) => sas.some((sa) => selectorsCover(sa.trafficSelectors, pkt)))?.[0];
  }

  hasSelectors(entry: CryptoMapEntry): boolean { return entry.seq === DYNAMIC_ENTRY_SEQUENCE || entry.aclName !== ''; }

  findAllMatchingCryptoEntries(pkt: IPv4Packet, egressIface: string): CryptoMapEntry[] {
    if (pkt.protocol === IP_PROTO_ESP || pkt.protocol === IP_PROTO_AH) return [];
    const mapName = this.ifaceCryptoMap.get(egressIface);
    if (!mapName) return [];
    const cmap = this.cryptoMaps.get(mapName);
    if (!cmap) return [];
    const out: CryptoMapEntry[] = [];
    const seqs = [...cmap.staticEntries.keys()].sort((a, b) => a - b);
    for (const seq of seqs) {
      const entry = cmap.staticEntries.get(seq)!;
      if (entry.matcher ? entry.matcher(pkt) : entry.aclName && this.matchACL(entry.aclName, pkt)) out.push(entry);
    }
    if (out.length > 1) {
      Logger.warn(this.router.id, 'ipsec:overlap',
        `Multiple crypto map entries match ${pkt.destinationIP.toString()} on ${egressIface}: `
        + `${out.map(e => `seq ${e.seq} (peer=${e.peers[0]}, acl=${e.aclName})`).join(', ')}. `
        + `Entry seq ${out[0].seq} wins (lowest sequence).`);
    }
    return out;
  }

  protectsTunnel(ifName: string): boolean {
    return this.tunnelProtection.has(ifName);
  }

  tunnelProtectionEntry(ifName: string, pkt: IPv4Packet): CryptoMapEntry | null {
    const protection = this.tunnelProtection.get(ifName);
    const entry = protection === undefined ? null : this.buildTunnelProtectionEntry(ifName, protection);
    if (entry === null || pkt.protocol !== IP_PROTO_GRE) return entry;
    return {
      ...entry,
      trafficSelectors: {
        ...defaultTrafficSelectors(),
        srcAddress: pkt.sourceIP.toString(), srcWildcard: '0.0.0.0',
        dstAddress: pkt.destinationIP.toString(), dstWildcard: '0.0.0.0',
        protocol: IP_PROTO_GRE,
      },
    };
  }

  private buildTunnelProtectionEntry(ifName: string, tp: TunnelProtection): CryptoMapEntry | null {
    const profile = this.ipsecProfiles.get(tp.profileName);
    if (!profile) return null;
    const declared = this.cryptoMaps.get(tp.profileName)?.staticEntries.get(PROFILE_ENTRY_SEQUENCE);
    return {
      ...(declared?.ikePeerName === undefined ? {} : declared),
      seq: 1,
      type: 'ipsec-isakmp',
      ikev2ProfileName: profile.ikev2Profile ?? declared?.ikev2ProfileName,
      pfsGroup: profile.pfsGroup ?? declared?.pfsGroup,
      peers: [],   // determined by tunnel destination
      transformSets: [profile.transformSetName],
      aclName: '',
      reverseRoute: profile.reverseRoute,
      saLifetimeSeconds: profile.saLifetimeSeconds ?? declared?.saLifetimeSeconds,
      saLifetimeKilobytes: profile.saLifetimeKilobytes ?? declared?.saLifetimeKilobytes,
    };
  }

  /**
   * Process an outbound packet: negotiate SA if needed, then wrap in ESP/AH.
   * Returns the outer IPv4 packet(s) (ESP-encapsulated) or null if failed.
   * May return multiple packets when post-encapsulation fragmentation is needed.
   */
  processOutbound(pkt: IPv4Packet, egressIface: string, entry: CryptoMapEntry): IPv4Packet[] | null {
    if (this.standingBy) return null;
    if (this.router._ipsecInterfaceDown(egressIface)) {
      // Port is down — trigger DPD-like SA clearing for any peer on this interface
      const peerIP = this.determinePeer(entry, egressIface, pkt);
      if (peerIP) {
        // Clear existing SAs for this unreachable peer (DPD on-demand behavior)
        this.clearSAsForPeer(peerIP);
      }
      return null;
    }

    // Determine peer IP
    if (entry.peers.length === 0 && entry.peerList !== undefined) this.resolveDynamicPeers(entry, entry.peerList.hostnames());
    let peerIP = this.determinePeer(entry, egressIface, pkt);
    if (!peerIP) return null;

    // Get or establish SA
    const wanted = this.selectorsForPacket(entry, pkt);
    let sa = this.getBestIPSecSA(peerIP, pkt, wanted);

    // Check if SA has expired (lifetime-based rekeying) or sequence overflow
    // ESN SAs only overflow when both high and low 32 bits are exhausted
    const seqOverflow = sa ? (sa.esnEnabled
      ? (sa.outboundSeqNum >= SEQ_NUM_MAX && sa.outboundSeqNumHigh >= SEQ_NUM_MAX)
      : sa.outboundSeqNum >= SEQ_NUM_MAX) : false;
    if (sa && (this.isSAExpired(sa) || seqOverflow)) {
      if (this.debugIpsec) {
        const reason = seqOverflow ? 'sequence number overflow' : 'lifetime expired';
        Logger.info(this.router.id, 'debug:ipsec',
          `IPSEC: SA with ${peerIP} ${reason}, initiating rekey`);
      }
      this.retireChild(peerIP, sa);
      sa = null;
    }

    if (!sa) {
      const localProxy = entry.aclName ? this.describeProxy(entry, 'local') : null;
      const remoteProxy = entry.aclName ? this.describeProxy(entry, 'remote') : null;
      this.dbgIpsec(`IPSEC(sa_request): ,`);
      this.dbgIpsec(`  (key eng. msg.) OUTBOUND local= ${this.getLocalIP(egressIface) ?? '?'}, remote= ${peerIP},`);
      this.dbgIpsec(`    local_proxy= ${localProxy ?? pkt.sourceIP.toString() + '/255.255.255.255/0/0'} (type=4)`);
      this.dbgIpsec(`    remote_proxy= ${remoteProxy ?? pkt.destinationIP.toString() + '/255.255.255.255/0/0'} (type=4)`);
      this.dbgIpsec(`IPSEC(key_engine): got a queue event with 1 KMI message(s)`);
      const holdUntil = this.passiveMode ? this.clearTextUntilMs.get(peerIP) ?? 0 : 0;
      if (simulationNowMs() < holdUntil) {
        this.clearTextFallback = true;
        return null;
      }
      const ok = this.negotiateTunnel(peerIP, entry, egressIface, wanted);
      PathClock.wait(PathClock.horizon() - PathClock.now());
      sa = ok ? this.getBestIPSecSA(peerIP, pkt, wanted) : null;
      if (!sa) {
        if (this.passiveMode) {
          this.clearTextUntilMs.set(peerIP, simulationNowMs() + this.optionalRetrySeconds * 1000);
          this.clearTextFallback = true;
        }
        return null;
      }
      this.clearTextUntilMs.delete(peerIP);
      this.dbgIpsec(`IPSEC(initialize_sas): ,`);
      this.dbgIpsec(`IPSEC(create_sa): sa created,`);
      this.dbgIpsec(`  (sa) sa_dest= ${peerIP}, sa_proto= 50,`);
      this.dbgIpsec(`  sa_spi= 0x${sa.spiOut.toString(16).toUpperCase()} (0x${sa.spiOut.toString(16).toUpperCase()}),`);
      this.dbgIpsec(`  sa_trans= ${(entry.transformSets.map((n) => this.transformSets.get(n)?.transforms.join(' ')).filter(Boolean)[0]) ?? 'esp-aes esp-sha-hmac'}`);
    }

    const interfaceMtu = this.router._ipsecInterfaceMtu(egressIface) ?? sa.pathMTU;
    const limit = Math.min(sa.pathMTU, interfaceMtu);
    const innerMayBeFragmented = (pkt.flags & 0b010) === 0 && (pkt.flags & 0b100) === 0 && pkt.fragmentOffset === 0;
    const exceeds = encapsulatedLength(pkt.totalLength, encapsulationOf(sa)) > limit;
    const prefragment = exceeds && innerMayBeFragmented
      && (sa.dfBitPolicy === 'set' || this.resolveFragmentationPoint(egressIface) === 'before-encryption');
    if (prefragment) {
      const pieces = fragmentIPv4Packet(pkt, Math.max(MIN_IPV4_MTU, largestInnerLength(limit, encapsulationOf(sa))));
      if (this.debugIpsec) {
        Logger.info(this.router.id, 'debug:ipsec',
          `IPSEC: pre-encryption fragmentation: ${pkt.totalLength} encapsulated > MTU ${limit}, ${pieces.length} fragments`);
      }
      const encapsulated: IPv4Packet[] = [];
      for (const piece of pieces) {
        const wrapped = this.encapsulate(piece, sa, egressIface, true);
        if (!wrapped) return null;
        encapsulated.push(wrapped);
      }
      return encapsulated;
    }

    // Wrap in ESP (or AH for AH-only)
    const outerPkt = this.encapsulate(pkt, sa, egressIface);
    if (!outerPkt) return null;

    // ── RFC 4301 §8.2: Post-encapsulation fragmentation ──
    // If the outer packet exceeds the path MTU and DF is NOT set in the
    // outer header, fragment the outer (encapsulated) packet.
    if (outerPkt.totalLength > sa.pathMTU && (outerPkt.flags & 0b010) === 0) {
      const fragments = fragmentIPv4Packet(outerPkt, sa.pathMTU);
      if (this.debugIpsec) {
        Logger.info(this.router.id, 'debug:ipsec',
          `IPSEC: post-encap fragmentation: ${outerPkt.totalLength} > MTU ${sa.pathMTU}, ${fragments.length} fragments`);
      }
      return fragments;
    }

    return [outerPkt];
  }

  /**
   * Check if an SA has expired based on time or kilobyte lifetime.
   */
  dummyPacketsTowards(peerIP: string, sizes: readonly number[]): { readonly iface: string; readonly packet: IPv4Packet }[] {
    const sa = this.getBestIPSecSA(peerIP);
    if (sa === null || !sa.hasESP) return [];
    const iface = sa.outIface || (this.router._ipsecEgressInterfaceFor(peerAddress(peerIP)) ?? '');
    const { lastActivityMs } = sa;
    const packets = sizes.flatMap((size) => {
      const packet = this.encapsulate(dummyPacket(size), sa, iface, true);
      return packet === null ? [] : [{ iface, packet }];
    });
    sa.lastActivityMs = lastActivityMs;
    return packets;
  }

  private isSAExpired(sa: IPSec_SA): boolean {
    // Time-based expiration
    const elapsedSec = Math.floor((simulationNowMs() - sa.created) / 1000);
    if (elapsedSec >= sa.lifetime) return true;

    // Volume-based expiration (kilobytes)
    if (sa.lifetimeKB > 0) {
      const usedKB = Math.floor((sa.bytesEncaps + sa.bytesDecaps) / 1024);
      if (usedKB >= sa.lifetimeKB) return true;
    }

    return false;
  }

  private determinePeer(entry: CryptoMapEntry, egressIface: string, pkt: IPv4Packet): string | null {
    const covering = this.peerCovering(entry, pkt);
    if (covering !== undefined) return covering;
    if (entry.peers.length === 0 && entry.peerList !== undefined) return null;
    if (entry.peers.length > 0 && entry.peers[0] !== '0.0.0.0') {
      // Try primary peer first, then backup peers (RFC-style failover).
      // Reachability is determined solely by the local routing table — exactly
      // like real IOS, which never introspects a global device registry to
      // decide whether a configured peer "exists". If the FIB has a route to
      // the peer we select it; IKE then travels on the wire (`_sendIkeUdp`) and
      // fails gracefully if no peer actually answers.
      const inOrder = entry.peerList?.inTrialOrder() ?? entry.peers;
      for (const peerIP of inOrder) {
        try {
          const route = (this.router as any).lookupRoute?.(new IPAddress(peerAddress(peerIP)));
          if (route) return peerIP;
        } catch {
          // lookupRoute throws or no route — peer unreachable, try next backup
          continue;
        }
      }
      // None has a route — return the primary peer (IKE will fail gracefully)
      return inOrder[0];
    }
    // Tunnel protection: peer is the tunnel destination (from config)
    const ospfExtra = (this.router as any)._getOSPFExtraConfig?.();
    const tunCfg = ospfExtra?.pendingIfConfig?.get(egressIface);
    if (tunCfg?.tunnelDest) return tunCfg.tunnelDest;
    // Dynamic crypto map: use routing table next-hop as peer
    try {
      const route = (this.router as any).lookupRoute?.(pkt.destinationIP);
      if (route && route.nextHop) return route.nextHop.toString();
    } catch { /* ignore */ }
    // Last resort: packet destination
    return pkt.destinationIP.toString();
  }

  private getBestIPSecSA(peerIP: string, pkt?: IPv4Packet, wanted?: SATrafficSelector): IPSec_SA | null {
    const sas = this.ipsecSADB.get(peerIP) ?? [];
    if (pkt === undefined) return sas[0] ?? null;
    const covering = sas.find((sa) => selectorsCover(sa.trafficSelectors, pkt));
    if (covering !== undefined) return sas.filter((sa) => sameSelectors(sa.trafficSelectors, covering.trafficSelectors)).pop() ?? covering;
    return sas.find((sa) => wanted !== undefined && selectorsOverlap(sa.trafficSelectors, wanted)) ?? null;
  }

  private encapsulate(innerPkt: IPv4Packet, sa: IPSec_SA, egressIface: string, prefragmented = false): IPv4Packet | null {
    const localAddress = this.ownsAddress(sa.localIP) ? sa.localIP : this.router._ipsecLocalIp(egressIface);
    if (!localAddress) return null;
    const localIP: IPAddress = new IPAddress(localAddress);

    // ── RFC 4301 §7: Stateful Fragment Checking ──
    // In tunnel mode, fragments should be reassembled before IPsec processing.
    // Check if the inner packet is a fragment (MF set or offset > 0).
    // MF = bit 2 of flags field (0b100 = 0x4).
    if (sa.statefulFragCheck && sa.mode === 'Tunnel' && !prefragmented) {
      const mfSet = (innerPkt.flags & 0b100) !== 0; // MF flag = bit 2
      const isFragment = mfSet || innerPkt.fragmentOffset !== 0;
      if (isFragment) {
        // Buffer the fragment for reassembly
        const reassembled = this.bufferFragment(innerPkt);
        if (reassembled) {
          // All fragments received — continue with reassembled packet
          innerPkt = reassembled;
          if (this.debugIpsec) {
            Logger.info(this.router.id, 'debug:ipsec',
              `IPSEC: fragments reassembled for SA ${spiHex(sa.spiOut)}, total=${reassembled.totalLength}`);
          }
        } else {
          // Still waiting for more fragments — do not encapsulate yet
          if (this.debugIpsec) {
            Logger.info(this.router.id, 'debug:ipsec',
              `IPSEC: fragment buffered for SA ${spiHex(sa.spiOut)}, awaiting reassembly`);
          }
          return null;
        }
      }
    }

    // ── RFC 4301 §8.2: Path MTU Check ──
    // After encapsulation, the outer packet must not exceed the path MTU.
    this.lastEncapICMP = null; // reset
    const estimatedOuterSize = encapsulatedLength(innerPkt.totalLength, encapsulationOf(sa));
    if (estimatedOuterSize > sa.pathMTU) {
      // Check inner packet DF bit (bit 1 = 0b010)
      const innerDF = (innerPkt.flags & 0b010) !== 0;
      if (innerDF && sa.dfBitPolicy !== 'clear') {
        // RFC 4301 §8.1: MUST send ICMP Fragmentation Needed (Type 3, Code 4)
        // with Next-Hop MTU = pathMTU - overhead (the maximum inner size)
        if (this.debugIpsec) {
          Logger.info(this.router.id, 'debug:ipsec',
            `IPSEC: packet too large (${estimatedOuterSize} > MTU ${sa.pathMTU}), DF set, sending ICMP`);
        }
        this.lastEncapICMP = {
          mtu: sa.ipMTU, // inner MTU the sender should use
          originalPkt: innerPkt,
        };
        sa.sendErrors++;
        return null;
      }
      // If DF is clear or dfBitPolicy='clear', fragmentation happens post-encapsulation (below)
    }

    // ── RFC 4303 §3.3.3 / §2.2.1: Sequence Number Overflow Handling ──
    if (sa.outboundSeqNum >= SEQ_NUM_MAX) {
      if (sa.esnEnabled) {
        // ESN: roll over low 32 bits, increment high 32 bits
        sa.outboundSeqNumHigh++;
        sa.outboundSeqNum = 0;
        if (sa.outboundSeqNumHigh >= SEQ_NUM_MAX) {
          // Full 64-bit space exhausted — must rekey
          if (this.debugIpsec) {
            Logger.info(this.router.id, 'debug:ipsec',
              `IPSEC: ESN 64-bit sequence number overflow on SA with ${sa.peerIP}, triggering rekey`);
          }
          if (sa.seqOverflowFlag) {
            sa.sendErrors++;
            return null;
          }
        }
      } else {
        // Standard 32-bit: RFC 4301 says MUST generate auditable event
        if (this.debugIpsec) {
          Logger.info(this.router.id, 'debug:ipsec',
            `IPSEC: sequence number overflow on SA with ${sa.peerIP}, triggering rekey`);
        }
        if (sa.seqOverflowFlag) {
          sa.sendErrors++;
          return null;
        }
      }
    }

    sa.pktsEncaps++;

    sa.lastActivityMs = simulationNowMs();
    sa.lastSentMs = sa.lastActivityMs;
    sa.outboundSeqNum++;
    sa.bytesEncaps += innerPkt.totalLength;

    if (this.debugIpsec) {
      Logger.info(this.router.id, 'debug:ipsec',
        `IPSEC(o): sa created, (sa) sa_dest=${sa.peerIP}, spi=${spiHex(sa.spiOut)}, seqnum=${sa.outboundSeqNum}`);
    }

    // ── RFC 4301 §5.1.2: Compute outer header TOS (DSCP+ECN) ──
    const outerTos = this.computeOuterTos(innerPkt, sa);

    // ── RFC 4301 §8.1: Compute outer DF bit ──
    const outerFlags = this.computeOuterFlags(innerPkt, sa);

    /** Helper: create outer IP packet with SA-derived TOS and flags. */
    const makeOuterPkt = (proto: number, payload: ESPPacket | AHPacket | UDPPacket, size: number): IPv4Packet => {
      const pkt = createIPv4Packet(localIP!, new IPAddress(peerAddress(sa.peerIP)), proto, 64, payload, size - IPV4_HEADER_BYTES);
      pkt.tos = outerTos;
      pkt.flags = outerFlags;
      pkt.headerChecksum = computeIPv4Checksum(pkt);
      return pkt;
    };

    // SA Bundle (RFC 4301 §4.5): when both AH and ESP are present,
    // apply ESP first (encryption), then AH (integrity of outer header).
    // Order: inner → ESP encapsulation → AH authentication
    const outerSize = encapsulatedLength(innerPkt.totalLength, encapsulationOf(sa));
    if (sa.hasESP && sa.hasAH) {
      // Step 1: ESP encapsulate
      const espPayload: ESPPacket = {
        type: 'esp',
        spi: sa.spiOut,
        sequenceNumber: sa.outboundSeqNum,
        innerPacket: innerPkt,
      };
      sealAndSignEsp(sa.cryptoKeys, espPayload);
      const espSize = encapsulatedLength(innerPkt.totalLength, { ...encapsulationOf(sa), hasAH: false, natT: false });
      const espPkt = makeOuterPkt(IP_PROTO_ESP, espPayload, espSize);
      // Step 2: AH wrap the ESP packet
      const ahPayload: AHPacket = {
        type: 'ah',
        spi: sa.spiOut,
        sequenceNumber: sa.outboundSeqNum,
        innerPacket: espPkt,
      };
      return makeOuterPkt(IP_PROTO_AH, ahPayload, outerSize);
    } else if (sa.hasESP) {
      const espPayload: ESPPacket = {
        type: 'esp',
        spi: sa.spiOut,
        sequenceNumber: sa.outboundSeqNum,
        innerPacket: innerPkt,
      };
      sealAndSignEsp(sa.cryptoKeys, espPayload);
      // NAT-T: wrap ESP in UDP 4500 (RFC 3948)
      if (sa.natT) {
        const udpPayload: UDPPacket = {
          type: 'udp',
          sourcePort: UDP_PORT_IKE_NAT_T,
          destinationPort: this.translatedPorts.get(sa.peerIP) ?? UDP_PORT_IKE_NAT_T,
          length: outerSize - IPV4_HEADER_BYTES,
          checksum: 0,
          payload: espPayload,
        };
        return makeOuterPkt(IP_PROTO_UDP, udpPayload, outerSize);
      }
      return makeOuterPkt(IP_PROTO_ESP, espPayload, outerSize);
    } else if (sa.hasAH) {
      const ahPayload: AHPacket = {
        type: 'ah',
        spi: sa.spiOut,
        sequenceNumber: sa.outboundSeqNum,
        innerPacket: innerPkt,
      };
      return makeOuterPkt(IP_PROTO_AH, ahPayload, outerSize);
    }
    return null;
  }

  // ── RFC 4301 §5.1.2: DSCP/ECN handling for tunnel header ──────────

  /**
   * Compute the TOS byte for the outer tunnel header per RFC 4301 §5.1.2.
   *   - DSCP (bits 7-2): controlled by SA's dscpEcnConfig
   *   - ECN  (bits 1-0): per RFC 6040
   */
  private computeOuterTos(innerPkt: IPv4Packet, sa: IPSec_SA): number {
    return computeOuterTos(innerPkt.tos, sa.dscpEcnConfig);
  }

  computeOuterTosForPeer(peerIP: string, innerTos: number): number | null {
    const sas = this.ipsecSADB.get(peerIP);
    if (!sas || sas.length === 0) return null;
    return computeOuterTos(innerTos, sas[0].dscpEcnConfig);
  }

  getSADscpConfigForPeer(peerIP: string): import('./IPSecTypes').SADscpEcnConfig | null {
    const sas = this.ipsecSADB.get(peerIP);
    if (!sas || sas.length === 0) return null;
    return sas[0].dscpEcnConfig;
  }

  setSADscpConfigForPeer(peerIP: string, cfg: import('./IPSecTypes').SADscpEcnConfig): boolean {
    const sas = this.ipsecSADB.get(peerIP);
    if (!sas || sas.length === 0) return false;
    for (const sa of sas) sa.dscpEcnConfig = cfg;
    return true;
  }

  private acceptsEcnOnDecap(outerPkt: IPv4Packet, innerPkt: IPv4Packet, sa: IPSec_SA): boolean {
    if (sa.mode !== 'Tunnel') return true;
    const tos = ecnOnDecapsulatedTos(outerPkt.tos, innerPkt.tos, sa.dscpEcnConfig);
    if (tos === null) {
      sa.recvErrors++;
      return false;
    }
    if (tos !== innerPkt.tos) {
      innerPkt.tos = tos;
      innerPkt.headerChecksum = computeIPv4Checksum(innerPkt);
    }
    return true;
  }

  // ── RFC 4301 §8.1: DF bit policy for outer header ─────────────────

  /**
   * Compute the flags field for the outer tunnel header.
   * Controls the DF bit per the SA's dfBitPolicy.
   */
  private computeOuterFlags(innerPkt: IPv4Packet, sa: IPSec_SA): number {
    const innerDf = (innerPkt.flags & 0b010) !== 0;
    switch (sa.dfBitPolicy) {
      case 'set':
        return 0b010;
      case 'clear':
        return 0;
      default:
        return innerDf ? 0b010 : 0;
    }
  }

  // ── RFC 4301 §8.2: Path MTU management ─────────────────────────────

  /**
   * Update the path MTU for an SA, typically called when an ICMP
   * "Fragmentation Needed" (type 3, code 4) is received referencing
   * this SA's outer packets. Per RFC 1191 §6.3.
   */
  updatePathMTU(spi: number, newMTU: number): void {
    const sa = this.spiToSA.get(spi);
    if (!sa) return;

    if (newMTU < 576) newMTU = 576; // RFC 791 minimum
    if (newMTU > 65535) return;

    sa.pathMTU = newMTU;
    sa.ipMTU = largestInnerLength(newMTU, encapsulationOf(sa));
    sa.pathMTULastUpdated = simulationNowMs();

    if (this.debugIpsec) {
      Logger.info(this.router.id, 'debug:ipsec',
        `IPSEC: Path MTU updated for SA ${spiHex(spi)}: pathMTU=${sa.pathMTU} ipMTU=${sa.ipMTU}`);
    }
  }

  /**
   * Age Path MTU values (RFC 1191 §6.3: increase PMTU after timeout).
   * Call periodically (e.g. every 10 minutes). If a PMTU value is older
   * than ageThresholdMs, reset it to DEFAULT_PATH_MTU.
   */
  agePathMTU(ageThresholdMs: number = 600000): void {
    const now = simulationNowMs();
    for (const [, sas] of this.ipsecSADB) {
      for (const sa of sas) {
        if (sa.pathMTU < DEFAULT_PATH_MTU && (now - sa.pathMTULastUpdated) > ageThresholdMs) {
          sa.pathMTU = DEFAULT_PATH_MTU;
          sa.ipMTU = largestInnerLength(DEFAULT_PATH_MTU, encapsulationOf(sa));
          sa.pathMTULastUpdated = now;
        }
      }
    }
  }

  // ── RFC 4301 §7: Fragment Reassembly ─────────────────────────────

  /**
   * Buffer an IP fragment for pre-IPsec reassembly (RFC 4301 §7).
   * In tunnel mode with stateful fragment checking enabled, IP fragments
   * destined for IPsec processing are reassembled BEFORE encryption.
   *
   * Returns the reassembled packet when all fragments are collected,
   * or null if still waiting for more fragments.
   */
  private bufferFragment(pkt: IPv4Packet): IPv4Packet | null {
    const key = fragGroupKey(pkt);
    const mfSet = (pkt.flags & 0b100) !== 0;
    const offsetBytes = pkt.fragmentOffset * 8;
    const headerLen = pkt.ihl * 4;
    const dataLength = pkt.totalLength - headerLen;

    const entry: FragmentEntry = {
      packet: pkt,
      offsetBytes,
      dataLength,
      isLast: !mfSet,
    };

    let group = this.fragBuffer.get(key);
    if (!group) {
      // Enforce maximum tracked fragment groups
      if (this.fragBuffer.size >= MAX_FRAG_GROUPS) {
        // Evict oldest group
        const oldestKey = this.fragBuffer.keys().next().value;
        if (oldestKey !== undefined) {
          const oldest = this.fragBuffer.get(oldestKey);
          if (oldest) this.timers.clear(oldest.timer);
          this.fragBuffer.delete(oldestKey);
        }
      }

      // Start reassembly timer (Phase 4b2-IPSec — via TimerSet).
      const timer = this.timers.setTimeout(() => {
        this.fragBuffer.delete(key);
        this.refreshStats();
        if (this.debugIpsec) {
          Logger.info(this.router.id, 'debug:ipsec',
            `IPSEC: fragment reassembly timeout for group ${key}`);
        }
      }, FRAG_REASSEMBLY_TIMEOUT_MS);

      group = {
        fragments: [],
        totalDataLength: -1,
        timer,
        created: simulationNowMs(),
      };
      this.fragBuffer.set(key, group);
    }

    // Add fragment (avoid duplicates by offset)
    const exists = group.fragments.some(f => f.offsetBytes === offsetBytes);
    if (!exists) {
      group.fragments.push(entry);
    }

    // If this is the last fragment, we now know the total data length
    if (entry.isLast) {
      group.totalDataLength = offsetBytes + dataLength;
    }

    // Check if reassembly is complete
    if (group.totalDataLength < 0) return null; // don't know total yet

    // Sort fragments by offset and check for contiguous coverage
    const sorted = [...group.fragments].sort((a, b) => a.offsetBytes - b.offsetBytes);
    let covered = 0;
    for (const frag of sorted) {
      if (frag.offsetBytes > covered) return null; // gap
      covered = Math.max(covered, frag.offsetBytes + frag.dataLength);
    }

    if (covered < group.totalDataLength) return null; // still incomplete

    // ── Reassembly complete ──
    this.timers.clear(group.timer);
    this.fragBuffer.delete(key);
    this.refreshStats();

    // Use the first fragment's header (offset=0) as the reassembled packet header
    const firstFrag = sorted.find(f => f.offsetBytes === 0);
    if (!firstFrag) return null; // missing first fragment header

    // Build the reassembled packet from the first fragment
    const reassembled: IPv4Packet = {
      ...firstFrag.packet,
      flags: firstFrag.packet.flags & ~0b100, // clear MF
      fragmentOffset: 0,
      totalLength: headerLen + group.totalDataLength,
      headerChecksum: 0,
    };
    reassembled.headerChecksum = computeIPv4Checksum(reassembled);

    if (this.debugIpsec) {
      Logger.info(this.router.id, 'debug:ipsec',
        `IPSEC: reassembled ${sorted.length} fragments, total=${reassembled.totalLength} bytes`);
    }

    return reassembled;
  }

  /**
   * Clear all fragment reassembly state (called on SA teardown or engine reset).
   */
  clearFragmentBuffer(): void {
    for (const [, group] of this.fragBuffer) {
      this.timers.clear(group.timer);
    }
    this.fragBuffer.clear();
    this.refreshStats();
  }

  // ══════════════════════════════════════════════════════════════════
  // Data plane: inbound ESP/AH decapsulation
  // ══════════════════════════════════════════════════════════════════

  processInboundESP(outerPkt: IPv4Packet): IPv4Packet | null {
    const received = outerPkt.payload as ESPPacket;
    if (!received || received.type !== 'esp') return null;
    const known = this.spiToSA.get(received.spi);
    const esp = known === undefined ? received : withDetachedIcv(known.inboundKeys, received);

    // Observability: run the inbound FilterChain in shadow mode so
    // every real ESP packet is recorded on the bus. The chain outcome
    // does NOT affect the data path; that stays governed by the
    // existing imperative checks below.
    this.runInboundChain({
      spi: esp.spi,
      seqNum: esp.sequenceNumber,
      payloadLen: outerPkt.totalLength ?? 0,
      fromIp: outerPkt.sourceIP?.toString() ?? '',
      toIp: outerPkt.destinationIP?.toString() ?? '',
      mode: 'tunnel',
    });

    const sa = this.spiToSA.get(esp.spi);
    if (!sa) {
      Logger.warn(this.router.id, 'ipsec:unknown-spi',
        `${this.router.name}: Unknown inbound ESP SPI ${spiHex(esp.spi)}, dropping`);
      return null;
    }

    // Anti-replay check (RFC 4303)
    if (!this.checkAntiReplay(sa, esp.sequenceNumber)) {
      sa.pktsReplay++;
      sa.recvErrors++;
      Logger.warn(this.router.id, 'ipsec:anti-replay',
        `${this.router.name}: %CRYPTO-4-PKT_REPLAY_ERR replay check failed, spi=${spiHex(esp.spi)}, seq=${esp.sequenceNumber}, peer=${sa.peerIP}`);
      if (this.debugIpsec) {
        Logger.info(this.router.id, 'debug:ipsec',
          `IPSEC(i): anti-replay check FAILED, spi=${spiHex(esp.spi)}, seq=${esp.sequenceNumber}`);
      }
      return null;
    }

    // ESP ICV verification (RFC 4303 §3.4.4). The SA shares KEYMAT with the
    // sender, so a genuine packet's HMAC matches; a tampered inner packet or
    // a key mismatch is dropped. Packets that carry no ICV (no integrity
    // transform, or a transform we don't model) are accepted unchanged.
    const expectedIcv = computeEspIcv(sa.inboundKeys, esp);
    if (expectedIcv !== undefined && esp.icv !== undefined && esp.icv !== expectedIcv) {
      sa.recvErrors++;
      if (this.debugIpsec) {
        Logger.info(this.router.id, 'debug:ipsec',
          `IPSEC(i): ICV verification FAILED, spi=${spiHex(esp.spi)}, seq=${esp.sequenceNumber}`);
      }
      return null;
    }

    // Decrypt (RFC 4303 §3.4.5): rebuild the real inner packet from the
    // ciphertext using the SA's shared encryption key. A decryption failure
    // (corrupt ciphertext / wrong key) drops the packet.
    const inner = openEsp(sa.inboundKeys, esp);
    if (inner === null) {
      sa.recvErrors++;
      if (this.debugIpsec) {
        Logger.info(this.router.id, 'debug:ipsec',
          `IPSEC(i): decryption FAILED, spi=${spiHex(esp.spi)}, seq=${esp.sequenceNumber}`);
      }
      return null;
    }

    sa.pktsDecaps++;

    sa.lastReceivedMs = simulationNowMs();
    if (!isDummyPacket(inner)) sa.lastActivityMs = sa.lastReceivedMs;
    sa.bytesDecaps += (inner?.totalLength || 0);

    if (inner && !this.acceptsEcnOnDecap(outerPkt, inner, sa)) return null;
    if (isDummyPacket(inner)) return null;
    if (sa.checksSource === true && !selectorsCover(mirrorSelectors(sa.trafficSelectors), inner)) { sa.recvErrors++; return null; }
    if (sa.validatesIcmpErrors === true && !reportsProtectedPacket(sa, inner)) { sa.recvErrors++; return null; }

    if (this.debugIpsec) {
      Logger.info(this.router.id, 'debug:ipsec',
        `IPSEC(i): decaps ok, spi=${spiHex(esp.spi)}, seqnum=${esp.sequenceNumber}`);
    }
    return inner;
  }

  processInboundAH(outerPkt: IPv4Packet): IPv4Packet | null {
    const ah = outerPkt.payload as AHPacket;
    if (!ah || ah.type !== 'ah') return null;

    const sa = this.spiToSA.get(ah.spi);
    if (!sa) return null;

    // Anti-replay check
    if (!this.checkAntiReplay(sa, ah.sequenceNumber)) {
      sa.pktsReplay++;
      sa.recvErrors++;
      Logger.warn(this.router.id, 'ipsec:anti-replay',
        `${this.router.name}: %CRYPTO-4-PKT_REPLAY_ERR replay check failed (AH), spi=${spiHex(ah.spi)}, seq=${ah.sequenceNumber}, peer=${sa.peerIP}`);
      return null;
    }

    sa.pktsDecaps++;

    sa.lastActivityMs = simulationNowMs();
    sa.lastReceivedMs = sa.lastActivityMs;
    sa.bytesDecaps += (ah.innerPacket?.totalLength || 0);

    // SA bundle (RFC 4301 §4.5): combined AH+ESP — unwrap both layers here
    // to avoid double anti-replay check on the inner ESP (same SA, same seq num)
    if (ah.innerPacket && ah.innerPacket.protocol === IP_PROTO_ESP) {
      const esp = ah.innerPacket.payload as ESPPacket;
      if (esp && esp.type === 'esp') {
        const espInner = openEsp(sa.inboundKeys, esp);
        if (espInner === null) { sa.recvErrors++; return null; }
        sa.pktsDecaps++;
        sa.lastActivityMs = simulationNowMs();
        sa.lastReceivedMs = sa.lastActivityMs;
        sa.bytesDecaps += (espInner?.totalLength || 0);
        if (espInner && !this.acceptsEcnOnDecap(outerPkt, espInner, sa)) return null;
        return espInner;
      }
    }

    if (ah.innerPacket && !this.acceptsEcnOnDecap(outerPkt, ah.innerPacket, sa)) return null;

    return ah.innerPacket;
  }

  /**
   * RFC 4303 anti-replay window check.
   * Supports window sizes up to 1024 bits using a Uint32Array bitmap.
   * Returns true if the packet is acceptable, false if it's a replay.
   */
  private checkAntiReplay(sa: IPSec_SA, seqNum: number): boolean {
    if (sa.replayWindowSize === 0) return true; // anti-replay disabled
    if (seqNum === 0) return false; // seq 0 is invalid per RFC 4303

    // RFC 4303 §3.4.3: ESN anti-replay uses 64-bit sequence space.
    // The received packet only carries the low 32 bits; the receiver
    // infers the high 32 bits from context (current window position).
    if (sa.esnEnabled) {
      return this.checkAntiReplayESN(sa, seqNum);
    }

    const windowSize = sa.replayWindowSize;
    const bitmap = sa.replayBitmap;
    const lastSeq = sa.replayWindowLastSeq;

    if (seqNum > lastSeq) {
      // New packet ahead of window — slide bitmap forward
      const shift = seqNum - lastSeq;
      if (shift < windowSize) {
        this.bitmapShiftLeft(bitmap, shift);
        this.bitmapSetBit(bitmap, 0); // mark current position
      } else {
        // Completely new window — clear and set bit 0
        bitmap.fill(0);
        this.bitmapSetBit(bitmap, 0);
      }
      sa.replayWindowLastSeq = seqNum;
      return true;
    }

    const diff = lastSeq - seqNum;
    if (diff >= windowSize) {
      // Too old, falls outside the window
      return false;
    }

    // Check if already seen
    if (this.bitmapGetBit(bitmap, diff)) {
      return false; // duplicate
    }

    // Mark as seen
    this.bitmapSetBit(bitmap, diff);
    return true;
  }

  /**
   * RFC 4303 §3.4.3 Appendix A: ESN anti-replay check.
   * The receiver reconstructs the full 64-bit sequence number from the
   * 32-bit value in the packet and the locally tracked high-order bits.
   */
  private checkAntiReplayESN(sa: IPSec_SA, seqLow: number): boolean {
    const windowSize = sa.replayWindowSize;
    const bitmap = sa.replayBitmap;
    const lastSeqLow = sa.replayWindowLastSeq;
    const lastSeqHigh = sa.replayWindowLastSeqHigh;

    // Reconstruct full 64-bit sequence: determine the high 32 bits
    let seqHigh: number;
    if (seqLow >= lastSeqLow) {
      // Same high-order epoch — no wraparound
      seqHigh = lastSeqHigh;
    } else {
      // Low bits wrapped around — the high bits incremented
      seqHigh = lastSeqHigh + 1;
    }

    // Compare 64-bit values using (high, low) tuple
    const isAhead = seqHigh > lastSeqHigh ||
      (seqHigh === lastSeqHigh && seqLow > lastSeqLow);

    if (isAhead) {
      // Advance window — compute shift in 32-bit space (simplified for simulator)
      const shift = seqHigh === lastSeqHigh
        ? seqLow - lastSeqLow
        : seqLow + (SEQ_NUM_MAX - lastSeqLow) + 1;

      if (shift < windowSize) {
        this.bitmapShiftLeft(bitmap, shift);
        this.bitmapSetBit(bitmap, 0);
      } else {
        bitmap.fill(0);
        this.bitmapSetBit(bitmap, 0);
      }
      sa.replayWindowLastSeq = seqLow;
      sa.replayWindowLastSeqHigh = seqHigh;
      return true;
    }

    // Packet is within or behind the window — compute position
    const diff = seqHigh === lastSeqHigh
      ? lastSeqLow - seqLow
      : lastSeqLow + (SEQ_NUM_MAX - seqLow) + 1;

    if (diff >= windowSize) {
      return false; // too old
    }
    if (this.bitmapGetBit(bitmap, diff)) {
      return false; // duplicate
    }
    this.bitmapSetBit(bitmap, diff);
    return true;
  }

  // ── Bitmap helpers for Uint32Array-based anti-replay window ─────

  private bitmapSetBit(bitmap: Uint32Array, bit: number): void {
    const wordIdx = bit >>> 5;     // bit / 32
    const bitIdx  = bit & 0x1f;    // bit % 32
    if (wordIdx < bitmap.length) {
      bitmap[wordIdx] |= (1 << bitIdx);
    }
  }

  private bitmapGetBit(bitmap: Uint32Array, bit: number): boolean {
    const wordIdx = bit >>> 5;
    const bitIdx  = bit & 0x1f;
    if (wordIdx >= bitmap.length) return false;
    return (bitmap[wordIdx] & (1 << bitIdx)) !== 0;
  }

  /**
   * Shift the entire bitmap left by `count` bits (higher indices → lower).
   * Equivalent to sliding the replay window forward.
   */
  private bitmapShiftLeft(bitmap: Uint32Array, count: number): void {
    if (count <= 0) return;
    if (count >= bitmap.length * 32) {
      bitmap.fill(0);
      return;
    }
    const wordShift = count >>> 5;
    const bitShift  = count & 0x1f;

    if (wordShift > 0) {
      // Shift whole words
      for (let i = bitmap.length - 1; i >= 0; i--) {
        bitmap[i] = i >= wordShift ? bitmap[i - wordShift] : 0;
      }
    }
    if (bitShift > 0) {
      // Shift remaining bits within words (MSB direction)
      for (let i = bitmap.length - 1; i >= 0; i--) {
        bitmap[i] = (bitmap[i] << bitShift) | (i > 0 ? (bitmap[i - 1] >>> (32 - bitShift)) : 0);
      }
    }
  }

  // ══════════════════════════════════════════════════════════════════
  // IKE Negotiation (synchronous, direct engine-to-engine)
  // ══════════════════════════════════════════════════════════════════

  /**
   * Initiate IKEv1/IKEv2 tunnel establishment with a peer.
   * Synchronous — completes immediately by directly calling the peer's engine.
   */
  private rsaNonceSeed(initiatorNonce: string, responderNonce: string): string {
    return `rsa-encr:${bytesToHex(sha256(utf8ToBytes(`${initiatorNonce}|${responderNonce}`)))}`;
  }

  private rsaProvider(): IkeRsaProvider | null {
    return this.router._ikeRsaProvider();
  }

  private ikePskProof(psk: string): string {
    if (!psk) return '';
    let h = 0;
    for (let i = 0; i < psk.length; i++) h = (h * 31 + psk.charCodeAt(i)) >>> 0;
    return `psk-${h.toString(16)}`;
  }

  private buildIkeSAStruct(p: {
    peerIP: string; localIP: string; role: 'initiator' | 'responder';
    policy: IkePolicyProposal; lifetime: number; natT: boolean;
    exchangeMode: 'main' | 'aggressive'; entry?: CryptoMapEntry | null;
  }): IKE_SA {
    const now = simulationNowMs();
    const declared = p.entry?.liveness;
    return {
      peerIP: p.peerIP, localIP: p.localIP, status: 'QM_IDLE',
      encryption: p.policy.encryption, hash: p.policy.hash, group: p.policy.group,
      lifetime: p.lifetime, created: now, spi: spiHex(randomSPI()), role: p.role,
      natT: p.natT, dpdEnabled: declared === undefined ? this.dpdConfig !== null : declared !== null, dpd: declared ?? undefined,
      lastDPDActivity: now, dpdTimeouts: 0, exchangeMode: p.exchangeMode,
    };
  }

  private buildIpsecSAStruct(p: {
    peerIP: string; localIP: string; spiIn: number; spiOut: number;
    cryptoKeys: SACryptoKeys; inboundKeys: SACryptoKeys; lifetime: number; lifetimeKB: number;
    mode: 'Tunnel' | 'Transport'; trafficSelectors: SATrafficSelector;
    transforms: string[]; aclName: string; pfsGroup?: string; natT: boolean;
    outIface: string; hasESP: boolean; hasAH: boolean; idleTimeSec?: number; entry?: CryptoMapEntry;
  }): IPSec_SA {
    const now = simulationNowMs();
    const pathMTU = DEFAULT_PATH_MTU;
    return {
      peerIP: p.peerIP, localIP: p.localIP, spiIn: p.spiIn, spiOut: p.spiOut,
      outboundSeqNum: 0, seqOverflowFlag: true,
      replayWindowSize: this.replayCheckingDisabled ? 0 : this.replayWindowSize,
      replayBitmap: createReplayBitmap(this.replayCheckingDisabled ? 0 : this.replayWindowSize),
      replayWindowLastSeq: 0, esnEnabled: this.esnDefault,
      outboundSeqNumHigh: 0, replayWindowLastSeqHigh: 0,
      cryptoKeys: p.cryptoKeys, inboundKeys: p.inboundKeys, created: now,
      lifetime: p.lifetime, lifetimeKB: p.lifetimeKB,
      mode: p.mode, trafficSelectors: p.trafficSelectors,
      statefulFragCheck: p.mode === 'Tunnel' && (p.trafficSelectors.srcPort !== 0 || p.trafficSelectors.dstPort !== 0),
      dfBitPolicy: p.entry?.dfBit ?? this.resolveDfBit(p.outIface), validatesIcmpErrors: p.entry?.validatesIcmpErrors, checksSource: p.entry?.narrowsToAssigned, dscpEcnConfig: defaultDscpEcnConfig(),
      idleTimeSec: p.idleTimeSec ?? this.idleTimeGlobalSec ?? undefined, lastActivityMs: now,
      pathMTU,
      ipMTU: largestInnerLength(pathMTU, {
        keys: p.cryptoKeys, hasESP: p.hasESP, hasAH: p.hasAH, natT: p.natT, transport: p.mode === 'Transport',
      }),
      pathMTULastUpdated: now,
      transforms: p.transforms, aclName: p.aclName,
      pktsEncaps: 0, pktsDecaps: 0, sendErrors: 0, recvErrors: 0,
      pktsReplay: 0, bytesEncaps: 0, bytesDecaps: 0,
      pfsGroup: p.pfsGroup, natT: p.natT, outIface: p.outIface,
      hasESP: p.hasESP, hasAH: p.hasAH,
    };
  }

  private installIpsecSALocal(peerKey: string, sa: IPSec_SA, offer: IkeOfferPart, offered: 'spiIn' | 'spiOut'): void {
    const existing = this.ipsecSADB.get(peerKey) ?? [];
    const succeeds = (old: IPSec_SA): boolean => (offer.rekeyedSpi !== undefined ? old[offered] === offer.rekeyedSpi
      : offer.additionalChild !== true && sameSelectors(old.trafficSelectors, sa.trafficSelectors));
    const kept = existing.filter((old) => !succeeds(old));
    for (const old of existing) if (!kept.includes(old)) this.spiToSA.delete(old.spiIn);
    this.ipsecSADB.set(peerKey, [...kept, sa]);
    this.spiToSA.set(sa.spiIn, sa);
    if (existing.length === 0) this.logSession(peerKey, sa, 'UP  .');
    this.refreshReverseRoutes();
    this.getBus().publish({
      topic: 'ipsec.sa.installed',
      payload: {
        ...this.deviceRef(),
        peerIp: peerKey, spiInbound: sa.spiIn, spiOutbound: sa.spiOut,
        protocol: sa.hasESP ? 'esp' : 'ah',
        mode: sa.mode === 'Tunnel' ? 'tunnel' : 'transport',
        encryption: String((sa as IPSec_SA & { encryption?: string }).encryption ?? ''),
        integrity: String((sa as IPSec_SA & { authentication?: string }).authentication ?? ''),
        lifetimeSec: sa.lifetime, lifetimeKB: sa.lifetimeKB,
      },
    });
  }

  private rejectIke(destIp: string, reason: string, refused?: IkeExchangeMessage, invalidKeGroup?: number): void {
    if (refused === undefined) return;
    this.sendExchange(destIp, {
      header: { ...refused.header, fromInitiator: !refused.header.fromInitiator }, kind: refused.kind, number: refused.number + 1,
      reject: reason, invalidKeGroup, natTraversalPort: refused.natTraversalPort,
    });
  }

  private sendIke(destIp: string, payload: IkeDatagram): boolean {
    return this.router._sendIkeUdp(peerAddress(destIp), payload, this.translatedPorts.get(destIp), this.spokenAddressTowards(destIp));
  }

  private sendExchange(destIp: string, message: Omit<IkeExchangeMessage, 'type' | 'step'>): boolean {
    const datagram: IkeExchangeMessage = { type: 'ike', step: 'exchange', ...message };
    this.traceExchange('Sending', destIp, this.localAddressTowards(destIp), datagram);
    if (message.header.fromInitiator) this.lastRequests.set(destIp, message);
    return this.sendIke(destIp, datagram);
  }

  repeatUnansweredRequest(peerIP: string): boolean {
    const request = this.lastRequests.get(peerIP);
    if (request === undefined || !this.deferredIke.has(peerIP) || this.hasIkeSA(peerIP)) return false;
    if (this.pendingIke.get(peerIP)?.heldEap !== undefined) return true;
    this.sendExchange(peerIP, request);
    return true;
  }

  setSessionLogging(enabled: boolean): void {
    this.sessionLogging = enabled;
  }

  private logSession(peerKey: string, sa: IPSec_SA, state: string): void {
    if (!this.sessionLogging) return;
    const address = peerAddress(peerKey);
    this.cryptoSyslog('notifications', 'SESSION_STATUS', `Crypto tunnel is ${state}  Peer ${address}:${sa.natT ? 4500 : 500}       Id: ${address}`);
  }

  private refusedCertificate(peer: string, certificate: X509Certificate, verdict: VerificationFailure): string {
    if (verdict.reason === 'revoked') {
      this.cryptoSyslog('errors', 'CERTIFICATE_REVOKED',
        `Certificate chain validation has failed. The certificate (SN: ${displayedSerial(certificate.serialNumber)}) is revoked`, 'pki');
    }
    const outcome = verdict.reason === 'crl-stale' ? 'CA request failed!' : verdict.reason === 'bad-signature' ? 'bad signature' : 'certificate invalid';
    this.cryptoSyslog('notifications', 'IKMP_INVAL_CERT', `Certificate received from ${peer} is bad: ${outcome}`);
    return verificationToIkeReason(verdict);
  }

  private peerCertificateRefusal(peer: string, certAuth: IkePeerVerifier, certificate: X509Certificate, authorization?: PeerAuthorization, chain: readonly unknown[] = []): string | null {
    const verdict = certAuth.verifyPeer?.(certificate, authorization, chain as readonly X509Certificate[]) ?? certAuth.verifier.verify(certificate);
    if (verdict.ok === false) return this.refusedCertificate(peer, certificate, verdict);
    if (certAuth.needsAuthorization?.(certificate) === true && authorization?.granted !== true) {
      this.cryptoSyslog('notifications', 'IKMP_INVAL_CERT', `Certificate received from ${peer} is bad: certificate invalid`);
      return 'Certificate not authorized';
    }
    return certAuth.peerAcceptable?.(peer, certificate) ?? null;
  }

  private afterPeerAuthorization(
    certAuth: IkePeerVerifier | null, payload: X509CertPayload | undefined, negotiation: CertificateAuthorizing,
    stillOpen: () => boolean, proceed: () => void,
  ): void {
    const certificate = payload?.cert as X509Certificate | undefined;
    if (certificate === undefined || negotiation.peerAuthorization !== undefined || certAuth?.authorizePeer === undefined
      || certAuth.needsAuthorization?.(certificate) !== true) {
      proceed();
      return;
    }
    if (negotiation.askingAuthorization === true) return;
    negotiation.askingAuthorization = true;
    const settle = (authorization: PeerAuthorization): void => {
      negotiation.peerAuthorization = authorization;
      if (stillOpen()) proceed();
    };
    void certAuth.authorizePeer(certificate).then(settle, () => settle({ granted: false }));
  }

  private cryptoSyslog(severity: 'errors' | 'warnings' | 'notifications' | 'informational', mnemonic: string, text: string, facility = 'crypto'): void {
    (this.router as unknown as { getLoggingConfig?: () => { append: (s: string, t: string, m: string, r?: boolean, mn?: string) => void } | null })
      .getLoggingConfig?.()?.append(severity, facility, text, true, mnemonic);
  }

  private ikeStateName(peerIP: string): string {
    return this.ikeSADB.get(peerIP)?.status ?? this.pendingIke.get(peerIP)?.stage ?? 'MM_NO_STATE';
  }

  private preferredDhGroup(
    version: 1 | 2,
    policies: readonly IkePolicyProposal[],
    proposals: readonly IkeV2ProposalWire[],
  ): number | null {
    const declared = version === 2
      ? proposals.flatMap(p => p.dhGroup)
      : policies.map(p => p.group);
    const wanted = declared.find(group => Number.isFinite(group));
    return wanted === undefined ? null : wanted;
  }

  private dbgPolicyChecks(policies: readonly IkePolicyProposal[], priorityOf: (policy: IkePolicyProposal) => number): void {
    for (const [i, pol] of policies.entries()) {
      this.dbgIsakmp(`ISAKMP:(0): Checking ISAKMP transform ${i + 1} against priority ${priorityOf(pol)} policy`);
      this.dbgPolicyAttributes(pol);
    }
  }

  private dbgPolicyAttributes(pol: IkePolicyProposal): void {
    this.dbgIsakmp(`ISAKMP:      encryption ${ikeEncryptionLabel(pol.encryption)}`);
    const keyLength = ikeKeyLength(pol.encryption);
    if (keyLength) this.dbgIsakmp(`ISAKMP:      keylength of ${keyLength}`);
    this.dbgIsakmp(`ISAKMP:      hash ${pol.hash.toUpperCase()}`);
    this.dbgIsakmp(`ISAKMP:      auth ${pol.auth}`);
    this.dbgIsakmp(`ISAKMP:      default group ${pol.group}`);
  }

  private initiateIkeWire(
    peerIP: string, entry: CryptoMapEntry,
    localIP: string, apparentSrcIP: string, egressIface: string,
    version: 1 | 2, scope: IkeNegotiationScope = 'full', childSelectors?: SATrafficSelector,
    succession: Pick<IkeOfferMessage, 'rekeyedSpi' | 'additionalChild'> = {},
  ): boolean {
    const transforms: IkeTransformProposal[] = this.transformSetsOf(entry, version)
      .map((t) => ({ name: t.name, transforms: t.transforms, mode: t.mode }));
    this.spokenAddresses.set(peerIP, localIP);
    this.attemptedIkeVersion.set(peerIP, version);
    this.attemptedIke.delete(peerIP);
    const policies: IkePolicyProposal[] = this.isakmpPoliciesFor([entry])
      .filter((policy) => entry.versionCertAuth === undefined || (policy.auth === 'rsa-sig') === (entry.versionCertAuth[1] !== undefined))
      .map((p) => ({ priority: p.priority, encryption: p.encryption, hash: p.hash, group: p.group, auth: p.auth, lifetime: p.lifetime }));
    const localEnd = this.localEndOf(localIP, egressIface);
    const ikev2Proposals = this.ikev2ProposalsOffered(entry, localEnd);
    const haveIke = version === 2 ? ikev2Proposals.length > 0 : policies.length > 0;
    if (!haveIke || transforms.length === 0) {
      this.createFailedIKESA(peerIP, 'initiator', 'No local policy/transform');
      return false;
    }
    const myPSK = version === 2
      ? (this.initiatorKeys(peerIP, entry)?.signing ?? '')
      : this.findISAKMPPSK(entry, peerIP, ...this.hostnamesFor(peerIP));
    if (version === 2 && this.profileIsIncomplete(entry)) {
      this.createFailedIKESA(peerIP, 'initiator', 'IKEv2 profile is incomplete: no match statement');
      return false;
    }
    if (version === 2 && !this.profileServesLocalEnd(entry, localEnd)) {
      this.createFailedIKESA(peerIP, 'initiator', 'IKEv2 profile does not match the local address or FVRF');
      return false;
    }
    const eapRefusal = version === 2 ? this.eapInitiationRefusal(entry) : null;
    if (eapRefusal !== null) {
      this.createFailedIKESA(peerIP, 'initiator', eapRefusal);
      return false;
    }
    const { value: identity, kind: identityType } = this.announcedIdentity(entry, version, apparentSrcIP);
    const spiInitIn = randomSPI();
    const offer: IkeOfferMessage = {
      type: 'ike', step: 'offer', version,
      exchangeMode: entry.initiatedExchangeMode ?? entry.exchangeMode ?? (this.aggressiveMode || entry.managedBy === 'ezvpn' ? 'aggressive' : 'main'),
      initiatorSpi: randomIkeSpi(), identity, identityType,
      destination: peerIP,
      natSource: apparentSrcIP,
      pskProof: this.ikePskProof(myPSK),
      policies, ikev2Proposals, transforms,
      pfsGroup: entry.pfsGroup === '' ? undefined : entry.pfsGroup,
      lifetimeSec: entry.saLifetimeSeconds ?? this.globalSALifetimeSeconds,
      lifetimeKB: entry.saLifetimeKilobytes ?? this.globalSALifetimeKB,
      ipsecSpiIn: spiInitIn,
      natTHint: this.natTraversalDecision(apparentSrcIP !== localIP, [entry]), natTRefused: entry.natTDisabled,
      ppkIdentity: entry.ppk && entry.ppk.mode !== 'disable' && entry.ppk.secret.length > 0 ? entry.ppk.identity : undefined,
      trafficSelectors: childSelectors ?? this.selectorsForEntry(entry), ...succession,
      configRequest: this.configRequests.get(peerIP)
        ?? (this.mapClientPolicies.get(this.ifaceCryptoMap.get(egressIface) ?? '')?.initiate ? { wantAddress: true } : undefined),
    };
    const certAuth = this.certAuthOf(entry, version);
    const eap = version === 2 ? this.eapInitiatorOf(entry, peerIP, identity) : undefined;
    if (eap !== undefined) {
      offer.authMode = 'eap';
    } else if (certAuth) {
      offer.authMode = 'x509';
      offer.certPayload = {
        cert: certAuth.localCert,
        authSignature: PkiKeyPair.sign(certAuth.localKey, `${apparentSrcIP}|${peerIP}|${offer.initiatorSpi}`),
        ...(certAuth.localChain === undefined ? {} : { chain: certAuth.localChain }),
      };
    }
    let rsaNonce: string | undefined;
    if (version === 1 && policies[0]?.auth === 'rsa-encr') {
      const provider = this.rsaProvider();
      if (!provider?.privateKey()) {
        this.createFailedIKESA(peerIP, 'initiator', 'RSA key pair not found');
        return false;
      }
      const peerKey = provider.peerPublicKey(peerIP, this.hostnamesFor(peerIP));
      if (!peerKey) {
        this.createFailedIKESA(peerIP, 'initiator', 'RSA public key of the peer not found');
        return false;
      }
      rsaNonce = bytesToHex(systemRandom(16));
      offer.authMode = 'rsa-encr';
      offer.policies = offer.policies.filter((p) => p.auth === 'rsa-encr');
      offer.rsaNonce = bytesToHex(rsaEncryptPkcs1(peerKey, hexToBytes(rsaNonce)));
    }
    const pending: InitiatorNegotiation = {
      entry, egressIface, localIP, apparentSrcIP, spiInitIn, offer, rsaNonce, scope, psk: myPSK,
      stage: offer.exchangeMode === 'aggressive' ? 'AG_INIT_EXCH' : 'MM_NO_STATE',
      responderSpi: UNSET_SPI, messageId: 0, natT: false, dhSecret: null, answered: false, over: false,
      eap,
    };
    this.pendingIke.set(peerIP, pending);
    this.attemptedIke.set(peerIP, pending);
    this.childFailures.delete(peerIP);

    const reusable = scope === 'ike' ? undefined : this.ikeContexts.get(peerIP);
    if (reusable !== undefined && reusable.version === version && this.hasIkeSA(peerIP)) {
      this.openChildExchange(peerIP, pending, reusable);
    } else if (!this.openIkeExchange(peerIP, pending)) {
      this.pendingIke.delete(peerIP);
      return false;
    }
    return this.negotiationOutcome(peerIP, pending);
  }

  private negotiationOutcome(peerIP: string, pending: InitiatorNegotiation): boolean {
    const up = this.hasIkeSA(peerIP);
    if (!pending.over && pending.answered) {
      this.deferredIke.add(peerIP);
      return false;
    }
    if (this.pendingIke.get(peerIP) === pending) this.pendingIke.delete(peerIP);
    if (up && pending.over) return true;
    if (!pending.answered) {
      this.dbgIsakmp(`ISAKMP:(0): retransmitting phase 1 ${pending.stage}...`);
      if (up) this.clearSAsForPeer(peerIP, 'lifetime');
      this.createFailedIKESA(peerIP, 'initiator', 'IKE negotiation failed', pending.stage);
    }
    return false;
  }

  private policyProposals(end: Ikev2LocalEnd): IKEv2Proposal[] | null {
    const complete = [...this.ikev2Policies.values()].filter((policy) => policy.localMatches !== undefined && policy.proposalNames.length > 0);
    if (complete.length === 0) return null;
    return (bestLocalMatch(complete, end)?.proposalNames ?? [])
      .map((name) => this.ikev2Proposals.get(name)).filter((proposal) => proposal !== undefined);
  }

  private ikev2ProposalsOffered(entry: CryptoMapEntry, end: Ikev2LocalEnd): IkeV2ProposalWire[] {
    const selected = entry.ikev2ProposalNames === undefined ? this.policyProposals(end) : null;
    const own = this.ikev2Proposals.get(entry.ikev2ProfileName ?? '');
    const referenced = entry.ikev2ProposalNames;
    const named = [...this.ikev2Policies.values()].flatMap((policy) => policy.proposalNames ?? []);
    const offered = own ? [own] : named.map((name) => this.ikev2Proposals.get(name)).filter((p): p is IKEv2Proposal => p !== undefined);
    return (selected ?? (offered.length > 0 && referenced === undefined ? offered : this.ikev2ProposalsAmong(referenced)))
      .map((p) => ({ name: p.name, encryption: [...p.encryption], integrity: [...p.integrity], dhGroup: [...p.dhGroup], prf: [...(p.prf ?? [])] }));
  }

  private ikev2ProposalsAmong(names: readonly string[] | undefined): IKEv2Proposal[] {
    return [...this.ikev2Proposals.values()].filter((proposal) => names === undefined || names.includes(proposal.name));
  }

  private initiatorHeader(pending: InitiatorNegotiation, messageId = pending.messageId): IkeHeader {
    return {
      version: pending.offer.version, initiatorSpi: pending.offer.initiatorSpi, responderSpi: pending.responderSpi,
      messageId, fromInitiator: true,
    };
  }

  private openIkeExchange(peerIP: string, pending: InitiatorNegotiation): boolean {
    const { offer } = pending;
    this.dbgIsakmp(`ISAKMP:(0): SA request profile is (NULL)`);
    this.dbgIsakmp(`ISAKMP: Created a peer struct for ${peerIP}, peer port 500`);
    if (offer.version === 2) {
      const group = this.preferredDhGroup(2, [], offer.ikev2Proposals ?? []);
      return this.openSaInit(peerIP, pending, group);
    }
    const opening: IkeOfferPart = {
      version: 1, exchangeMode: offer.exchangeMode, policies: offer.policies, destination: offer.destination,
      authMode: offer.authMode, natTHint: offer.natTHint, natTRefused: offer.natTRefused,
    };
    const vendorIds = [VENDOR_ID.natTraversal, VENDOR_ID.deadPeerDetection];
    if (offer.exchangeMode === 'main') {
      this.dbgIsakmp(`ISAKMP:(0): beginning Main Mode exchange`);
      this.sendExchange(peerIP, { header: this.initiatorHeader(pending), kind: 'main', number: 1, offer: opening, vendorIds });
      return true;
    }
    if (!this.agreeOnGroup(peerIP, pending, this.preferredDhGroup(1, offer.policies, []))) return false;
    this.dbgIsakmp(`ISAKMP:(0): beginning Aggressive Mode exchange`);
    this.sendExchange(peerIP, {
      header: this.initiatorHeader(pending), kind: 'aggressive', number: 1, vendorIds,
      offer: { ...opening, keyExchange: offer.keyExchange, identity: offer.identity, identityType: offer.identityType, natSource: offer.natSource },
    });
    return true;
  }

  private agreeOnGroup(peerIP: string, pending: InitiatorNegotiation, group: number | null): boolean {
    if (group === null) return true;
    const exchange = generateIkeKeyShare(group);
    if (exchange === null) {
      this.abandonNegotiation(peerIP, pending, `Unimplemented DH group ${group}`);
      return false;
    }
    pending.keyPair = exchange.pair;
    pending.offer.keyExchange = exchange.payload;
    return true;
  }

  private openSaInit(peerIP: string, pending: InitiatorNegotiation, group: number | null): boolean {
    const { offer } = pending;
    if (!this.agreeOnGroup(peerIP, pending, group)) return false;
    this.sendExchange(peerIP, {
      header: this.initiatorHeader(pending, 0), kind: 'sa-init', number: 1,
      offer: {
        version: 2, ikev2Proposals: offer.ikev2Proposals, keyExchange: offer.keyExchange, destination: offer.destination,
        natSource: offer.natSource, natTHint: offer.natTHint, natTRefused: offer.natTRefused, authMode: offer.authMode,
      },
    });
    return true;
  }

  private abandonNegotiation(peerIP: string, pending: InitiatorNegotiation, reason: string): void {
    pending.over = true;
    this.createFailedIKESA(peerIP, 'initiator', reason, pending.stage);
    this.settleIke(peerIP, false);
  }

  private childOffer(pending: InitiatorNegotiation, pfs: boolean): IkeOfferPart {
    const { offer } = pending;
    let keyExchange: IkeKeyExchangePayload | undefined;
    const group = pfs ? dhGroupNumber(offer.pfsGroup) : null;
    if (group !== null) {
      const share = generateIkeKeyShare(group);
      pending.childKeyPair = share?.pair;
      keyExchange = share?.payload;
    }
    return {
      transforms: offer.transforms, pfsGroup: offer.pfsGroup, lifetimeSec: offer.lifetimeSec, lifetimeKB: offer.lifetimeKB,
      ipsecSpiIn: offer.ipsecSpiIn, rekeyedSpi: offer.rekeyedSpi, additionalChild: offer.additionalChild,
      trafficSelectors: offer.trafficSelectors, keyExchange,
    };
  }

  private openChildExchange(peerIP: string, pending: InitiatorNegotiation, context: IkeContext): void {
    pending.offer.initiatorSpi = context.initiatorSpi;
    pending.responderSpi = context.responderSpi;
    pending.dhSecret = context.dhSecret;
    pending.psk = context.psk;
    pending.natT = context.natT;
    pending.offer.ppkIdentity = undefined;
    const kind = context.version === 1 ? 'quick' : 'create-child-sa';
    if (context.version === 1) this.dbgIsakmp(`ISAKMP:(1001): beginning Quick Mode exchange, M-ID of ${context.nextMessageId}`);
    this.sendExchange(peerIP, {
      header: this.contextHeader(context), kind, number: 1, offer: this.childOffer(pending, true),
      natTraversalPort: context.natT,
    });
  }

  private contextHeader(context: IkeContext): IkeHeader {
    const messageId = context.version === 1 ? randomSPI() : context.nextMessageId++;
    return {
      version: context.version, initiatorSpi: context.initiatorSpi, responderSpi: context.responderSpi,
      messageId, fromInitiator: context.weInitiated,
    };
  }

  private handleIkeMessage(srcIp: string, dstIp: string, msg: IkeExchangeMessage): void {
    this.traceExchange('Received', srcIp, dstIp, msg);
    if (msg.offer !== undefined || (msg.eap !== undefined && msg.header.fromInitiator)) this.answerExchange(srcIp, dstIp, msg);
    else if (msg.kind !== 'quick' || msg.number !== 3) this.continueExchange(srcIp, dstIp, msg);
  }

  private continueExchange(srcIp: string, dstIp: string, msg: IkeExchangeMessage): void {
    const pending = this.pendingIke.get(srcIp);
    if (pending === undefined || pending.over) return;
    pending.answered = true;
    if (msg.eap !== undefined) {
      const profile = this.ikev2ProfileOf(pending.entry);
      const verifier = pending.entry.eapClient !== undefined || profile === undefined || msg.certPayload === undefined ? null
        : this.serverVerifierOf(profile, msg.certPayload.cert as X509Certificate);
      this.afterPeerAuthorization(verifier, msg.certPayload, pending, () => !pending.over, () => this.continueEap(srcIp, pending, msg));
      if (msg.reject === undefined || pending.over) return;
    }
    if (msg.reject !== undefined) {
      this.refusedByPeer(srcIp, pending, msg);
      return;
    }
    const accept = msg.accept ?? {};
    this.afterPeerAuthorization(pending.offer.authMode === 'eap' ? null : this.peerVerifierOf(pending.entry, accept.certPayload?.cert as X509Certificate | undefined, pending.offer.version), accept.certPayload, pending, () => !pending.over,
      () => this.continueInitiator(srcIp, pending, msg, accept));
  }

  private continueInitiator(srcIp: string, pending: InitiatorNegotiation, msg: IkeExchangeMessage, accept: IkeAcceptPart): void {
    if (msg.kind === 'transaction') this.continueTransaction(srcIp, pending, msg, accept);
    else if (msg.kind === 'main') this.continueMainMode(srcIp, pending, msg, accept);
    else if (msg.kind === 'aggressive') this.continueAggressiveMode(srcIp, pending, msg, accept);
    else if (msg.kind === 'sa-init') this.continueSaInit(srcIp, pending, msg, accept);
    else if (msg.kind === 'auth') this.continueAuth(srcIp, pending, accept);
    else if (msg.rekeyIke === true) this.completeIkeRekey(srcIp, pending, accept);
    else this.completeChild(srcIp, pending, msg, accept);
  }

  private refusedByPeer(srcIp: string, pending: InitiatorNegotiation, msg: IkeExchangeMessage): void {
    const reason = msg.reject ?? '';
    if (msg.kind === 'sa-init' && msg.invalidKeGroup !== undefined && pending.offer.keyExchange?.group !== msg.invalidKeGroup) {
      this.openSaInit(srcIp, pending, msg.invalidKeGroup);
      return;
    }
    if (msg.kind === 'quick' || msg.kind === 'create-child-sa') {
      this.recordChildFailure(srcIp, reason);
      pending.over = true;
      this.settleIke(srcIp, false);
      return;
    }
    if (pending.offer.version === 1 && msg.number <= 2) {
      this.dbgIsakmp(`ISAKMP:(0): processing NOTIFY PROPOSAL_NOT_CHOSEN protocol 1`);
      this.cryptoSyslog('informational', 'IKMP_MODE_FAILURE', `Processing of Informational mode failed with peer at ${srcIp}`);
    }
    this.forgetIkeSA(srcIp);
    this.abandonNegotiation(srcIp, pending, reason);
  }

  private forgetIkeSA(peerIP: string): void {
    if (this.pendingIke.get(peerIP)?.scope === 'ike') return;
    this.ikeContexts.delete(peerIP);
    this.ikeSADB.delete(peerIP);
    this.ikev2SADB.delete(peerIP);
  }

  private agreeOnSecret(srcIp: string, pending: InitiatorNegotiation, accept: IkeAcceptPart): boolean {
    if (pending.keyPair === undefined) return true;
    pending.dhSecret = ikeSharedSecret(pending.keyPair, accept.keyExchange);
    if (pending.dhSecret === null) {
      this.abandonNegotiation(srcIp, pending, 'INVALID_KE_PAYLOAD');
      return false;
    }
    return true;
  }

  private continueMainMode(srcIp: string, pending: InitiatorNegotiation, msg: IkeExchangeMessage, accept: IkeAcceptPart): void {
    const { offer } = pending;
    pending.responderSpi = msg.header.responderSpi;
    if (msg.number === 2) {
      pending.chosenPolicy = accept.chosenPolicy;
      pending.ikeLifetimeSec = accept.ikeLifetimeSec;
      this.dbgIsakmp(`ISAKMP:(0): Processing SA payload.  message ID = 0`);
      if (accept.chosenPolicy) this.dbgPolicyChecks([accept.chosenPolicy], (policy) => policy.priority);
      this.dbgIsakmp(`ISAKMP:(0): atts are acceptable. Next payload is 0`);
      this.dbgIsakmp(`ISAKMP:(1001): Old State = IKE_I_MM_NO_STATE  New State = IKE_I_MM_SA_SETUP`);
      pending.stage = 'MM_SA_SETUP';
      if (!this.agreeOnGroup(srcIp, pending, accept.chosenPolicy?.group ?? null)) return;
      this.sendExchange(srcIp, {
        header: this.initiatorHeader(pending), kind: 'main', number: 3,
        offer: { keyExchange: offer.keyExchange, natSource: offer.natSource, rsaNonce: offer.rsaNonce },
      });
      return;
    }
    if (msg.number === 4) {
      if (!this.agreeOnSecret(srcIp, pending, accept)) return;
      pending.natT = accept.natT === true;
      this.dbgIsakmp(`ISAKMP:(1001): processing KE payload`);
      this.dbgIsakmp(`ISAKMP:(1001): processing NONCE payload`);
      this.dbgIsakmp(`ISAKMP:(1001): SKEYID state generated`);
      this.dbgIsakmp(`ISAKMP:(1001): Old State = IKE_I_MM_SA_SETUP  New State = IKE_I_MM_KEY_EXCH`);
      pending.stage = 'MM_KEY_EXCH';
      this.sendExchange(srcIp, {
        header: this.initiatorHeader(pending), kind: 'main', number: 5, natTraversalPort: pending.natT,
        offer: { identity: offer.identity, identityType: offer.identityType, pskProof: offer.pskProof, certPayload: offer.certPayload, configRequest: offer.configRequest },
      });
      return;
    }
    if (!this.peerAuthenticated(srcIp, pending, accept)) return;
    this.dbgIsakmp(`ISAKMP:(1001): SA has been authenticated with ${srcIp}`);
    this.dbgIsakmp(`ISAKMP:(1001): Old State = IKE_I_MM_KEY_EXCH  New State = IKE_P1_COMPLETE, QM_IDLE`);
    this.phaseOneComplete(srcIp, pending);
  }

  private continueAggressiveMode(srcIp: string, pending: InitiatorNegotiation, msg: IkeExchangeMessage, accept: IkeAcceptPart): void {
    const { offer } = pending;
    pending.responderSpi = msg.header.responderSpi;
    pending.chosenPolicy = accept.chosenPolicy;
    pending.ikeLifetimeSec = accept.ikeLifetimeSec;
    pending.natT = accept.natT === true;
    this.dbgIsakmp(`ISAKMP:(0): atts are acceptable. Next payload is 0`);
    if (!this.agreeOnSecret(srcIp, pending, accept)) return;
    this.dbgIsakmp(`ISAKMP:(1001): processing KE payload`);
    this.dbgIsakmp(`ISAKMP:(1001): processing NONCE payload`);
    this.dbgIsakmp(`ISAKMP:(1001): SKEYID state generated`);
    if (!this.peerAuthenticated(srcIp, pending, accept)) return;
    this.dbgIsakmp(`ISAKMP:(1001): SA has been authenticated with ${srcIp}`);
    this.sendExchange(srcIp, {
      header: this.initiatorHeader(pending), kind: 'aggressive', number: 3, natTraversalPort: pending.natT,
      offer: { pskProof: offer.pskProof, certPayload: offer.certPayload, configRequest: offer.configRequest, rsaNonce: offer.rsaNonce },
    });
    if (!pending.over) this.phaseOneComplete(srcIp, pending);
  }

  private phaseOneComplete(srcIp: string, pending: InitiatorNegotiation): void {
    const request = pending.offer.configRequest;
    if (request === undefined || pending.scope === 'ike') {
      this.installInitiatorIke(srcIp, pending);
      this.negotiateChildAfterIke(srcIp, pending);
      return;
    }
    if (request.identity === undefined) this.requestConfiguration(srcIp, pending);
  }

  private requestConfiguration(srcIp: string, pending: InitiatorNegotiation): void {
    pending.stage = 'CONF_ADDR';
    this.sendExchange(srcIp, {
      header: this.initiatorHeader(pending, randomSPI()), kind: 'transaction', number: 5, natTraversalPort: pending.natT,
      offer: { configRequest: pending.offer.configRequest },
    });
  }

  private continueTransaction(srcIp: string, pending: InitiatorNegotiation, msg: IkeExchangeMessage, accept: IkeAcceptPart): void {
    if (msg.number === 1) {
      pending.stage = 'CONF_XAUTH';
      this.sendExchange(srcIp, {
        header: { ...msg.header, fromInitiator: true }, kind: 'transaction', number: 2, natTraversalPort: pending.natT,
        offer: { configRequest: pending.offer.configRequest },
      });
      return;
    }
    if (msg.number === 3) {
      this.sendExchange(srcIp, { header: { ...msg.header, fromInitiator: true }, kind: 'transaction', number: 4, natTraversalPort: pending.natT, offer: {} });
      if (pending.offer.configRequest?.wantAddress === true) {
        this.requestConfiguration(srcIp, pending);
        return;
      }
    } else if (accept.configReply) this.configReplies.set(srcIp, accept.configReply);
    this.installInitiatorIke(srcIp, pending);
    this.negotiateChildAfterIke(srcIp, pending);
  }

  private negotiateChildAfterIke(srcIp: string, pending: InitiatorNegotiation): void {
    if (pending.scope === 'ike') {
      pending.over = true;
      this.settleIke(srcIp, true);
      return;
    }
    this.dbgIsakmp(`ISAKMP:(1001): beginning Quick Mode exchange, M-ID of ${randomSPI()}`);
    const assigned = pending.entry.offersAssignedSource === true ? this.configReplies.get(srcIp)?.address : undefined;
    if (assigned !== undefined) pending.offer.trafficSelectors = { ...pending.offer.trafficSelectors, srcAddress: assigned, srcWildcard: '' };
    this.sendExchange(srcIp, {
      header: this.initiatorHeader(pending, randomSPI()), kind: 'quick', number: 1, natTraversalPort: pending.natT,
      offer: this.childOffer(pending, true),
    });
  }

  private installInitiatorIke(srcIp: string, pending: InitiatorNegotiation): void {
    const policy = pending.chosenPolicy;
    if (policy === undefined) return;
    this.ikeSADB.set(srcIp, this.buildIkeSAStruct({
      peerIP: srcIp, localIP: pending.localIP, role: 'initiator', policy,
      lifetime: pending.ikeLifetimeSec ?? policy.lifetime, natT: pending.natT, exchangeMode: pending.offer.exchangeMode, entry: pending.entry,
    }));
    this.ikeUp(srcIp, pending.localIP, pending.ikeLifetimeSec ?? policy.lifetime, {
      version: 1, initiatorSpi: pending.offer.initiatorSpi, responderSpi: pending.responderSpi, weInitiated: true,
      psk: pending.psk, dhSecret: pending.dhSecret, natT: pending.natT, natHere: pending.natT, localIP: pending.localIP, nextMessageId: 1,
      entry: pending.entry, identity: srcIp,
    });
  }

  private ikeUp(peerIP: string, localIP: string, lifetimeSec: number, context: IkeContext): void {
    this.peerBySpi.set(context.initiatorSpi, peerIP);
    this.ikeContexts.set(peerIP, context);
    if (!this.sessionStarts.has(peerIP)) this.sessionStarts.set(peerIP, simulationNowMs());
    if (context.entry) this.negotiatedEntries.set(peerIP, context.entry);
    context.entry?.peerList?.heardFrom(peerIP);
    if (context.natT) this.rearmNatTKeepalive(peerIP, context.version);
    this.getBus().publish({
      topic: 'ipsec.ike.sa-installed',
      payload: { ...this.deviceRef(), peerIp: peerIP, localIp: localIP, version: context.version, lifetimeSec,
        spiInitiator: context.initiatorSpi, spiResponder: context.responderSpi, weInitiated: context.weInitiated, natTraversal: context.natT,
      },
    });
  }

  private continueSaInit(srcIp: string, pending: InitiatorNegotiation, msg: IkeExchangeMessage, accept: IkeAcceptPart): void {
    const { offer } = pending;
    pending.responderSpi = msg.header.responderSpi;
    pending.chosenIkev2 = accept.chosenIkev2;
    pending.natT = accept.natT === true;
    if (!this.agreeOnSecret(srcIp, pending, accept)) return;
    pending.stage = 'MM_KEY_EXCH';
    pending.messageId = 1;
    const child = this.childOffer(pending, false);
    this.sendExchange(srcIp, {
      header: this.initiatorHeader(pending), kind: 'auth', number: 3, natTraversalPort: pending.natT,
      offer: {
        ...child, identity: offer.identity, identityType: offer.identityType, pskProof: offer.pskProof, authMode: offer.authMode, certPayload: offer.certPayload,
        configRequest: offer.configRequest, ppkIdentity: offer.ppkIdentity,
      },
    });
  }

  private continueEap(srcIp: string, pending: InitiatorNegotiation, msg: IkeExchangeMessage): void {
    const { eap } = pending;
    if (eap === undefined || msg.eap === undefined || pending.heldEap !== undefined) return;
    if (pending.serverAuthenticated !== true) {
      const refusal = this.eapServerRefusal(eap, msg.certPayload, `${pending.offer.initiatorSpi}|${pending.responderSpi}`, pending.peerAuthorization);
      if (refusal !== null) {
        this.abandonNegotiation(srcIp, pending, refusal);
        return;
      }
      pending.serverAuthenticated = true;
      pending.serverCertificate = msg.certPayload?.cert as X509Certificate | undefined;
    }
    const request = hexToBytes(msg.eap);
    const seen = decodeEapPacket(request);
    if (seen?.code === 'success' && pending.eapSucceeded === true) {
      pending.messageId++;
      this.sendExchange(srcIp, {
        header: this.initiatorHeader(pending), kind: 'auth', number: msg.number + 1, natTraversalPort: pending.natT, offer: {},
      });
      return;
    }
    const proceed = seen?.eapType === undefined || eap.onRequest === undefined
      || eap.onRequest({ eapType: seen.eapType, identifier: seen.identifier, mschapv2Data: seen.mschapv2Data });
    if (!proceed) {
      this.abandonNegotiation(srcIp, pending, 'EAP method failed');
      return;
    }
    if (msg.reject !== undefined) return;
    if (seen?.eapType === 'identity') pending.identityRequested = true;
    pending.eapPeer ??= eap.openPeer(pending.identityRequested === true);
    if (pending.eapPeer === null) {
      this.holdForCredentials(pending, msg);
      return;
    }
    const answer = pending.eapPeer.handle(request);
    if (answer.result === 'success') pending.eapSucceeded = true;
    pending.messageId++;
    this.sendExchange(srcIp, {
      header: this.initiatorHeader(pending), kind: 'auth', number: msg.number + 1, natTraversalPort: pending.natT, eap: bytesToHex(answer.next),
    });
  }

  private holdForCredentials(pending: InitiatorNegotiation, msg: IkeExchangeMessage): void {
    pending.heldEap = msg;
    this.cryptoSyslog('notifications', 'IKEV2', `Enter the command "crypto eap credentials ${pending.entry.ikev2ProfileName ?? ''}"`);
  }

  private eapServerRefusal(
    eap: EapInitiator, payload: X509CertPayload | undefined, signedInput: string, authorization: PeerAuthorization | undefined,
  ): string | null {
    if (eap.verifyServer === undefined) return null;
    if (payload === undefined) return 'Certificate unknown';
    const refusal = eap.verifyServer(payload.cert, authorization);
    if (refusal !== null) return refusal;
    const certificate = payload.cert as X509Certificate;
    return PkiKeyPair.verify(certificate.publicKey, signedInput, payload.authSignature)
      ? null : 'Certificate signature invalid';
  }

  private continueAuth(srcIp: string, pending: InitiatorNegotiation, accept: IkeAcceptPart): void {
    if (!this.peerAuthenticated(srcIp, pending, accept)) return;
    const ppkPolicy = pending.entry.ppk;
    if (ppkPolicy?.mode === 'require' && accept.ppkUsed !== true) {
      this.abandonNegotiation(srcIp, pending, 'AUTHENTICATION_FAILED');
      return;
    }
    const chosen = pending.chosenIkev2;
    if (chosen === undefined) return;
    const dpd = this.resolveIkev2Dpd(pending.entry);
    const lifetime = this.resolveIkev2Lifetime(pending.entry, ownProposalBehind(chosen, pending.offer.ikev2Proposals ?? [])?.name);
    this.ikev2SADB.set(srcIp, {
      peerIP: srcIp, localIP: pending.localIP, fvrf: this.localEndOf(pending.localIP, pending.egressIface).fvrf ?? undefined, status: 'READY',
      spiLocal: pending.offer.initiatorSpi, spiRemote: pending.responderSpi, role: 'Initiator',
      proposalUsed: chosen.propName, encryptionUsed: chosen.enc,
      integrityUsed: chosen.int, prfUsed: chosen.prf, dhGroupUsed: chosen.grp,
      created: simulationNowMs(), natT: pending.natT, lifetime,
      dpdEnabled: dpd !== undefined, dpd,
      lastDPDActivity: simulationNowMs(), dpdTimeouts: 0,
    });
    if (accept.configReply) this.configReplies.set(srcIp, accept.configReply);
    this.ikeUp(srcIp, pending.localIP, lifetime, {
      version: 2, initiatorSpi: pending.offer.initiatorSpi, responderSpi: pending.responderSpi, weInitiated: true,
      psk: pending.psk, dhSecret: pending.dhSecret, natT: pending.natT, natHere: pending.natT, localIP: pending.localIP, nextMessageId: pending.messageId + 1,
      entry: pending.entry, identity: srcIp,
      ...(pending.eap === undefined ? {} : { eap: { proves: 'local' as const, serverSigns: pending.eap.verifyServer !== undefined } }),
      ...(this.ikev2ProfileOf(pending.entry)?.remoteIdentities ? { localId: pending.offer.identity, remoteId: accept.responderIdentity } : {}),
      ppkSecret: accept.ppkUsed === true ? ppkPolicy?.secret : undefined,
    });
    if (accept.childRejected !== undefined) {
      this.recordChildFailure(srcIp, accept.childRejected);
      pending.over = true;
      this.settleIke(srcIp, true);
      return;
    }
    this.installInitiatorChild(srcIp, pending, accept);
  }

  private peerAuthenticated(srcIp: string, pending: InitiatorNegotiation, accept: IkeAcceptPart): boolean {
    const refusal = this.peerProofRefusal(srcIp, pending, accept);
    if (refusal === null) return true;
    this.abandonNegotiation(srcIp, pending, refusal);
    return false;
  }

  private peerProofRefusal(srcIp: string, pending: InitiatorNegotiation, accept: IkeAcceptPart): string | null {
    const isV2 = pending.offer.version === 2;
    if (isV2 && !this.profileMatches(pending.entry, ikev2IdentityOf(accept.responderIdentity ?? srcIp, accept.responderIdentityType),
      pending.serverCertificate ?? accept.certPayload?.cert as X509Certificate | undefined)) return 'Peer ID mismatch';
    if (pending.rsaNonce !== undefined) {
      const own = this.rsaProvider()?.privateKey();
      const clear = own && accept.rsaNonce ? rsaDecryptPkcs1(own, hexToBytes(accept.rsaNonce)) : null;
      if (clear === null) return 'RSA nonce decryption failed';
      const seed = this.rsaNonceSeed(pending.rsaNonce, bytesToHex(clear));
      if (this.ikePskProof(seed) !== accept.pskProof) return 'RSA nonce decryption failed';
      pending.psk = seed;
      return null;
    }
    const signed = `${pending.responderSpi}|${pending.offer.initiatorSpi}`;
    const { eap } = pending;
    if (eap !== undefined) {
      if (pending.eapSucceeded !== true || pending.serverAuthenticated !== true) return 'AUTHENTICATION_FAILED';
      if (accept.certPayload !== undefined && !PkiKeyPair.verify((accept.certPayload.cert as X509Certificate).publicKey,
        signed, accept.certPayload.authSignature)) return 'Certificate signature invalid';
      const keys = this.initiatorKeysOrOwnAddress(srcIp, pending);
      if (eap.verifyServer === undefined && (!keys?.verifying || this.ikePskProof(keys.verifying) !== accept.pskProof)) return 'PSK mismatch';
      pending.psk = eap.verifyServer === undefined && keys?.verifying ? sharedKeySeed(keys.signing, keys.verifying) : CERTIFICATE_KEY_SEED;
      return null;
    }
    if (isV2 ? this.declaresMethods(pending.entry) : this.programmedByIos(pending.entry)) return this.responderProofRefusal(srcIp, pending, accept, signed);
    const certAuth = this.certAuthOf(pending.entry, pending.offer.version);
    if (certAuth) {
      if (!accept.certPayload) return 'Certificate unknown';
      const peerCert = accept.certPayload.cert as X509Certificate;
      const unwanted = this.peerCertificateRefusal(srcIp, certAuth, peerCert, pending.peerAuthorization, accept.certPayload.chain);
      if (unwanted !== null) return unwanted;
      if (!PkiKeyPair.verify(peerCert.publicKey, signed, accept.certPayload.authSignature)) return 'Certificate signature invalid';
      const localVerdict = certAuth.verifier.verify(certAuth.localCert);
      if (!localVerdict.ok) return verificationToIkeReason(localVerdict);
      pending.psk = CERTIFICATE_KEY_SEED;
      return null;
    }
    const keys = isV2 ? this.initiatorKeysOrOwnAddress(srcIp, pending) : null;
    const myPSK = isV2
      ? (keys?.verifying ?? '')
      : this.findISAKMPPSK(pending.entry, srcIp, pending.apparentSrcIP, ...this.hostnamesFor(srcIp));
    if (!myPSK || this.ikePskProof(myPSK) !== accept.pskProof) return 'PSK mismatch';
    if (accept.responderIdentity !== undefined && !this.peerIdentityAccepted(pending.entry, accept.responderIdentity, srcIp)) {
      return `Peer ID mismatch: received ${accept.responderIdentity}`;
    }
    pending.psk = keys === null ? myPSK : sharedKeySeed(keys.signing, keys.verifying);
    return null;
  }

  private responderProofRefusal(srcIp: string, pending: InitiatorNegotiation, accept: IkeAcceptPart, signed: string): string | null {
    const own = this.certAuthOf(pending.entry, pending.offer.version);
    const shown = accept.certPayload?.cert as X509Certificate | undefined;
    const unlisted = this.remoteMethodRefusal(pending.entry, shown);
    if (unlisted !== null) return unlisted;
    const refused = this.shownCertificateRefusal(srcIp, pending.entry, accept.certPayload, signed, pending.peerAuthorization) ?? this.ownCertificateRefusal(own);
    if (refused !== null) return refused;
    const keys = this.initiatorKeysOrOwnAddress(srcIp, pending);
    if (shown === undefined && (!keys?.verifying || this.ikePskProof(keys.verifying) !== accept.pskProof)) return 'PSK mismatch';
    if (accept.responderIdentity !== undefined && !this.peerIdentityAccepted(pending.entry, accept.responderIdentity, srcIp)) {
      return `Peer ID mismatch: received ${accept.responderIdentity}`;
    }
    pending.psk = proofSeed(own === null ? keys?.signing : undefined, shown === undefined ? keys?.verifying : undefined);
    return null;
  }

  private shownCertificateRefusal(
    srcIp: string, entry: CryptoMapEntry | null, payload: X509CertPayload | undefined, signed: string, authorization: PeerAuthorization | undefined,
  ): string | null {
    if (payload === undefined) return null;
    const certificate = payload.cert as X509Certificate;
    const verifier = this.peerVerifierOf(entry, certificate, 2);
    if (verifier === null) return 'Certificate unknown';
    return this.peerCertificateRefusal(srcIp, verifier, certificate, authorization, payload.chain)
      ?? (PkiKeyPair.verify(certificate.publicKey, signed, payload.authSignature) ? null : 'Certificate signature invalid');
  }

  private ownCertificateRefusal(own: IkeCertAuthConfig | null): string | null {
    const verdict = own?.verifier.verify(own.localCert);
    return verdict === undefined || verdict.ok ? null : verificationToIkeReason(verdict);
  }

  private completeChild(srcIp: string, pending: InitiatorNegotiation, msg: IkeExchangeMessage, accept: IkeAcceptPart): void {
    if (pending.childKeyPair !== undefined && accept.keyExchange !== undefined) {
      const secret = ikeSharedSecret(pending.childKeyPair, accept.keyExchange);
      if (secret === null) {
        this.recordChildFailure(srcIp, 'INVALID_KE_PAYLOAD');
        pending.over = true;
        return;
      }
      pending.pfsSecret = secret;
    }
    this.installInitiatorChild(srcIp, pending, accept);
    if (msg.kind === 'quick') {
      this.sendExchange(srcIp, {
        header: { ...msg.header, fromInitiator: true }, kind: 'quick', number: 3, natTraversalPort: pending.natT,
      });
    }
  }

  private installInitiatorChild(srcIp: string, pending: InitiatorNegotiation, accept: IkeAcceptPart): void {
    if (accept.chosenTransform === undefined || accept.ipsecSpiIn === undefined) return;
    const { transforms } = accept.chosenTransform;
    const context = this.ikeContexts.get(srcIp);
    const spiInitIn = pending.spiInitIn;
    this.installIpsecSALocal(srcIp, this.buildIpsecSAStruct({
      peerIP: srcIp, localIP: pending.localIP, spiIn: spiInitIn, spiOut: accept.ipsecSpiIn,
      ...this.childKeys(context, transforms, spiInitIn, accept.ipsecSpiIn, pending.pfsSecret),
      lifetime: accept.lifetimeSec ?? pending.offer.lifetimeSec, lifetimeKB: accept.lifetimeKB ?? pending.offer.lifetimeKB,
      mode: accept.chosenTransform.mode === 'transport' ? 'Transport' : 'Tunnel',
      trafficSelectors: accept.narrowedSelectors ?? pending.offer.trafficSelectors ?? this.selectorsForEntry(pending.entry),
      transforms, aclName: pending.entry.aclName,
      pfsGroup: pending.entry.pfsGroup, natT: pending.natT, outIface: pending.egressIface, idleTimeSec: pending.entry.idleTimeSeconds, entry: pending.entry,
      hasESP: transforms.some((t) => t.startsWith('esp')), hasAH: transforms.some((t) => t.startsWith('ah')),
    }), pending.offer, 'spiIn');
    Logger.info(this.router.id, 'ipsec:sa-up',
      `${this.router.name}: IPSec SA UP with ${srcIp} [${transforms.join(',')}]`);
    pending.over = true;
    this.settleIke(srcIp, true);
  }

  private childKeys(
    context: IkeContext | undefined, transforms: string[], spiIn: number, spiOut: number, pfsSecret: string | undefined,
  ): Pick<IPSec_SA, 'cryptoKeys' | 'inboundKeys'> {
    const secret = pfsSecret === undefined ? context?.dhSecret ?? null : `${context?.dhSecret ?? 'no-dh'}|pfs:${pfsSecret}`;
    const seed = ikeKeymatSeed(context?.psk ?? '', secret, Math.min(spiIn, spiOut), Math.max(spiIn, spiOut), transforms, context?.ppkSecret);
    const keysToward = (spi: number): SACryptoKeys => deriveCryptoKeys(transforms, `${seed}|spi:${spi}`);
    return { cryptoKeys: keysToward(spiOut), inboundKeys: keysToward(spiIn) };
  }

  private announceFailure(peerIP: string, phase: 1 | 2, reason: string, eapUser?: string): void {
    const attempt = this.attemptedIke.get(peerIP);
    this.getBus().publish({ topic: 'ipsec.negotiation.failed', payload: {
      ...this.deviceRef(), peerIp: peerIP, phase, reason, spiInitiator: attempt?.offer.initiatorSpi, spiResponder: attempt?.responderSpi, eapUser,
    } });
  }

  private recordChildFailure(peerIP: string, reason: string): void {
    this.childFailures.set(peerIP, { reason, atMs: simulationNowMs() });
    this.announceFailure(peerIP, 2, reason);
    this.dbgIpsec(`IPSEC(ipsec_process_proposal): proposal refused by ${peerIP}: ${reason}`);
  }

  private answerExchange(srcIp: string, dstIp: string, msg: IkeExchangeMessage): void {
    if (this.ifaceCryptoMap.size === 0 && this.tunnelProtection.size === 0 && !this.servesRouteBasedPeers()) return;
    const opens = msg.number === 1 && msg.kind !== 'quick' && msg.kind !== 'create-child-sa';
    if (opens) {
      this.answerFirstMessage(srcIp, dstIp, msg);
      return;
    }
    if (msg.kind === 'quick' || msg.kind === 'create-child-sa') {
      this.answerChildExchange(srcIp, dstIp, msg);
      return;
    }
    const session = this.respondingIke.get(srcIp);
    if (session === undefined || session.responderSpi !== msg.header.responderSpi) return;
    Object.assign(session.offer, msg.offer ?? {});
    if (msg.eap !== undefined) this.answerEap(srcIp, session, msg);
    else if (msg.kind === 'transaction') this.answerTransaction(srcIp, session, msg);
    else if (msg.kind === 'main' && msg.number === 3) this.answerMainKeyExchange(srcIp, dstIp, session, msg);
    else {
      const certAuth = this.servingEntryRefusal(srcIp, session) === null
        ? this.peerVerifierOf(session.peerEntry, session.offer.certPayload?.cert as X509Certificate | undefined, session.offer.version) : null;
      this.afterPeerAuthorization(certAuth, session.offer.certPayload, session, () => this.respondingIke.get(srcIp) === session, () => {
        if (msg.kind === 'auth') this.answerAuth(srcIp, dstIp, session, msg);
        else this.answerPhaseOneProof(srcIp, dstIp, session, msg);
      });
    }
  }

  private servesRouteBasedPeers(): boolean {
    return [...this.cryptoMaps.values()].some((map) => [...map.staticEntries.values()].some((entry) => entry.routeBased === true));
  }

  private responderHeader(session: ResponderNegotiation, messageId: number): IkeHeader {
    return {
      version: session.offer.version, initiatorSpi: session.offer.initiatorSpi, responderSpi: session.responderSpi,
      messageId, fromInitiator: false,
    };
  }

  private answerFirstMessage(srcIp: string, dstIp: string, msg: IkeExchangeMessage): void {
    const offer: IkeOfferMessage = {
      type: 'ike', step: 'offer', version: msg.header.version, exchangeMode: 'main', initiatorSpi: msg.header.initiatorSpi,
      identity: '', destination: dstIp, pskProof: '', policies: [], transforms: [], lifetimeSec: this.globalSALifetimeSeconds,
      lifetimeKB: this.globalSALifetimeKB, ipsecSpiIn: 0, natTHint: false, ...msg.offer,
    };
    if (msg.kind === 'aggressive' && this.aggressiveModeRefused) {
      this.cryptoSyslog('informational', 'IKMP_MODE_FAILURE', `Processing of Aggressive mode failed with peer at ${srcIp}`);
      return;
    }
    this.attemptedIkeVersion.set(srcIp, offer.version);
    const candidates = this.entriesForPeer(offer.identity, srcIp);
    if (candidates.length > 0 && !candidates.some((entry) => this.acceptsExchange(entry, offer))) return;
    const session: ResponderNegotiation = {
      offer, responderSpi: randomIkeSpi(), dhSecret: null, natT: false, psk: '', peerEntry: null, ikeLifetime: 0, dstIp,
    };
    this.attemptedIke.set(srcIp, session);
    const refusal = offer.version === 2 ? this.chooseIkev2(session, candidates) : this.chooseIsakmpPolicy(srcIp, session, candidates);
    if (refusal !== null) {
      this.rejectIke(srcIp, refusal, msg);
      if (offer.version === 1) {
        this.createFailedIKESA(srcIp, 'responder', refusal);
        this.cryptoSyslog('informational', 'IKMP_MODE_FAILURE',
          `Processing of ${msg.kind === 'main' ? 'Main' : 'Aggressive'} mode failed with peer at ${srcIp}`);
      } else {
        this.announceFailure(srcIp, 1, refusal);
      }
      return;
    }
    const wrongGroup = offer.version === 2 && offer.keyExchange !== undefined && offer.keyExchange.group !== session.chosenIkev2?.grp;
    if (wrongGroup) {
      this.rejectIke(srcIp, 'INVALID_KE_PAYLOAD', msg, session.chosenIkev2?.grp);
      return;
    }
    this.respondingIke.set(srcIp, session);
    const vendorIds = [VENDOR_ID.natTraversal, VENDOR_ID.deadPeerDetection];
    if (msg.kind === 'main') {
      this.sendExchange(srcIp, {
        header: this.responderHeader(session, 0), kind: 'main', number: 2, vendorIds,
        accept: { chosenPolicy: session.chosenPolicy, ikeLifetimeSec: session.ikeLifetime },
      });
      return;
    }
    const secretRefusal = this.deriveResponderSecret(session, offer.keyExchange);
    if (secretRefusal !== null) {
      this.rejectIke(srcIp, secretRefusal, msg);
      return;
    }
    session.natT = this.detectsNat(srcIp, session);
    if (msg.kind === 'sa-init') {
      this.sendExchange(srcIp, {
        header: this.responderHeader(session, 0), kind: 'sa-init', number: 2,
        accept: { chosenIkev2: session.chosenIkev2, keyExchange: session.keyExchange, natT: session.natT },
      });
      return;
    }
    const compatible = this.tailoredEntries(candidates.filter((entry) => this.acceptsExchange(entry, offer)), offer, srcIp);
    session.peerEntry = this.entryServing(compatible, offer, srcIp);
    const certAuth = this.certAuthOf(session.peerEntry, session.offer.version);
    const psk = certAuth ? CERTIFICATE_KEY_SEED : this.isakmpKeyFor(session, srcIp);
    if (psk === '') {
      this.rejectIke(srcIp, 'PSK mismatch', msg);
      this.createFailedIKESA(srcIp, 'responder', 'PSK mismatch', 'AG_NO_STATE');
      return;
    }
    this.sendExchange(srcIp, {
      header: this.responderHeader(session, 0), kind: 'aggressive', number: 2, vendorIds,
      accept: {
        chosenPolicy: session.chosenPolicy, ikeLifetimeSec: session.ikeLifetime, keyExchange: session.keyExchange, natT: session.natT,
        pskProof: this.ikePskProof(psk), identity: session.dstIp,
        certPayload: certAuth ? this.responderCertificate(certAuth, session) : undefined,
      },
    });
  }

  private isakmpKeyFor(session: ResponderNegotiation, srcIp: string): string {
    const { identity } = session.offer;
    const groupKey = this.ezvpn.groupKeyFor(identity);
    return groupKey === undefined ? this.findISAKMPPSK(session.peerEntry, identity, srcIp) : this.openSecret(groupKey);
  }

  private responderCertificate(certAuth: IkeCertAuthConfig, session: ResponderNegotiation): X509CertPayload {
    return {
      cert: certAuth.localCert,
      authSignature: PkiKeyPair.sign(certAuth.localKey, `${session.responderSpi}|${session.offer.initiatorSpi}`),
      ...(certAuth.localChain === undefined ? {} : { chain: certAuth.localChain }),
    };
  }

  private detectsNat(srcIp: string, session: ResponderNegotiation): boolean {
    const { offer, dstIp } = session;
    return offer.natTRefused !== true && this.natTraversalDecision(
      offer.natTHint || (offer.natSource !== undefined && peerAddress(srcIp) !== offer.natSource) || dstIp !== offer.destination, this.entriesForPeer(offer.identity, srcIp));
  }

  private deriveResponderSecret(session: ResponderNegotiation, received: IkeKeyExchangePayload | undefined): string | null {
    if (received === undefined) return null;
    const exchange = generateIkeKeyShare(received.group);
    if (exchange === null) return `Unimplemented DH group ${received.group}`;
    const secret = ikeSharedSecret(exchange.pair, received);
    if (secret === null) return 'INVALID_KE_PAYLOAD';
    session.keyExchange = exchange.payload;
    session.dhSecret = secret;
    return null;
  }

  private chooseIkev2(session: ResponderNegotiation, candidates: readonly CryptoMapEntry[]): string | null {
    const referenced = candidates.length > 0 && candidates.every((entry) => entry.ikev2ProposalNames !== undefined)
      ? candidates.flatMap((entry) => entry.ikev2ProposalNames ?? []) : undefined;
    const wanted = session.offer.keyExchange?.group;
    let acceptable: IkeV2Chosen | undefined;
    const selected = referenced === undefined ? this.policyProposals(this.localEndOf(session.dstIp)) : null;
    for (const mine of selected ?? this.ikev2ProposalsAmong(referenced)) {
      for (const off of session.offer.ikev2Proposals ?? []) {
        const algorithms = agreedIkev2Algorithms(mine, off);
        const groups = mine.dhGroup.filter((g) => off.dhGroup.includes(g));
        if (algorithms === null || groups.length === 0) continue;
        const grp = groups.find((g) => g === wanted) ?? groups[0];
        const chosen: IkeV2Chosen = { ...algorithms, grp, propName: mine.name };
        acceptable ??= chosen;
        if (grp === wanted) {
          session.chosenIkev2 = chosen;
          return null;
        }
      }
    }
    session.chosenIkev2 = acceptable;
    return acceptable === undefined ? 'No matching IKEv2 proposal' : null;
  }

  private chooseIsakmpPolicy(srcIp: string, session: ResponderNegotiation, candidates: readonly CryptoMapEntry[]): string | null {
    this.dbgIsakmp(`ISAKMP:(0): SA request profile is (NULL)`);
    this.dbgIsakmp(`ISAKMP: Created a peer struct for ${srcIp}, peer port 500`);
    this.dbgIsakmp(`ISAKMP:(0): Processing SA payload.  message ID = 0`);
    for (const mine of this.isakmpPoliciesFor(candidates)) {
      for (const [index, off] of session.offer.policies.entries()) {
        this.dbgIsakmp(`ISAKMP:(0): Checking ISAKMP transform ${index + 1} against priority ${mine.priority} policy`);
        this.dbgPolicyAttributes(off);
        if (this.policiesCompatible(mine, off)) {
          this.dbgIsakmp(`ISAKMP:(0): atts are acceptable. Next payload is 0`);
          session.chosenPolicy = { priority: mine.priority, encryption: mine.encryption, hash: mine.hash, group: mine.group, auth: mine.auth, lifetime: mine.lifetime };
          session.ikeLifetime = Math.min(mine.lifetime, off.lifetime);
          this.dbgIsakmp(`ISAKMP:(1001): Old State = IKE_R_MM_NO_STATE  New State = IKE_R_MM_SA_SETUP`);
          return null;
        }
        this.dbgIsakmp(`ISAKMP:(0): atts are NOT acceptable. Next payload is 0`);
      }
    }
    this.dbgIsakmp(`ISAKMP:(0): no offers accepted!`);
    this.dbgIsakmp(`ISAKMP:(0): phase 1 SA policy not acceptable!`);
    return 'No matching policy';
  }

  private answerMainKeyExchange(srcIp: string, dstIp: string, session: ResponderNegotiation, msg: IkeExchangeMessage): void {
    const refusal = this.deriveResponderSecret(session, session.offer.keyExchange);
    if (refusal !== null) {
      this.rejectIke(srcIp, refusal, msg);
      return;
    }
    session.natT = this.detectsNat(srcIp, session);
    this.dbgIsakmp(`ISAKMP:(1001): processing KE payload`);
    this.dbgIsakmp(`ISAKMP:(1001): processing NONCE payload`);
    this.dbgIsakmp(`ISAKMP:(1001): SKEYID state generated`);
    this.dbgIsakmp(`ISAKMP:(1001): Old State = IKE_R_MM_SA_SETUP  New State = IKE_R_MM_KEY_EXCH`);
    this.sendExchange(srcIp, {
      header: this.responderHeader(session, 0), kind: 'main', number: 4,
      accept: { keyExchange: session.keyExchange, natT: session.natT },
    });
  }

  private servingEntryRefusal(srcIp: string, session: ResponderNegotiation): string | null {
    const { offer } = session;
    const isV2 = offer.version === 2;
    const compatible = this.tailoredEntries(this.entriesForPeer(offer.identity, srcIp).filter((entry) => this.acceptsExchange(entry, offer)), offer, srcIp);
    const presented = ikev2IdentityOf(offer.identity, offer.identityType);
    const shown = offer.certPayload?.cert as X509Certificate | undefined;
    const localEnd = this.localEndOf(session.dstIp);
    const recognised = isV2
      ? compatible.filter((entry) => this.profileServesLocalEnd(entry, localEnd) && this.profileMatches(entry, presented, shown)) : compatible;
    session.peerEntry = this.entryServing(recognised, offer, srcIp) ?? compatible[0] ?? (isV2 ? this.tunnelEntryFor(presented, localEnd, shown) : null);
    const peerEntry = session.peerEntry;
    if (isV2 && !(this.profileServesLocalEnd(peerEntry, localEnd) && this.profileMatches(peerEntry, presented, shown))) return 'Peer ID mismatch';
    return null;
  }

  private initiatorProofRefusal(srcIp: string, session: ResponderNegotiation): string | null {
    const { offer } = session;
    const isV2 = offer.version === 2;
    const unserved = this.servingEntryRefusal(srcIp, session);
    if (unserved !== null) return unserved;
    const { peerEntry } = session;
    const certAuth = this.certAuthOf(peerEntry, offer.version);
    const usingEap = offer.authMode === 'eap';
    if (isV2 && !usingEap && this.declaresMethods(peerEntry)) return this.initiatorMethodRefusal(srcIp, session, peerEntry as CryptoMapEntry);
    const usingCert = !usingEap && offer.authMode !== 'rsa-encr' && (offer.authMode === 'x509' || !!certAuth);
    if (usingCert) {
      if (!certAuth || !offer.certPayload) return 'Certificate unknown';
      const peerCert = offer.certPayload.cert as X509Certificate;
      const unwanted = this.peerCertificateRefusal(srcIp, certAuth, peerCert, session.peerAuthorization, offer.certPayload.chain);
      if (unwanted !== null) return unwanted;
      const signed = `${offer.natSource ?? srcIp}|${offer.destination}|${offer.initiatorSpi}`;
      if (!PkiKeyPair.verify(peerCert.publicKey, signed, offer.certPayload.authSignature)) return 'Certificate signature invalid';
      const localVerdict = certAuth.verifier.verify(certAuth.localCert);
      if (!localVerdict.ok) return verificationToIkeReason(localVerdict);
    }
    if (peerEntry && !this.peerIdentityAccepted(peerEntry, offer.identity, srcIp)) return 'Peer ID mismatch';
    if (!this.identityListsPermit(peerEntry, srcIp, offer)) return 'Peer identity not permitted by the crypto identity';
    if (offer.authMode === 'rsa-encr') return this.rsaNonceRefusal(srcIp, session);
    const serverSignsForEap = usingEap && certAuth !== null;
    const signs = usingCert || serverSignsForEap;
    const keys = signs || !isV2 ? null : this.responderKeys(srcIp, offer, peerEntry ?? null);
    const theirKey = isV2 ? (keys?.verifying ?? '') : (signs ? '' : this.isakmpKeyFor(session, srcIp));
    session.ownPsk = keys?.signing;
    session.psk = signs ? CERTIFICATE_KEY_SEED : (keys === null ? theirKey : sharedKeySeed(keys.verifying, keys.signing));
    if (!signs && (!theirKey || !offer.pskProof || this.ikePskProof(theirKey) !== offer.pskProof)) return 'PSK mismatch';
    if (offer.version === 1 && peerEntry?.requireXauth === true && offer.configRequest?.identity === undefined) return 'AUTHENTICATION_FAILED';
    if (isV2 && this.ikev2ProfileOf(peerEntry)?.authLocal === EAP_METHOD) return 'AUTHENTICATION_FAILED';
    if (usingEap ? !(isV2 && this.servesEap(peerEntry)) : isV2 && this.servesOnlyEap(peerEntry)) return 'AUTHENTICATION_FAILED';
    return null;
  }

  private initiatorMethodRefusal(srcIp: string, session: ResponderNegotiation, entry: CryptoMapEntry): string | null {
    const { offer } = session;
    const own = this.certAuthOf(entry, offer.version);
    const shown = offer.certPayload?.cert as X509Certificate | undefined;
    if (this.ikev2ProfileOf(entry)?.authLocal === EAP_METHOD) return 'AUTHENTICATION_FAILED';
    const refused = this.remoteMethodRefusal(entry, shown)
      ?? this.shownCertificateRefusal(srcIp, entry, offer.certPayload, `${offer.natSource ?? srcIp}|${offer.destination}|${offer.initiatorSpi}`, session.peerAuthorization)
      ?? this.ownCertificateRefusal(own);
    if (refused !== null) return refused;
    if (!this.peerIdentityAccepted(entry, offer.identity, srcIp)) return 'Peer ID mismatch';
    if (!this.identityListsPermit(entry, srcIp, offer)) return 'Peer identity not permitted by the crypto identity';
    const keys = this.responderKeys(srcIp, offer, entry);
    if (shown === undefined && (!keys?.verifying || this.ikePskProof(keys.verifying) !== offer.pskProof)) return 'PSK mismatch';
    if (own === null && !keys?.signing) return 'PSK mismatch';
    session.ownPsk = own === null ? keys?.signing : undefined;
    session.psk = proofSeed(shown === undefined ? keys?.verifying : undefined, own === null ? keys?.signing : undefined);
    return null;
  }

  private rsaNonceRefusal(srcIp: string, session: ResponderNegotiation): string | null {
    const { offer } = session;
    const provider = this.rsaProvider();
    const own = provider?.privateKey();
    if (!provider || !own || !offer.rsaNonce) return 'RSA key pair not found';
    const clear = rsaDecryptPkcs1(own, hexToBytes(offer.rsaNonce));
    if (clear === null) return 'RSA nonce decryption failed';
    const peerKey = provider.peerPublicKey(srcIp, [...this.hostnamesFor(srcIp), offer.identity]);
    if (!peerKey) return 'RSA public key of the peer not found';
    const responderNonce = bytesToHex(systemRandom(16));
    session.rsaReplyNonce = bytesToHex(rsaEncryptPkcs1(peerKey, hexToBytes(responderNonce)));
    session.psk = this.rsaNonceSeed(bytesToHex(clear), responderNonce);
    return null;
  }

  private responderProof(session: ResponderNegotiation): IkeAcceptPart {
    const certAuth = this.certAuthOf(session.peerEntry, session.offer.version);
    const { value: responderIdentity, kind: responderIdentityType } = this.announcedIdentity(session.peerEntry ?? null, session.offer.version, session.dstIp);
    return {
      responderIdentity, responderIdentityType,
      pskProof: this.ikePskProof(session.ownPsk ?? session.psk), rsaNonce: session.rsaReplyNonce,
      certPayload: certAuth && session.rsaReplyNonce === undefined && session.eapUser === undefined
        ? this.responderCertificate(certAuth, session) : undefined,
    };
  }

  private answerPhaseOneProof(srcIp: string, dstIp: string, session: ResponderNegotiation, msg: IkeExchangeMessage): void {
    const refusal = this.initiatorProofRefusal(srcIp, session);
    if (refusal !== null) {
      this.respondingIke.delete(srcIp);
      this.rejectIke(srcIp, refusal, msg);
      this.createFailedIKESA(srcIp, 'responder', refusal, msg.kind === 'main' ? 'MM_KEY_EXCH' : 'AG_NO_STATE');
      if (refusal === 'PSK mismatch') {
        this.cryptoSyslog('warnings', 'IKMP_BAD_MESSAGE', `IKE message from ${srcIp} failed its sanity check or is malformed`);
      }
      return;
    }
    this.dbgIsakmp(`ISAKMP:(1001): SA is doing pre-shared key authentication`);
    this.dbgIsakmp(`ISAKMP:(1001): SA has been authenticated with ${srcIp}`);
    this.dbgIsakmp(`ISAKMP:(1001): Old State = IKE_R_MM_KEY_EXCH  New State = IKE_P1_COMPLETE, QM_IDLE`);
    const request = session.offer.configRequest;
    if (request === undefined) this.installResponderIke(srcIp, dstIp, session);
    if (msg.kind === 'main') {
      this.sendExchange(srcIp, {
        header: this.responderHeader(session, 0), kind: 'main', number: 6, natTraversalPort: session.natT, accept: this.responderProof(session),
      });
    }
    if (request?.identity !== undefined) {
      this.sendExchange(srcIp, {
        header: this.responderHeader(session, randomSPI()), kind: 'transaction', number: 1, natTraversalPort: session.natT, accept: {},
      });
    }
  }

  private configurationVerdict(srcIp: string, session: ResponderNegotiation): ReturnType<IkeConfigMethod> {
    const request = session.offer.configRequest;
    if (request === undefined && (session.eapUser === undefined || this.programmedByIos(session.peerEntry))) return undefined;
    const trusted: IkeConfigRequest = session.eapUser === undefined && request !== undefined
      ? { wantAddress: request.wantAddress, identity: request.identity, credential: request.credential, peerIdentity: session.offer.identity, version: session.offer.version }
      : { wantAddress: request?.wantAddress ?? false, identity: session.eapUser, authenticatedBy: 'eap', peerIdentity: session.offer.identity, version: session.offer.version };
    return this.configMethod
      ? this.configMethod(srcIp, trusted, session.peerEntry)
      : this.ezvpn.answer(srcIp, session.offer.identity, trusted);
  }

  private whenConfigured(srcIp: string, session: ResponderNegotiation, complete: (verdict: IkeConfigReply | string | undefined) => void): void {
    const settle = (verdict: IkeConfigReply | string | undefined): void => {
      if (typeof verdict === 'object') this.assignedAddresses.set(srcIp, verdict.address);
      else this.assignedAddresses.delete(srcIp);
      complete(verdict);
    };
    const verdict = this.configurationVerdict(srcIp, session);
    if (verdict instanceof Promise) void verdict.then(settle, () => settle('CONFIG_METHOD_FAILED'));
    else settle(verdict);
  }

  private answerTransaction(srcIp: string, session: ResponderNegotiation, msg: IkeExchangeMessage): void {
    const { dstIp } = session;
    if (msg.number === 4) return;
    const header = { ...msg.header, fromInitiator: false };
    if (msg.number === 5 && session.configured !== undefined) {
      this.sendExchange(srcIp, { header, kind: 'transaction', number: 6, natTraversalPort: session.natT, accept: { configReply: session.configured } });
      return;
    }
    this.whenConfigured(srcIp, session, (verdict) => {
      if (typeof verdict === 'string') {
        this.respondingIke.delete(srcIp);
        this.sendExchange(srcIp, { header, kind: 'transaction', number: msg.number + 1, natTraversalPort: session.natT, reject: verdict });
        return;
      }
      session.configured = verdict;
      this.installResponderIke(srcIp, dstIp, session);
      this.sendExchange(srcIp, {
        header: msg.number === 2 ? this.responderHeader(session, randomSPI()) : header, kind: 'transaction', number: msg.number + 1,
        natTraversalPort: session.natT, accept: { configReply: msg.number === 5 ? verdict : undefined },
      });
    });
  }

  private installResponderIke(srcIp: string, dstIp: string, session: ResponderNegotiation): void {
    const { offer, peerEntry, natT } = session;
    const context: IkeContext = {
      version: offer.version, initiatorSpi: offer.initiatorSpi, responderSpi: session.responderSpi, weInitiated: false,
      psk: session.psk, dhSecret: session.dhSecret, natT, natHere: dstIp !== offer.destination, localIP: dstIp, nextMessageId: 0, entry: peerEntry ?? undefined,
      identity: offer.identity, ppkSecret: session.ppkSecret,
      ...(offer.version === 2 && this.ikev2ProfileOf(peerEntry)?.remoteIdentities
        ? { localId: this.announcedIdentity(peerEntry, 2, dstIp).value, remoteId: offer.identity } : {}),
      ...(session.eapUser === undefined ? {} : { eap: { proves: 'remote' as const, identity: session.eapUser, serverSigns: this.certAuthOf(peerEntry, offer.version) !== null } }),
    };
    this.childFailures.delete(srcIp);
    if (offer.version === 2 && session.chosenIkev2) {
      const dpd = this.resolveIkev2Dpd(peerEntry);
      const chosen = session.chosenIkev2;
      const lifetime = this.resolveIkev2Lifetime(peerEntry, chosen.propName);
      this.ikeSADB.delete(srcIp);
      this.ikev2SADB.set(srcIp, {
        peerIP: srcIp, localIP: dstIp, fvrf: this.localEndOf(dstIp).fvrf ?? undefined, status: 'READY',
        spiLocal: session.responderSpi, spiRemote: offer.initiatorSpi, role: 'Responder',
        proposalUsed: chosen.propName, encryptionUsed: chosen.enc,
        integrityUsed: chosen.int, prfUsed: chosen.prf, dhGroupUsed: chosen.grp,
        created: simulationNowMs(), natT, lifetime,
        dpdEnabled: dpd !== undefined, dpd,
        lastDPDActivity: simulationNowMs(), dpdTimeouts: 0,
      });
      this.ikeUp(srcIp, dstIp, lifetime, context);
      return;
    }
    if (session.chosenPolicy === undefined) return;
    const aggressive = offer.exchangeMode === 'aggressive' || this.aggressiveMode;
    this.ikeSADB.set(srcIp, this.buildIkeSAStruct({
      peerIP: srcIp, localIP: dstIp, role: 'responder', policy: session.chosenPolicy,
      lifetime: session.ikeLifetime, natT, exchangeMode: aggressive ? 'aggressive' : 'main', entry: peerEntry,
    }));
    this.ikeUp(srcIp, dstIp, session.ikeLifetime, context);
  }

  private answerAuth(srcIp: string, dstIp: string, session: ResponderNegotiation, msg: IkeExchangeMessage): void {
    if (session.eapUser === undefined) {
      if (session.eapServer !== undefined || session.eapBusy === true) return;
      const refusal = this.initiatorProofRefusal(srcIp, session) ?? this.postQuantumRefusal(session);
      if (refusal !== null) {
        this.respondingIke.delete(srcIp);
        this.rejectIke(srcIp, refusal, msg);
        this.announceFailure(srcIp, 1, refusal);
        return;
      }
      if (session.offer.authMode === 'eap') {
        this.startEap(srcIp, session, msg);
        return;
      }
    }
    this.whenConfigured(srcIp, session, (verdict) => {
      if (typeof verdict === 'string') {
        this.respondingIke.delete(srcIp);
        this.rejectIke(srcIp, verdict, msg);
        this.announceFailure(srcIp, 1, verdict, session.eapUser);
        return;
      }
      this.installResponderIke(srcIp, dstIp, session);
      const child = this.answerChildProposal(srcIp, dstIp, session.offer, undefined);
      if (typeof child === 'string') this.recordChildFailure(srcIp, child);
      this.sendExchange(srcIp, {
        header: { ...msg.header, fromInitiator: false }, kind: 'auth', number: msg.number + 1, natTraversalPort: session.natT,
        accept: {
          ...this.responderProof(session), ppkUsed: session.ppkSecret !== undefined, configReply: verdict,
          ...(typeof child === 'string' ? { childRejected: child } : child),
        },
      });
    });
  }

  private postQuantumRefusal(session: ResponderNegotiation): string | null {
    const policy = session.peerEntry?.ppk;
    const agreed = policy !== undefined && policy.mode !== 'disable' && policy.secret.length > 0
      && session.offer.ppkIdentity === policy.identity;
    if (policy?.mode === 'require' && !agreed) return 'AUTHENTICATION_FAILED';
    session.ppkSecret = agreed ? policy?.secret : undefined;
    return null;
  }

  private startEap(srcIp: string, session: ResponderNegotiation, msg: IkeExchangeMessage): void {
    const server = this.eapResponderFor(session.peerEntry, session.offer);
    session.eapServer = server ?? undefined;
    this.onceEapSettles(srcIp, session, server?.start() ?? null, (first) => {
      if (first === null) {
        this.refuseEap(srcIp, session, msg, null);
        return;
      }
      const certAuth = this.certAuthOf(session.peerEntry, session.offer.version);
      this.sendExchange(srcIp, {
        header: { ...msg.header, fromInitiator: false }, kind: 'auth', number: msg.number + 1, natTraversalPort: session.natT,
        eap: bytesToHex(first),
        certPayload: certAuth
          ? { cert: certAuth.localCert, authSignature: PkiKeyPair.sign(certAuth.localKey, `${session.offer.initiatorSpi}|${session.responderSpi}`) }
          : undefined,
      });
      this.awaitEapAnswer(srcIp, session);
    });
  }

  private onceEapSettles<T>(srcIp: string, session: ResponderNegotiation, value: T | null | Promise<T | null>, proceed: (value: T | null) => void): void {
    if (!(value instanceof Promise)) {
      proceed(value);
      return;
    }
    session.eapBusy = true;
    const settle = (settled: T | null): void => {
      session.eapBusy = false;
      if (this.respondingIke.get(srcIp) === session) proceed(settled);
    };
    void value.then(settle, () => settle(null));
  }

  private awaitEapAnswer(srcIp: string, session: ResponderNegotiation): void {
    const profile = this.ikev2ProfileOf(session.peerEntry);
    if (profile === undefined || session.peerEntry?.eapServer !== undefined || session.eapAnswered !== undefined) return;
    session.eapTimer = this.timers.setTimeout(() => {
      if (this.respondingIke.get(srcIp) !== session) return;
      this.respondingIke.delete(srcIp);
      this.announceFailure(srcIp, 1, 'EAP authentication timed out');
    }, (profile.remoteEap?.timeoutSeconds ?? EAP_CREDENTIALS_TIMEOUT_S.usual) * 1000);
  }

  private refuseEap(srcIp: string, session: ResponderNegotiation, msg: IkeExchangeMessage, failure: Uint8Array | null): void {
    this.respondingIke.delete(srcIp);
    this.sendExchange(srcIp, {
      header: { ...msg.header, fromInitiator: false }, kind: 'auth', number: msg.number + 1, natTraversalPort: session.natT,
      eap: failure === null ? undefined : bytesToHex(failure), reject: 'AUTHENTICATION_FAILED',
    });
    this.announceEapRefusal(srcIp, session);
  }

  private announceEapRefusal(srcIp: string, session: ResponderNegotiation): void {
    if (session.eapRefusalAnnounced === true) return;
    session.eapRefusalAnnounced = true;
    this.announceFailure(srcIp, 1, 'EAP authentication failed', session.eapServer?.claimedUser?.() ?? undefined);
  }

  private answerEap(srcIp: string, session: ResponderNegotiation, msg: IkeExchangeMessage): void {
    const server = session.eapServer;
    if (server === undefined || msg.eap === undefined || session.eapBusy === true || msg.number <= (session.eapAnswered ?? 0)) return;
    session.eapAnswered = msg.number;
    this.timers.clear(session.eapTimer as Parameters<TimerSet['clear']>[0]);
    this.onceEapSettles<EapAnswer>(srcIp, session, server.handle(hexToBytes(msg.eap)), (answer) =>
      this.sendEapAnswer(srcIp, session, server, msg, answer ?? { next: null, result: 'reject' }));
  }

  private sendEapAnswer(srcIp: string, session: ResponderNegotiation, server: EapResponder, msg: IkeExchangeMessage, answer: EapAnswer): void {
    const user = server.authenticatedUser();
    if (server.hasRefused?.() === true) this.announceEapRefusal(srcIp, session);
    const refused = answer.result === 'reject' || (answer.result !== null && user === null);
    if (refused) {
      this.refuseEap(srcIp, session, msg, answer.next);
      return;
    }
    if (answer.result !== null && user !== null) {
      session.eapUser = user;
      this.sendExchange(srcIp, {
        header: { ...msg.header, fromInitiator: false }, kind: 'auth', number: msg.number + 1, natTraversalPort: session.natT,
        eap: bytesToHex(encodeEapPacket({ type: 'eap', code: 'success', identifier: decodeEapPacket(hexToBytes(msg.eap ?? ''))?.identifier ?? 0 })),
      });
      return;
    }
    if (answer.next !== null) {
      this.sendExchange(srcIp, {
        header: { ...msg.header, fromInitiator: false }, kind: 'auth', number: msg.number + 1, natTraversalPort: session.natT,
        eap: bytesToHex(answer.next),
      });
    }
  }

  private answerChildExchange(srcIp: string, dstIp: string, msg: IkeExchangeMessage): void {
    const context = this.ikeContexts.get(srcIp);
    if (context === undefined || context.initiatorSpi !== msg.header.initiatorSpi || context.responderSpi !== msg.header.responderSpi) return;
    const header: IkeHeader = { ...msg.header, fromInitiator: context.weInitiated };
    if (msg.rekeyIke === true) {
      this.answerIkeRekey(srcIp, context, msg, header);
      return;
    }
    const result = this.answerChildProposal(srcIp, dstIp, msg.offer ?? {}, msg.offer?.keyExchange, true);
    if (typeof result === 'string') {
      this.recordChildFailure(srcIp, result);
      this.traceRefusedProposal(srcIp, dstIp, msg, result);
      this.sendExchange(srcIp, { header, kind: msg.kind, number: 2, natTraversalPort: context.natT, reject: result });
      return;
    }
    this.sendExchange(srcIp, { header, kind: msg.kind, number: 2, natTraversalPort: context.natT, accept: result });
  }

  private traceRefusedProposal(srcIp: string, dstIp: string, msg: IkeExchangeMessage, reason: string): void {
    if (reason === 'TS_UNACCEPTABLE') this.dbgIpsec(`IPSEC(ipsec_process_proposal): proxy identities not supported`);
    if (reason === 'No matching transform') {
      this.dbgIpsec(`IPSEC(ipsec_process_proposal): transform proposal not supported for identity:`);
      for (const set of msg.offer?.transforms ?? []) this.dbgIpsec(`    {${set.transforms.join(' ')} }`);
    }
    if (msg.kind !== 'quick') return;
    this.dbgIsakmp(`ISAKMP:(1001): IPSec policy invalidated proposal with error ${reason === 'TS_UNACCEPTABLE' ? 32 : 256}`);
    this.dbgIsakmp(`ISAKMP:(1001): phase 2 SA policy not acceptable! (local ${dstIp} remote ${srcIp})`);
    this.cryptoSyslog('informational', 'IKMP_MODE_FAILURE', `Processing of Quick mode failed with peer at ${srcIp}`);
  }

  private answerChildProposal(
    srcIp: string, dstIp: string, offer: IkeOfferPart, received: IkeKeyExchangePayload | undefined, separateExchange = false,
  ): IkeAcceptPart | string {
    const context = this.ikeContexts.get(srcIp);
    if (context === undefined) return 'No matching transform';
    const entry = this.entryForChild(context, offer, srcIp);
    const mine = entry ? this.transformSetsOf(entry, context.version) : [...this.transformSets.values()];
    const chosen = (offer.transforms ?? []).find((off) => mine.some((set) => this.transformSetsCompatible(set, off)));
    if (chosen === undefined) return 'No matching transform';
    let pfsSecret: string | undefined;
    let keyExchange: IkeKeyExchangePayload | undefined;
    if (separateExchange) {
      const wanted = dhGroupNumber(entry?.pfsGroup);
      const offered = dhGroupNumber(offer.pfsGroup);
      if (wanted !== null && wanted !== offered) return 'PFS mismatch';
      if (received !== undefined) {
        const exchange = generateIkeKeyShare(received.group);
        const secret = exchange === null ? null : ikeSharedSecret(exchange.pair, received);
        if (exchange === null || secret === null) return 'INVALID_KE_PAYLOAD';
        pfsSecret = secret;
        keyExchange = exchange.payload;
      }
    }
    const selectors = this.narrowForEntry(offer.trafficSelectors, entry, srcIp);
    if (selectors === null || (context.version === 1 && !sameProposal(offer.trafficSelectors, selectors))) return 'TS_UNACCEPTABLE';
    const lifetimeSec = Math.min(offer.lifetimeSec ?? this.globalSALifetimeSeconds, entry?.saLifetimeSeconds ?? this.globalSALifetimeSeconds);
    const lifetimeKB = smallerVolume(offer.lifetimeKB ?? this.globalSALifetimeKB, entry?.saLifetimeKilobytes ?? this.globalSALifetimeKB);
    const spiRespIn = randomSPI();
    const { transforms } = chosen;
    this.installIpsecSALocal(srcIp, this.buildIpsecSAStruct({
      peerIP: srcIp, localIP: dstIp, spiIn: spiRespIn, spiOut: offer.ipsecSpiIn ?? 0,
      ...this.childKeys(context, transforms, spiRespIn, offer.ipsecSpiIn ?? 0, pfsSecret),
      lifetime: lifetimeSec, lifetimeKB, mode: chosen.mode === 'transport' ? 'Transport' : 'Tunnel',
      trafficSelectors: selectors, transforms, aclName: entry?.aclName || '',
      pfsGroup: entry?.pfsGroup ?? offer.pfsGroup, natT: context.natT, outIface: this.findInterfaceForPeer(srcIp) || '', idleTimeSec: entry?.idleTimeSeconds, entry,
      hasESP: transforms.some((t) => t.startsWith('esp')), hasAH: transforms.some((t) => t.startsWith('ah')),
    }), offer, 'spiOut');
    this.childFailures.delete(srcIp);
    Logger.info(this.router.id, 'ipsec:sa-up',
      `${this.router.name}: IPSec SA UP with ${srcIp} [${transforms.join(',')}]`);
    return {
      chosenTransform: { name: chosen.name, transforms, mode: chosen.mode }, ipsecSpiIn: spiRespIn, lifetimeSec, lifetimeKB,
      keyExchange, narrowedSelectors: mirrorSelectors(selectors),
    };
  }

  private entryForChild(context: IkeContext, offer: IkeOfferPart, srcIp: string): CryptoMapEntry | undefined {
    const negotiated = context.entry;
    if (negotiated === undefined || this.servesChild(offer, negotiated, context.version, srcIp)) return negotiated;
    const sameMap = [...this.cryptoMaps.values()].find((map) => [...map.staticEntries.values()].includes(negotiated.derivedFrom ?? negotiated));
    return this.entriesForPeer(context.identity, srcIp)
      .filter((entry) => sameMap === undefined || entry.peers.includes(srcIp) || [...sameMap.staticEntries.values()].includes(entry))
      .find((entry) => (entry.ikeVersion ?? context.version) === context.version && this.servesChild(offer, entry, context.version, srcIp))
      ?? negotiated;
  }

  private servesChild(offer: IkeOfferPart, entry: CryptoMapEntry, version: IkeVersion, srcIp: string): boolean {
    if (this.narrowForEntry(offer.trafficSelectors, entry, srcIp) === null) return false;
    if (entry.seq !== DYNAMIC_ENTRY_SEQUENCE) return true;
    return this.transformSetsOf(entry, version).some((mine) => (offer.transforms ?? []).some((theirs) => this.transformSetsCompatible(mine, theirs)));
  }

  private narrowForEntry(proposed: SATrafficSelector | undefined, entry: CryptoMapEntry | undefined, srcIp: string): SATrafficSelector | null {
    const assigned = this.assignedAddresses.get(srcIp);
    if (entry?.narrowsToAssigned === true) return assigned === undefined ? null : narrowSelectors(proposed, { ...defaultTrafficSelectors(), dstAddress: assigned });
    for (const local of this.allSelectorsForEntry(entry)) {
      const narrowed = narrowSelectors(proposed, local);
      if (narrowed !== null) return narrowed;
    }
    return null;
  }

  private rekeyIkeInPlace(peerIP: string): boolean {
    const context = this.ikeContexts.get(peerIP);
    const sa = this.ikev2SADB.get(peerIP);
    if (context === undefined || sa === undefined) return false;
    const share = generateIkeKeyShare(sa.dhGroupUsed);
    if (share === null) return false;
    const fresh = randomIkeSpi();
    const pending: InitiatorNegotiation = {
      entry: context.entry ?? { seq: -1, type: 'ipsec-isakmp', peers: [peerIP], transformSets: [], aclName: '' },
      egressIface: this.findInterfaceForPeer(peerIP) ?? '', localIP: context.localIP, apparentSrcIP: context.localIP, spiInitIn: 0,
      offer: {
        type: 'ike', step: 'offer', version: 2, exchangeMode: 'main', initiatorSpi: fresh, identity: '', destination: peerIP, pskProof: '',
        policies: [], transforms: [], lifetimeSec: 0, lifetimeKB: 0, ipsecSpiIn: 0, natTHint: false,
      },
      keyPair: share.pair, scope: 'ike', psk: context.psk, stage: 'QM_IDLE', responderSpi: context.responderSpi, messageId: 0,
      natT: context.natT, dhSecret: null, answered: false, over: false,
    };
    this.pendingIke.set(peerIP, pending);
    this.sendExchange(peerIP, {
      header: this.contextHeader(context), kind: 'create-child-sa', number: 1, rekeyIke: true, natTraversalPort: context.natT,
      offer: { initiatorSpi: fresh, keyExchange: share.payload },
    });
    this.pendingIke.delete(peerIP);
    return pending.over;
  }

  private answerIkeRekey(srcIp: string, context: IkeContext, msg: IkeExchangeMessage, header: IkeHeader): void {
    const received = msg.offer?.keyExchange;
    const share = received === undefined ? null : generateIkeKeyShare(received.group);
    const secret = share === null || received === undefined ? null : ikeSharedSecret(share.pair, received);
    if (share === null || secret === null) {
      this.sendExchange(srcIp, { header, kind: 'create-child-sa', number: 2, rekeyIke: true, reject: 'INVALID_KE_PAYLOAD', natTraversalPort: context.natT });
      return;
    }
    const responderSpi = randomIkeSpi();
    this.sendExchange(srcIp, {
      header, kind: 'create-child-sa', number: 2, rekeyIke: true, natTraversalPort: context.natT,
      accept: { responderSpi, keyExchange: share.payload },
    });
    this.adoptRekeyedIke(srcIp, context, msg.offer?.initiatorSpi ?? context.initiatorSpi, responderSpi, false, secret);
  }

  private completeIkeRekey(srcIp: string, pending: InitiatorNegotiation, accept: IkeAcceptPart): void {
    const context = this.ikeContexts.get(srcIp);
    if (context === undefined || !this.agreeOnSecret(srcIp, pending, accept)) return;
    this.adoptRekeyedIke(srcIp, context, pending.offer.initiatorSpi, accept.responderSpi ?? context.responderSpi, true, pending.dhSecret);
    pending.over = true;
  }

  private adoptRekeyedIke(
    peerIP: string, context: IkeContext, initiatorSpi: string, responderSpi: string, weInitiated: boolean, dhSecret: string | null,
  ): void {
    const sa = this.ikev2SADB.get(peerIP);
    if (sa === undefined) return;
    this.peerBySpi.set(initiatorSpi, peerIP);
    this.ikeContexts.set(peerIP, { ...context, initiatorSpi, responderSpi, weInitiated, dhSecret, nextMessageId: 0 });
    const now = simulationNowMs();
    this.ikev2SADB.set(peerIP, {
      ...sa, spiLocal: weInitiated ? initiatorSpi : responderSpi, spiRemote: weInitiated ? responderSpi : initiatorSpi,
      role: weInitiated ? 'Initiator' : 'Responder', created: now, lastDPDActivity: now, dpdTimeouts: 0,
    });
  }

  private handleGdoiMessage(msg: GdoiMessage, srcIp: string): void {
    if (msg.op === 'install') this.installMulticastReceiverSA(msg.msa);
    else if (msg.op === 'remove') this.removeMulticastReceiverSA(msg.spi, msg.groupAddress);
    else this.handleGdoiRegister(srcIp, msg.groupName);
  }

  ikeFailureReason(peer: string): string | undefined {
    return this.ikeSADB.get(peer)?.failureReason ?? this.childFailures.get(peer)?.reason;
  }

  phaseTwoFailures(): NegotiationFailure[] {
    return [...this.childFailures].map(([remoteAddress, { reason, atMs }]) => ({
      remoteAddress, reason, atMs,
      version: this.ikev2SADB.has(remoteAddress) ? 2 : 1,
      port: (this.ikev2SADB.get(remoteAddress) ?? this.ikeSADB.get(remoteAddress))?.natT ? 4500 : 500,
    }));
  }

  isAwaitingPeer(peerIP: string): boolean { return this.deferredIke.has(peerIP); }

  bringUpClientTunnel(peerIP: string, entry: CryptoMapEntry, egressIface: string): boolean | Promise<boolean> {
    const up = this.negotiateTunnel(peerIP, entry, egressIface);
    return !up && this.isAwaitingPeer(peerIP) ? this.awaitIke(peerIP) : up;
  }

  installManagedCryptoMap(mapName: string, entries: CryptoMapEntry[]): void {
    const map = this.getOrCreateCryptoMap(mapName);
    for (const [seq, entry] of [...map.staticEntries]) if (entry.managedBy) map.staticEntries.delete(seq);
    for (const entry of entries) map.staticEntries.set(entry.seq, entry);
  }

  removeManagedCryptoMap(mapName: string): void {
    this.cryptoMaps.delete(mapName);
    for (const [iface, name] of [...this.ifaceCryptoMap]) if (name === mapName) this.ifaceCryptoMap.delete(iface);
  }

  cryptoMapOn(iface: string): string | undefined { return this.ifaceCryptoMap.get(iface); }

  interfaceApplying(entry: CryptoMapEntry): string | undefined {
    return [...this.ifaceCryptoMap].find(([, map]) => this.sequenceApplying(map, entry) !== undefined)?.[0];
  }

  private referenceServing(peer: string, mapName: string): number | undefined {
    const negotiated = this.negotiatedEntries.get(peer);
    return negotiated === undefined ? undefined : this.sequenceApplying(mapName, negotiated);
  }

  private sequenceApplying(mapName: string, serving: CryptoMapEntry): number | undefined {
    const entry = serving.derivedFrom ?? serving;
    const map = this.cryptoMaps.get(mapName);
    if (entry.seq !== DYNAMIC_ENTRY_SEQUENCE) return [...map?.staticEntries.values() ?? []].includes(entry) ? entry.seq : undefined;
    return [...map?.dynamicEntries ?? []].find(([, name]) => [...this.dynamicCryptoMaps.get(name)?.entries.values() ?? []]
      .some((declared) => this.dynamicTemplates.get(declared) === entry))?.[0];
  }

  ensureEzvpnTransformSets(): string[] {
    const ciphers = ['esp-aes', 'esp-aes 192', 'esp-aes 256', 'esp-3des'];
    const auths = ['esp-sha-hmac', 'esp-md5-hmac', 'esp-sha256-hmac'];
    const names: string[] = [];
    for (const cipher of ciphers) {
      for (const auth of auths) {
        const name = `${EZVPN_TRANSFORM_PREFIX}${cipher.replace(/\s+/g, '-')}-${auth}`;
        if (!this.transformSets.has(name)) this.transformSets.set(name, { name, transforms: [cipher, auth], mode: 'tunnel' });
        names.push(name);
      }
    }
    return names;
  }

  private negotiateTunnel(peerIP: string, entry: CryptoMapEntry, egressIface: string, selectors?: SATrafficSelector): boolean {
    if (!this.ikeEnabled) return false;
    if (this.router._ipsecInterfaceDown(egressIface)) {
      Logger.info(this.router.id, 'ipsec:port-down',
        `${this.router.name}: IKE negotiation failed — interface ${egressIface} is down`);
      this.createFailedIKESA(peerIP, 'initiator', 'Interface down');
      return false;
    }

    if (entry.localAddress !== undefined && !this.ownsAddress(entry.localAddress)) {
      this.createFailedIKESA(peerIP, 'initiator', 'Local address not owned');
      return false;
    }
    const waiting = this.pendingIke.get(peerIP);
    if (waiting?.askingAuthorization === true && waiting.peerAuthorization === undefined) return false;
    const localIP = entry.localAddress ?? (this.getLocalIP(egressIface) || '');
    const apparentSrcIP = this.getApparentSourceIP(localIP, peerIP);

    for (const version of this.versionsDialled(peerIP, entry, egressIface)) {
      if (this.initiateIkeWire(peerIP, entry, localIP, apparentSrcIP, egressIface, version, 'full', selectors)) return true;
      if (this.deferredIke.has(peerIP)) return false;
    }
    return false;
  }

  private versionsDialled(peerIP: string, entry: CryptoMapEntry, egressIface: string): readonly IkeVersion[] {
    if (entry.connectionType === 'answer-only' && !this.hasIkeSA(peerIP)) return [];
    if (entry.versionTransformSets === undefined) return [this.dialsIkev2(entry) ? 2 : 1];
    const held = this.hasIkeSA(peerIP) ? this.ikeContexts.get(peerIP)?.version : undefined;
    return ([2, 1] as const).filter((version) => (held === undefined || held === version)
      && (entry.versionTransformSets?.[version]?.length ?? 0) > 0 && this.router._ikeServes?.(egressIface, version) !== false);
  }

  private dialsIkev2(entry: CryptoMapEntry): boolean {
    const imposed = entry.ikeVersion ?? entry.initiatedIkeVersion;
    if (imposed !== undefined) return imposed === 2;
    if (entry.ikev2ProfileName) return this.ikev2Profiles.has(entry.ikev2ProfileName);
    const ikev1Ready = this.isakmpPolicies.size > 0 || this.preSharedKeys.size > 0;
    return !ikev1Ready && this.ikev2Policies.size > 0 && this.ikev2Keyrings.size > 0 && this.ikev2Profiles.size > 0;
  }

  private describeProxy(entry: CryptoMapEntry, side: 'local' | 'remote'): string | null {
    const lists = (this.router as unknown as { getAccessLists?: () => Array<{ name?: string; entries?: Array<Record<string, unknown>> }> }).getAccessLists?.() ?? [];
    const acl = lists.find((a) => a.name === entry.aclName);
    const ace = acl?.entries?.[0];
    if (!ace) return null;
    const ip = String(side === 'local' ? ace.srcIP ?? '' : ace.dstIP ?? '');
    const wc = String(side === 'local' ? ace.srcWildcard ?? '' : ace.dstWildcard ?? '');
    if (!ip) return null;
    const mask = /^\d+\.\d+\.\d+\.\d+$/.test(wc)
      ? wc.split('.').map((o) => 255 - Number(o)).join('.')
      : '255.255.255.255';
    return `${ip}/${mask}/0/0`;
  }

  private readonly revealSecret = (secret: SharedSecret): string => this.openSecret(secret);

  private keyringsOf(entry: CryptoMapEntry | null | undefined): IKEv2Keyring[] {
    const profile = this.ikev2ProfileOf(entry);
    if (profile === undefined) return [...this.ikev2Keyrings.values()];
    return [profile.keyringLocalName, profile.keyringName]
      .flatMap((name) => this.ikev2Keyrings.get(name ?? '') ?? []);
  }

  private initiatorKeys(peer: string, entry: CryptoMapEntry): Ikev2KeyPair | null {
    return this.withProfileKeys(entry, findIkev2Keys(this.keyringsOf(entry), { address: peerAddress(peer), hostname: entry.peerList?.hostnameOf(peerAddress(peer)) }, this.revealSecret));
  }

  private withProfileKeys(entry: CryptoMapEntry | null, found: Ikev2KeyPair | null): Ikev2KeyPair | null {
    if (entry?.ikev2Keys !== undefined) return keyPairOf(entry.ikev2Keys.local, entry.ikev2Keys.remote, this.revealSecret);
    const { localKey, remoteKey } = this.ikev2ProfileOf(entry) ?? {};
    if (localKey === undefined && remoteKey === undefined) return found;
    return {
      signing: localKey === undefined ? found?.signing ?? '' : this.revealSecret(localKey),
      verifying: remoteKey === undefined ? found?.verifying ?? '' : this.revealSecret(remoteKey),
    };
  }

  private initiatorKeysOrOwnAddress(peer: string, pending: InitiatorNegotiation): Ikev2KeyPair | null {
    return this.initiatorKeys(peer, pending.entry)
      ?? (this.programmedByIos(pending.entry) ? null : this.initiatorKeys(pending.apparentSrcIP, pending.entry));
  }

  private declaresMethods(entry: CryptoMapEntry | null | undefined): boolean { return entry?.ikev2Methods !== undefined || this.programmedByIos(entry); }

  private programmedByIos(entry: CryptoMapEntry | null | undefined): boolean {
    return this.ikev2ProfileOf(entry)?.remoteIdentities !== undefined;
  }

  private responderKeys(srcIp: string, offer: Pick<IkeOfferMessage, 'identity' | 'identityType'>, entry: CryptoMapEntry | null): Ikev2KeyPair | null {
    const keyrings = this.keyringsOf(entry);
    const identity = ikev2IdentityOf(offer.identity, offer.identityType);
    const announced = this.programmedByIos(entry) ? null : findIkev2Keys(keyrings, { address: peerAddress(offer.identity), identity }, this.revealSecret);
    return this.withProfileKeys(entry, announced ?? findIkev2Keys(keyrings, { address: peerAddress(srcIp), identity }, this.revealSecret));
  }

  // ── Helpers ────────────────────────────────────────────────────

  private policiesCompatible(a: ISAKMPPolicy, b: ISAKMPPolicy): boolean {
    return canonicalIsakmpWord(a.encryption) === canonicalIsakmpWord(b.encryption)
      && canonicalIsakmpWord(a.hash) === canonicalIsakmpWord(b.hash)
      && a.auth === b.auth
      && a.group === b.group;
  }

  private transformSetsCompatible(a: TransformSet, b: TransformSet): boolean {
    return a.mode === b.mode && sameIpsecTransforms(a.transforms, b.transforms);
  }

  private matchACL(aclName: string, pkt: IPv4Packet): boolean {
    return (this.router as any).evaluateACLByName?.(aclName, pkt) === 'permit';
  }

  private getLocalIP(egressIface: string): string | null {
    return this.router._ipsecLocalIp(egressIface);
  }

  private ownsAddress(address: string): boolean {
    return this.router._ipsecLocalIps().includes(address);
  }

  private establishedAddress(address: string, egressIface: string): string {
    return this.ownsAddress(address) ? address : this.getLocalIP(egressIface) || address;
  }

  private spokenAddressTowards(peerIP: string): string | undefined {
    const spoken = this.spokenAddresses.get(peerIP);
    return spoken !== undefined && this.ownsAddress(spoken) ? spoken : undefined;
  }

  private entriesForPeer(identity: string, srcIp: string): CryptoMapEntry[] {
    const out: CryptoMapEntry[] = [];
    for (const wanted of [identity, peerAddress(srcIp)]) {
      for (const cmap of this.cryptoMaps.values()) {
        for (const [, entry] of cmap.staticEntries) {
          if ((entry.peers.includes(wanted) || entry.peers.includes('0.0.0.0')) && !out.includes(entry)) out.push(entry);
        }
      }
    }
    return [...out, ...this.dynamicEntriesTowards(srcIp)];
  }

  private acceptsExchange(entry: CryptoMapEntry, offer: IkeOfferMessage): boolean {
    if (entry.connectionType === 'originate-only') return false;
    if (entry.versionTransformSets !== undefined && !entry.versionTransformSets[offer.version]?.length) return false;
    if (entry.ikeVersion !== undefined && entry.ikeVersion !== offer.version) return false;
    if (offer.version === 2 || entry.exchangeMode === undefined) return true;
    return entry.exchangeMode === offer.exchangeMode;
  }

  private findEntryForPeer(peerApparentIP: string, _ports: any): CryptoMapEntry | null {
    for (const cmap of this.cryptoMaps.values()) {
      for (const [, entry] of cmap.staticEntries) {
        if (entry.peers.includes(peerApparentIP) || entry.peers.includes('0.0.0.0')) {
          return entry;
        }
      }
    }
    return null;
  }

  private settleIke(peerIP: string, up: boolean): void {
    this.deferredIke.delete(peerIP);
    this.pendingIke.delete(peerIP);
    const waiters = this.ikeWaiters.get(peerIP);
    this.ikeWaiters.delete(peerIP);
    for (const waiter of waiters ?? []) waiter(up);
  }

  awaitIke(peerIP: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const timer = this.timers.setTimeout(() => {
        const held = this.pendingIke.get(peerIP);
        this.settleIke(peerIP, false);
        if (held?.heldEap !== undefined) {
          this.pendingIke.set(peerIP, held);
          return;
        }
        this.createFailedIKESA(peerIP, 'initiator', 'IKE negotiation timed out');
      }, IKE_DEFERRED_TIMEOUT_MS);
      const waiters = this.ikeWaiters.get(peerIP) ?? [];
      waiters.push((up) => { this.timers.clear(timer); resolve(up); });
      this.ikeWaiters.set(peerIP, waiters);
    });
  }

  private localAddressTowards(peerIP: string): string {
    const spoken = this.spokenAddressTowards(peerIP);
    if (spoken !== undefined) return spoken;
    const egress = this.router._ipsecEgressInterfaceFor(peerAddress(peerIP));
    return (egress === undefined ? null : this.router._ipsecLocalIp(egress)) ?? '';
  }

  private readonly attemptedIkeVersion = new Map<string, IkeVersion>();
  private readonly attemptedIke = new Map<string, Pick<InitiatorNegotiation, 'offer' | 'responderSpi'>>();

  private createFailedIKESA(peerIP: string, role: 'initiator' | 'responder', reason: string, stage: IKESAStatus = 'MM_NO_STATE'): void {
    if (this.deferredIke.has(peerIP)) queueMicrotask(() => this.settleIke(peerIP, false));
    const phase: 1 | 2 = /No matching (transform|IPSec)|Child SA|Phase 2/i.test(reason) ? 2 : 1;
    this.announceFailure(peerIP, phase, reason);
    if (role === 'initiator') this.peerFellSilent(peerIP, false);
    const isSpecific = (r: string): boolean => /No matching|PSK mismatch|Interface down|No local policy|Certificate|CRL|RSA|AUTHENTICATION_FAILED|AUTHORIZATION_FAILED|MAX_USERS|MAX_LOGINS|NO_GROUP|pool|Peer ID|EAP method/i.test(r);
    if (/Certificate revoked/i.test(reason)) {
      Logger.warn(this.router.id, 'ipsec:cert-revoked',
        `${this.router.name}: certificate refused peer=${peerIP} reason="Certificate revoked"`);
    } else if (/Certificate/i.test(reason) || /CRL/i.test(reason)) {
      Logger.warn(this.router.id, 'ipsec:cert-verify-failed',
        `${this.router.name}: certificate refused peer=${peerIP} reason="${reason}"`);
    }
    const existing = this.ikeSADB.get(peerIP);
    if (existing) {
      const currentSpecific = existing.failureReason ? isSpecific(existing.failureReason) : false;
      if (!existing.failureReason || (isSpecific(reason) && !currentSpecific) || (!isSpecific(reason) && !currentSpecific)) {
        existing.failureReason = reason;
        existing.failedPhase = phase;
        existing.ikeVersion = this.attemptedIkeVersion.get(peerIP) ?? existing.ikeVersion;
        existing.status = stage === 'QM_IDLE' ? 'MM_NO_STATE' : stage;
      }
      return;
    }
    this.ikeSADB.set(peerIP, {
      peerIP, localIP: this.localAddressTowards(peerIP),
      status: stage === 'QM_IDLE' ? 'MM_NO_STATE' : stage,
      encryption: '', hash: '', group: 0, lifetime: 0,
      created: simulationNowMs(),
      spi: spiHex(randomSPI()),
      role,
      natT: false,
      dpdEnabled: false,
      ikeVersion: this.attemptedIkeVersion.get(peerIP) ?? 1,
      failureReason: reason,
      failedPhase: phase,
    });
  }

  installStaticSA(spec: StaticSaSpec): IPSec_SA {
    const sa: IPSec_SA = {
      ...this.buildIpsecSAStruct({
        peerIP: spec.destination.toString(), localIP: spec.source.toString(), spiIn: spec.spi, spiOut: spec.spi,
        cryptoKeys: spec.cryptoKeys, inboundKeys: spec.cryptoKeys, lifetime: Infinity, lifetimeKB: 0, mode: spec.mode,
        trafficSelectors: defaultTrafficSelectors(), transforms: [], aclName: '', natT: spec.udpEncapsulated,
        outIface: spec.source.toString(), hasESP: true, hasAH: false,
      }),
      replayWindowSize: spec.replayWindow,
      replayBitmap: createReplayBitmap(spec.replayWindow),
      esnEnabled: spec.extendedSequence,
      outboundSeqNum: spec.outboundSequence,
      replayWindowLastSeq: spec.inboundSequence,
      seqOverflowFlag: true,
    };
    this.ipsecSADB.set(spec.key, [sa]);
    return sa;
  }

  removeStaticSA(key: string): void {
    for (const sa of this.ipsecSADB.get(key) ?? []) {
      if (this.spiToSA.get(sa.spiIn) === sa) this.spiToSA.delete(sa.spiIn);
    }
    this.ipsecSADB.delete(key);
  }

  sealWithStaticSA(key: string, packet: IPv4Packet): { packets: IPv4Packet[]; pathMtu: number | null } {
    const sa = this.getBestIPSecSA(key);
    if (sa === null) return { packets: [], pathMtu: null };
    this.lastEncapICMP = null;
    const packets = this.processOutbound(packet, sa.outIface, {
      seq: 0, type: 'ipsec-isakmp', peers: [key], transformSets: [], aclName: '',
    }) ?? [];
    return { packets, pathMtu: packets.length > 0 ? null : this.lastEncapICMP?.mtu ?? null };
  }

  openWithStaticSA(key: string, outer: IPv4Packet): IPv4Packet | null {
    const sa = this.getBestIPSecSA(key);
    if (sa === null) return null;
    this.spiToSA.set(sa.spiIn, sa);
    return this.processInboundESP(outer);
  }

  ikeHeaderOf(peerIP: string): Pick<IkeHeader, 'version' | 'initiatorSpi' | 'responderSpi'> | undefined {
    return this.ikeContexts.get(peerIP);
  }

  renewIkeSA(peerIP: string): boolean {
    return this.rekeyIkeInPlace(peerIP);
  }

  renewChildSA(peerIP: string, spiIn: number, entry: CryptoMapEntry): boolean {
    const sa = this.spiToSA.get(spiIn);
    const context = this.ikeContexts.get(peerIP);
    if (sa === undefined || context === undefined || !this.hasIkeSA(peerIP)) return false;
    const localIP = this.establishedAddress(sa.localIP, sa.outIface);
    this.initiateIkeWire(peerIP, entry, localIP, localIP, sa.outIface, context.version, 'child', sa.trafficSelectors, { rekeyedSpi: spiIn });
    return !this.spiToSA.has(spiIn);
  }

  openChildSA(peerIP: string, entry: CryptoMapEntry, egressIface: string): boolean {
    const context = this.ikeContexts.get(peerIP);
    if (context === undefined || !this.hasIkeSA(peerIP)) return false;
    const localIP = this.establishedAddress(context.localIP, egressIface);
    return this.initiateIkeWire(peerIP, entry, localIP, localIP, egressIface, context.version, 'child', undefined, { additionalChild: true });
  }

  private standingBy = false;

  standBy(): void {
    this.standingBy = true;
    for (const peer of new Set([...this.ikeSADB.keys(), ...this.ikev2SADB.keys(), ...this.ipsecSADB.keys()])) this.withdrawReplica(peer);
  }

  takeOver(): void {
    this.standingBy = false;
    for (const sas of this.ipsecSADB.values()) for (const sa of sas) sa.outboundSeqNum += REPLICA_SEQUENCE_LEAP;
    for (const [peer, { natT, version }] of this.ikeContexts) if (natT) this.rearmNatTKeepalive(peer, version);
  }

  tunnelReplicas(): readonly IpsecTunnelReplica[] {
    return [...new Set([...this.ikeContexts.keys(), ...this.ipsecSADB.keys()])].flatMap((peer) => {
      const context = this.ikeContexts.get(peer);
      const children = this.ipsecSADB.get(peer) ?? [];
      const ike = context?.version === 2 ? this.ikev2SADB.get(peer) : this.ikeSADB.get(peer);
      const negotiated = this.negotiatedEntries.get(peer);
      if (context === undefined && children.every(({ lifetime }) => !Number.isFinite(lifetime))) return [];
      return [{
        peer, ...structuredClone({ ike, children, context: context === undefined ? undefined : { ...context, entry: undefined } }),
        serving: negotiated === undefined ? undefined : this.referenceOf(negotiated), servingFacts: negotiated?.tailoredFor,
        startedMs: this.sessionStarts.get(peer), spokenAddress: this.spokenAddresses.get(peer), translatedPort: this.translatedPorts.get(peer),
      }];
    });
  }

  adoptReplica(replica: IpsecTunnelReplica): void {
    const { peer, startedMs, spokenAddress, translatedPort } = replica;
    this.withdrawReplica(peer);
    const { ike, context, children } = structuredClone({ ike: replica.ike, context: replica.context, children: [...replica.children] });
    const serving = replica.serving === undefined ? undefined : this.entryReferredTo(replica.serving, replica.servingFacts);
    if (context !== undefined) {
      this.peerBySpi.set(context.initiatorSpi, peer);
      this.ikeContexts.set(peer, { ...context, entry: serving });
      if (context.version === 1) this.ikeSADB.set(peer, ike as IKE_SA);
      else this.ikev2SADB.set(peer, ike as IKEv2_SA);
    }
    if (serving !== undefined) this.negotiatedEntries.set(peer, serving);
    if (startedMs !== undefined) this.sessionStarts.set(peer, startedMs);
    if (spokenAddress !== undefined) this.spokenAddresses.set(peer, spokenAddress);
    if (translatedPort !== undefined) this.translatedPorts.set(peer, translatedPort);
    if (children.length > 0) this.ipsecSADB.set(peer, children);
    for (const sa of children) this.spiToSA.set(sa.spiIn, sa);
    this.refreshReverseRoutes();
  }

  withdrawReplica(peer: string): void {
    this.cancelNatTKeepalive(peer);
    this.peerBySpi.delete(this.ikeContexts.get(peer)?.initiatorSpi ?? '');
    for (const sa of this.ipsecSADB.get(peer) ?? []) this.spiToSA.delete(sa.spiIn);
    for (const store of [this.ikeContexts, this.ikeSADB, this.ikev2SADB, this.ipsecSADB, this.sessionStarts, this.negotiatedEntries, this.spokenAddresses, this.translatedPorts]) store.delete(peer);
    this.refreshReverseRoutes();
  }

  private referenceOf(serving: CryptoMapEntry): CryptoEntryReference | undefined {
    const entry = serving.derivedFrom ?? serving;
    for (const map of this.cryptoMaps.keys()) {
      const sequence = this.sequenceApplying(map, serving);
      if (sequence === undefined) continue;
      const name = this.cryptoMaps.get(map)?.dynamicEntries.get(sequence);
      if (entry.seq !== DYNAMIC_ENTRY_SEQUENCE || name === undefined) return { map, sequence };
      const declared = [...this.dynamicCryptoMaps.get(name)?.entries ?? []].find(([, each]) => this.dynamicTemplates.get(each) === entry);
      return declared === undefined ? undefined : { map, sequence, dynamicMap: { name, sequence: declared[0] } };
    }
    return undefined;
  }

  private entryReferredTo({ map, sequence, dynamicMap }: CryptoEntryReference, facts: IkePeerFacts | undefined): CryptoMapEntry | undefined {
    const declared = dynamicMap === undefined ? undefined : this.dynamicCryptoMaps.get(dynamicMap.name)?.entries.get(dynamicMap.sequence);
    const entry = declared === undefined ? this.cryptoMaps.get(map)?.staticEntries.get(sequence) : this.servingDynamicEntry(declared);
    const patch = facts === undefined ? null : entry?.tailoredTo?.(facts) ?? null;
    return entry === undefined || patch === null ? entry : { ...entry, ...patch, derivedFrom: entry, tailoredFor: facts };
  }

  closeChildSA(peerIP: string, spiIn: number): void {
    if (this.hasIkeSA(peerIP)) this.announceDelete(peerIP, spiIn);
    this.dropChildren(peerIP, (sa) => sa.spiIn === spiIn, 'manual');
  }

  // ── NAT path detection ─────────────────────────────────────────

  /**
   * RFC 3947 NAT-D: an initiator cannot know whether something ahead of
   * it rewrites addresses, so it does not try. It sends its own address
   * as its identity; the responder compares that claim against the
   * source it actually received (see `natT` in `onIkeOffer`) and reports
   * the verdict back in the accept. Detection therefore comes entirely
   * from the IKE exchange on UDP/500.
   *
   * This used to resolve the next hop through the global equipment
   * registry and ask that device for its masquerade address — knowledge
   * no real router has (docs/PRD-Frame-Only-Refactor.md P4).
   */
  private getApparentSourceIP(localIP: string, _peerIP: string): string {
    return localIP;
  }

  // ══════════════════════════════════════════════════════════════════
  // Show commands
  // ══════════════════════════════════════════════════════════════════

  showCryptoISAKMPSA(): string {
    const lines = ['IPv4 Crypto ISAKMP SA', 'dst             src             state          conn-id status'];
    for (const sa of this.ikeSecurityAssociations(1)) {
      const [responder, initiator] = sa.initiator ? [sa.remoteAddress, sa.localAddress] : [sa.localAddress, sa.remoteAddress];
      lines.push(
        `${padToWidth(responder, 16)}${padToWidth(initiator, 16)}${padToWidth(sa.state, 15)}${padToWidth(String(sa.connId), 8)}ACTIVE`,
      );
    }
    lines.push('', 'IPv6 Crypto ISAKMP SA', '');
    return lines.join('\n');
  }

  showCryptoISAKMPSADetail(): string {
    return renderIosIsakmpDetail(this.ikeSecurityAssociations(1));
  }

  private livenessView(): LivenessView | null {
    return this.dpdConfig === null ? null : livenessViewOf(this.dpdConfig);
  }

  private cookieText(spi: string): string {
    return spi.replace(/^0x/, '').toUpperCase().padStart(16, '0');
  }

  private isakmpAuthentication(sa: IKE_SA, entry: CryptoMapEntry | undefined): IkeAuthentication {
    if (this.certAuthOf(entry, 1)) return 'rsa-sig';
    const policy = this.effectiveIsakmpPolicies().find((candidate) => candidate.group === sa.group
      && canonicalIsakmpWord(candidate.encryption) === canonicalIsakmpWord(sa.encryption)
      && canonicalIsakmpWord(candidate.hash) === canonicalIsakmpWord(sa.hash));
    return policy?.auth === 'rsa-sig' || policy?.auth === 'rsa-encr' ? policy.auth : 'pre-share';
  }

  ikeSecurityAssociations(version?: IkeVersion): IkeSaView[] {
    const now = simulationNowMs();
    const views: IkeSaView[] = [];
    const common = (sa: IKE_SA | IKEv2_SA, entry: CryptoMapEntry | undefined) => ({
      connId: this.connIdOf(sa), localAddress: sa.localIP, fvrf: 'fvrf' in sa ? sa.fvrf : undefined, remoteAddress: sa.peerIP, port: sa.natT ? 4500 : 500,
      lifetimeSeconds: sa.lifetime, ageSeconds: Math.min(sa.lifetime, Math.floor((now - sa.created) / 1000)),
      establishedAtMs: sa.created, natTraversal: sa.natT, livenessRequests: sa.dpdSeq ?? 0,
      localIdentity: this.ikeContexts.get(sa.peerIP)?.localId ?? entry?.localIdentity ?? sa.localIP,
      remoteIdentity: this.ikeContexts.get(sa.peerIP)?.remoteId ?? (entry?.requirePeerIdentity && entry.acceptedPeerIdentities?.length === 1
        ? entry.acceptedPeerIdentities[0] : sa.peerIP),
      peerName: entry?.ikePeerName ?? null,
    });
    if (version !== 2) {
      for (const [peer, sa] of this.ikeSADB) {
        const spoken = sa.ikeVersion ?? 1;
        if (version !== undefined && spoken !== version) continue;
        const entry = this.entryNegotiatedWith(peer);
        views.push({
          ...common(sa, entry), version: spoken, aggressive: sa.exchangeMode === 'aggressive', state: sa.status, initiator: sa.role === 'initiator',
          established: sa.status === 'QM_IDLE' || sa.status === 'AM_ACTIVE',
          encryption: sa.encryption, integrity: sa.hash, dhGroup: sa.group,
          authentication: this.isakmpAuthentication(sa, entry), liveness: !sa.dpdEnabled ? null : sa.dpd === undefined ? this.livenessView() : livenessViewOf(sa.dpd),
          localSpi: this.cookieText(sa.spi), remoteSpi: null, failureReason: sa.failureReason,
        });
      }
    }
    if (version !== 1) {
      for (const [peer, sa] of this.ikev2SADB) {
        const entry = this.entryNegotiatedWith(peer);
        views.push({
          ...common(sa, entry), version: 2, aggressive: false, state: sa.status, initiator: sa.role === 'Initiator', established: sa.status === 'READY',
          encryption: sa.encryptionUsed, integrity: sa.integrityUsed, prf: sa.prfUsed, dhGroup: sa.dhGroupUsed,
          authentication: this.certAuthOf(entry, 2) ? 'rsa-sig' : 'pre-share', eap: this.ikeContexts.get(peer)?.eap,
          liveness: sa.dpd ? livenessViewOf(sa.dpd) : null,
          localSpi: this.cookieText(sa.spiLocal), remoteSpi: this.cookieText(sa.spiRemote),
        });
      }
    }
    return views;
  }

  private entryNegotiatedWith(peer: string): CryptoMapEntry | undefined {
    return this.negotiatedEntries.get(peer) ?? this.findEntryForPeer(peer, null) ?? undefined;
  }

  private policyOfSa(peer: string, sa: IPSec_SA): { interfaceName: string; policyName: string; entry?: CryptoMapEntry } {
    const interfaceName = sa.outIface || this.router._ipsecEgressInterfaceFor(peer) || '';
    const mapName = this.ifaceCryptoMap.get(interfaceName);
    const map = mapName === undefined ? undefined : this.cryptoMaps.get(mapName);
    if (map !== undefined) {
      const entries = [...map.staticEntries.values()].filter((entry) => entry.peers.includes(peer) || entry.peers.includes('0.0.0.0'));
      const entry = entries.find((candidate) => candidate.aclName === sa.aclName) ?? entries[0];
      return { interfaceName, policyName: map.name, entry };
    }
    const tunnel = this.tunnelProtection.has(interfaceName) ? interfaceName : [...this.tunnelProtection.keys()][0];
    if (tunnel !== undefined) return { interfaceName: tunnel, policyName: `${tunnel}-head-0` };
    return { interfaceName, policyName: this.findCryptoMapName() ?? '' };
  }

  ipsecSecurityAssociations(peerIP?: string): IpsecSaView[] {
    const now = simulationNowMs();
    const views: IpsecSaView[] = [];
    for (const [peer, sas] of this.ipsecSADB) {
      if (peerIP !== undefined && peer !== peerIP) continue;
      for (const sa of sas) {
        const { interfaceName, policyName, entry } = this.policyOfSa(peer, sa);
        const ageSeconds = Math.floor((now - sa.created) / 1000);
        const remaining = (bytes: number): number | null =>
          (sa.lifetimeKB > 0 ? Math.max(0, sa.lifetimeKB - Math.ceil(bytes / 1024)) : null);
        const connIds = this.ipsecConnIdsOf(sa);
        views.push({
          sa, interfaceName, policyName, policySequence: entry?.seq ?? this.referenceServing(peer, policyName) ?? 0,
          policyKind: (entry as { template?: string } | undefined)?.template ? 'template' : 'isakmp',
          ikeVersion: this.ikev2SADB.has(peer) ? 2 : 1,
          inboundConnId: connIds.inbound, outboundConnId: connIds.outbound,
          ageSeconds, remainingSeconds: Math.max(0, sa.lifetime - ageSeconds),
          inboundRemainingKilobytes: remaining(sa.bytesDecaps), outboundRemainingKilobytes: remaining(sa.bytesEncaps),
        });
      }
    }
    return views;
  }

  ipsecPolicies(): IpsecPolicyView[] {
    return [...this.cryptoMaps.values()].map((map) => ({
      name: map.name,
      interfaces: [...this.ifaceCryptoMap].filter(([, name]) => name === map.name).map(([iface]) => iface),
      entries: [...map.staticEntries.values()].filter((entry) => !entry.managedBy).sort((a, b) => a.seq - b.seq)
        .map((entry) => ({
          sequence: entry.seq, entry,
          currentPeer: entry.peers.find((peer) => this.hasIkeSA(peer)) ?? entry.peers[0] ?? null,
          lifetimeSeconds: entry.saLifetimeSeconds ?? this.globalSALifetimeSeconds,
          lifetimeKilobytes: entry.saLifetimeKilobytes ?? this.globalSALifetimeKB,
          transformSets: entry.transformSets.length > 0
            ? entry.transformSets.map((name) => ({ name, transforms: this.transformSets.get(name)?.transforms ?? [] }))
            : this.transformSetsOf(entry),
        })),
      dynamicReferences: [...map.dynamicEntries].sort((a, b) => a[0] - b[0]).map(([sequence, mapName]) => ({ sequence, mapName })),
    }));
  }

  protectedTunnels(): Array<{ interfaceName: string; profileName: string }> {
    return [...this.tunnelProtection].map(([interfaceName, protection]) => ({ interfaceName, profileName: protection.profileName }));
  }

  ipsecDefaults(): IpsecDefaultsView {
    return {
      lifetimeSeconds: this.globalSALifetimeSeconds, lifetimeKilobytes: this.globalSALifetimeKB,
      replayWindowSize: this.replayCheckingDisabled ? 0 : this.replayWindowSize,
      liveness: this.livenessView(), natTraversal: this.natTraversalPolicy !== 'disable',
    };
  }

  configuredCryptoMapEntries(): CryptoMapEntry[] {
    return [...this.cryptoMaps.values()].flatMap((map) => [...map.staticEntries.values()]);
  }

  forgetIkev2Objects(prefix: string): void {
    for (const store of [this.ikev2Proposals, this.ikev2Profiles]) {
      for (const name of [...store.keys()]) if (name.startsWith(prefix)) store.delete(name);
    }
  }

  showCryptoISAKMP(): string {
    const lines: string[] = [];
    if (this.natKeepaliveInterval > 0) {
      lines.push(`IKE Keepalive: nat keepalive ${this.natKeepaliveInterval}`);
    }
    if (this.dpdConfig) {
      lines.push(`IKE Keepalive: keepalive ${completeDpdArguments(this.dpdConfig)}`);
    }
    if (this.aggressiveMode) {
      lines.push('IKE Exchange Mode: Aggressive');
    }
    if (lines.length === 0) lines.push('IKE global config:');
    return lines.join('\n');
  }

  private policyBlock(p: ISAKMPPolicy, title: string): string[] {
    return [
      `${title} ${p.priority}`,
      `\tencryption algorithm:   ${this.formatEncForPolicy(p.encryption)}`,
      `\thash algorithm:         ${this.formatHashForPolicy(p.hash)}`,
      `\tauthentication method:  ${p.auth === 'pre-share' ? 'Pre-Shared Key' : p.auth === 'rsa-sig' ? 'Rivest-Shamir-Adleman Signature' : p.auth === 'rsa-encr' ? 'Rivest-Shamir-Adleman Encryption' : p.auth}`,
      `\tDiffie-Hellman group:   #${p.group} (${dhGroupBits(p.group)} bit)`,
      `\tlifetime:               ${p.lifetime} seconds, no volume limit`,
    ];
  }

  showCryptoISAKMPPolicy(): string {
    const lines: string[] = ['Global IKE policy'];
    const title = this.usingDefaultIkePolicies() ? 'Default protection suite of priority' : 'Protection suite of priority';
    for (const p of this.effectiveIsakmpPolicies()) lines.push(...this.policyBlock(p, title));
    return lines.join('\n');
  }

  showCryptoISAKMPDefaultPolicy(): string {
    if (!this.usingDefaultIkePolicies()) return '';
    return DEFAULT_ISAKMP_POLICIES.flatMap((p) => this.policyBlock(p, 'Default protection suite of priority')).join('\n');
  }

  showCryptoIPSecTransformSetDefault(): string {
    if (!this.defaultTransformSetEnabled) return '';
    return DEFAULT_TRANSFORM_SETS.flatMap((t) => [
      `Transform set ${t.name}: { ${t.transforms.join(' ')} }`,
      `   will negotiate = { ${t.mode === 'transport' ? 'Transport' : 'Tunnel'}, },`,
    ]).join('\n');
  }

  showCryptoISAKMPPeers(address?: string): string {
    const peers = new Map<string, { port: number; identity: string }>();
    for (const sa of this.ikeSADB.values()) {
      if (sa.status !== 'QM_IDLE') continue;
      if (address !== undefined && sa.peerIP !== address) continue;
      peers.set(sa.peerIP, { port: sa.natT ? 4500 : 500, identity: sa.peerIP });
    }
    return [...peers].flatMap(([ip, peer]) => [`Peer: ${ip} Port: ${peer.port}`, `Phase1 id: ${peer.identity}`]).join('\n');
  }

  private formatEncForPolicy(enc: string): string {
    if (enc === 'aes 256') return 'AES - Advanced Encryption Standard (256 bit keys).';
    if (enc === 'aes 192') return 'AES - Advanced Encryption Standard (192 bit keys).';
    if (enc === 'aes') return 'AES - Advanced Encryption Standard (128 bit keys).';
    if (enc === '3des') return 'Three key triple DES';
    return enc.toUpperCase();
  }

  private formatHashForPolicy(hash: string): string {
    const map: Record<string, string> = {
      sha: 'Secure Hash Standard',
      sha256: 'Secure Hash Standard 2 (256 bit)',
      sha384: 'Secure Hash Standard 2 (384 bit)',
      sha512: 'Secure Hash Standard 2 (512 bit)',
      md5: 'Message Digest 5',
    };
    return map[hash] || hash.toUpperCase();
  }

  showCryptoIPSecSA(peerIP?: string, interfaceName?: string): string {
    return this.renderIpsecSas(false, peerIP, interfaceName);
  }

  showCryptoIPSecSADetail(peerIP?: string, interfaceName?: string): string {
    return this.renderIpsecSas(true, peerIP, interfaceName);
  }

  private renderIpsecSas(detail: boolean, peerIP?: string, interfaceName?: string): string {
    const views = this.ipsecSecurityAssociations(peerIP)
      .filter((view) => interfaceName === undefined || view.interfaceName === interfaceName);
    return views.length === 0 ? 'No IPSec SAs established.' : renderIosIpsecSas(views, detail);
  }

  showCryptoIPSecProfile(): string {
    if (this.ipsecProfiles.size === 0) return 'No IPSec profiles configured.';
    const lines: string[] = [];
    for (const [, prof] of this.ipsecProfiles) {
      lines.push(`IPsec Profile "${prof.name}"`);
      lines.push(`  Transform sets: { ${prof.transformSetName}: { ${this.transformSets.get(prof.transformSetName)?.transforms.join(' ') || ''} } }`);
      lines.push(`  Mode: ${prof.mode}`);
    }
    return lines.join('\n');
  }

  showCryptoDynamicMap(): string {
    if (this.dynamicCryptoMaps.size === 0) return 'No dynamic crypto maps configured.';
    const lines: string[] = [];
    for (const [, dmap] of this.dynamicCryptoMaps) {
      for (const [, entry] of dmap.entries) {
        lines.push(`Crypto Dynamic Map "${dmap.name}" ${entry.seq}`);
        lines.push(`\tTransform sets={`);
        for (const ts of entry.transformSets) {
          lines.push(`\t\t${ts}: { ${this.transformSets.get(ts)?.transforms.join(' ') || ''} },`);
        }
        lines.push(`\t}`);
      }
    }
    return lines.join('\n');
  }

  private findInterfaceForPeer(peerIP: string): string | null {
    try {
      const route = (this.router as any).lookupRoute(new IPAddress(peerAddress(peerIP)));
      if (route?.iface) return route.iface;
    } catch { /* ignore */ }
    return this.router._ipsecEgressInterfaceFor(peerAddress(peerIP)) ?? null;
  }

  private findCryptoMapName(): string | null {
    for (const [, name] of this.ifaceCryptoMap) return name;
    return null;
  }

  /**
   * Build SA traffic selectors from an ACL (RFC 4301 §4.4.2 field #12).
   * Extracts the first matching ACE's source/destination selectors.
   */
  selectorsForEntry(entry: { aclName?: string; trafficSelectors?: SATrafficSelector } | undefined): SATrafficSelector {
    if (entry?.trafficSelectors) return entry.trafficSelectors;
    return this.buildTrafficSelectorsFromACL(entry?.aclName || '');
  }

  private selectorsForPacket(entry: CryptoMapEntry, pkt: IPv4Packet): SATrafficSelector {
    const all = this.allSelectorsForEntry(entry);
    return all.find((selector) => selectorsCover(selector, pkt)) ?? all[0];
  }

  private allSelectorsForEntry(entry: { aclName?: string; trafficSelectors?: SATrafficSelector } | undefined): SATrafficSelector[] {
    if (entry?.trafficSelectors) return [entry.trafficSelectors];
    const fromList = this.trafficSelectorsOfACL(entry?.aclName || '');
    return fromList.length > 0 ? fromList : [defaultTrafficSelectors()];
  }

  buildTrafficSelectorsFromACL(aclName: string): SATrafficSelector {
    return this.trafficSelectorsOfACL(aclName)[0] ?? defaultTrafficSelectors();
  }

  private trafficSelectorsOfACL(aclName: string): SATrafficSelector[] {
    const acl = (this.router as any)._getAccessListsInternal?.()?.find((a: any) =>
      a.name === aclName || String(a.id) === aclName);
    const entries: any[] = acl?.entries ?? [];
    return entries.filter((e) => e.action !== 'deny').map((e) => {
      return {
        srcAddress: e.srcIP?.toString?.() || '',
        srcWildcard: e.srcWildcard?.toString?.() || '',
        dstAddress: e.dstIP?.toString?.() || '',
        dstWildcard: e.dstWildcard?.toString?.() || '',
        protocol: typeof e.protocol === 'number' ? e.protocol : 0,
        srcPort: e.srcPort || 0,
        dstPort: e.dstPort || 0,
      };
    });
  }

  showCryptoIPSecTransformSet(): string {
    if (this.transformSets.size === 0) return 'No transform sets defined.';
    const lines: string[] = [];
    for (const [, ts] of this.transformSets) {
      if (ts.name.startsWith(EZVPN_TRANSFORM_PREFIX)) continue;
      lines.push(`Transform set ${ts.name}: { ${ts.transforms.join(' ')} }`);
      lines.push(`   will negotiate = { ${ts.mode === 'transport' ? 'Transport' : 'Tunnel'} },`);
    }
    return lines.join('\n');
  }

  showCryptoMap(scope: CryptoMapScope = {}, rulesOf: AccessListRules = () => []): string {
    const policies = this.ipsecPolicies().filter((policy) =>
      (scope.tag === undefined || policy.name === scope.tag)
      && (scope.interfaceName === undefined || policy.interfaces.includes(scope.interfaceName)));
    return renderIosCryptoMaps(policies, rulesOf) || 'No crypto maps configured.';
  }

  showCryptoIKEv2SA(): string {
    if (this.ikev2SADB.size === 0) return 'There are no IKEv2 SAs.';
    return renderIosIkev2Sas(this.ikeSecurityAssociations(2), false);
  }

  showCryptoIKEv2SADetail(): string {
    if (this.ikev2SADB.size === 0) return 'There are no IKEv2 SAs.';
    return renderIosIkev2Sas(this.ikeSecurityAssociations(2), true);
  }

  showCryptoIKEv2Session(detail = false): string {
    if (this.ikev2SADB.size === 0) return 'There are no IKEv2 SAs.';
    return renderIosIkev2Sessions(this.ikeSecurityAssociations(2), this.ipsecSecurityAssociations(), detail);
  }

  showCryptoIKEv2SessionDetail(): string {
    return this.showCryptoIKEv2Session(true);
  }

  showCryptoEngineConnections(): string {
    return renderIosEngineConnections(this.ipsecSecurityAssociations(), this.ikeSecurityAssociations());
  }

  private connIds = new WeakMap<object, number>();
  private lastConnId = ISAKMP_CONN_ID_BASE;
  private ipsecConnIds = new WeakMap<object, { inbound: number; outbound: number }>();
  private lastIpsecConnId = 0;

  private connIdOf(sa: object): number {
    let id = this.connIds.get(sa);
    if (id === undefined) {
      this.lastConnId += 1;
      id = this.lastConnId;
      this.connIds.set(sa, id);
    }
    return id;
  }

  private ipsecConnIdsOf(sa: object): { inbound: number; outbound: number } {
    let ids = this.ipsecConnIds.get(sa);
    if (ids === undefined) {
      ids = { inbound: this.lastIpsecConnId + 1, outbound: this.lastIpsecConnId + 2 };
      this.lastIpsecConnId += 2;
      this.ipsecConnIds.set(sa, ids);
    }
    return ids;
  }

  private flowText(selector: SATrafficSelector): string {
    const protocol = ({ 0: 'ip', 1: 'icmp', 6: 'tcp', 17: 'udp' } as Record<number, string>)[selector.protocol] ?? String(selector.protocol);
    const side = (end: SelectorEnd): string => (end.mask === '255.255.255.255' ? `host ${end.address}` : `${end.address}/${end.mask}`);
    return `permit ${protocol} ${side(localEnd(selector))} ${side(remoteEnd(selector))}`;
  }

  tunnelMtuTowards(remoteIp: string): number | null {
    const room = [...this.ipsecSADB.values()].flat()
      .filter((sa) => selectorPairs(sa.trafficSelectors).some((pair) => sideCovers(pair.dstAddress, pair.dstWildcard, remoteIp)))
      .map((sa) => sa.ipMTU);
    return room.length === 0 ? null : Math.min(...room);
  }

  cryptoSessions(): CryptoSession[] {
    const now = simulationNowMs();
    const peers = new Set<string>([...this.ikeSADB.keys(), ...this.ikev2SADB.keys(), ...this.ipsecSADB.keys()]);
    const sessions: CryptoSession[] = [];
    for (const peer of peers) {
      const ipsec = this.ipsecSADB.get(peer) ?? [];
      const ike: CryptoSession['ike'] = [];
      let created = now;
      let natT = false;
      const v1 = this.ikeSADB.get(peer);
      if (v1) {
        created = Math.min(created, v1.created);
        natT = natT || v1.natT;
        const capabilities = `${v1.dpdEnabled ? 'D' : ''}${v1.natT ? 'N' : ''}` || '(none)';
        ike.push({
          local: v1.localIP, remote: peer, active: v1.status === 'QM_IDLE', connId: this.connIdOf(v1),
          remainingSeconds: Math.max(0, v1.lifetime - Math.floor((now - v1.created) / 1000)), capabilities,
        });
      }
      const v2 = this.ikev2SADB.get(peer);
      if (v2) {
        created = Math.min(created, v2.created);
        natT = natT || v2.natT;
        const capabilities = `${v2.dpdEnabled ? 'D' : ''}${v2.natT ? 'N' : ''}` || '(none)';
        ike.push({
          local: v2.localIP, remote: peer, active: v2.status === 'READY', connId: this.connIdOf(v2),
          remainingSeconds: Math.max(0, v2.lifetime - Math.floor((now - v2.created) / 1000)), capabilities,
        });
      }
      for (const sa of ipsec) created = Math.min(created, sa.created);
      const interfaceName = ipsec[0]?.outIface || this.router._ipsecEgressInterfaceFor(peer) || '';
      sessions.push({
        peer, port: natT ? 4500 : 500, interfaceName, phase1Id: peer,
        uptimeSeconds: Math.floor((now - created) / 1000), ike,
        flows: ipsec.map((sa) => ({
          permit: this.flowText(sa.trafficSelectors), activeSas: 2, origin: 'crypto map',
          decapsulated: sa.pktsDecaps, decapsulationDrops: sa.recvErrors,
          encapsulated: sa.pktsEncaps, encapsulationDrops: sa.sendErrors,
          remainingKilobytes: Math.max(0, sa.lifetimeKB - Math.floor((sa.bytesEncaps + sa.bytesDecaps) / 1024)),
          remainingSeconds: Math.max(0, sa.lifetime - Math.floor((now - sa.created) / 1000)),
        })),
      });
    }
    for (const [interfaceName, mapName] of this.ifaceCryptoMap) this.addConfiguredFlows(sessions, interfaceName, mapName);
    return sessions;
  }

  private addConfiguredFlows(sessions: CryptoSession[], interfaceName: string, mapName: string): void {
    for (const entry of this.cryptoMaps.get(mapName)?.staticEntries.values() ?? []) {
      for (const peer of entry.peers) {
        let session = sessions.find((known) => known.peer === peer);
        if (session === undefined) {
          session = { peer, port: 500, interfaceName, phase1Id: '(none)', uptimeSeconds: null, ike: [], flows: [] };
          sessions.push(session);
        }
        const listed = new Set(session.flows.map((flow) => flow.permit));
        for (const permit of this.allSelectorsForEntry(entry).map((selector) => this.flowText(selector))) {
          if (listed.has(permit)) continue;
          session.flows.push({
            permit, activeSas: 0, origin: 'crypto map', decapsulated: 0, decapsulationDrops: 0,
            encapsulated: 0, encapsulationDrops: 0, remainingKilobytes: 0, remainingSeconds: 0,
          });
        }
      }
    }
  }

  showCryptoIPSecSALifetime(): string {
    return formatSaLifetime(this.globalSALifetimeKB, this.globalSALifetimeSeconds);
  }

  showCryptoSession(mode: CryptoSessionMode = 'plain'): string {
    return renderCryptoSessions(this.cryptoSessions(), mode);
  }

  showCryptoEngineBrief(): string {
    const lines: string[] = [
      'crypto engine name:  Cisco Software Crypto Engine',
      `crypto engine type:  software`,
      `State: Enabled`,
    ];
    let totalSAs = 0;
    for (const [, sas] of this.ipsecSADB) totalSAs += sas.length;
    lines.push(`Number of IPSec SAs: ${totalSAs}`);
    lines.push(`Number of IKEv1 SAs: ${this.ikeSADB.size}`);
    lines.push(`Number of IKEv2 SAs: ${this.ikev2SADB.size}`);
    if (this.multicastSADB.size > 0) {
      lines.push(`Number of Multicast SAs: ${this.multicastSADB.size}`);
    }
    return lines.join('\n');
  }

  showCryptoEngineConfiguration(): string {
    const lines: string[] = [
      'crypto engine name:  Cisco Software Crypto Engine',
      `Crypto engine state: Enabled`,
      ``,
      `IPSec global SA lifetime: ${this.globalSALifetimeSeconds} seconds`,
      `IPSec global SA lifetime: ${this.globalSALifetimeKB} kilobytes`,
      `Anti-replay window size: ${this.replayWindowSize}`,
    ];
    if (this.debugIsakmp) lines.push('debug crypto isakmp: ENABLED');
    if (this.debugIpsec) lines.push('debug crypto ipsec: ENABLED');
    if (this.debugIkev2) lines.push('debug crypto ikev2: ENABLED');
    return lines.join('\n');
  }

  showSecurityPolicy(): string {
    if (this.spd.length === 0) return 'No security policies configured (SPD empty).';
    const lines: string[] = ['Security Policy Database (SPD) — RFC 4301', ''];
    lines.push('ID    Direction  Action    Source                Destination           Proto');
    lines.push('─'.repeat(85));
    for (const sp of this.spd) {
      const src = sp.srcAddress ? `${sp.srcAddress}/${sp.srcWildcard || '0.0.0.0'}` : 'any';
      const dst = sp.dstAddress ? `${sp.dstAddress}/${sp.dstWildcard || '0.0.0.0'}` : 'any';
      const proto = sp.protocol === 0 ? 'any' : String(sp.protocol);
      lines.push(
        `${padToWidth(String(sp.id), 6)}${padToWidth(sp.direction, 11)}${padToWidth(sp.action, 10)}${padToWidth(src, 22)}${padToWidth(dst, 22)}${proto}`
      );
    }
    return lines.join('\n');
  }

  showCryptoIKEv2Proposal(): string {
    if (this.ikev2Proposals.size === 0) return 'No IKEv2 proposals configured.';
    const lines: string[] = [];
    for (const [name, prop] of this.ikev2Proposals) {
      if (name.startsWith('#')) continue;
      lines.push(`IKEv2 Proposal: ${name}`);
      lines.push(`  Encryption  : ${prop.encryption.length > 0 ? prop.encryption.join(', ') : '(none)'}`);
      lines.push(`  Integrity   : ${prop.integrity.length > 0 ? prop.integrity.join(', ') : '(none)'}`);
      lines.push(`  DH Group    : ${prop.dhGroup.length > 0 ? prop.dhGroup.join(', ') : '(none)'}`);
      lines.push('');
    }
    return lines.join('\n');
  }

  showCryptoIKEv2Policy(): string {
    if (this.ikev2Policies.size === 0) return 'No IKEv2 policies configured.';
    return [...this.ikev2Policies].map(([name, policy]) => ikev2PolicyView(name, policy)).join('\n');
  }

  showCryptoIKEv2Profile(): string {
    const profiles = [...this.ikev2Profiles.values()].filter(({ name }) => !name.startsWith('#'));
    if (profiles.length === 0) return 'No IKEv2 profiles configured.';
    return profiles.map((profile) => ikev2ProfileView(profile, {
      references: this.ikev2ProfileReferences(profile.name), dpd: profile.dpd ?? this.ikev2GlobalDpd ?? undefined, natKeepalive: this.ikev2NatKeepalive,
    })).join('\n\n');
  }

  private ikev2ProfileReferences(name: string): number {
    const entries = [...this.cryptoMaps.values()].flatMap((map) => [...map.staticEntries.values()]);
    return entries.filter((entry) => entry.ikev2ProfileName === name).length
      + [...this.ipsecProfiles.values()].filter((profile) => profile.ikev2Profile === name).length;
  }

  showCryptoIKEv2Keyring(): string {
    if (this.ikev2Keyrings.size === 0) return 'No IKEv2 keyrings configured.';
    const lines: string[] = [];
    for (const [name, kr] of this.ikev2Keyrings) {
      lines.push(`Keyring: ${name}`);
      for (const [peerName, peer] of kr.peers) {
        lines.push(`  Peer: ${peerName}`);
        if (peer.address) lines.push(`    Address: ${peer.address}`);
        if (peer.identity) lines.push(`    Identity: ${describeRemoteMatch(peer.identity)}`);
        if (holdsKey(peer)) lines.push(`    Pre-shared key: ${'*'.repeat(8)}`);
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  showCryptoISAKMPKey(): string {
    if (this.preSharedKeys.size === 0) return 'No pre-shared keys configured.';
    const lines: string[] = ['Keychain  Hostname / Address   Preshared Key'];
    for (const { identity, key } of this.preSharedKeys) {
      lines.push(`default   ${padToWidth(identity, 21)}${this.openSecret(key).replace(/./g, '*')}`);
    }
    return lines.join('\n');
  }

  // ── Multicast SA Show Commands (RFC 4301 §4.1) ──────────────────────

  showCryptoIPSecMulticastSA(): string {
    if (this.multicastSADB.size === 0) return 'No multicast IPSec SAs established.';

    const lines: string[] = ['Multicast IPSec Security Associations', ''];
    const localIPs = this.getAllLocalIPs();

    for (const [, msa] of this.multicastSADB) {
      const isSender = localIPs.includes(msa.senderAddress);
      const role = isSender ? 'Sender' : 'Receiver';

      lines.push(`  Group: ${msa.groupAddress}`);
      lines.push(`    Sender: ${msa.senderAddress}`);
      lines.push(`    SPI: ${spiHex(msa.spi)} (${msa.spi})`);
      lines.push(`    Protocol: ${msa.protocol.toUpperCase()}`);
      lines.push(`    Transform: ${msa.transforms.join(' ')}`);
      lines.push(`    Mode: ${msa.mode}`);
      lines.push(`    Role: ${role}`);
      lines.push(`    Anti-replay: ${msa.antiReplayEnabled ? 'Enabled' : 'Disabled (RFC 4301 §4.1 recommendation)'}`);
      lines.push(`    Receivers: ${msa.receivers.length > 0 ? msa.receivers.join(', ') : '(none)'}`);
      lines.push(`    #pkts encaps: ${msa.pktsEncaps}, #pkts decaps: ${msa.pktsDecaps}`);
      lines.push(`    #send errors: ${msa.sendErrors}, #recv errors: ${msa.recvErrors}`);

      const elapsedSec = Math.floor((simulationNowMs() - msa.created) / 1000);
      const remainingSec = Math.max(0, msa.lifetime - elapsedSec);
      lines.push(`    SA lifetime: ${msa.lifetime}s, remaining: ${remainingSec}s`);
      lines.push(`    Outbound sequence number: ${msa.outboundSeqNum}`);

      // Show crypto keys info
      const ck = msa.cryptoKeys;
      if (ck.espEncAlgorithm !== 'null') {
        lines.push(`    ESP encryption: ${ck.espEncAlgorithm} (${ck.espEncKeyLength}-bit key)`);
      }
      if (ck.espAuthAlgorithm !== 'none' && !isCombinedModeAuthentication(ck.espAuthAlgorithm)) {
        lines.push(`    ESP authentication: ${ck.espAuthAlgorithm} (${ck.espAuthKeyLength}-bit key)`);
      }
      if (ck.ahAuthAlgorithm !== 'none') {
        lines.push(`    AH authentication: ${ck.ahAuthAlgorithm} (${ck.ahAuthKeyLength}-bit key)`);
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  showRunningConfigInterface(ifName: string): string[] {
    const lines: string[] = [];
    const mapName = this.ifaceCryptoMap.get(ifName);
    if (mapName && !mapName.startsWith('_ezvpn_')) lines.push(` crypto map ${mapName}`);
    lines.push(...this.ezvpnClient.interfaceLines(ifName));
    const df = this.dfBitByInterface.get(ifName);
    if (df) lines.push(` crypto ipsec df-bit ${df}`);
    const fragmentation = this.fragmentationByInterface.get(ifName);
    if (fragmentation) lines.push(` crypto ipsec fragmentation ${fragmentation}`);
    const tp = this.tunnelProtection.get(ifName);
    if (tp) lines.push(` tunnel protection ipsec profile ${tp.profileName}${tp.shared ? ' shared' : ''}`);
    return lines;
  }

  clearISAKMPSAs(peer?: string): number {
    return this.clearIkeStore(this.ikeSADB, peer);
  }

  clearIKEv2SAs(peer?: string): number {
    return this.clearIkeStore(this.ikev2SADB, peer);
  }

  private clearIkeStore(store: ReadonlyMap<string, unknown>, peer?: string): number {
    let removed = 0;
    for (const p of peer ? [peer] : [...store.keys()]) {
      if (!store.has(p)) continue;
      const version = this.ikeContexts.get(p)?.version;
      if (this.hasIkeSA(p)) this.announceDelete(p);
      if (version === 2) this.dropChildren(p, () => true, 'manual');
      this.dropIkeSA(p, 'manual');
      removed++;
    }
    return removed;
  }

  clearSACounters(): void {
    for (const sa of [...this.ipsecSADB.values()].flat()) Object.assign(sa, { pktsEncaps: 0, pktsDecaps: 0, sendErrors: 0, recvErrors: 0, pktsReplay: 0 });
  }

  clearIPSecSAs(peer?: string): number {
    let removed = 0;
    for (const p of peer ? [peer] : [...this.ipsecSADB.keys()]) {
      if (this.hasIkeSA(p)) for (const sa of this.ipsecSADB.get(p) ?? []) this.announceDelete(p, sa.spiIn);
      removed += this.dropChildren(p, () => true, 'manual');
    }
    return removed;
  }

  getISAKMPPolicies(): readonly ISAKMPPolicy[] {
    return [...this.isakmpPolicies.values()];
  }

  getTransformSets(): readonly TransformSet[] {
    return [...this.transformSets.values()];
  }

  getIPSecProfiles(): readonly IPSecProfile[] {
    return [...this.ipsecProfiles.values()];
  }

  carriesSelectors(peerIP: string, wanted: SATrafficSelector | undefined): boolean {
    return this.getIPSecSAs(peerIP).some((sa) => wanted === undefined || selectorsOverlap(sa.trafficSelectors, wanted));
  }

  getIPSecSAs(peerIP: string): readonly IPSec_SA[] {
    return this.ipsecSADB.get(peerIP) ?? [];
  }

  setClientPolicy(mapName: string, patch: Partial<MapClientPolicy> | null): void {
    if (patch === null) { this.mapClientPolicies.delete(mapName); return; }
    this.mapClientPolicies.set(mapName, { respond: false, ...this.mapClientPolicies.get(mapName), ...patch });
  }

  clientPolicyOf(mapName: string): MapClientPolicy | undefined {
    return this.mapClientPolicies.get(mapName);
  }

  clientPolicyForPeer(peer: string): MapClientPolicy | null {
    const iface = this.findInterfaceForPeer(peer);
    const mapName = iface ? this.ifaceCryptoMap.get(iface) : undefined;
    return mapName ? this.mapClientPolicies.get(mapName) ?? null : null;
  }

  peerOfInboundSpi(spi: number): string | undefined {
    return this.spiToSA.get(spi)?.peerIP;
  }

  peerPortOf(peerIP: string): number | undefined {
    return this.translatedPorts.get(peerIP);
  }

  negotiatedEntryFor(peerIP: string): CryptoMapEntry | undefined {
    return this.negotiatedEntries.get(peerIP);
  }

  setConfigMethod(handler: IkeConfigMethod | null): void {
    this.configMethod = handler;
  }

  requestConfigFor(peerIP: string, request: IkeConfigRequest): void {
    this.configRequests.set(peerIP, request);
  }

  forgetConfigRequestFor(peerIP: string): void {
    this.configRequests.delete(peerIP);
    this.configReplies.delete(peerIP);
  }

  configReplyFor(peerIP: string): IkeConfigReply | undefined {
    return this.configReplies.get(peerIP);
  }

  ikeSAFor(peerIP: string): Readonly<IKE_SA> | undefined {
    const sa = this.ikeSADB.get(peerIP);
    return sa === undefined || sa.failureReason !== undefined ? undefined : sa;
  }

  ikev2SAFor(peerIP: string): Readonly<IKEv2_SA> | undefined {
    const sa = this.ikev2SADB.get(peerIP);
    return sa?.status === 'READY' ? sa : undefined;
  }

  hasIkeSA(peerIP: string): boolean {
    const v2 = this.ikev2SADB.get(peerIP);
    if (v2 && v2.status === 'READY') return true;
    const v1 = this.ikeSADB.get(peerIP);
    return v1 !== undefined && v1.failureReason === undefined && v1.status === 'QM_IDLE';
  }

  clearAllSAs(): { ikeSAs: number; ikev2SAs: number; ipsecSAs: number } {
    const ipsecSAs = this.clearIPSecSAs();
    return { ikeSAs: this.clearISAKMPSAs(), ikev2SAs: this.clearIKEv2SAs(), ipsecSAs };
  }

  clearSessions(): number {
    const total = this.clearAllSAs();
    return total.ikeSAs + total.ikev2SAs + total.ipsecSAs;
  }

  asRunningConfigLines(): string[] {
    const lines: string[] = [];
    if (this.globalSALifetimeSeconds !== 3600) {
      lines.push(`crypto ipsec security-association lifetime seconds ${this.globalSALifetimeSeconds}`);
    }
    if (this.globalSALifetimeKB !== 4608000) {
      lines.push(`crypto ipsec security-association lifetime kilobytes ${this.globalSALifetimeKB}`);
    }
    if (this.replayWindowSize !== 64) {
      lines.push(`crypto ipsec security-association replay window-size ${this.replayWindowSize}`);
    }
    if (!this.ikeEnabled) lines.push('no crypto isakmp enable');
    if (!this.defaultIkePolicyEnabled) lines.push('no crypto isakmp default policy');
    if (!this.defaultTransformSetEnabled) lines.push('no crypto ipsec transform-set default');
    if (this.passiveMode) lines.push('crypto ipsec optional');
    if (this.passiveMode && this.optionalRetrySeconds !== DEFAULT_OPTIONAL_RETRY_SECONDS) lines.push(`crypto ipsec optional retry ${this.optionalRetrySeconds}`);
    if (this.replayCheckingDisabled) lines.push('crypto ipsec security-association replay disable');
    if (this.idleTimeGlobalSec !== null) lines.push(`crypto ipsec security-association idle-time ${this.idleTimeGlobalSec}`);
    if (this.sessionLogging) lines.push('crypto logging session');
    if (this.ikev2GlobalDpd) lines.push(`crypto ikev2 dpd ${completeDpdArguments(this.ikev2GlobalDpd)}`);
    if (this.aggressiveModeRefused) lines.push('crypto isakmp aggressive-mode disable');
    if (this.esnDefault) lines.push('crypto ipsec security-association esn');
    if (this.dfBitGlobal !== 'copy') lines.push(`crypto ipsec df-bit ${this.dfBitGlobal}`);
    if (this.fragmentationGlobal !== 'before-encryption') lines.push(`crypto ipsec fragmentation ${this.fragmentationGlobal}`);
    for (const [, p] of [...this.isakmpPolicies].sort((a, b) => a[0] - b[0])) {
      lines.push(`crypto isakmp policy ${p.priority}`);
      if (p.encryption) lines.push(` encryption ${p.encryption}`);
      if (p.hash) lines.push(` hash ${p.hash}`);
      if (p.auth) lines.push(` authentication ${p.auth}`);
      if (p.group) lines.push(` group ${p.group}`);
      if (p.lifetime !== 86400) lines.push(` lifetime ${p.lifetime}`);
    }
    lines.push(...this.preSharedKeys.globalLines());
    for (const { name, peers } of this.isakmpKeyrings.values()) lines.push(`crypto keyring ${name}`, ...peers.keyringLines());
    for (const profile of this.isakmpProfiles.values()) lines.push(...isakmpProfileLines(profile));
    if (this.natKeepaliveInterval > 0) {
      lines.push(`crypto isakmp nat keepalive ${this.natKeepaliveInterval}`);
    }
    if (this.dpdConfig) {
      lines.push(`crypto isakmp keepalive ${isakmpKeepaliveArguments(this.dpdConfig)}`);
    }
    for (const [, ts] of this.transformSets) {
      if (ts.name.startsWith(EZVPN_TRANSFORM_PREFIX)) continue;
      lines.push(`crypto ipsec transform-set ${ts.name} ${ts.transforms.join(' ')}`);
      if (ts.mode !== 'tunnel') lines.push(` mode ${ts.mode}`);
    }
    for (const [, prof] of this.ipsecProfiles) {
      lines.push(`crypto ipsec profile ${prof.name}`);
      if (prof.transformSetName) lines.push(` set transform-set ${prof.transformSetName}`);
      if (prof.pfsGroup) lines.push(` set pfs ${prof.pfsGroup}`);
      if (prof.ikev2Profile) lines.push(` set ikev2-profile ${prof.ikev2Profile}`);
      if (prof.saLifetimeSeconds) lines.push(` set security-association lifetime seconds ${prof.saLifetimeSeconds}`);
      if (prof.saLifetimeKilobytes) lines.push(` set security-association lifetime kilobytes ${prof.saLifetimeKilobytes}`);
      lines.push(...reverseRouteLines(prof.reverseRoute));
    }
    for (const [, cmap] of this.cryptoMaps) {
      for (const [, entry] of [...cmap.staticEntries].sort((a, b) => a[0] - b[0])) {
        if (entry.managedBy) continue;
        lines.push(`crypto map ${cmap.name} ${entry.seq} ${entry.type}`);
        if (entry.description) lines.push(` description ${entry.description}`);
        lines.push(...(entry.peerList?.configLines() ?? entry.peers.map((peer) => ` set peer ${peer}`)));
        for (const t of entry.transformSets) lines.push(` set transform-set ${t}`);
        if (entry.aclName) lines.push(` match address ${entry.aclName}`);
        if (entry.pfsGroup) lines.push(` set pfs ${entry.pfsGroup}`);
        if (entry.saLifetimeSeconds) lines.push(` set security-association lifetime seconds ${entry.saLifetimeSeconds}`);
        if (entry.saLifetimeKilobytes) lines.push(` set security-association lifetime kilobytes ${entry.saLifetimeKilobytes}`);
        if (entry.ikev2ProfileName) lines.push(` set ikev2-profile ${entry.ikev2ProfileName}`);
        if (entry.isakmpProfileName) lines.push(` set isakmp-profile ${entry.isakmpProfileName}`);
        if (entry.identityName) lines.push(` set identity ${entry.identityName}`);
        lines.push(...reverseRouteLines(entry.reverseRoute));
      }
      for (const [seq, dynName] of [...cmap.dynamicEntries].sort((a, b) => a[0] - b[0])) {
        lines.push(`crypto map ${cmap.name} ${seq} ipsec-isakmp dynamic ${dynName}`);
      }
    }
    for (const [tag, policy] of this.mapClientPolicies) {
      if (policy.authenticationList) lines.push(`crypto map ${tag} client authentication list ${policy.authenticationList}`);
      if (policy.authorizationList) lines.push(`crypto map ${tag} isakmp authorization list ${policy.authorizationList}`);
      if (policy.respond) lines.push(`crypto map ${tag} client configuration address respond`);
      if (policy.initiate) lines.push(`crypto map ${tag} client configuration address initiate`);
    }
    lines.push(...this.ezvpn.renderGroupLines());
    lines.push(...this.ezvpnClient.renderConfigLines());
    for (const [, dyn] of this.dynamicCryptoMaps) {
      for (const [, entry] of [...dyn.entries].sort((a, b) => a[0] - b[0])) {
        lines.push(`crypto dynamic-map ${dyn.name} ${entry.seq}`);
        if (entry.description) lines.push(` description ${entry.description}`);
        for (const t of entry.transformSets) lines.push(` set transform-set ${t}`);
        if (entry.aclName) lines.push(` match address ${entry.aclName}`);
        if (entry.pfsGroup) lines.push(` set pfs ${entry.pfsGroup}`);
        if (entry.saLifetimeSeconds) lines.push(` set security-association lifetime seconds ${entry.saLifetimeSeconds}`);
        if (entry.saLifetimeKilobytes) lines.push(` set security-association lifetime kilobytes ${entry.saLifetimeKilobytes}`);
        if (entry.ikev2ProfileName) lines.push(` set ikev2-profile ${entry.ikev2ProfileName}`);
        if (entry.isakmpProfileName) lines.push(` set isakmp-profile ${entry.isakmpProfileName}`);
        if (entry.identityName) lines.push(` set identity ${entry.identityName}`);
        lines.push(...reverseRouteLines(entry.reverseRoute));
      }
    }
    for (const list of this.identityLists.values()) {
      lines.push(`crypto identity ${list.name}`);
      if (list.description) lines.push(` description ${list.description}`);
      if (list.fqdn) lines.push(` fqdn ${list.fqdn}`);
      for (const dn of list.dn) lines.push(` dn ${dn}`);
    }
    for (const [, prop] of this.ikev2Proposals) {
      lines.push(`crypto ikev2 proposal ${prop.name}`);
      if (prop.encryption.length) lines.push(` encryption ${prop.encryption.join(' ')}`);
      if (prop.integrity.length) lines.push(` integrity ${prop.integrity.join(' ')}`);
      if (prop.prf?.length) lines.push(` prf ${prop.prf.join(' ')}`);
      if (prop.dhGroup.length) lines.push(` group ${prop.dhGroup.join(' ')}`);
    }
    for (const [, pol] of this.ikev2Policies) {
      lines.push(`crypto ikev2 policy ${pol.priority}`);
      for (const n of pol.proposalNames) lines.push(` proposal ${n}`);
      lines.push(...localCriteriaLines(pol));
    }
    for (const [, kr] of this.ikev2Keyrings) {
      lines.push(`crypto ikev2 keyring ${kr.name}`);
      for (const [, peer] of kr.peers) {
        lines.push(` peer ${peer.name}`);
        lines.push(...keyringPeerLines(peer).map((line) => `  ${line}`));
      }
    }
    for (const [, prof] of this.ikev2Profiles) {
      lines.push(`crypto ikev2 profile ${prof.name}`);
      lines.push(...localCriteriaLines(prof));
      for (const match of prof.remoteIdentities ?? []) lines.push(` match identity remote ${remoteMatchLine(match)}`);
      for (const label of prof.certificateMaps ?? []) lines.push(` match certificate ${label}`);
      if (prof.identityLocal) lines.push(` identity local ${describeLocalIdentity(prof.identityLocal)}`);
      lines.push(...this.ikev2AuthenticationLines(prof));
      if (prof.keyringName) lines.push(` keyring ${prof.keyringName}`);
      if (prof.keyringLocalName) lines.push(` keyring local ${prof.keyringLocalName}`);
      if (prof.signTrustpoint !== undefined && prof.signTrustpoint === prof.verifyTrustpoint) lines.push(` pki trustpoint ${prof.signTrustpoint}`);
      else {
        if (prof.signTrustpoint) lines.push(` pki trustpoint ${prof.signTrustpoint} sign`);
        if (prof.verifyTrustpoint) lines.push(` pki trustpoint ${prof.verifyTrustpoint} verify`);
      }
      if (prof.lifetime !== undefined && prof.lifetime !== IPSEC_CONSTANTS.DEFAULT_IKEV2_SA_LIFETIME_S) lines.push(` lifetime ${prof.lifetime}`);
      if (prof.dpd) lines.push(` dpd ${completeDpdArguments(prof.dpd)}`);
    }
    return lines;
  }
}
