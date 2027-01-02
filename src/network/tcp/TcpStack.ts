import { bytesToBinaryString } from '@/crypto/encoding';
import { reusePortHash } from '@/network/core/reusePortHash';
import { simulationNowMs } from '@/network/core/SystemClock';
import { udpSocketErrorFor, udpSocketErrorForV6 } from '@/network/core/IcmpErrors';

import type { IEventBus } from '@/events/EventBus';
import { getDefaultScheduler, type IScheduler } from '@/events/Scheduler';
import { TimerSet } from '@/events/TimerSet';
import {
  type TcpSegment, type TcpFlags, type TcpState, type TcpCloseReason,
  type UnackedSegment, type TcpOption, type TcpWireOutcome, type TcpErrorReport, type TcpUserCallResult,
  noFlags, flagsString, randomSequenceNumber, makeSocketKey, makeListenerKey,
  computeTcpChecksum, verifyTcpChecksum, seqLt, seqWithin,
  TCP_DEFAULT_MSS, TCP_DEFAULT_WINDOW, TCP_TIME_WAIT_MS, TCP_MIN_MSS, TCP_BASE_HEADER_BYTES,
} from './types';
import { bogusChecksum, payloadBytes } from '@/network/layers/transport/L4Checksum';
import { type StreamPayload, isStreamPayload, sliceStream, appendStream } from './StreamPayload';
import { fragmentIPv4, IPV4_FLAG_DF } from '@/network/core/Ipv4Fragmentation';
import { PortNumber, PORT_ANY } from '@/network/core/ports/PortNumber';
import {
  SequentialPortSelection, type ConnectDestination, type TcpPortOccupancy, type TcpPortSelection,
} from '@/network/layers/transport/EphemeralPorts';
import type { PortBindingPolicy } from '@/network/core/ports/PortBindingPolicy';
import {
  DiffServField, EcnCodepoint, TtlFloor, type HopLimit, type TimeToLive,
} from '@/network/core/IpHeaderFields';
import { TcpEcn, type TcpEcnPolicy, type TcpEmission } from './TcpEcn';
import type { TcpCaState, TcpInfo, TcpListenerQueues, TcpQueues, TcpSocketFacts, TcpTimer } from './TcpInfo';

/**
 * Ce qu'une sonde apatride a vu revenir. `rst-window` distingue un RST a
 * fenetre NON NULLE, seul detail que le balayage par fenetre (`nmap -sW`)
 * regarde : `scan_engine_raw.cc` y lit `(tcp.th_win) ? PORT_OPEN :
 * PORT_CLOSED`.
 */
export type StatelessProbeReply =
  | 'rst' | 'rst-window' | 'syn-ack'
  | 'icmp-prohibited' | 'icmp-unreachable' | 'none';

/**
 * Ce qu'un balayeur COMPOSE dans sa sonde au lieu de laisser la pile le
 * decider — les trois options d'evasion de `nmap` que ce simulateur juge
 * reellement : `-g`/`--source-port`, `--ttl` et `--badsum`.
 */
export interface ScanProbeShape {
  sourcePort?: number;
  ttl?: number;
  badChecksum?: boolean;
  /**
   * `-f`/`--mtu` : la taille de la CHARGE de chaque fragment, en-tete
   * IPv4 exclu (`NmapOps.h:253`, « 0 or MTU (without IPv4 header
   * size) »). Demander un decoupage CLAIRE le bit DF, qu'un datagramme
   * fragmente ne peut pas porter — c'est pourquoi les sondes brutes de
   * nmap le laissent a zero (`scan_engine_raw.cc:1075`).
   */
  fragmentMtu?: number;
  /**
   * `-S`/`-D` : l'adresse source FORGEE de la sonde. La reponse part
   * alors vers elle et non vers nous, ce qui est tout l'objet des deux
   * options — et ce qui fait qu'un leurre ne rapporte aucun verdict.
   */
  sourceIp?: string;
  payload?: Uint8Array;
  iface?: string;
  /**
   * `hping3 -w`/`--win` : la fenetre ANNONCEE par la sonde. Absente, la
   * pile pose la sienne.
   */
  window?: number;
  sequence?: number;
  acknowledgement?: number;
  tos?: number;
  identification?: number;
  dontFragment?: boolean;
}

export interface StatelessProbeDetail {
  reply: StatelessProbeReply;
  window: number;
  icmpType?: number;
  icmpCode?: number;
  icmpFrom?: string;
  flags: TcpFlags;
  sequence: number;
  acknowledgement: number;
  checksum: number;
  urgentPointer: number;
  ttl: number;
  identification: number;
  tos: number;
  totalLength: number;
  dontFragment: boolean;
}

export interface ReceivedIpHeader {
  ttl: number;
  identification: number;
  tos: number;
  totalLength: number;
  dontFragment: boolean;
}

const ICMP_TYPE_DEST_UNREACH = 3;
const ICMP_TYPE_TIME_EXCEEDED = 11;

/** La duree de vie qu'une pile TCP pose sur ses propres segments. */
const TCP_DEFAULT_TTL = 64;

interface StatelessProbeWatch {
  seen: 'rst' | 'syn-ack' | 'icmp-prohibited' | 'icmp-unreachable' | 'none';
  window: number;
  icmpType?: number;
  icmpCode?: number;
  icmpFrom?: string;
  flags: TcpFlags;
  sequence: number;
  acknowledgement: number;
  checksum: number;
  urgentPointer: number;
  ip: ReceivedIpHeader;
  localPort: number;
  destIp: string;
  destPort: number;
}

export function receivedIpHeaderOf(ipPkt: IPv4Packet): ReceivedIpHeader {
  return {
    ttl: ipPkt.ttl,
    identification: ipPkt.identification,
    tos: ipPkt.tos,
    totalLength: ipPkt.totalLength,
    dontFragment: (ipPkt.flags & 0b010) !== 0,
  };
}

const NO_REPLY_IP_HEADER: ReceivedIpHeader = {
  ttl: 0, identification: 0, tos: 0, totalLength: 0, dontFragment: false,
};

function emptyProbeDetail(reply: StatelessProbeReply): StatelessProbeDetail {
  return {
    reply, window: 0, flags: noFlags(), sequence: 0, acknowledgement: 0,
    checksum: 0, urgentPointer: 0, ...NO_REPLY_IP_HEADER,
  };
}

import {
  connectedPrefixesOfPort, invalidSourceFor, isUnicastDestination, type ConnectedIpv4Prefix,
} from '@/network/layers/internet/InternetLayer';
import { RttEstimator, TCP_RTO_AFTER_SYN_RETRANSMIT_MS } from './RttEstimator';
import {
  RFC_RETRY_POLICY, giveUpDeadlineMs, giveUpReached, type TcpGiveUp, type TcpRetryPolicy,
} from './TcpRetryPolicy';
import { TcpCongestionControl } from './TcpCongestionControl';
import { TcpLossRecovery, DUPLICATE_ACK_THRESHOLD } from './TcpLossRecovery';
import {
  encodeOptions, decodeOptions, interpretOptions, optionsDataOffset, TCP_MAX_WINDOW_SCALE, type TcpOptionsSet,
} from './TcpOptionsCodec';
import { ReassemblyQueue } from './ReassemblyQueue';
import { SackReporter, SACK_MAX_BLOCKS, SACK_MAX_BLOCKS_WITH_TIMESTAMPS } from './SackReporter';
import { SackScoreboard } from './SackScoreboard';
import type { TcpDropReason, TcpRetransmitReason } from './events';
import { AckThrottle } from './AckThrottle';
import { TcpMd5Keys, md5Refusal, signTcpSegment } from './TcpMd5Signature';
import { IsnGenerator } from './IsnGenerator';
import {
  DEFAULT_ETHERNET_MTU, LOOPBACK_MTU, defaultSendMss, mssForMtu,
} from './TcpSegmentSize';
import type { ListenerIdentity, ListenerSocketSink } from './ListenerSocketSink';

/** RFC 7323 §2.2 — our own advertised window-scale shift (always offered on SYN). */
const TCP_WINDOW_SCALE_SHIFT = 7;
/** Bound on out-of-order data buffered for reassembly (PRD-TCP.md P6) — one window's worth. */
const TCP_REASSEMBLY_MAX_BYTES = TCP_DEFAULT_WINDOW;
const TCP_MAX_RECEIVE_WINDOW = 2 ** 30;
export const TCP_SOMAXCONN = 4096;
const TCP_INVALID_ACK_RATELIMIT_MS = 500;
const TCP_TS_RECENT_VALID_MS = 24 * 24 * 60 * 60 * 1000;
const TCP_SWS_OVERRIDE_MS = 500;
const TCP_LIMITED_TRANSMIT_ACKS = 2;
const TCP_LIMITED_TRANSMIT_SLACK_SEGMENTS = 2;
import {
  IPAddress,
  IPv6Address,
  addressTextWithoutScope,
  type EthernetFrame,
  type IPv4Packet,
  type IPv6Packet,
  IP_PROTO_TCP,
  createIPv4Packet,
  createIPv6Packet,
} from '../core/types';
import { Logger } from '../core/Logger';
import { MTU } from '../core/constants';

export type IpFamily = 'ipv4' | 'ipv6';

export function ipFamilyOf(ip: string): IpFamily {
  return ip.includes(':') ? 'ipv6' : 'ipv4';
}

export function wildcardAddressOf(family: IpFamily): string {
  return family === 'ipv6' ? '::' : '0.0.0.0';
}

const TCP_TW_REUSE_GLOBAL = 1;
const ORPHAN_TIMEOUT_IN_RTOS = 3.5;
const TCP_TW_REUSE_LOOPBACK_ONLY = 2;
const TIME_WAIT_SEQUENCE_GAP = 65535 + 2;

function wholeSeconds(ms: number): number {
  return Math.floor(ms / 1000);
}

function isLoopbackEndpoint(ip: string): boolean {
  if (ipFamilyOf(ip) === 'ipv4') return IPAddress.tryParse(ip)?.isLoopback() ?? false;
  const address = IPv6Address.tryParse(ip);
  return address !== null && (address.isLoopback() || (address.ipv4Mapped()?.isLoopback() ?? false));
}

function timeWaitOnLoopback(socket: TcpSocket): boolean {
  return socket.boundIface === 'lo' || isLoopbackEndpoint(socket.remoteIp) || isLoopbackEndpoint(socket.localIp);
}

function sequenceAfterTimeWait(timeWait: TcpSocket): number {
  return ((timeWait.sendNext + TIME_WAIT_SEQUENCE_GAP) >>> 0) || 1;
}

export const IPV4_ONLY: readonly IpFamily[] = ['ipv4'];

export const DUAL_STACK: readonly IpFamily[] = ['ipv4', 'ipv6'];

export function canonicalIpText(ip: string): string {
  try {
    return addressTextWithoutScope(ipFamilyOf(ip) === 'ipv4' ? new IPAddress(ip) : new IPv6Address(ip));
  } catch { return ip; }
}

const OPAQUE_PAYLOAD_SEQUENCE_UNITS = 1;

export function resetSegmentFor(
  offending: TcpSegment, localIp: string, remoteIp: string,
): TcpSegment {
  const flags = noFlags();
  flags.rst = true;
  let sequence = 0;
  let acknowledgement = 0;
  if (offending.flags.ack) {
    sequence = offending.acknowledgement;
  } else {
    flags.ack = true;
    acknowledgement = (offending.sequence
      + (offending.flags.syn ? 1 : 0)
      + (offending.flags.fin ? 1 : 0)
      + segmentPayloadSize(offending)) >>> 0;
  }
  const seg: TcpSegment = {
    type: 'tcp',
    sourcePort: offending.destinationPort, destinationPort: offending.sourcePort,
    sequence, acknowledgement,
    dataOffset: 5, flags, window: 0, checksum: 0, urgentPointer: 0,
    options: [], payload: undefined,
  };
  seg.checksum = computeTcpChecksum(seg, localIp, remoteIp);
  return seg;
}

function emptySegmentAt(
  fields: Pick<TcpSegment, 'sourcePort' | 'destinationPort' | 'sequence' | 'acknowledgement' | 'window'>, raised: 'ack' | 'rst', localIp: string, remoteIp: string,
): TcpSegment {
  const seg: TcpSegment = {
    type: 'tcp', ...fields, sequence: fields.sequence >>> 0, acknowledgement: fields.acknowledgement >>> 0,
    dataOffset: 5, flags: { ...noFlags(), [raised]: true }, checksum: 0, urgentPointer: 0, options: [], payload: undefined,
  };
  seg.checksum = computeTcpChecksum(seg, localIp, remoteIp);
  return seg;
}

export function resetSegmentAt(
  sourcePort: number, destinationPort: number, sequence: number, localIp: string, remoteIp: string,
): TcpSegment {
  return emptySegmentAt({ sourcePort, destinationPort, sequence, acknowledgement: 0, window: 0 }, 'rst', localIp, remoteIp);
}

export function keepAliveSegmentAt(
  sourcePort: number, destinationPort: number, nextSequence: number, acknowledgement: number, localIp: string, remoteIp: string,
): TcpSegment {
  return emptySegmentAt({ sourcePort, destinationPort, sequence: nextSequence - 1, acknowledgement, window: TCP_DEFAULT_WINDOW }, 'ack', localIp, remoteIp);
}

export function closingDataSegment(
  sourcePort: number, destinationPort: number, sequence: number, acknowledgement: number,
  payload: StreamPayload, localIp: string, remoteIp: string,
): TcpSegment {
  const flags = noFlags();
  flags.ack = true;
  flags.psh = true;
  flags.fin = true;
  const seg: TcpSegment = {
    type: 'tcp', sourcePort, destinationPort, sequence: sequence >>> 0, acknowledgement: acknowledgement >>> 0,
    dataOffset: 5, flags, window: TCP_DEFAULT_WINDOW, checksum: 0, urgentPointer: 0,
    options: [], payload,
  };
  seg.checksum = computeTcpChecksum(seg, localIp, remoteIp);
  return seg;
}

export function segmentPayloadSize(seg: TcpSegment): number {
  if (seg.payload === undefined) return 0;
  return isStreamPayload(seg.payload) ? seg.payload.length : OPAQUE_PAYLOAD_SEQUENCE_UNITS;
}

export interface TcpOptionPolicy {
  readonly sack: boolean;
  readonly timestamps: boolean;
  readonly windowScaling: boolean;
}

const ALL_TCP_OPTIONS: TcpOptionPolicy = { sack: true, timestamps: true, windowScaling: true };

export interface TcpMibSink {
  activeOpen(family: IpFamily): void;
  passiveOpen(family: IpFamily): void;
  attemptFail(family: IpFamily): void;
  establishedReset(family: IpFamily): void;
  establishedEntered(family: IpFamily): void;
  establishedLeft(family: IpFamily): void;
  segmentIn(family: IpFamily): void;
  segmentOut(family: IpFamily): void;
  retransmitted(family: IpFamily): void;
  inError(checksum: boolean, family: IpFamily): void;
  outReset(family: IpFamily): void;
}

export type TcpOrigination =
  | { readonly outcome: 'refused' }
  | { readonly outcome: 'lost'; readonly packet: IPv4Packet | IPv6Packet }
  | { readonly outcome: 'looped'; readonly packet: IPv4Packet | IPv6Packet }
  | { readonly outcome: 'routed'; readonly packet: IPv4Packet | IPv6Packet; readonly egress: string; readonly nextHopIp: string };

export interface TcpEgress {
  readonly name: string;
  readonly nextHopIp?: string;
}

export interface TcpHost {
  readonly id: string;
  nowMs?(): number;
  readonly name: string;
  getHostname(): string;
  getPort(name: string): import('../hardware/Port').Port | undefined;
  getPorts(): import('../hardware/Port').Port[];
  isLocalAddress?(ip: IPAddress): boolean;
  isLocalAddress6?(ip: IPv6Address): boolean;
  sendFrame(portName: string, frame: EthernetFrame): void;
  resolveRoute?(targetIp: string, localIp?: string): { iface: string; nextHopIp: string; sourceIp?: string } | null;
  virtualInterface?(name: string): { ip: string; mtu: number; up: boolean } | undefined;
  resolveRoute6?(targetIp: string): { iface: string; nextHopIp: string } | null;
  localAddress6?(iface: string, remoteIp: string): string | null;
  /**
   * The send path: queues on a cold ARP cache and resolves the real
   * next-hop MAC. Mandatory — the broadcast fallback it replaced would
   * have flooded a segment with a TCP segment.
   */
  sendIpv4FrameArpAware(outPortName: string, ipPkt: IPv4Packet, nextHopIP: IPAddress): void;
  sendIpv6FrameNdpAware?(outPortName: string, ipPkt: IPv6Packet, nextHopIP: IPv6Address): void;
  adviseNegative?(nextHopIp: string): void;
  neighbourResolved?(nextHopIp: string): boolean;
  neighbourPatienceMs?(): number;
  originate?(packet: IPv4Packet | IPv6Packet, egress: TcpEgress | null): TcpOrigination;
  defaultTtl?(family: IpFamily): number | undefined;
  pathMtu?(remoteIp: string, linkMtu: number): number;
  ecnPolicy?(): TcpEcnPolicy;
  connectDestination?(remoteIp: string): string;
  ecnFallback?(): boolean;
  optionPolicy?(): TcpOptionPolicy;
  restartsAfterIdle?(): boolean;
  timeWaitReuse?(): number | null;
  finWaitTimeoutMs?(): number | null;
  retryPolicy?(): TcpRetryPolicy;
  listenBacklogLimit?(): number;
  readonly mib?: TcpMibSink;
}

interface SegmentArrival {
  readonly ttl: number;
  readonly ecn: EcnCodepoint;
  readonly device: string;
  readonly header?: ReceivedIpHeader;
}

interface AckEvidence {
  readonly ackedBytes: number;
  readonly duplicate: boolean;
  readonly learnedSack: boolean;
  readonly echoesCongestion: boolean;
}

export interface TcpAcceptHandler {
  (socket: TcpSocket): void;
}

export interface TcpDataHandler {
  (data: unknown): void;
}

export interface TcpCloseHandler {
  (reason: TcpCloseReason): void;
}

export interface TcpOpenHandler {
  (socket: TcpSocket): void;
}

export interface QuotedSegment {
  readonly sourcePort: number;
  readonly destinationPort: number;
  readonly destination: string;
  readonly sequence: number;
  readonly ttl: number;
}

export interface TcpExchangeOptions {
  localPort?: PortNumber;
  localIp?: string;
  ttl?: TimeToLive | HopLimit;
  diffServ?: DiffServField;
  ttlFloor?: TtlFloor;
  shutdownWrite?: boolean;
  owner?: { pid: number; service?: string };
  halfOpen?: TcpSocket;
  keepHalfOpen?: boolean;
  allowHalfOpen?: boolean;
  rawBytes?: boolean;
}

export interface TcpOpenAttempt {
  readonly outcome: TcpWireOutcome;
  readonly socket: TcpSocket | null;
  readonly halfOpen?: TcpSocket;
}

export interface TcpConnectOptions {
  localPort?: PortNumber;
  localIp?: string;
  reuseAddress?: boolean;
  onOpen?: TcpOpenHandler;
  onData?: TcpDataHandler;
  onClose?: TcpCloseHandler;
  ttl?: TimeToLive | HopLimit;
  diffServ?: DiffServField;
  ttlFloor?: TtlFloor;
  discoversPathMtu?: boolean;
  allowHalfOpen?: boolean;
  iface?: string;
}

export type TcpPeerShape = Required<Pick<TcpConnectOptions, 'ttlFloor' | 'discoversPathMtu'>> & Pick<TcpConnectOptions, 'ttl'>;

export interface TcpBindOptions {
  /**
   * Ce que la `SocketTable` sait en plus de la pile — pid, nom de
   * processus, bannière. Fourni ici plutôt que réinscrit à côté par un
   * `socketTable.bind()` manuel : l'identité voyage avec l'écoute, donc
   * les deux tables ne peuvent plus en diverger.
   */
  identity?: ListenerIdentity;
  ownerUid?: number;
  receiveWindow?: number;
  maxSegmentSize?: number;
  ttl?: TimeToLive | HopLimit;
  diffServ?: DiffServField;
  ttlFloor?: TtlFloor;
  allowHalfOpen?: boolean;
  backlog?: number;
  boundDevice?: string;
  serialAccept?: boolean;
  reusePort?: boolean;
  reuseAddress?: boolean;
  dualStack?: boolean;
}

export interface TcpListenOptions extends TcpBindOptions {
  onAccept: TcpAcceptHandler;
}

export class TcpSocket {
  readonly localIp: string;
  readonly remoteIp: string;
  readonly family: IpFamily;
  viaIpv6 = false;
  localPort: number;
  remotePort: number;
  state: TcpState = 'closed';
  ttl: TimeToLive | HopLimit | null = null;
  diffServ: DiffServField = DiffServField.DEFAULT;
  ttlFloor: TtlFloor = TtlFloor.NONE;
  discoversPathMtu = true;
  boundIface?: string;
  readonly ecn = new TcpEcn();
  allowHalfOpen = false;
  writeShutdown = false;
  peerFinished = false;
  sendNext = 0;
  sendUnacked = 0;
  recvNext = 0;
  /** SND.UP (RFC 9293 §3.3.1) — one past the last urgent octet we have queued, or null outside urgent mode. */
  sndUp: number | null = null;
  /** RCV.UP (RFC 9293 §3.3.1) — one past the last urgent octet the peer has designated. */
  rcvUp: number | null = null;
  private receiveCapacity = TCP_DEFAULT_WINDOW;
  rcvEdge: number | null = null;
  swsHeld = false;
  swsOverride = false;
  limitedTransmitCredits = 0;
  limitedTransmitBytes = 0;
  mss = TCP_DEFAULT_MSS;
  passive = false;
  ephemeralBound = false;
  closed = false;
  closeReason: TcpCloseReason | null = null;
  connectRefused = false;
  connectProhibited = false;
  unreachableWhileOpening: 'unreachable' | 'host-unreachable' | null = null;
  prohibitedOutcome: 'prohibited' | 'unreachable' | 'host-unreachable' = 'prohibited';
  /**
   * The handshake completed at least once. A peer that accepts and then
   * closes straight away — a telnet VTY refusing the line, an SMTP server
   * that greets with 421 — has an OPEN port; judging that off the socket's
   * *current* state would call it refused, which is the opposite answer.
   */
  everEstablished = false;
  pendingSendQueue: unknown[] = [];
  closeAfterFlush = false;
  appClosed = false;
  recvBuffer: StreamPayload | null = null;
  /** 2MSL timer token while in TIME-WAIT (RFC 9293 §3.4.1). */
  timeWaitTimer: symbol | null = null;
  ownerPid: number | null = null;
  ownerService: string | null = null;

  /** Segments (SYN/data/FIN) sent but not yet covered by an ACK (PRD-TCP.md P1). */
  unackedQueue: UnackedSegment[] = [];
  /** Retransmission-timeout token for the head of `unackedQueue`, or null when nothing is outstanding. */
  rtoTimer: symbol | null = null;
  readonly rtt: RttEstimator;

  /** Peer's last-advertised receive window (PRD-TCP.md P3) — bounds how much unacked data we may have in flight. */
  peerWindow = TCP_DEFAULT_WINDOW;
  sendBacklog: Array<{ payload: StreamPayload; psh: boolean }> = [];
  noDelay = false;
  segmentsSinceAck = 0;
  delayedAckTimer: symbol | null = null;
  /** Zero-window persist-probe timer (RFC 9293 §3.8.6.1). */
  persistTimer: symbol | null = null;
  persistBackoffMs = 0;
  persistProbesOut = 0;
  persistBackoffs = 0;
  timeoutsInRow = 0;
  persistProbesSince: number | null = null;
  /**
   * Reentrancy guard for `flushSendBacklog` (PRD-TCP.md P3/P5) — this
   * simulator delivers frames synchronously end to end, so transmitting a
   * segment can synchronously trigger the peer's ACK, which re-enters this
   * same socket's flush before the outer call's `while` loop has looped
   * again. Left unguarded, every additional segment nests one more level
   * of send→ACK→send call stack instead of being a new iteration of the
   * same loop, growing JS call-stack depth linearly with segment count —
   * for a large transfer this silently trips `Cable`'s anti-loop guard
   * (`MAX_SYNC_DELIVERY_DEPTH`) partway through, dropping the tail of the
   * data with no error. The guard flattens this: a reentrant call is a
   * no-op (the outer loop recomputes window/backlog fresh on its next
   * iteration anyway, since the ACK already updated them), so total depth
   * stays bounded by one round trip's cable hops, not by segment count.
   */
  flushingBacklog = false;
  readonly openedAtBurstDepth: number = burstDepth;

  /** RFC 5681 congestion control (PRD-TCP.md P5) — slow start/congestion avoidance/fast recovery. */
  readonly cc: TcpCongestionControl = new TcpCongestionControl(this.mss);
  readonly sackScoreboard = new SackScoreboard();
  readonly recovery = new TcpLossRecovery();
  lastDataSentAtMs: number | null = null;

  /** Our own advertised window-scale shift (PRD-TCP.md P6, RFC 7323 §2.2) — always offered on SYN. */
  readonly windowScale = TCP_WINDOW_SCALE_SHIFT;
  /** Peer's window-scale shift, present only if negotiated (both sides must offer it on their SYN). */
  peerWindowScale: number | null = null;
  /** True only when both sides negotiated SACK on their SYN (RFC 2018). */
  sackEnabled = false;
  /** True only when both sides negotiated timestamps on their SYN (RFC 7323 §3). */
  timestampsEnabled = false;
  /** Highest timestamp value seen from the peer — echoed back, and used for PAWS (RFC 7323 §5). */
  peerLastTsVal: number | null = null;
  readonly reassemblyBuffer = new ReassemblyQueue();
  readonly sackReporter = new SackReporter();
  sackTrigger: number | null = null;
  pendingListener: TcpListener | null = null;
  sendWl1 = 0;
  sendWl2 = 0;
  maxPeerWindow = 0;
  lastAckSent = 0;
  peerTsRecentAtMs = 0;
  lastOutOfWindowAckAt: number | null = null;
  userTimeoutMs: number | null = null;
  lastHeardAtMs = 0;
  irs = 0;
  establishedAtMs = 0;
  segsOut = 0;
  segsIn = 0;
  dataSegsOut = 0;
  dataSegsIn = 0;
  bytesAcked = 0;
  bytesSent = 0;
  bytesRetrans = 0;
  totalRetrans = 0;
  delivered = 0;
  largestSegmentReceived = 0;
  lastDataReceivedAtMs: number | null = null;
  lastAckReceivedAtMs: number | null = null;
  troubleReportedFor: number | null = null;
  private readonly errorReportHandlers: Array<(report: TcpErrorReport) => void> = [];

  /** PRD-TCP.md P8 (RFC 9293 §3.8.4, SO_KEEPALIVE) — optional idle-probe timer, off by default. */
  keepAliveEnabled = false;
  keepAliveIdleMs = 0;
  keepAliveIntervalMs = 0;
  keepAliveMaxProbes = 0;
  keepAliveProbesSent = 0;
  keepAliveTimer: symbol | null = null;

  private readonly openHandlers: TcpOpenHandler[] = [];
  private readonly dataHandlers: TcpDataHandler[] = [];
  private readonly closeHandlers: TcpCloseHandler[] = [];
  private closeNotified = false;
  private readonly urgentHandlers: Array<(lastUrgentByte: string) => void> = [];
  private readonly endHandlers: Array<() => void> = [];
  private endDelivered = false;
  private endObserved = false;

  constructor(
    readonly stack: TcpStack,
    localIp: string, localPort: number,
    remoteIp: string, remotePort: number,
  ) {
    this.localIp = localIp;
    this.localPort = localPort;
    this.remoteIp = remoteIp;
    this.remotePort = remotePort;
    this.family = ipFamilyOf(remoteIp);
    const policy = stack._retryPolicy();
    this.rtt = new RttEstimator(policy.initialRtoMs, policy.maxRtoMs, policy.rtoFloor);
  }

  send(data: unknown): TcpUserCallResult { return this.stack._sendData(this, data); }
  write(data: string): TcpUserCallResult { return this.stack._sendData(this, data); }

  /**
   * RFC 9293 §3.8.5 — the urgent mechanism, which MUST-30 requires a TCP
   * implementation to carry even though SHLD-13 tells new applications not
   * to reach for it. The data still travels in the stream; what URG adds is
   * a point designating where the urgent information ENDS.
   */
  sendUrgent(data: string): TcpUserCallResult { return this.stack._sendUrgentData(this, data); }

  /** True while the peer's urgent point is in advance of RCV.NXT (RFC 9293 §3.8.5). */
  get urgentMode(): boolean {
    return this.rcvUp !== null && seqLt(this.recvNext, this.rcvUp);
  }

  onUrgent(handler: (lastUrgentByte: string) => void): () => void {
    this.urgentHandlers.push(handler);
    return () => {
      const i = this.urgentHandlers.indexOf(handler);
      if (i >= 0) this.urgentHandlers.splice(i, 1);
    };
  }

  _fireUrgent(lastUrgentByte: string): void {
    for (const handler of [...this.urgentHandlers]) handler(lastUrgentByte);
  }
  get peerName(): string { return this.viaIpv6 ? new IPv6Address(`::ffff:${this.remoteIp}`).toString() : this.remoteIp; }

  shutdownWrite(): TcpUserCallResult { return this.stack._initiateClose(this); }

  close(): TcpUserCallResult {
    this.appClosed = true;
    this.stack._limitOrphan(this);
    return this.stack._initiateClose(this);
  }

  abort(): void { this.stack._abort(this); }
  reset(): void { this.stack._abort(this); }

  /**
   * TCP_NODELAY (RFC 9293 §3.7.4): "applications that require low latency
   * on every packet sent MUST be provided with a mechanism to disable
   * Nagle". Turning it on releases whatever Nagle is currently holding.
   */
  setNoDelay(enabled: boolean): void { this.stack._setNoDelay(this, enabled); }

  setTtl(ttl: TimeToLive | HopLimit | null): void { this.ttl = ttl; }
  setTtlFloor(floor: TtlFloor): void { this.ttlFloor = floor; }
  setDiffServ(field: DiffServField): void { this.diffServ = field; }

  /**
   * Enable RFC 9293 §3.8.4 (SO_KEEPALIVE) idle-probe monitoring: after
   * `idleMs` with no segment received from the peer, send a probe every
   * `intervalMs`; if `maxProbes` probes go unanswered, close the
   * connection as if it had timed out.
   */
  enableKeepAlive(idleMs: number, intervalMs: number = idleMs, maxProbes = 3): void {
    this.stack._enableKeepAlive(this, idleMs, intervalMs, maxProbes);
  }
  disableKeepAlive(): void { this.stack._disableKeepAlive(this); }

  onOpen(handler: TcpOpenHandler): () => void {
    this.openHandlers.push(handler);
    return () => {
      const i = this.openHandlers.indexOf(handler);
      if (i !== -1) this.openHandlers.splice(i, 1);
    };
  }

  onData(handler: TcpDataHandler): () => void {
    const first = this.dataHandlers.length === 0;
    this.dataHandlers.push(handler);
    if (first) this._drainReceiveQueue(handler);
    return () => {
      const i = this.dataHandlers.indexOf(handler);
      if (i !== -1) this.dataHandlers.splice(i, 1);
    };
  }

  onEnd(handler: () => void): () => void {
    if (this.endDelivered) {
      this.endObserved = true;
      handler();
      return () => {};
    }
    this.endHandlers.push(handler);
    this._deliverEndWhenDrained();
    return () => {
      const i = this.endHandlers.indexOf(handler);
      if (i !== -1) this.endHandlers.splice(i, 1);
    };
  }

  _deliverEndWhenDrained(): void {
    if (!this.peerFinished || this.endDelivered || this.receiveQueue.length > 0) return;
    this.endDelivered = true;
    if (this.endHandlers.length > 0) this.endObserved = true;
    for (const h of [...this.endHandlers]) this.stack._runHandler('tcp:onEnd', h);
  }

  onClose(handler: TcpCloseHandler): () => void {
    if (this.closed || this.closeNotified) {
      handler(this.closeReason ?? 'shutdown');
      return () => {};
    }
    this.closeHandlers.push(handler);
    return () => {
      const i = this.closeHandlers.indexOf(handler);
      if (i !== -1) this.closeHandlers.splice(i, 1);
    };
  }

  setUserTimeout(milliseconds: number | null): void {
    if (milliseconds !== null && !(milliseconds > 0)) {
      throw new Error(`TCP user timeout out of range: ${milliseconds} (EINVAL)`);
    }
    this.userTimeoutMs = milliseconds;
    this.stack._userTimeoutChanged(this);
  }

  onErrorReport(handler: (report: TcpErrorReport) => void): () => void {
    this.errorReportHandlers.push(handler);
    return () => {
      const i = this.errorReportHandlers.indexOf(handler);
      if (i !== -1) this.errorReportHandlers.splice(i, 1);
    };
  }

  _fireErrorReport(report: TcpErrorReport): void {
    for (const h of [...this.errorReportHandlers]) {
      try { h(report); } catch { /* swallow per-handler */ }
    }
  }

  _fireOpen(): void {
    for (const h of [...this.openHandlers]) {
      try { h(this); } catch { /* swallow per-handler */ }
    }
  }

  /**
   * Data that arrived before the application attached its first
   * `onData` handler, held until it does — a real socket keeps received
   * bytes in its receive queue for exactly as long. Without this, every
   * protocol where the server speaks first (telnet's option negotiation
   * and login prompt, an SMTP 220 greeting) loses its opening burst,
   * because the peer writes it synchronously inside `onAccept`, before
   * `connect()` has even returned to the client.
   *
   * Bounded by the advertised receive window: past that a real stack
   * stops accepting, it does not grow without limit.
   */
  private receiveQueue: unknown[] = [];
  get hasUnreadData(): boolean { return this.receiveQueue.length > 0; }
  private receiveQueueBytes = 0;
  private receivePaused = false;

  get windowSize(): number { return this.receiveCapacity; }

  set windowSize(bytes: number) {
    this.receiveCapacity = bytes;
    this.stack._receiveSpaceFreed(this);
  }

  get unreadBytes(): number { return this.receiveQueueBytes; }

  get finUnread(): boolean { return this.peerFinished && !this.endObserved; }

  get isRequestSock(): boolean { return this.passive && this.state === 'syn-received'; }

  pause(): void { this.receivePaused = true; }

  resume(): void {
    if (!this.receivePaused) return;
    this.receivePaused = false;
    this._drainReceiveQueue();
  }

  _fireData(data: unknown): void {
    if (this.dataHandlers.length === 0 || this.receivePaused) {
      this.receiveQueue.push(data);
      this.receiveQueueBytes += isStreamPayload(data) ? data.length : OPAQUE_PAYLOAD_SEQUENCE_UNITS;
      return;
    }
    for (const h of [...this.dataHandlers]) {
      try { h(data); } catch { /* swallow per-handler */ }
    }
  }

  _drainReceiveQueue(only?: TcpDataHandler): void {
    if (this.receivePaused || this.dataHandlers.length === 0 || this.receiveQueue.length === 0) return;
    const backlog = this.receiveQueue;
    this.receiveQueue = [];
    this.receiveQueueBytes = 0;
    const handlers = only === undefined ? [...this.dataHandlers] : [only];
    for (const chunk of backlog) {
      for (const h of handlers) {
        try { h(chunk); } catch { /* swallow per-handler */ }
      }
    }
    this.stack._receiveSpaceFreed(this);
    this._deliverEndWhenDrained();
  }

  _fireClose(reason: TcpCloseReason): void {
    if (this.closeNotified) return;
    this.closeNotified = true;
    this.closeReason = reason;
    for (const h of [...this.closeHandlers]) {
      try { h(reason); } catch { /* swallow per-handler */ }
    }
  }

  key(): string { return makeSocketKey(this.localIp, this.localPort, this.remoteIp, this.remotePort); }
}

export type TcpConnection = TcpSocket;
export type TcpConnector = (host: string, port: number) => Promise<TcpConnection | null>;

export class TcpListener {
  constructor(
    readonly localIp: string,
    readonly localPort: number,
    public onAccept: TcpAcceptHandler | null,
    readonly identity: ListenerIdentity = {},
    readonly receiveWindow: number = TCP_DEFAULT_WINDOW,
    readonly maxSegmentSize: number = Number.MAX_SAFE_INTEGER,
    readonly ttl: TimeToLive | HopLimit | null = null,
    readonly diffServ: DiffServField = DiffServField.DEFAULT,
    readonly allowHalfOpen: boolean = false,
    readonly ttlFloor: TtlFloor = TtlFloor.NONE,
    readonly backlog: number = TCP_SOMAXCONN,
    readonly boundDevice: string | null = null,
  ) {}

  get accepting(): boolean { return this.onAccept !== null; }

  serialAccept = false;
  serving = false;
  reusePort = false;
  dualStack: boolean | undefined = undefined;
  ownerUid: number | undefined;
  readonly awaiting: TcpSocket[] = [];

  key(): string { return makeListenerKey(this.localIp, this.localPort); }
}

const socketsOwingAck = new Set<TcpSocket>();
let burstDepth = 0;
let drainingAcks = false;

export const TCP_DELAYED_ACK_MS = 200;
const TCP_RECEIVE_MSS_FLOOR = 536;
const TCP_REORDERING = 3;
export const TCP_INITIAL_CWND_SEGMENTS = 10;

export type OwnerExit = 'tcp_close' | 'graceful' | 'reset';
const TCP_ACK_EVERY_N_SEGMENTS = 2;
const ABORT_SENDS_RESET: ReadonlySet<TcpState> = new Set<TcpState>([
  'syn-received', 'established', 'fin-wait-1', 'fin-wait-2', 'close-wait',
]);
const SYNCHRONIZED_STATES: ReadonlySet<TcpState> = new Set<TcpState>([
  'established', 'fin-wait-1', 'fin-wait-2', 'close-wait', 'closing', 'last-ack', 'time-wait',
]);

const SOCKET_KEY_COLLATOR = new Intl.Collator();

export class TcpStack {
  private listeners = new Map<string, TcpListener>();
  private reusePortPeers = new Map<string, TcpListener[]>();
  private sockets = new Map<string, TcpSocket>();
  private readonly socketsByLocalPort = new Map<number, Set<TcpSocket>>();
  private readonly sortedSockets: TcpSocket[] = [];
  private readonly sortedKeys: string[] = [];
  private enabled = true;
  private running = false;
  private ephemeralMin = 49152;
  private ephemeralMax = 65535;
  private portSelection: TcpPortSelection = new SequentialPortSelection(this.getEphemeralRange());
  private startedAtMs = simulationNowMs();

  setEphemeralRange(min: number, max: number): void {
    if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max > 65535 || min > max) {
      throw new Error(`Invalid ephemeral range: [${min}, ${max}]`);
    }
    this.ephemeralMin = min;
    this.ephemeralMax = max;
    this.portSelection.rangeChanged(this.getEphemeralRange());
  }

  setPortSelection(selection: TcpPortSelection): void {
    this.portSelection = selection;
  }

  getEphemeralRange(): { min: number; max: number } {
    return { min: this.ephemeralMin, max: this.ephemeralMax };
  }

  private readonly challengeAcks = new AckThrottle();
  private readonly incarnationFloors = new Map<string, number>();
  private readonly isn = new IsnGenerator();
  private readonly timers = new TimerSet(() => this.getScheduler());

  constructor(
    private readonly host: TcpHost,
    private readonly getBus: () => IEventBus,
    private readonly getScheduler: () => IScheduler =
    () => getDefaultScheduler(),
  ) {}

  nowMs(): number { return this.host.nowMs?.() ?? simulationNowMs(); }

  start(): void { if (!this.running) this.running = true; }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.timers.clearAll();
    for (const s of Array.from(this.sockets.values())) {
      s.timeWaitTimer = null;
      this._teardown(s, 'shutdown');
    }
    this.sockets.clear();
    this.socketsByLocalPort.clear();
    this.sortedSockets.length = 0;
    this.sortedKeys.length = 0;
    for (const l of this.allListeners()) this.socketSink?.withdraw(l.localIp, l.localPort, l.identity.pid);
    this.listeners.clear();
    this.reusePortPeers.clear();
  }

  setEnabled(on: boolean): void { this.enabled = on; }

  /**
   * docs/PRD-Sockets-Une-Seule-Verite.md §P1 — le lien vers la table que
   * lisent `ss`, `netstat`, `lsof` et `nmap`. Branché depuis l'intérieur,
   * pas par un abonnement au bus : le bus par défaut est remis à zéro
   * avant chaque test, et un abonné mort ne se voit pas.
   */
  attachSocketSink(sink: ListenerSocketSink): void {
    this.socketSink = sink;
    for (const l of this.allListeners()) sink.announce(l.localIp, l.localPort, l.identity, undefined, !l.accepting, l.dualStack);
  }

  private socketSink: ListenerSocketSink | null = null;

  private bindingPolicy: PortBindingPolicy | null = null;

  setBindingPolicy(policy: PortBindingPolicy): void {
    this.bindingPolicy = policy;
  }

  listen(localPort: number, opts: TcpListenOptions, localIp = '0.0.0.0'): TcpListener {
    return this.register(localPort, opts, opts.onAccept, localIp);
  }

  bind(localPort: number, opts: TcpBindOptions = {}, localIp = '0.0.0.0'): TcpListener {
    return this.register(localPort, opts, null, localIp);
  }

  startListening(listener: TcpListener, onAccept: TcpAcceptHandler): void {
    if (!this.membersAt(listener.key()).includes(listener) || listener.accepting) return;
    listener.onAccept = onAccept;
    this.socketSink?.promote(listener.localIp, listener.localPort, listener.identity.pid);
    this.announceListener(listener, true);
  }

  private announceListener(listener: TcpListener, added: boolean): void {
    this.getBus().publish({
      topic: 'tcp.listener.changed',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        localIp: listener.localIp, localPort: listener.localPort, added,
      },
    });
  }

  private register(localPort: number, opts: TcpBindOptions, onAccept: TcpAcceptHandler | null, localIp: string): TcpListener {
    if (!PortNumber.isValid(localPort)) {
      throw new Error(`TCP listener port out of range: ${localPort} (EINVAL)`);
    }
    if (localPort !== PORT_ANY && opts.ownerUid !== undefined && this.bindingPolicy !== null
      && !this.bindingPolicy.permits(localPort, { uid: opts.ownerUid })) {
      throw new Error(`TCP listener on ${localIp}:${localPort} needs CAP_NET_BIND_SERVICE (EACCES)`);
    }
    const boundPort = localPort === PORT_ANY ? this.ephemeralForBind(localIp, opts.reuseAddress === true) : localPort;
    if (boundPort < 0) {
      throw new Error(`TCP listener has no free ephemeral port on ${localIp} (EADDRINUSE)`);
    }
    if (opts.receiveWindow !== undefined && !Number.isInteger(opts.receiveWindow)
      || (opts.receiveWindow ?? 0) < 0 || (opts.receiveWindow ?? 0) > TCP_MAX_RECEIVE_WINDOW) {
      throw new Error(`TCP listener receive window out of range: ${opts.receiveWindow} (EINVAL)`);
    }
    if (opts.maxSegmentSize !== undefined
      && (!Number.isInteger(opts.maxSegmentSize) || opts.maxSegmentSize < TCP_MIN_MSS)) {
      throw new Error(`TCP listener maximum segment size out of range: ${opts.maxSegmentSize} (EINVAL)`);
    }
    if (opts.backlog !== undefined && (!Number.isInteger(opts.backlog) || opts.backlog < 0)) {
      throw new Error(`TCP listener backlog out of range: ${opts.backlog} (EINVAL)`);
    }
    if (opts.boundDevice !== undefined && this.host.getPort(opts.boundDevice) === undefined) {
      throw new Error(`TCP listener bound to unknown device ${opts.boundDevice} (ENODEV)`);
    }
    const backlogLimit = this.host.listenBacklogLimit?.() ?? TCP_SOMAXCONN;
    const listener = new TcpListener(
      localIp, boundPort, onAccept, opts.identity ?? {},
      opts.receiveWindow, opts.maxSegmentSize, opts.ttl ?? null, opts.diffServ ?? DiffServField.DEFAULT,
      opts.allowHalfOpen ?? false, opts.ttlFloor ?? TtlFloor.NONE, Math.min(opts.backlog ?? backlogLimit, backlogLimit),
      opts.boundDevice ?? null);
    listener.reusePort = opts.reusePort ?? false;
    listener.dualStack = opts.dualStack === undefined ? undefined : opts.dualStack && localIp === '::';
    listener.ownerUid = opts.ownerUid;
    if (this.otherFamilyHolds(listener)) throw new Error(`TCP listener already bound on ${localIp}:${boundPort} (EADDRINUSE)`);
    const holders = this.membersAt(listener.key());
    if (holders.length > 0) {
      const sharing = listener.reusePort && holders.every((holder) => holder.reusePort && holder.ownerUid === listener.ownerUid);
      if (!sharing) throw new Error(`TCP listener already bound on ${localIp}:${boundPort} (EADDRINUSE)`);
    }
    listener.serialAccept = opts.serialAccept ?? false;
    if (holders.length > 0) {
      const peers = this.reusePortPeers.get(listener.key()) ?? [];
      peers.push(listener);
      this.reusePortPeers.set(listener.key(), peers);
    } else this.listeners.set(listener.key(), listener);
    this.socketSink?.announce(localIp, boundPort, listener.identity, listener.boundDevice ?? undefined, !listener.accepting, listener.dualStack);
    if (listener.accepting) this.announceListener(listener, true);
    return listener;
  }

  private otherFamilyHolds(candidate: TcpListener): boolean {
    const family = ipFamilyOf(candidate.localIp);
    return this.allListeners().some((held) => held.localPort === candidate.localPort && ipFamilyOf(held.localIp) !== family
      && (family === 'ipv6' ? candidate.dualStack : held.dualStack) === true);
  }

  closeListener(localPort: number, localIp = '0.0.0.0', ownerPid?: number): void {
    const key = makeListenerKey(localIp, localPort);
    const members = this.membersAt(key);
    const listener = ownerPid === undefined ? members[0] : members.find((member) => member.identity.pid === ownerPid);
    if (listener === undefined) return;
    if (this.listeners.get(key) === listener) {
      this.listeners.delete(key);
      const peers = this.reusePortPeers.get(key) ?? [];
      const successor = peers.shift();
      if (successor !== undefined) this.listeners.set(key, successor);
      if (peers.length === 0) this.reusePortPeers.delete(key);
    } else {
      const peers = (this.reusePortPeers.get(key) ?? []).filter((peer) => peer !== listener);
      if (peers.length === 0) this.reusePortPeers.delete(key);
      else this.reusePortPeers.set(key, peers);
    }
    for (const pending of [...this.sockets.values()]) {
      if (pending.pendingListener === listener) this._teardown(pending, 'shutdown');
    }
    this.socketSink?.withdraw(localIp, localPort, listener.identity.pid);
    if (listener.accepting) this.announceListener(listener, false);
  }

  private membersAt(key: string): TcpListener[] {
    const primary = this.listeners.get(key);
    return primary === undefined ? [] : [primary, ...(this.reusePortPeers.get(key) ?? [])];
  }

  private allListeners(): TcpListener[] {
    return [...this.listeners.keys()].flatMap((key) => this.membersAt(key));
  }

  listListeners(): TcpListener[] {
    return this.allListeners().filter((listener) => listener.accepting).sort((a, b) =>
      a.localPort === b.localPort ? a.localIp.localeCompare(b.localIp) : a.localPort - b.localPort);
  }

  listSockets(): TcpSocket[] {
    this.ensureIndexes();
    return this.sortedSockets.slice();
  }

  socketCount(): number {
    return this.sockets.size;
  }

  infoOf(socket: TcpSocket): TcpInfo {
    const now = this.getScheduler().now();
    const segment = this.sendMss(socket);
    const advertisedMss = mssForMtu(socket.family, this.pathMtuTo(socket.remoteIp, this.resolveEgress(socket.remoteIp, undefined, socket.localIp)));
    const queue = socket.unackedQueue;
    const endOf = (entry: UnackedSegment): number => (entry.sequence + entry.length) >>> 0;
    const sacked = queue.filter((entry) => socket.sackScoreboard.isSacked(entry.sequence, endOf(entry))).length;
    const lost = socket.sackEnabled
      ? queue.filter((entry) => !socket.sackScoreboard.isSacked(entry.sequence, endOf(entry))
        && socket.sackScoreboard.isLost(entry.sequence, endOf(entry), segment, DUPLICATE_ACK_THRESHOLD)).length
      : 0;
    const caState = this.caStateOf(socket, sacked);
    const sentAt = socket.lastDataSentAtMs ?? socket.establishedAtMs;
    const receivedAt = socket.lastDataReceivedAtMs ?? socket.establishedAtMs;
    const ackedAt = socket.lastAckReceivedAtMs ?? socket.establishedAtMs;
    const infiniteThreshold = socket.cc.ssthresh === Number.MAX_SAFE_INTEGER;
    return {
      state: socket.state,
      caState,
      congestionControl: socket.cc.algorithm,
      retransmits: socket.timeoutsInRow,
      probes: socket.persistProbesOut > 0 ? socket.persistProbesOut : socket.keepAliveProbesSent,
      backoff: socket.persistTimer === null ? socket.rtt.backoffCount : socket.persistBackoffs,
      timestamps: socket.timestampsEnabled,
      sack: socket.sackEnabled,
      windowScale: socket.peerWindowScale === null ? null : { send: socket.peerWindowScale, receive: socket.windowScale },
      ecn: socket.ecn.negotiated,
      ecnSeen: socket.ecn.negotiated && socket.ecn.markedSeen,
      rtoMs: socket.rtt.currentRto(),
      atoMs: TCP_DELAYED_ACK_MS,
      sendMss: segment,
      receiveMss: Math.min(Math.max(TCP_RECEIVE_MSS_FLOOR, socket.largestSegmentReceived), advertisedMss),
      unacked: queue.length,
      sacked,
      lost,
      retrans: queue.filter((entry) => entry.retransmitCount > 0).length,
      lastDataSentMs: now - sentAt,
      lastDataReceivedMs: now - receivedAt,
      lastAckReceivedMs: now - ackedAt,
      pathMtu: this.pathMtuTo(socket.remoteIp, this.resolveEgress(socket.remoteIp, undefined, socket.localIp)),
      receiveSsthresh: socket.windowSize,
      rttMs: socket.rtt.smoothedMs,
      rttVarianceMs: socket.rtt.variationMs,
      sendSsthresh: infiniteThreshold ? null : Math.floor(socket.cc.ssthresh / segment),
      sendCwnd: Math.max(1, Math.floor(socket.cc.cwnd / segment)),
      advertisedMss,
      reordering: TCP_REORDERING,
      receiveSpace: Math.min(socket.windowSize, TCP_INITIAL_CWND_SEGMENTS * advertisedMss),
      totalRetrans: socket.totalRetrans,
      bytesAcked: socket.bytesAcked,
      bytesReceived: socket.irs === 0 && socket.recvNext === 0 ? 0 : (socket.recvNext - socket.irs - 1) >>> 0,
      bytesSent: socket.bytesSent,
      bytesRetrans: socket.bytesRetrans,
      segmentsOut: socket.segsOut,
      segmentsIn: socket.segsIn,
      dataSegmentsOut: socket.dataSegsOut,
      dataSegmentsIn: socket.dataSegsIn,
      delivered: socket.delivered,
      notSentBytes: socket.sendBacklog.reduce((total, entry) => total + entry.payload.length, 0),
      minRttMs: socket.rtt.minimumMs,
      sendWindow: socket.peerWindow,
    };
  }

  queuesOf(socket: TcpSocket): TcpQueues {
    if (socket.isRequestSock || socket.state === 'time-wait') return { receive: 0, send: 0, unread: 0 };
    const unsent = socket.sendBacklog.reduce((total, entry) => total + entry.payload.length, 0);
    const finQueued = socket.closeAfterFlush ? 1 : 0;
    return {
      receive: socket.unreadBytes + (socket.finUnread ? 1 : 0),
      send: ((socket.sendNext - socket.sendUnacked) + unsent + finQueued) >>> 0,
      unread: socket.unreadBytes,
    };
  }

  factsOf(socket: TcpSocket): TcpSocketFacts {
    const finSent = socket.closeAfterFlush
      || ['fin-wait-1', 'fin-wait-2', 'closing', 'last-ack', 'time-wait'].includes(socket.state);
    return {
      receiveShutdown: socket.peerFinished,
      sendShutdown: finSent,
      orphaned: socket.appClosed && socket.state !== 'closed' && socket.state !== 'time-wait',
      typeOfService: socket.diffServ.value,
    };
  }

  listenerQueuesOf(listener: TcpListener): TcpListenerQueues {
    let accept = 0;
    for (const socket of this.sockets.values()) {
      if (socket.pendingListener === listener && socket.state === 'established') accept++;
    }
    return { accept, backlog: listener.backlog };
  }

  timerOf(socket: TcpSocket): TcpTimer | null {
    const pending = (token: symbol | null): number | null => this.timers.remaining(token);
    const retransmit = pending(socket.rtoTimer);
    if (retransmit !== null) {
      return { kind: 'on', expiresInMs: retransmit, retransmits: socket.timeoutsInRow };
    }
    const probe = pending(socket.persistTimer);
    if (probe !== null && socket.peerWindow === 0) {
      return { kind: 'persist', expiresInMs: probe, retransmits: socket.persistProbesOut };
    }
    const keepAlive = pending(socket.keepAliveTimer);
    if (keepAlive !== null) {
      return { kind: 'keepalive', expiresInMs: keepAlive, retransmits: socket.keepAliveProbesSent };
    }
    const timeWait = pending(socket.timeWaitTimer);
    if (timeWait !== null) return { kind: 'timewait', expiresInMs: timeWait, retransmits: 0 };
    return null;
  }

  private caStateOf(socket: TcpSocket, sacked: number): TcpCaState {
    if (socket.recovery.active) return socket.recovery.kind === 'timeout' ? 'Loss' : 'Recovery';
    if (socket.ecn.reductionInProgress(socket.sendUnacked)) return 'CWR';
    return socket.cc.duplicateAcks > 0 || sacked > 0 ? 'Disorder' : 'Open';
  }

  closeSocketsOwnedBy(pid: number, exit: OwnerExit = 'tcp_close'): number {
    let count = 0;
    for (const sock of Array.from(this.sockets.values())) {
      if (sock.ownerPid !== pid) continue;
      const abrupt = exit === 'reset' || (exit === 'tcp_close' && sock.unreadBytes > 0);
      if (abrupt && sock.state !== 'time-wait') this._abort(sock);
      else sock.close();
      sock._fireClose('shutdown');
      count++;
    }
    return count;
  }

  /**
   * Tear down every socket whose peer `isReachable` now rejects — the
   * simulator's equivalent of a link going down under established
   * connections. Listeners are untouched: a server keeps its bound port
   * across a cable failure (docs/PRD-Link-State.md §2.1 P5).
   */
  abortUnreachableSockets(isReachable: (remoteIp: string) => boolean): number {
    let count = 0;
    for (const sock of Array.from(this.sockets.values())) {
      if (isReachable(sock.remoteIp)) continue;
      this._teardown(sock, 'shutdown');
      count++;
    }
    return count;
  }

  abortEveryConnection(): void {
    for (const socket of Array.from(this.sockets.values())) this._abort(socket);
  }

  setSocketOwner(socket: TcpSocket, pid: number, service?: string): void {
    socket.ownerPid = pid;
    socket.ownerService = service ?? null;
    this.getBus().publish({
      topic: 'tcp.socket.owned',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        localIp: socket.localIp, localPort: socket.localPort,
        remoteIp: socket.remoteIp, remotePort: socket.remotePort, pid, service,
      },
    });
  }

  clock(): IScheduler {
    return this.getScheduler();
  }

  private trackSocket(socket: TcpSocket): void {
    const replaced = this.sockets.get(socket.key());
    if (replaced !== undefined && replaced !== socket) this.untrackSocket(replaced);
    this.sockets.set(socket.key(), socket);
    this.insertSorted(socket);
    let bucket = this.socketsByLocalPort.get(socket.localPort);
    if (bucket === undefined) {
      bucket = new Set();
      this.socketsByLocalPort.set(socket.localPort, bucket);
    }
    bucket.add(socket);
  }

  private untrackSocket(socket: TcpSocket): void {
    if (this.sockets.get(socket.key()) === socket) this.sockets.delete(socket.key());
    this.removeSorted(socket);
    const bucket = this.socketsByLocalPort.get(socket.localPort);
    if (bucket === undefined) return;
    bucket.delete(socket);
    if (bucket.size === 0) this.socketsByLocalPort.delete(socket.localPort);
  }

  private ensureIndexes(): void {
    if (this.sortedSockets.length === this.sockets.size) return;
    const keyed = Array.from(this.sockets.values(), (socket) => [socket.key(), socket] as const);
    keyed.sort((a, b) => SOCKET_KEY_COLLATOR.compare(a[0], b[0]));
    this.sortedKeys.length = 0;
    this.sortedSockets.length = 0;
    this.socketsByLocalPort.clear();
    for (const [key, socket] of keyed) {
      this.sortedKeys.push(key);
      this.sortedSockets.push(socket);
      const bucket = this.socketsByLocalPort.get(socket.localPort);
      if (bucket === undefined) this.socketsByLocalPort.set(socket.localPort, new Set([socket]));
      else bucket.add(socket);
    }
  }

  private sortedIndexOf(key: string): number {
    let low = 0;
    let high = this.sortedKeys.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (SOCKET_KEY_COLLATOR.compare(this.sortedKeys[middle], key) < 0) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  private insertSorted(socket: TcpSocket): void {
    const key = socket.key();
    const at = this.sortedIndexOf(key);
    this.sortedKeys.splice(at, 0, key);
    this.sortedSockets.splice(at, 0, socket);
  }

  private removeSorted(socket: TcpSocket): void {
    let at = this.sortedIndexOf(socket.key());
    while (at < this.sortedSockets.length && this.sortedSockets[at] !== socket
      && this.sortedKeys[at] === socket.key()) at++;
    if (this.sortedSockets[at] !== socket) at = this.sortedSockets.indexOf(socket);
    if (at < 0) return;
    this.sortedKeys.splice(at, 1);
    this.sortedSockets.splice(at, 1);
  }

  private portHeldBySocket(port: number, localIp: string | undefined): boolean {
    this.ensureIndexes();
    const bucket = this.socketsByLocalPort.get(port);
    if (bucket === undefined) return false;
    if (!localIp) return true;
    for (const socket of bucket) if (socket.localIp === localIp) return true;
    return false;
  }

  localPortInUse(port: PortNumber, rawRemoteIp: string): boolean {
    const localIp = this.resolveEgress(canonicalIpText(rawRemoteIp))?.srcIp;
    if (this.portHeldBySocket(port.value, localIp)) return true;
    for (const listener of this.listeners.values()) {
      if (listener.localPort === port.value && (listener.localIp === localIp || listener.localIp === '0.0.0.0')) return true;
    }
    return false;
  }

  private bindConflicts(port: PortNumber, rawRemoteIp: string, remotePort: number, reuseAddress: boolean): boolean {
    if (!reuseAddress) return this.localPortInUse(port, rawRemoteIp);
    const remoteIp = canonicalIpText(rawRemoteIp);
    const localIp = this.resolveEgress(remoteIp)?.srcIp;
    this.ensureIndexes();
    for (const socket of this.socketsByLocalPort.get(port.value) ?? []) {
      if (socket.localIp === localIp && socket.remoteIp === remoteIp
        && socket.remotePort === remotePort && !this.timeWaitYields(socket, true)) return true;
    }
    for (const listener of this.listeners.values()) {
      if (listener.localPort === port.value && (listener.localIp === localIp || listener.localIp === '0.0.0.0')) return true;
    }
    return false;
  }

  connectNow(remoteIp: string, remotePort: number, opts: TcpConnectOptions = {}): TcpSocket | null {
    const socket = this.connect(remoteIp, remotePort, opts);
    if (socket === null || socket.state === 'established') return socket;
    socket.close();
    return null;
  }

  localPortTaken(port: PortNumber, remoteIp: string, remotePort: number): boolean { return this.bindConflicts(port, remoteIp, remotePort, false); }

  through(iface: string): TcpStack {
    const connect: TcpStack['connect'] = (address, port, opts) => this.connect(address, port, { ...opts, iface });
    return new Proxy<TcpStack>(this, { get: (stack, key, bound) => (key === 'connect' ? connect : Reflect.get(stack, key, bound)) });
  }

  connect(rawRemoteIp: string, remotePort: number, opts: TcpConnectOptions = {}): TcpSocket | null {
    if (!this.enabled) return null;
    const wantedIp = canonicalIpText(rawRemoteIp);
    const remoteIp = this.host.connectDestination?.(wantedIp) ?? wantedIp;
    const egress = this.resolveEgress(remoteIp, opts.iface);
    if (!egress) { this.dropped(remoteIp, remotePort, 'no-egress'); return null; }
    const localIp = opts.localIp ?? egress.srcIp;
    if (opts.localPort && this.bindConflicts(opts.localPort, remoteIp, remotePort, opts.reuseAddress ?? false)) {
      this.dropped(remoteIp, remotePort, 'addr-in-use');
      return null;
    }
    const localPort = opts.localPort?.value ?? this.ephemeralForConnect(localIp, remoteIp, remotePort);
    if (localPort === -1) {
      this.dropped(remoteIp, remotePort, 'no-ephemeral');
      return null;
    }
    const recycled = this.timeWaitHolding(localIp, localPort, remoteIp, remotePort);
    if (recycled !== null) this._teardown(recycled, 'fin');
    const socket = new TcpSocket(this, localIp, localPort, remoteIp, remotePort);
    socket.ephemeralBound = opts.localPort === undefined;
    if (opts.onOpen) socket.onOpen(opts.onOpen);
    if (opts.onData) socket.onData(opts.onData);
    if (opts.onClose) socket.onClose(opts.onClose);
    socket.ttl = opts.ttl ?? null;
    socket.diffServ = opts.diffServ ?? DiffServField.DEFAULT;
    socket.ttlFloor = opts.ttlFloor ?? TtlFloor.NONE;
    socket.discoversPathMtu = opts.discoversPathMtu !== false;
    socket.allowHalfOpen = opts.allowHalfOpen ?? false;
    socket.boundIface = opts.iface;
    socket.passive = false;
    socket.mss = mssForMtu(socket.family, this.pathMtuTo(remoteIp, egress));
    socket.sendNext = recycled === null ? this.initialSequence(socket) : sequenceAfterTimeWait(recycled);
    if (recycled !== null) {
      socket.peerLastTsVal = recycled.peerLastTsVal;
      socket.peerTsRecentAtMs = recycled.peerTsRecentAtMs;
    }
    socket.sendUnacked = socket.sendNext;
    this.trackSocket(socket);
    this._transition(socket, 'syn-sent');
    const flags = noFlags(); flags.syn = true;
    if (this.ecnPolicy() === 'request') socket.ecn.requestOnSyn(flags);
    const synSeq = socket.sendNext;
    socket.sendNext = (socket.sendNext + 1) >>> 0;
    // PRD-TCP.md P6 — offer our real capabilities on the SYN itself; the
    // peer's SYN-ACK tells us which ones it actually supports.
    const offered = this.optionPolicy();
    const synOptions = encodeOptions({
      mss: socket.mss,
      ...(offered.windowScaling ? { windowScale: socket.windowScale } : {}),
      sackPermitted: offered.sack,
      ...(offered.timestamps ? { timestamp: { tsVal: Math.floor(this.getScheduler().now()), tsEcr: 0 } } : {}),
    });
    this.transmitTracked(socket, flags, synSeq, 0, undefined, 1, synOptions);
    return socket;
  }

  /**
   * Synchronous connect probe whose result is derived entirely from the
   * wire: 'open' on an established handshake, 'refused' when the peer
   * answers with a RST or an ICMP unreachable (host firewall REJECT / no
   * listener), 'timeout' when nothing comes back (silent DROP), and
   * 'unreachable' when the attempt never left this machine because no
   * route resolves — ENETUNREACH, which a real stack reports at once.
   */
  connectOutcome(
    remoteIp: string, remotePort: number, localPort?: PortNumber, localIp?: string,
  ): TcpWireOutcome {
    return this.exchange(remoteIp, remotePort, '', { localPort, localIp }).outcome;
  }

  /**
   * nmap's `Probe TCP NULL q||`, and what `nc host port` prints: open the
   * connection, send nothing, read what the service volunteers, close.
   * `onData` replays the bytes that arrived before the handler existed —
   * the greeting is written while the handshake completes — so the answer
   * comes from the wire and never from the peer's object.
   */
  grabGreeting(remoteIp: string, remotePort: number): string | null {
    return this.probeService(remoteIp, remotePort, '');
  }

  probeService(remoteIp: string, remotePort: number, payload: string): string | null {
    const { received } = this.exchange(remoteIp, remotePort, payload, { rawBytes: true });
    return received === '' ? null : received;
  }

  open(
    remoteIp: string, remotePort: number, opts: TcpExchangeOptions = {},
  ): TcpOpenAttempt {
    const socket = opts.halfOpen ?? this.connect(remoteIp, remotePort, {
      ...(opts.localPort === undefined ? {} : { localPort: opts.localPort }),
      ...(opts.localIp === undefined ? {} : { localIp: opts.localIp }),
      ...(opts.ttl === undefined ? {} : { ttl: opts.ttl }),
      ...(opts.diffServ === undefined ? {} : { diffServ: opts.diffServ }),
      ...(opts.ttlFloor === undefined ? {} : { ttlFloor: opts.ttlFloor }),
      ...(opts.allowHalfOpen === undefined ? {} : { allowHalfOpen: opts.allowHalfOpen }),
    });
    if (!socket) return { outcome: this.hasEgressTo(remoteIp) ? 'timeout' : 'unreachable', socket: null };
    if (!socket.everEstablished) {
      const outcome = socket.connectProhibited ? socket.prohibitedOutcome : socket.connectRefused ? 'refused' : 'timeout';
      const lost = outcome === 'timeout' && opts.keepHalfOpen === true && opts.halfOpen !== undefined ? this.lostWhileOpening(socket) : null;
      if (outcome === 'timeout' && opts.keepHalfOpen === true && lost === null) return { outcome, socket: null, halfOpen: socket };
      socket.close();
      return { outcome: lost ?? outcome, socket: null };
    }
    if (opts.owner !== undefined) this.setSocketOwner(socket, opts.owner.pid, opts.owner.service);
    return { outcome: 'open', socket };
  }

  private lostWhileOpening(socket: TcpSocket): 'unreachable' | 'host-unreachable' | null {
    if (socket.unreachableWhileOpening !== null) return socket.unreachableWhileOpening;
    const askedAtMs = socket.unackedQueue[0]?.firstSentAtMs;
    const patienceMs = this.host.neighbourPatienceMs?.();
    if (askedAtMs === undefined || patienceMs === undefined || this.getScheduler().now() - askedAtMs < patienceMs) return null;
    return this.awaitsUnresolvedNeighbour(socket.remoteIp) ? 'host-unreachable' : null;
  }

  private readonly heldConnections = new Map<string, TcpSocket>();

  openForLaterDial(remoteIp: string, remotePort: number, opts: Pick<TcpExchangeOptions, 'halfOpen' | 'keepHalfOpen'> = {}): TcpOpenAttempt {
    const attempt = this.open(remoteIp, remotePort, opts);
    const { socket } = attempt;
    if (socket !== null && socket.closed && !socket.hasUnreadData) return { outcome: 'refused', socket: null };
    if (socket !== null) {
      const key = `${remoteIp}|${remotePort}`;
      this.heldConnections.get(key)?.close();
      this.heldConnections.set(key, socket);
    }
    return attempt;
  }

  takeHeldConnection(remoteIp: string, remotePort: number): TcpSocket | null {
    const key = `${remoteIp}|${remotePort}`;
    const held = this.heldConnections.get(key);
    this.heldConnections.delete(key);
    return held === undefined || (held.closed && !held.hasUnreadData) ? null : held;
  }

  exchange(
    remoteIp: string, remotePort: number, payload: string,
    opts: TcpExchangeOptions = {},
  ): { outcome: TcpWireOutcome; received: string } {
    const opened = this.open(remoteIp, remotePort, opts);
    const socket = opened.socket;
    if (socket === null) return { outcome: opened.outcome, received: '' };
    let received = '';
    const stop = socket.onData((chunk) => {
      if (typeof chunk === 'string') received += chunk;
      else if (chunk instanceof Uint8Array) received += opts.rawBytes === true ? bytesToBinaryString(chunk) : new TextDecoder().decode(chunk);
    });
    if (payload.length > 0) socket.write(payload);
    if (opts.shutdownWrite === true) socket.shutdownWrite();
    stop();
    socket.close();
    return { outcome: 'open', received };
  }

  /**
   * Un segment emis HORS de toute connexion, et la reponse observee la ou
   * une socket l'aurait recue. C'est ce que font TOUS les balayages de
   * `nmap` qui n'ouvrent rien — SYN, ACK, FIN, NULL, Xmas, Maimon,
   * fenetre — et ce que `sendRst` fait deja dans l'autre sens : la pile
   * pose une trace le temps de l'aller-retour, sans rien ouvrir.
   *
   * Ce qui revient est rendu tel quel — un RST avec sa FENETRE, un
   * SYN/ACK, ou rien — parce que c'est la LECTURE de cette reponse qui
   * differe d'un balayage a l'autre, pas son emission.
   */
  scanProbe(
    remoteIp: string, remotePort: number, flags: TcpFlags,
    shape: ScanProbeShape = {},
  ): StatelessProbeReply {
    return this.scanProbeDetail(remoteIp, remotePort, flags, shape).reply;
  }

  /**
   * Le meme sondage, mais qui rend AUSSI la fenetre annoncee par la
   * reponse : `hping3` l'imprime (`waitpacket.c:389`, « win=%d »), la
   * collapser en « rst-window » suffisait a nmap et pas a lui.
   */
  scanProbeDetail(
    remoteIp: string, remotePort: number, flags: TcpFlags,
    shape: ScanProbeShape = {},
  ): StatelessProbeDetail {
    const target = canonicalIpText(remoteIp);
    const egress = this.resolveEgress(target, shape.iface);
    if (!egress) return emptyProbeDetail('none');
    const localPort = shape.sourcePort ?? this.ephemeralForConnect(egress.srcIp, target, remotePort);
    if (localPort < 0) return emptyProbeDetail('none');

    // La trace est posee sur l'adresse REELLEMENT emise : une source
    // forgee ne peut recevoir aucune reponse, et la garder ici serait
    // pretendre en attendre une.
    const srcIp = shape.sourceIp === undefined
      ? egress.srcIp : canonicalIpText(shape.sourceIp);
    const key = makeSocketKey(srcIp, localPort, target, remotePort);
    const watch: StatelessProbeWatch = {
      seen: 'none', window: 0, flags: noFlags(),
      sequence: 0, acknowledgement: 0, checksum: 0, urgentPointer: 0,
      ip: { ...NO_REPLY_IP_HEADER },
      localPort, destIp: target, destPort: remotePort,
    };
    this.statelessProbes.set(key, watch);

    const seg: TcpSegment = {
      type: 'tcp',
      sourcePort: localPort, destinationPort: remotePort,
      sequence: shape.sequence ?? randomSequenceNumber(),
      acknowledgement: shape.acknowledgement ?? 0,
      dataOffset: 5, flags, window: shape.window ?? TCP_DEFAULT_WINDOW,
      checksum: 0, urgentPointer: 0, options: [], payload: shape.payload,
    };
    const sum = computeTcpChecksum(seg, srcIp, target);
    seg.checksum = shape.badChecksum ? bogusChecksum(sum, IP_PROTO_TCP) : sum;
    try {
      this.shipSegment(egress, srcIp, target, seg, shape);
    } finally {
      this.statelessProbes.delete(key);
    }
    const reply: StatelessProbeReply = watch.seen === 'rst'
      ? (watch.window > 0 ? 'rst-window' : 'rst')
      : watch.seen;
    return {
      reply, window: watch.window, flags: watch.flags,
      sequence: watch.sequence, acknowledgement: watch.acknowledgement,
      checksum: watch.checksum, urgentPointer: watch.urgentPointer,
      ...watch.ip,
      ...(watch.icmpType === undefined ? {} : { icmpType: watch.icmpType }),
      ...(watch.icmpCode === undefined ? {} : { icmpCode: watch.icmpCode }),
      ...(watch.icmpFrom === undefined ? {} : { icmpFrom: watch.icmpFrom }),
    };
  }

  private noteStatelessUnreachable(
    origSourcePort: number, origDestPort: number, origDestIp: string, prohibited: boolean,
    icmpCode: number | undefined, icmpFrom?: string, icmpHeader?: ReceivedIpHeader,
  ): void {
    for (const watch of this.statelessProbes.values()) {
      if (watch.localPort !== origSourcePort) continue;
      if (watch.destPort !== origDestPort) continue;
      if (watch.destIp !== origDestIp) continue;
      watch.seen = prohibited ? 'icmp-prohibited' : 'icmp-unreachable';
      watch.icmpType = ICMP_TYPE_DEST_UNREACH;
      watch.icmpCode = icmpCode;
      watch.icmpFrom = icmpFrom;
      if (icmpHeader) watch.ip = { ...icmpHeader };
      return;
    }
  }

  noteProbeTimeExceeded(
    origSourcePort: number, origDestPort: number, origDestIp: string,
    icmpCode: number, icmpFrom: string, icmpHeader?: ReceivedIpHeader,
  ): void {
    for (const watch of this.statelessProbes.values()) {
      if (watch.localPort !== origSourcePort) continue;
      if (watch.destPort !== origDestPort) continue;
      if (watch.destIp !== origDestIp) continue;
      watch.seen = 'icmp-unreachable';
      watch.icmpType = ICMP_TYPE_TIME_EXCEEDED;
      watch.icmpCode = icmpCode;
      watch.icmpFrom = icmpFrom;
      if (icmpHeader) watch.ip = { ...icmpHeader };
      return;
    }
  }

  private statelessProbes = new Map<string, StatelessProbeWatch>();

  hasEgressTo(remoteIp: string): boolean {
    return this.resolveEgress(canonicalIpText(remoteIp)) !== null;
  }

  awaitsUnresolvedNeighbour(remoteIp: string): boolean {
    if (ipFamilyOf(remoteIp) === 'ipv6') return false;
    const egress = this.resolveEgress(canonicalIpText(remoteIp));
    if (egress === null || egress.name === 'lo') return false;
    return this.host.neighbourResolved?.(egress.nextHopIp) === false;
  }

  onIcmpUnreachable(
    quote: QuotedSegment, prohibited: boolean,
    icmpCode: number, icmpFrom: string, icmpHeader?: ReceivedIpHeader,
  ): void {
    const socket = this.socketQuotedByIcmp(quote);
    if (socket) {
      if (!this.admitsQuote(socket, quote)) return;
      if (SYNCHRONIZED_STATES.has(socket.state)) {
        this.reportError(socket, { source: 'icmp', icmpType: 'destination-unreachable', code: icmpCode, from: icmpFrom });
        return;
      }
      if (prohibited) {
        socket.connectProhibited = true;
        socket.prohibitedOutcome = prohibitedConnectOutcome(ipFamilyOf(socket.remoteIp) === 'ipv6', icmpCode);
      }
      socket.connectRefused = true;
      this._teardown(socket, 'rst');
      return;
    }
    this.noteStatelessUnreachable(
      quote.sourcePort, quote.destinationPort, quote.destination, prohibited, icmpCode, icmpFrom, icmpHeader);
  }

  private socketQuotedByIcmp(quote: QuotedSegment): TcpSocket | null {
    for (const socket of this.sockets.values()) {
      if (socket.localPort !== quote.sourcePort) continue;
      if (socket.remotePort !== quote.destinationPort) continue;
      if (socket.remoteIp !== quote.destination) continue;
      if (socket.state === 'closed' || socket.state === 'time-wait') continue;
      return socket;
    }
    return null;
  }

  private admitsQuote(socket: TcpSocket, quote: QuotedSegment): boolean {
    const reason = !socket.ttlFloor.admits(quote.ttl) ? 'ttl-below-floor'
      : seqWithin(socket.sendUnacked, quote.sequence, socket.sendNext) ? null : 'icmp-out-of-window';
    if (reason === null) return true;
    this.getBus().publish({
      topic: 'tcp.segment.dropped',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        sourceIp: socket.localIp, destinationIp: socket.remoteIp,
        sourcePort: socket.localPort, destinationPort: socket.remotePort,
        reason,
      },
    });
    return false;
  }

  /**
   * Minimal Path MTU Discovery (PRD-TCP.md P7, RFC 1191/1981): unlike a
   * generic unreachable, an ICMP "Fragmentation Needed"/"Packet Too Big"
   * is not a hard error — the path is fine, our segment was just too big
   * for it. Shrink MSS to fit the reported next-hop MTU and re-send the
   * data that bounced, instead of tearing the connection down.
   */
  onIcmpFragNeeded(quote: QuotedSegment, nextHopMtu: number): void {
    const socket = this.socketQuotedByIcmp(quote);
    if (!socket) return;
    if (socket.family === 'ipv6' && nextHopMtu < MTU.MIN_IPV6) return;
    if (!this.admitsQuote(socket, quote)) return;
    // A plain outgoing data segment carries a timestamp option whenever
    // negotiated (see `transmit()`) — omitting its bytes here would
    // under-estimate the real on-wire size, computing a "corrected" MSS
    // that's still too big and bounces off the very same hop forever
    // (the guard below then blocks ever retrying the same value again).
    const newMss = Math.max(TCP_MIN_MSS, mssForMtu(socket.family, nextHopMtu));
    // Never grow MSS off this signal, but still attempt resegmentation
    // even when it doesn't need to shrink further: an already-queued
    // segment chunked at an *earlier*, larger MSS (before a previous
    // bounce corrected it) can still be individually oversized even
    // though the running `socket.mss` value is already correct.
    if (newMss < socket.mss) {
      socket.cc.setSegmentSize(newMss);
      socket.mss = newMss;
    }
    this.resegmentAndRetransmit(socket, quote.sequence);
  }

  /**
   * The segment that just bounced off a smaller-MTU hop is sitting,
   * already-sent, at the head of `unackedQueue` — at its old, now too-big
   * size. Because this fires synchronously from deep inside that very
   * segment's own `transmit()` call (this simulator delivers frames —
   * and therefore ICMP bounces — inline), `unackedQueue[0]` is guaranteed
   * to still be that exact segment; anything already further along would
   * only be true for a second, independent in-flight segment, which this
   * minimal implementation deliberately leaves for the normal RTO path
   * rather than attempting general reordering.
   *
   * Re-chunks the bounced payload by the *new*, smaller MSS and hands it
   * back to the normal backlog path — resending the same oversized bytes
   * verbatim would just hit the identical MTU wall again next RTO.
   */
  private resegmentAndRetransmit(socket: TcpSocket, origSequence: number): void {
    const head = socket.unackedQueue[0];
    if (!head || head.sequence !== origSequence) return;
    if (!isStreamPayload(head.payload) || head.length <= this.sendMss(socket)) return;
    const bounced = head.payload;
    socket.unackedQueue.shift();
    socket.sendNext = head.sequence;
    const resegmented: Array<{ payload: StreamPayload; psh: boolean }> = [];
    let offset = 0;
    while (offset < bounced.length) {
      const chunk = sliceStream(bounced, offset, offset + this.sendMss(socket));
      offset += chunk.length;
      resegmented.push({ payload: chunk, psh: head.flags.psh && offset >= bounced.length });
    }
    socket.sendBacklog.unshift(...resegmented);
    this.flushSendBacklog(socket);
  }

  /**
   * Actively refuse an inbound segment the host firewall rejected: reply
   * with a RST as a real host does for `-j REJECT --reject-with tcp-reset`,
   * so the peer's connect settles as 'refused' rather than timing out.
   */
  sendResetForSegment(localIp: string, senderIp: string, seg: TcpSegment): void {
    if (seg.flags.rst) return;
    this.sendRst(localIp, senderIp, seg);
  }

  private closedPortAnswers: ((device: string) => boolean) | null = null;
  setClosedPortAnswers(predicate: (device: string) => boolean): void {
    this.closedPortAnswers = predicate;
  }

  private refuseClosedPort(localIp: string, senderIp: string, seg: TcpSegment, device: string): void {
    if (this.closedPortAnswers?.(device) === false) return;
    this.sendRst(localIp, senderIp, seg);
  }

  private externalPortClaim: ((port: number) => boolean) | null = null;
  setExternalPortClaim(predicate: ((port: number) => boolean) | null): void {
    this.externalPortClaim = predicate;
  }

  hasInterest(ipPkt: IPv4Packet, srcIp: IPAddress): boolean {
    if (!this.enabled) return false;
    if (ipPkt.protocol !== IP_PROTO_TCP) return false;
    const seg = ipPkt.payload as TcpSegment | undefined;
    if (!seg || seg.type !== 'tcp') return false;
    const dstIp = ipPkt.destinationIP.toString();
    const senderIp = srcIp.toString();
    const socketKey = makeSocketKey(dstIp, seg.destinationPort, senderIp, seg.sourcePort);
    if (this.sockets.has(socketKey)) return true;
    if (this.findListener(dstIp, seg.destinationPort)) return true;
    if (this.externalPortClaim && this.externalPortClaim(seg.destinationPort)) return false;
    if (seg.flags.syn && !seg.flags.ack) return true;
    return false;
  }

  holdsConnection(localIp: string, localPort: number, remoteIp: string, remotePort: number): boolean {
    return this.sockets.has(makeSocketKey(localIp, localPort, remoteIp, remotePort));
  }

  handleIp(inPort: string, srcIp: IPAddress, ipPkt: IPv4Packet): boolean {
    if (!this.enabled) return false;
    if (ipPkt.protocol !== IP_PROTO_TCP) return false;
    const seg = ipPkt.payload as TcpSegment | undefined;
    if (!seg || seg.type !== 'tcp') return false;
    const refusal = this.wireRefusal4(srcIp, ipPkt.destinationIP);
    if (refusal !== null) {
      this.dropped(srcIp.toString(), seg.sourcePort, refusal);
      return true;
    }
    return this.handleSegment(srcIp.toString(), ipPkt.destinationIP.toString(), seg, {
      ttl: ipPkt.ttl, ecn: EcnCodepoint.ofField(ipPkt.tos), device: inPort, header: receivedIpHeaderOf(ipPkt),
    });
  }

  handleIp6(inPort: string, srcIp: IPv6Address, ipv6: IPv6Packet): boolean {
    if (!this.enabled) return false;
    if (ipv6.nextHeader !== IP_PROTO_TCP) return false;
    const seg = ipv6.payload as TcpSegment | undefined;
    if (!seg || seg.type !== 'tcp') return false;
    if (ipv6.destinationIP.isMulticast()) {
      this.dropped(srcIp.toString(), seg.sourcePort, 'non-unicast-destination');
      return true;
    }
    if (srcIp.isUnspecified() || srcIp.isMulticast() || srcIp.isLoopback()) {
      this.dropped(srcIp.toString(), seg.sourcePort, 'invalid-source');
      return true;
    }
    return this.handleSegment(srcIp.toString(), ipv6.destinationIP.toString(), seg, {
      ttl: ipv6.hopLimit, ecn: EcnCodepoint.ofField(ipv6.trafficClass), device: inPort,
    });
  }

  private wireRefusal4(source: IPAddress, destination: IPAddress): TcpDropReason | null {
    const prefixes = this.connectedPrefixes();
    if (!isUnicastDestination(destination, prefixes)) return 'non-unicast-destination';
    if (invalidSourceFor(source, destination, prefixes) !== null) return 'invalid-source';
    if (this.isLocalDestination(source.toString(), 'ipv4')) return 'invalid-source';
    return null;
  }

  private readonly md5Keys = new TcpMd5Keys();

  private readonly peerShapes = new Map<string, TcpPeerShape>();

  setPeerShape(remoteIp: string, localPort: number, shape: TcpPeerShape | undefined): void {
    const key = `${remoteIp}|${localPort}`;
    if (shape === undefined) this.peerShapes.delete(key);
    else this.peerShapes.set(key, shape);
  }

  setMd5Secret(peer: string, port: number, secret: string | undefined): void { this.md5Keys.set(peer, port, secret); }

  private handleSegment(
    senderIp: string, dstIp: string, seg: TcpSegment, arrival: SegmentArrival,
  ): boolean {
    const receivedTtl = arrival.ttl;
    const ipHeader = arrival.header;
    const family = ipFamilyOf(dstIp);
    this.host.mib?.segmentIn(family);
    // RFC 9293 §3.1 — a corrupted segment is discarded silently.
    if (!verifyTcpChecksum(seg, senderIp, dstIp)) {
      this.host.mib?.inError(true, family);
      this.dropped(senderIp, seg.sourcePort, 'bad-checksum');
      return true;
    }

    const refusal = md5Refusal(seg, senderIp, dstIp, this.md5Keys.secretFor(senderIp, seg.sourcePort, seg.destinationPort));
    if (refusal !== null) {
      this.dropped(senderIp, seg.sourcePort, refusal, { ip: dstIp, port: seg.destinationPort });
      return true;
    }

    const payloadSize = segmentPayloadSize(seg);
    this.getBus().publish({
      topic: 'tcp.segment.received',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        sourceIp: senderIp, destinationIp: dstIp,
        sourcePort: seg.sourcePort, destinationPort: seg.destinationPort,
        flagsText: flagsString(seg.flags),
        sequence: seg.sequence, acknowledgement: seg.acknowledgement,
        payloadSize,
      },
    });

    const socketKey = makeSocketKey(dstIp, seg.destinationPort, senderIp, seg.sourcePort);
    const existing = this.sockets.get(socketKey);
    if (existing && !this.yieldsToNewIncarnation(existing, seg)) {
      if (existing.state !== 'time-wait' && !existing.ttlFloor.admits(receivedTtl)) {
        this.dropped(senderIp, seg.sourcePort, 'ttl-below-floor');
        return true;
      }
      this._processSegment(existing, seg, payloadSize, arrival.ecn);
      return true;
    }
    if (seg.flags.syn && !seg.flags.ack) {
      const listener = this.findListener(dstIp, seg.destinationPort, arrival.device, { ip: senderIp, port: seg.sourcePort });
      if (!listener) {
        this.refuseClosedPort(dstIp, senderIp, seg, arrival.device);
        this.dropped(senderIp, seg.sourcePort, 'no-listener');
        return true;
      }
      const shape = this.peerShapes.get(`${senderIp}|${seg.destinationPort}`);
      const ttlFloor = shape?.ttlFloor ?? listener.ttlFloor;
      if (!ttlFloor.admits(receivedTtl)) {
        this.dropped(senderIp, seg.sourcePort, 'ttl-below-floor');
        return true;
      }
      const socket = new TcpSocket(this, dstIp, seg.destinationPort, senderIp, seg.sourcePort);
      socket.passive = true;
      socket.viaIpv6 = listener.dualStack === true && socket.family === 'ipv4';
      socket.pendingListener = listener;
      socket.windowSize = listener.receiveWindow;
      socket.ttl = shape?.ttl ?? listener.ttl;
      socket.discoversPathMtu = shape?.discoversPathMtu !== false;
      socket.diffServ = listener.diffServ;
      socket.ttlFloor = ttlFloor;
      socket.allowHalfOpen = listener.allowHalfOpen;
      const announcedMss = Math.min(
        mssForMtu(socket.family, this.pathMtuTo(senderIp, this.resolveEgress(senderIp, undefined, dstIp))), listener.maxSegmentSize);
      socket.recvNext = (seg.sequence + 1) >>> 0;
      socket.irs = seg.sequence;
      socket.segsIn = 1;
      socket.lastAckSent = socket.recvNext;
      socket.sendNext = this.initialSequence(socket);
      socket.sendUnacked = socket.sendNext;
      // PRD-TCP.md P6 — negotiate against whatever the peer's SYN offered.
      const peerOpts = interpretOptions(seg.options);
      const accepted = this.optionPolicy();
      socket.mss = Math.min(announcedMss, peerOpts.mss ?? defaultSendMss(socket.family));
      socket.peerWindowScale = accepted.windowScaling ? peerOpts.windowScale ?? null : null;
      this.reportWindowScaleClamp(socket, seg);
      socket.sackEnabled = accepted.sack && peerOpts.sackPermitted === true;
      if (accepted.timestamps && peerOpts.timestamp) {
        socket.timestampsEnabled = true;
        socket.peerLastTsVal = peerOpts.timestamp.tsVal;
        socket.peerTsRecentAtMs = this.getScheduler().now();
      }
      socket.ecn.acceptSyn(this.ecnPolicy(), seg.flags, arrival.ecn);
      this.trackSocket(socket);
      this._transition(socket, 'syn-received');
      const flags = noFlags(); flags.syn = true; flags.ack = true;
      socket.ecn.answerSyn(flags);
      // Allocate the sequence BEFORE transmitting: Cable delivery is
      // synchronous, so the peer's reply can re-enter this stack and
      // consume sendNext before the post-send increment would run.
      const synAckSeq = socket.sendNext;
      socket.sendNext = (socket.sendNext + 1) >>> 0;
      // Timestamp (if negotiated) is attached automatically by transmit()
      // below, since `socket.timestampsEnabled` is already set above —
      // including it here too would duplicate the option on the wire.
      const synAckOptions = encodeOptions({
        mss: announcedMss,
        windowScale: socket.peerWindowScale !== null ? socket.windowScale : undefined,
        sackPermitted: socket.sackEnabled || undefined,
      });
      this.transmitTracked(socket, flags, synAckSeq, socket.recvNext, undefined, 1, synAckOptions);
      return true;
    }
    const probe = this.statelessProbes.get(socketKey);
    const noteProbe = (verdict: StatelessProbeWatch['seen']): void => {
      if (!probe) return;
      probe.seen = verdict;
      probe.window = seg.window;
      probe.flags = { ...seg.flags };
      probe.sequence = seg.sequence;
      probe.acknowledgement = seg.acknowledgement;
      probe.checksum = seg.checksum;
      probe.urgentPointer = seg.urgentPointer;
      if (ipHeader) probe.ip = { ...ipHeader };
    };
    if (probe && seg.flags.syn && seg.flags.ack) noteProbe('syn-ack');
    if (seg.flags.rst) {
      noteProbe('rst');
      return true;
    }
    // RFC 9293 §3.10.7.2, etat LISTEN, quatrieme controle : un segment qui
    // n'est ni RST, ni ACK, ni SYN est JETE en silence par un port a
    // l'ecoute, alors qu'un port ferme repond RST (§3.10.7.1). Cette
    // asymetrie EST ce que mesurent les balayages FIN, NULL et Xmas.
    if (!seg.flags.ack && this.findListener(dstIp, seg.destinationPort, arrival.device)) {
      this.dropped(senderIp, seg.sourcePort, 'listen-ignores-segment');
      return true;
    }
    this.dropped(senderIp, seg.sourcePort, 'no-socket');
    this.refuseClosedPort(dstIp, senderIp, seg, arrival.device);
    return true;
  }

  _runHandler(label: string, handler: () => void): void {
    try { handler(); } catch (e) { Logger.warn(this.host.id, label, String(e)); }
  }

  private refuseSend(socket: TcpSocket): TcpUserCallResult | null {
    if (socket.closed) return 'no-connection';
    if (socket.writeShutdown) return 'closing';
    switch (socket.state) {
      case 'fin-wait-1':
      case 'fin-wait-2':
      case 'closing':
      case 'last-ack':
      case 'time-wait':
        return 'closing';
      default:
        return null;
    }
  }

  _sendData(socket: TcpSocket, data: unknown): TcpUserCallResult {
    const refusal = this.refuseSend(socket);
    if (refusal !== null) return refusal;
    this.withinBurst(() => this.sendDataWithinBurst(socket, data));
    return 'ok';
  }

  /**
   * RFC 793 §3.7: "the urgent field is meaningful and must be added to the
   * segment sequence number to yield the urgent pointer", and RFC 9293 §3.1
   * places that pointer on "the sequence number of the octet following the
   * urgent data". SND.UP therefore lands one past the last urgent octet, and
   * `transmit` marks every segment still behind it.
   */
  _sendUrgentData(socket: TcpSocket, data: string): TcpUserCallResult {
    const refusal = this.refuseSend(socket);
    if (refusal !== null) return refusal;
    if (data.length === 0) return 'ok';
    const queued = socket.sendBacklog.reduce((n, e) => n + e.payload.length, 0);
    const point = (socket.sendNext + queued + data.length) >>> 0;
    socket.sndUp = socket.sndUp !== null && seqLt(point, socket.sndUp) ? socket.sndUp : point;
    return this._sendData(socket, data);
  }

  private withinBurst(body: () => void): void {
    burstDepth++;
    try {
      body();
    } finally {
      burstDepth--;
      this.drainOwedAcks();
    }
  }

  private drainOwedAcks(): void {
    if (drainingAcks) return;
    drainingAcks = true;
    try {
      const due = (): TcpSocket[] => [...socketsOwingAck].filter((socket) => burstDepth === 0 || socket.openedAtBurstDepth >= burstDepth);
      for (let pending = due(); pending.length > 0; pending = due()) {
        for (const socket of pending) {
          socketsOwingAck.delete(socket);
          socket.stack.sendOwedAck(socket);
        }
      }
    } finally {
      drainingAcks = false;
    }
  }

  private sendDataWithinBurst(socket: TcpSocket, data: unknown): void {
    if (socket.closed) return;
    if (socket.state === 'syn-sent' || socket.state === 'syn-received') {
      socket.pendingSendQueue.push(data);
      return;
    }
    if (socket.state !== 'established' && socket.state !== 'close-wait') return;

    if (!isStreamPayload(data)) {
      const flags = noFlags(); flags.ack = true; flags.psh = true;
      const seq = socket.sendNext;
      socket.sendNext = (seq + OPAQUE_PAYLOAD_SEQUENCE_UNITS) >>> 0;
      this.transmitTracked(socket, flags, seq, socket.recvNext, data, OPAQUE_PAYLOAD_SEQUENCE_UNITS);
      return;
    }

    if (data.length === 0) {
      socket.sendBacklog.push({ payload: sliceStream(data, 0, 0), psh: true });
    } else {
      let offset = 0;
      while (offset < data.length) {
        const chunk = sliceStream(data, offset, offset + this.sendMss(socket));
        offset += chunk.length;
        this.queueForSend(socket, chunk, offset >= data.length);
      }
    }
    this.flushSendBacklog(socket);
  }

  /**
   * RFC 896 / RFC 9293 §3.7.4 — Nagle is a COALESCING algorithm, not
   * merely a delaying one: what it holds back it must also glue to
   * whatever the application writes next, or it turns one small segment
   * into two. A write lands on the tail of `sendBacklog` while that tail
   * is still short of a full segment, so consecutive small writes that
   * never made it onto the wire become one segment rather than a queue of
   * runts. Only the tail is touched, so a remainder that `flushSendBacklog`
   * or `resegmentAndRetransmit` pushed back onto the FRONT keeps its place
   * in the stream.
   */
  private sendMss(socket: TcpSocket): number {
    const dataSegmentOptions: TcpOption[] = socket.timestampsEnabled
      ? [{ kind: 'timestamp', tsVal: 0, tsEcr: 0 }] : [];
    return socket.mss - (optionsDataOffset(dataSegmentOptions) * 4 - TCP_BASE_HEADER_BYTES);
  }

  private queueForSend(socket: TcpSocket, payload: StreamPayload, psh: boolean): void {
    let rest = payload;
    const tail = socket.sendBacklog[socket.sendBacklog.length - 1];
    const segmentBytes = this.sendMss(socket);
    if (tail && tail.payload.length < segmentBytes) {
      const room = segmentBytes - tail.payload.length;
      const merged = sliceStream(rest, 0, room);
      tail.payload = appendStream(tail.payload, merged);
      tail.psh = psh && merged.length === rest.length;
      rest = sliceStream(rest, merged.length);
    }
    if (rest.length === 0) return;
    socket.sendBacklog.push({ payload: rest, psh });
  }

  /**
   * Sends as much of `socket.sendBacklog` as the peer's advertised window
   * (PRD-TCP.md P3, RFC 9293 §3.8.6) currently allows, splitting a queued
   * chunk if only part of it fits. Whatever doesn't fit stays queued in
   * order until a future ACK/window-update frees enough room.
   */
  private limitedTransmit(socket: TcpSocket): void {
    socket.limitedTransmitCredits++;
    this.flushSendBacklog(socket);
  }

  private flushSendBacklog(socket: TcpSocket, overrideNagle = false): void {
    // Reentrant call (see `flushingBacklog`'s doc comment): the outer
    // invocation's `while` loop will pick up the freed window on its very
    // next iteration since the ACK that triggered this reentry already
    // updated `sendUnacked`/`cc.cwnd` before calling back in here — so
    // just return and let that loop keep going in its own stack frame
    // instead of nesting another one.
    if (socket.flushingBacklog || socket.ecn.holdingNewData) return;
    socket.flushingBacklog = true;
    socket.swsHeld = false;
    try {
      while (socket.sendBacklog.length > 0) {
        const inFlight = (socket.sendNext - socket.sendUnacked) >>> 0;
        const windowRoom = socket.peerWindow > inFlight ? socket.peerWindow - inFlight : 0;
        const congestionFlight = this.congestionFlight(socket, inFlight);
        let congestionRoom = socket.cc.cwnd > congestionFlight ? socket.cc.cwnd - congestionFlight : 0;
        let spendsCredit = false;
        if (congestionRoom === 0 && socket.limitedTransmitCredits > 0) {
          const segment = this.sendMss(socket);
          const limit = socket.cc.cwnd + TCP_LIMITED_TRANSMIT_SLACK_SEGMENTS * segment;
          congestionRoom = limit > congestionFlight ? Math.min(segment, limit - congestionFlight) : 0;
          spendsCredit = congestionRoom > 0;
        }
        const available = Math.min(windowRoom, congestionRoom);
        if (available === 0) break;
        const next = socket.sendBacklog[0];
        const take = Math.min(available, next.payload.length);
        if (this.holdsForSillyWindow(socket, windowRoom, congestionRoom)) {
          socket.swsHeld = true;
          break;
        }
        if (this.nagleHolds(socket, next.payload.length, take, overrideNagle)) break;
        const chunk = sliceStream(next.payload, 0, take);
        const remainder = sliceStream(next.payload, take);
        socket.sendBacklog.shift();
        if (remainder.length > 0) {
          socket.sendBacklog.unshift({ payload: remainder, psh: next.psh });
        }
        const flags = noFlags(); flags.ack = true;
        if (next.psh && remainder.length === 0) flags.psh = true;
        const seq = socket.sendNext;
        this.restartAfterIdle(socket, inFlight);
        socket.sendNext = (seq + chunk.length) >>> 0;
        this.transmitTracked(socket, flags, seq, socket.recvNext, chunk, chunk.length);
        if (chunk.length === 0) break; // nothing consumed (zero window) — avoid spinning forever
        if (spendsCredit) {
          socket.limitedTransmitCredits--;
          socket.limitedTransmitBytes += chunk.length;
        }
      }
    } finally {
      socket.flushingBacklog = false;
      socket.limitedTransmitCredits = 0;
    }
    this.maybeArmPersistTimer(socket);
    const closePending = socket.closeAfterFlush
      && socket.sendBacklog.length === 0
      && (socket.state === 'established' || socket.state === 'close-wait');
    if (closePending) {
      socket.closeAfterFlush = false;
      this._initiateClose(socket);
    }
  }

  /**
   * RFC 9293 §3.7.4: "If there is unacknowledged data (i.e., SND.NXT >
   * SND.UNA), then the sending TCP endpoint buffers all user data
   * (regardless of the PSH bit) until the outstanding data has been
   * acknowledged or until the TCP endpoint can send a full-sized
   * segment."
   *
   * Two readings of "can send a full-sized segment" are possible and only
   * one is safe. Measured against the QUEUE and not against the window:
   * a receive window smaller than the MSS otherwise keeps every chunk
   * below full size forever, so the hold would never lift and a transfer
   * through a 128-byte window would deadlock outright. A window that
   * small is flow control's business (SWS avoidance) and the persist
   * timer's, never Nagle's. The empty write that carries only a PSH is
   * exempt: there is nothing to coalesce it with, and holding it would
   * simply lose the marker.
   */
  private restartAfterIdle(socket: TcpSocket, inFlight: number): void {
    if (inFlight > 0 || socket.lastDataSentAtMs === null) return;
    if (this.host.restartsAfterIdle?.() === false) return;
    if (this.getScheduler().now() - socket.lastDataSentAtMs > socket.rtt.currentRto()) {
      socket.cc.restartAfterIdle();
    }
  }

  private holdsForSillyWindow(socket: TcpSocket, windowRoom: number, congestionRoom: number): boolean {
    if (socket.swsOverride || windowRoom >= congestionRoom) return false;
    let queued = 0;
    for (const entry of socket.sendBacklog) queued += entry.payload.length;
    if (queued <= windowRoom || windowRoom >= this.sendMss(socket)) return false;
    return windowRoom * 2 < socket.maxPeerWindow;
  }

  private nagleHolds(socket: TcpSocket, headLength: number, take: number, overrideNagle: boolean): boolean {
    if (overrideNagle || socket.noDelay) return false;
    const segmentBytes = this.sendMss(socket);
    if (headLength === 0 || take >= segmentBytes) return false;
    let queued = 0;
    for (const entry of socket.sendBacklog) queued += entry.payload.length;
    if (queued >= segmentBytes) return false;
    return seqLt(socket.sendUnacked, socket.sendNext);
  }

  _setNoDelay(socket: TcpSocket, enabled: boolean): void {
    socket.noDelay = enabled;
    if (enabled) this.withinBurst(() => this.flushSendBacklog(socket));
  }

  /** (Re)arm or disarm the zero-window persist-probe timer based on current window/backlog state. */
  private maybeArmPersistTimer(socket: TcpSocket): void {
    const stalled = socket.peerWindow === 0 || socket.swsHeld;
    if (!stalled || socket.sendBacklog.length === 0) {
      this.timers.clear(socket.persistTimer);
      socket.persistTimer = null;
      socket.persistBackoffMs = 0;
      socket.persistBackoffs = 0;
      socket.persistProbesOut = 0;
      socket.persistProbesSince = null;
      return;
    }
    if (socket.persistTimer) return;
    if (socket.peerWindow === 0 && socket.unackedQueue.length > 0) return;
    if (socket.peerWindow > 0) {
      socket.persistTimer = this.timers.setTimeout(() => this.onPersistFired(socket), TCP_SWS_OVERRIDE_MS);
      return;
    }
    socket.persistBackoffMs = socket.persistBackoffMs > 0
      ? Math.min(socket.persistBackoffMs * 2, this._retryPolicy().maxRtoMs)
      : socket.rtt.currentRto();
    socket.persistTimer = this.timers.setTimeout(
      () => this.onPersistFired(socket), this.clampedToUserTimeout(socket, socket.persistBackoffMs));
  }

  private clampedToUserTimeout(socket: TcpSocket, delayMs: number): number {
    if (socket.userTimeoutMs === null || socket.persistProbesSince === null) return delayMs;
    const remainingMs = socket.userTimeoutMs - (this.getScheduler().now() - socket.persistProbesSince);
    return Math.min(delayMs, Math.max(1, remainingMs));
  }

  /**
   * RFC 9293 §3.8.6.1 — a closed window (`peerWindow === 0`) stalls
   * everything forever unless someone probes it: send exactly one byte of
   * real, already-queued data so the peer's ACK carries a fresh window
   * value even if it has nothing else to say.
   */
  private onPersistFired(socket: TcpSocket): void {
    this.withinBurst(() => this.persistProbeWithinBurst(socket));
  }

  private persistProbeWithinBurst(socket: TcpSocket): void {
    socket.persistTimer = null;
    if (socket.closed || socket.sendBacklog.length === 0) { socket.persistBackoffMs = 0; socket.persistBackoffs = 0; return; }
    if (socket.peerWindow > 0) {
      socket.swsOverride = true;
      try { this.flushSendBacklog(socket); } finally { socket.swsOverride = false; }
      return;
    }
    const windowProbe = this._retryPolicy().windowProbe;
    if (windowProbe.form === 'old-sequence') {
      this.probeWindowWithOldSequence(socket, windowProbe.unanswered);
      return;
    }
    const next = socket.sendBacklog[0];
    if (next.payload.length === 0) { this.maybeArmPersistTimer(socket); return; }
    const probe = sliceStream(next.payload, 0, 1);
    const remainder = sliceStream(next.payload, 1);
    socket.sendBacklog.shift();
    if (remainder.length > 0) {
      socket.sendBacklog.unshift({ payload: remainder, psh: next.psh });
    }
    const flags = noFlags(); flags.ack = true;
    if (next.psh && remainder.length === 0) flags.psh = true;
    const seq = socket.sendNext;
    socket.sendNext = (seq + probe.length) >>> 0;
    this.transmitTracked(socket, flags, seq, socket.recvNext, probe, probe.length, [], true);
    socket.persistBackoffs++;
    this.maybeArmPersistTimer(socket);
  }

  private probeWindowWithOldSequence(socket: TcpSocket, unanswered: number): void {
    const now = this.getScheduler().now();
    if (socket.persistProbesSince === null) socket.persistProbesSince = now;
    const userTimeoutPassed = socket.userTimeoutMs !== null && now - socket.persistProbesSince >= socket.userTimeoutMs;
    if (userTimeoutPassed || socket.persistProbesOut >= unanswered) {
      this._teardown(socket, 'timeout');
      return;
    }
    const flags = noFlags(); flags.ack = true;
    this.transmit(socket, flags, (socket.sendUnacked - 1) >>> 0, socket.recvNext, undefined);
    socket.persistProbesOut++;
    socket.persistBackoffs = Math.min(socket.persistBackoffs + 1, unanswered);
    this.maybeArmPersistTimer(socket);
  }

  private flushPendingSends(socket: TcpSocket): void {
    // `closeAfterFlush` must be honored even with nothing queued — a
    // `.close()` during `onAccept` (still 'syn-received', no data ever
    // written) used to return here before reaching the check
    // below, silently losing the close forever: the socket just stayed
    // open. That is exactly what a bidirectional relay's error path does
    // (closing the accepted side the instant the far side's connect is
    // refused, with nothing queued yet) — PRD-Port-Forwarding.md Phase 7's
    // portproxy relay surfaced this while testing a refused connect side.
    if (socket.pendingSendQueue.length > 0) {
      const queued = socket.pendingSendQueue.slice();
      socket.pendingSendQueue.length = 0;
      for (const data of queued) this.withinBurst(() => this.sendDataWithinBurst(socket, data));
    }
    if (socket.closeAfterFlush) {
      socket.closeAfterFlush = false;
      this._initiateClose(socket);
    }
  }

  _initiateClose(socket: TcpSocket): TcpUserCallResult {
    if (socket.closed) return 'no-connection';
    // RFC 9293 §3.10.4, CLOSE Call / SYN-SENT STATE: "Delete the TCB and
    // return 'error: closing' responses to any queued SENDs, or RECEIVEs."
    // There is no connection to shut down gracefully — the handshake never
    // completed — so deferring the close until a flush that will never
    // happen just strands the socket, and its ephemeral port with it. A
    // caller that dials an unreachable peer and closes on failure (BGP's
    // `bgpConnect` does exactly that, on every convergence) used to leak
    // one port per attempt until the pool ran dry.
    if (socket.state === 'syn-sent') {
      this._teardown(socket, 'shutdown');
      return 'ok';
    }
    // 'syn-received' keeps the deferred close: the handshake is genuinely
    // in flight, and a `.close()` from inside `onAccept` must take effect
    // once it completes (see flushPendingSends).
    if (socket.state === 'syn-received') {
      socket.writeShutdown = true;
      socket.closeAfterFlush = true;
      return 'ok';
    }
    if (socket.state !== 'established' && socket.state !== 'close-wait') return 'closing';
    socket.writeShutdown = true;
    this.flushSendBacklog(socket, true);
    if (socket.sendBacklog.length > 0) {
      socket.closeAfterFlush = true;
      return 'ok';
    }
    const nextState = socket.state === 'established' ? 'fin-wait-1' : 'last-ack';
    this._transition(socket, nextState);
    const flags = noFlags(); flags.fin = true; flags.ack = true;
    const seq = socket.sendNext;
    socket.sendNext = (seq + 1) >>> 0;
    this.transmitTracked(socket, flags, seq, socket.recvNext, undefined, 1);
    return 'ok';
  }

  private _processReset(socket: TcpSocket, seg: TcpSegment): void {
    if (seg.sequence === socket.recvNext) {
      if (socket.state === 'syn-received') socket.connectRefused = true;
      this._teardown(socket, 'rst');
      return;
    }
    this.sendChallengeAck(socket);
  }

  private _processSegment(
    socket: TcpSocket, seg: TcpSegment, payloadSize: number, ecn: EcnCodepoint,
  ): void {
    socket.lastHeardAtMs = this.getScheduler().now();
    socket.persistProbesOut = 0;
    if (!(socket.isRequestSock && seg.flags.syn)) socket.segsIn++;
    if (payloadSize > 0) {
      socket.dataSegsIn++;
      socket.lastDataReceivedAtMs = socket.lastHeardAtMs;
      socket.largestSegmentReceived = Math.max(socket.largestSegmentReceived, payloadSize);
    }
    if (socket.state === 'syn-sent') this.arriveInSynSent(socket, seg, payloadSize);
    else this.arriveSynchronized(socket, seg, payloadSize, ecn);
    if (socket.keepAliveEnabled && socket.state === 'established') {
      socket.keepAliveProbesSent = 0;
      this.rearmKeepAliveTimer(socket);
    }
  }

  private optionPolicy(): TcpOptionPolicy {
    return this.host.optionPolicy?.() ?? ALL_TCP_OPTIONS;
  }

  private ecnPolicy(): TcpEcnPolicy {
    return this.host.ecnPolicy?.() ?? 'off';
  }

  private ecnFallsBack(): boolean {
    return this.host.ecnFallback?.() ?? true;
  }

  private egressMtu(egress: { name: string; port?: import('../hardware/Port').Port } | null): number {
    if (egress?.port) return egress.port.getMTU();
    return egress?.name === 'lo' ? LOOPBACK_MTU : DEFAULT_ETHERNET_MTU;
  }

  private pathMtuTo(remoteIp: string, egress: { name: string; port?: import('../hardware/Port').Port } | null): number {
    const linkMtu = this.egressMtu(egress);
    return this.host.pathMtu?.(remoteIp, linkMtu) ?? linkMtu;
  }

  private initialSequence(socket: TcpSocket): number {
    const generated = this.isn.next(
      this.getScheduler().now(), socket.localIp, socket.localPort, socket.remoteIp, socket.remotePort);
    const floor = this.incarnationFloors.get(socket.key());
    if (floor === undefined) return generated;
    this.incarnationFloors.delete(socket.key());
    return seqLt(generated, floor) ? floor : generated;
  }

  private yieldsToNewIncarnation(socket: TcpSocket, seg: TcpSegment): boolean {
    if (socket.state !== 'time-wait' || !seg.flags.syn || seg.flags.ack || seg.flags.rst) return false;
    if (!seqLt(socket.recvNext, seg.sequence)) return false;
    if (!this.findListener(socket.localIp, socket.localPort)) return false;
    this.incarnationFloors.set(socket.key(), socket.sendNext);
    this._teardown(socket, 'fin');
    return true;
  }

  private acknowledgesOurSyn(socket: TcpSocket, ack: number): boolean {
    return seqLt(socket.sendUnacked, ack) && !seqLt(socket.sendNext, ack);
  }

  private ourFinAcknowledged(socket: TcpSocket): boolean {
    return !seqLt(socket.sendUnacked, socket.sendNext);
  }

  private sendAckNow(socket: TcpSocket): void {
    const flags = noFlags(); flags.ack = true;
    this.transmit(socket, flags, socket.sendNext, socket.recvNext, undefined);
  }

  private sendChallengeAck(socket: TcpSocket): void {
    if (!this.challengeAcks.tryAcquire(this.getScheduler().now())) return;
    this.sendAckNow(socket);
  }

  setChallengeAckThrottle(limit: number, windowMs: number): void {
    this.challengeAcks.configure(limit, windowMs);
  }

  private arriveInSynSent(socket: TcpSocket, seg: TcpSegment, payloadSize: number): void {
    const acknowledgesSyn = seg.flags.ack && this.acknowledgesOurSyn(socket, seg.acknowledgement);
    if (seg.flags.ack && !acknowledgesSyn) {
      if (!seg.flags.rst) this.sendRst(socket.localIp, socket.remoteIp, seg);
      return;
    }
    if (seg.flags.rst) {
      if (!acknowledgesSyn) {
        this.dropped(socket.remoteIp, socket.remotePort, 'bad-state');
        return;
      }
      socket.connectRefused = true;
      this._teardown(socket, 'rst');
      return;
    }
    if (!seg.flags.syn) {
      this.dropped(socket.remoteIp, socket.remotePort, 'bad-state');
      return;
    }
    const options = interpretOptions(seg.options);
    socket.recvNext = (seg.sequence + 1) >>> 0;
    socket.irs = seg.sequence;
    socket.lastAckSent = socket.recvNext;
    socket.peerWindow = seg.window;
    socket.maxPeerWindow = Math.max(socket.maxPeerWindow, socket.peerWindow);
    socket.sendWl1 = seg.sequence;
    socket.sendWl2 = seg.acknowledgement;
    const negotiable = this.optionPolicy();
    socket.mss = Math.min(socket.mss, options.mss ?? defaultSendMss(socket.family));
    socket.peerWindowScale = negotiable.windowScaling ? options.windowScale ?? null : null;
    this.reportWindowScaleClamp(socket, seg);
    socket.sackEnabled = negotiable.sack && options.sackPermitted === true;
    socket.timestampsEnabled = negotiable.timestamps && options.timestamp !== undefined;
    if (socket.timestampsEnabled && options.timestamp) {
      socket.peerLastTsVal = options.timestamp.tsVal;
      socket.peerTsRecentAtMs = this.getScheduler().now();
    }
    if (acknowledgesSyn) socket.ecn.learnFromSynAck(seg.flags);
    else socket.ecn.learnFromSimultaneousSyn(seg.flags);
    if (!acknowledgesSyn) {
      const synAckFlags = noFlags(); synAckFlags.syn = true; synAckFlags.ack = true;
      socket.ecn.answerSyn(synAckFlags);
      const head = socket.unackedQueue[0];
      if (head) head.flags = { ...synAckFlags };
      this.transmit(socket, synAckFlags, socket.sendUnacked, socket.recvNext, undefined);
      this._transition(socket, 'syn-received');
      return;
    }
    const synRetransmitted = (socket.unackedQueue[0]?.retransmitCount ?? 0) > 0;
    this.pruneUnackedQueue(socket, seg.acknowledgement, options.timestamp?.tsEcr);
    if (synRetransmitted) socket.rtt.holdAtLeast(TCP_RTO_AFTER_SYN_RETRANSMIT_MS);
    socket.cc.initialize(socket.mss, synRetransmitted);
    this._transition(socket, 'established');
    this.sendAckNow(socket);
    this.emitOpened(socket);
    try { socket._fireOpen(); } catch (e) { Logger.warn(this.host.id, 'tcp:onOpen', String(e)); }
    this.flushPendingSends(socket);
    if (payloadSize > 0 || seg.flags.fin) {
      this.processText(socket, { ...seg, sequence: socket.recvNext }, payloadSize);
    }
  }

  private reportWindowScaleClamp(socket: TcpSocket, seg: TcpSegment): void {
    const offered = decodeOptions(seg.options).windowScale;
    if (offered === undefined || offered <= TCP_MAX_WINDOW_SCALE) return;
    Logger.warn(
      this.host.id, 'tcp:window-scale',
      `${socket.remoteIp}:${socket.remotePort} offered shift.cnt ${offered}, using ${TCP_MAX_WINDOW_SCALE}`,
    );
  }

  private arriveSynchronized(
    socket: TcpSocket, seg: TcpSegment, payloadSize: number, ecn: EcnCodepoint,
  ): void {
    const options = interpretOptions(seg.options);
    const length = payloadSize + (seg.flags.syn ? 1 : 0) + (seg.flags.fin ? 1 : 0);

    if (this.failsPaws(socket, seg, options)) {
      this.sendAckNow(socket);
      return;
    }
    if (!this.sequenceAcceptable(socket, seg.sequence, length)) {
      this.answerUnacceptable(socket, seg, length);
      return;
    }
    this.recordTimestamp(socket, seg, options);
    if (seg.flags.rst) {
      this._processReset(socket, seg);
      return;
    }
    if (seg.flags.syn) {
      this.answerSynInSynchronizedState(socket);
      return;
    }
    if (!seg.flags.ack) {
      this.dropped(socket.remoteIp, socket.remotePort, 'bad-state');
      return;
    }
    const promptAck = socket.ecn.noteArrival(seg.flags, ecn, payloadSize > 0);
    if (!this.processAckField(socket, seg, options, payloadSize)) return;
    this.processText(socket, seg, payloadSize, promptAck);
  }

  private sequenceAcceptable(socket: TcpSocket, sequence: number, length: number): boolean {
    const window = this.heldWindow(socket);
    const first = (sequence - socket.recvNext) >>> 0;
    if (length === 0) return window === 0 ? first === 0 : first < window;
    if (window === 0) return false;
    const last = (sequence + length - 1 - socket.recvNext) >>> 0;
    return first < window || last < window;
  }

  private answerUnacceptable(socket: TcpSocket, seg: TcpSegment, length: number): void {
    if (seg.flags.rst) return;
    if (socket.state === 'time-wait' && seg.flags.fin) this.restartTimeWait(socket);
    if (length === 0 && !this.mayAnswerPureAck(socket)) return;
    this.sendAckNow(socket);
  }

  private mayAnswerPureAck(socket: TcpSocket): boolean {
    const now = this.getScheduler().now();
    if (socket.lastOutOfWindowAckAt !== null
      && now - socket.lastOutOfWindowAckAt < TCP_INVALID_ACK_RATELIMIT_MS) return false;
    socket.lastOutOfWindowAckAt = now;
    return true;
  }

  private answerSynInSynchronizedState(socket: TcpSocket): void {
    if (socket.state === 'syn-received' && socket.passive) {
      this._teardown(socket, 'rst');
      return;
    }
    this.sendChallengeAck(socket);
  }

  private failsPaws(socket: TcpSocket, seg: TcpSegment, options: TcpOptionsSet): boolean {
    const stamp = options.timestamp;
    if (!stamp || !socket.timestampsEnabled || seg.flags.rst) return false;
    const recent = socket.peerLastTsVal;
    if (recent === null) return false;
    if (this.getScheduler().now() - socket.peerTsRecentAtMs >= TCP_TS_RECENT_VALID_MS) return false;
    return seqLt(stamp.tsVal, recent);
  }

  private recordTimestamp(socket: TcpSocket, seg: TcpSegment, options: TcpOptionsSet): void {
    const stamp = options.timestamp;
    if (!stamp || !socket.timestampsEnabled) return;
    const recent = socket.peerLastTsVal;
    if (recent !== null && seqLt(stamp.tsVal, recent)) return;
    if (seqLt(socket.lastAckSent, seg.sequence)) return;
    socket.peerLastTsVal = stamp.tsVal;
    socket.peerTsRecentAtMs = this.getScheduler().now();
  }

  private processAckField(
    socket: TcpSocket, seg: TcpSegment, options: TcpOptionsSet, payloadSize: number,
  ): boolean {
    if (socket.state === 'syn-received') return this.completeHandshake(socket, seg, options);
    const ack = seg.acknowledgement;
    if (seqLt(socket.sendNext, ack) || seqLt(ack, (socket.sendUnacked - socket.maxPeerWindow) >>> 0)) {
      this.sendChallengeAck(socket);
      return false;
    }
    socket.lastAckReceivedAtMs = this.getScheduler().now();
    const echoesCongestion = socket.ecn.negotiated && seg.flags.ece;
    const unackedAfter = seqLt(socket.sendUnacked, ack) ? ack : socket.sendUnacked;
    if (socket.ecn.reacts(seg.flags, unackedAfter)) this.reduceWindowForEcho(socket);
    const learnedSack = options.sackBlocks !== undefined
      && socket.sackScoreboard.record(options.sackBlocks, socket.sendUnacked, socket.sendNext);
    const isDuplicateAck = payloadSize === 0 && !seg.flags.fin && !seg.flags.syn
      && ack === socket.sendUnacked && socket.unackedQueue.length > 0
      && this.decodeWindowField(socket, seg) === socket.peerWindow;
    const ackedBytes = isDuplicateAck ? 0 : this.pruneUnackedQueue(socket, ack, options.timestamp?.tsEcr);
    this.reactToAck(socket, {
      ackedBytes, echoesCongestion, learnedSack,
      duplicate: isDuplicateAck || (socket.sackEnabled && learnedSack && socket.unackedQueue.length > 0),
    });
    this.updateSendWindow(socket, seg);
    this.flushSendBacklog(socket);
    this.retransmitAsLastResort(socket);
    switch (socket.state) {
      case 'fin-wait-1':
        if (this.ourFinAcknowledged(socket)) {
          this._transition(socket, 'fin-wait-2');
          this._limitOrphan(socket);
        }
        return true;
      case 'closing':
        if (this.ourFinAcknowledged(socket)) this.enterTimeWait(socket);
        return false;
      case 'last-ack':
        if (this.ourFinAcknowledged(socket)) this._teardown(socket, 'fin');
        return false;
      default:
        return true;
    }
  }

  private reactToAck(socket: TcpSocket, ack: AckEvidence): void {
    const recovery = socket.recovery;
    if (ack.ackedBytes > 0) {
      socket.limitedTransmitBytes = 0;
      socket.sackScoreboard.advance(socket.sendUnacked);
      socket.cc.resetDuplicateAcks();
      if (recovery.active) this.advanceRecovery(socket, ack);
      else if (!ack.echoesCongestion) socket.cc.onNewAck(ack.ackedBytes);
    }
    if (recovery.active) {
      this.continueRecovery(socket, ack);
      return;
    }
    if (ack.duplicate && socket.unackedQueue[0]?.windowProbe !== true) this.countDuplicateAck(socket, ack);
  }

  private countDuplicateAck(socket: TcpSocket, ack: AckEvidence): void {
    const count = socket.cc.noteDuplicateAck();
    const head = socket.unackedQueue[0];
    const headLost = socket.sackEnabled && head !== undefined && socket.sackScoreboard.isLost(
      head.sequence, (head.sequence + head.length) >>> 0, this.sendMss(socket), DUPLICATE_ACK_THRESHOLD);
    if (count >= DUPLICATE_ACK_THRESHOLD || headLost) {
      this.enterFastRecovery(socket);
      return;
    }
    if (count <= TCP_LIMITED_TRANSMIT_ACKS && (!socket.sackEnabled || ack.learnedSack)) this.limitedTransmit(socket);
  }

  private enterFastRecovery(socket: TcpSocket): void {
    const head = socket.unackedQueue[0];
    if (head === undefined) return;
    const kind = socket.sackEnabled ? 'sack' : 'newreno';
    const flightSize = ((socket.sendNext - socket.sendUnacked) - socket.limitedTransmitBytes) >>> 0;
    socket.cc.enterFastRecovery(flightSize, kind === 'newreno');
    socket.limitedTransmitBytes = 0;
    socket.recovery.enter(kind, socket.sendNext, (head.sequence + head.length) >>> 0);
    socket.ecn.windowReduced(socket.sendNext);
    this.retransmitEntry(socket, head, 'fast-retransmit');
    this.retransmitHoles(socket);
  }

  private advanceRecovery(socket: TcpSocket, ack: AckEvidence): void {
    const recovery = socket.recovery;
    const finished = recovery.completes(socket.sendUnacked);
    if (recovery.kind === 'timeout') {
      if (!ack.echoesCongestion) socket.cc.onNewAck(ack.ackedBytes);
    } else if (finished) {
      socket.cc.leaveFastRecovery();
    } else if (recovery.kind === 'newreno') {
      socket.cc.onPartialAck(ack.ackedBytes);
    }
    if (finished) recovery.leave();
  }

  private continueRecovery(socket: TcpSocket, ack: AckEvidence): void {
    if (socket.recovery.kind !== 'newreno') {
      this.retransmitHoles(socket);
      return;
    }
    if (ack.ackedBytes > 0) this.retransmitFirstUnacked(socket);
    else if (ack.duplicate) socket.cc.onRecoveryDuplicateAck();
  }

  private congestionFlight(socket: TcpSocket, inFlight: number): number {
    if (!socket.recovery.usesPipe) return inFlight;
    return socket.recovery.pipe(socket.unackedQueue, socket.sackScoreboard, this.sendMss(socket));
  }

  private retransmitFirstUnacked(socket: TcpSocket): void {
    const head = socket.unackedQueue[0];
    if (head === undefined || head.windowProbe || socket.recovery.retransmittedSince(head)) return;
    socket.recovery.noteRetransmission(head);
    this.retransmitEntry(socket, head, 'partial-ack');
  }

  private retransmitHoles(socket: TcpSocket): void {
    const recovery = socket.recovery;
    if (recovery.driving) return;
    recovery.driving = true;
    try {
      const segmentBytes = this.sendMss(socket);
      while (recovery.usesPipe) {
        if (socket.cc.cwnd - recovery.pipe(socket.unackedQueue, socket.sackScoreboard, segmentBytes) < segmentBytes) break;
        const hole = recovery.nextHole(socket.unackedQueue, socket.sackScoreboard, segmentBytes);
        if (hole === null) break;
        recovery.noteRetransmission(hole);
        this.retransmitEntry(socket, hole, recovery.kind === 'timeout' ? 'timeout-recovery' : 'sack-hole');
      }
    } finally {
      recovery.driving = false;
    }
  }

  private retransmitAsLastResort(socket: TcpSocket): void {
    const recovery = socket.recovery;
    if (recovery.kind !== 'sack' || recovery.driving) return;
    const inFlight = (socket.sendNext - socket.sendUnacked) >>> 0;
    if (socket.sendBacklog.length > 0 && socket.peerWindow > inFlight) return;
    recovery.driving = true;
    try {
      const segmentBytes = this.sendMss(socket);
      while (recovery.kind === 'sack') {
        if (socket.cc.cwnd - recovery.pipe(socket.unackedQueue, socket.sackScoreboard, segmentBytes) < segmentBytes) break;
        const pick = recovery.takeLastResort(socket.unackedQueue, socket.sackScoreboard, socket.sendUnacked);
        if (pick === null) break;
        if (!pick.rescue) recovery.noteRetransmission(pick.segment);
        this.retransmitEntry(socket, pick.segment, pick.rescue ? 'rescue' : 'sack-hole');
        if (pick.rescue) break;
      }
    } finally {
      recovery.driving = false;
    }
  }

  private reduceWindowForEcho(socket: TcpSocket): void {
    const windowWasOneSegment = socket.cc.cwnd <= socket.mss;
    socket.cc.onCongestionEcho();
    socket.ecn.windowReduced(socket.sendNext);
    this.getBus().publish({
      topic: 'tcp.ecn.reaction',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        localIp: socket.localIp, localPort: socket.localPort,
        remoteIp: socket.remoteIp, remotePort: socket.remotePort,
        congestionWindow: socket.cc.cwnd, slowStartThreshold: socket.cc.ssthresh,
      },
    });
    if (windowWasOneSegment) this.holdNewDataForOneRto(socket);
  }

  private holdNewDataForOneRto(socket: TcpSocket): void {
    this.timers.clear(socket.ecn.holdTimer);
    if (socket.unackedQueue.length > 0) this.rearmRtoTimer(socket);
    socket.ecn.holdTimer = this.timers.setTimeout(() => {
      socket.ecn.holdTimer = null;
      this.withinBurst(() => this.flushSendBacklog(socket));
    }, socket.rtt.currentRto());
  }

  private completeHandshake(socket: TcpSocket, seg: TcpSegment, options: TcpOptionsSet): boolean {
    if (!this.acknowledgesOurSyn(socket, seg.acknowledgement)) {
      this.sendRst(socket.localIp, socket.remoteIp, seg);
      return false;
    }
    const synAckRetransmitted = (socket.unackedQueue[0]?.retransmitCount ?? 0) > 0;
    this.pruneUnackedQueue(socket, seg.acknowledgement, options.timestamp?.tsEcr);
    if (synAckRetransmitted) socket.rtt.holdAtLeast(TCP_RTO_AFTER_SYN_RETRANSMIT_MS);
    socket.peerWindow = this.decodeWindowField(socket, seg);
    socket.maxPeerWindow = Math.max(socket.maxPeerWindow, socket.peerWindow);
    socket.sendWl1 = seg.sequence;
    socket.sendWl2 = seg.acknowledgement;
    socket.cc.initialize(socket.mss, synAckRetransmitted);
    this._transition(socket, 'established');
    this.emitOpened(socket);
    this.completePassiveOpen(socket);
    try { socket._fireOpen(); } catch (e) { Logger.warn(this.host.id, 'tcp:onOpen', String(e)); }
    this.flushPendingSends(socket);
    return true;
  }

  acceptNext(listener: TcpListener): void {
    listener.serving = false;
    for (let next = listener.awaiting.shift(); next !== undefined; next = listener.awaiting.shift()) {
      if (next.pendingListener !== listener || next.state !== 'established') continue;
      this.admit(listener, next);
      return;
    }
  }

  private completePassiveOpen(socket: TcpSocket): void {
    const listener = socket.pendingListener;
    if (!listener) return;
    if (listener.serialAccept && listener.serving) {
      listener.awaiting.push(socket);
      return;
    }
    this.admit(listener, socket);
  }

  private inheritOwner(listener: TcpListener, socket: TcpSocket): void {
    if (listener.identity.pid !== undefined && socket.ownerPid === null) {
      this.setSocketOwner(socket, listener.identity.pid, listener.identity.service);
    }
  }

  private admit(listener: TcpListener, socket: TcpSocket): void {
    socket.pendingListener = null;
    if (listener.serialAccept) listener.serving = true;
    this.inheritOwner(listener, socket);
    if (listener.identity.banner) socket.write(listener.identity.banner);
    try { listener.onAccept?.(socket); } catch (e) { Logger.warn(this.host.id, 'tcp:accept', String(e)); }
  }

  private updateSendWindow(socket: TcpSocket, seg: TcpSegment): void {
    const ack = seg.acknowledgement;
    if (seqLt(ack, socket.sendUnacked) || seqLt(socket.sendNext, ack)) return;
    const fresher = seqLt(socket.sendWl1, seg.sequence)
      || (socket.sendWl1 === seg.sequence && !seqLt(ack, socket.sendWl2));
    if (!fresher) return;
    socket.peerWindow = this.decodeWindowField(socket, seg);
    socket.maxPeerWindow = Math.max(socket.maxPeerWindow, socket.peerWindow);
    socket.sendWl1 = seg.sequence;
    socket.sendWl2 = ack;
  }

  private processText(
    socket: TcpSocket, seg: TcpSegment, payloadSize: number, promptAck = false,
  ): void {
    const state = socket.state;
    if (state !== 'established' && state !== 'fin-wait-1' && state !== 'fin-wait-2') return;
    if (socket.appClosed && payloadSize > 0 && seqLt(socket.recvNext, (seg.sequence + payloadSize) >>> 0)) {
      this.sendRst(socket.localIp, socket.remoteIp, seg);
      this._teardown(socket, 'rst');
      return;
    }
    const window = this.heldWindow(socket);
    const skip = seqLt(seg.sequence, socket.recvNext) ? (socket.recvNext - seg.sequence) >>> 0 : 0;
    const textStart = (seg.sequence + skip) >>> 0;
    const room = (socket.recvNext + window - textStart) >>> 0;
    const payload = seg.payload;
    let data: StreamPayload | undefined;
    let opaque = false;
    let cutAtWindowEdge = false;
    if (payloadSize > 0) {
      if (isStreamPayload(payload)) {
        const wanted = payloadSize - skip;
        const usable = Math.min(wanted, room);
        cutAtWindowEdge = usable < wanted;
        if (usable > 0) data = sliceStream(payload, skip, skip + usable);
      } else {
        opaque = skip === 0;
      }
    }
    const dataLength = data !== undefined ? data.length : opaque ? OPAQUE_PAYLOAD_SEQUENCE_UNITS : 0;
    const finSequence = (seg.sequence + payloadSize) >>> 0;
    const finInWindow = ((finSequence - socket.recvNext) >>> 0) < window;
    const finPresent = seg.flags.fin && !cutAtWindowEdge && finInWindow;
    const inOrder = textStart === socket.recvNext;
    let answered = false;

    if (dataLength > 0 && inOrder) {
      const fillsAGap = socket.reassemblyBuffer.length > 0;
      if (skip === 0) this.noteUrgentPoint(socket, seg);
      this.deliverText(socket, data ?? payload, dataLength, seg.flags.psh);
      if (!finPresent) this.acknowledgeReceivedData(socket, fillsAGap || promptAck);
    } else if (dataLength > 0) {
      if (data !== undefined) {
        socket.reassemblyBuffer.insert(textStart, data, seg.flags.psh, TCP_REASSEMBLY_MAX_BYTES);
        socket.sackTrigger = textStart;
      }
      this.sendAckNow(socket);
      answered = true;
    }

    if (finPresent && finSequence === socket.recvNext) {
      this.processFin(socket);
    } else if (finPresent) {
      socket.reassemblyBuffer.holdFin(finSequence);
      if (!answered) this.sendAckNow(socket);
    } else {
      this.resolveHeldFin(socket);
    }
  }

  private resolveHeldFin(socket: TcpSocket): void {
    const held = socket.reassemblyBuffer.finSequence;
    if (held !== null && held === socket.recvNext) this.processFin(socket);
  }

  /**
   * RFC 793 §3.7 adds SEG.UP to the segment's sequence number to yield the
   * urgent point; RFC 9293 §3.8.5 keeps the receiver in urgent mode while
   * that point is in advance of RCV.NXT. RFC 6093 §3.1 settles what the
   * application is handed: "the last byte of 'urgent data' is delivered
   * 'out of band'".
   *
   * The byte is ALSO left in the ordinary stream — the behaviour a real
   * socket gets with SO_OOBINLINE. Removing it would make the octet count
   * the application reads disagree with the one countable on the wire, and
   * two views of one transfer that contradict each other is the defect this
   * repository refuses first.
   */
  private noteUrgentPoint(socket: TcpSocket, seg: TcpSegment): void {
    if (!seg.flags.urg || seg.urgentPointer <= 0) return;
    const point = (seg.sequence + seg.urgentPointer) >>> 0;
    if (socket.rcvUp === null || seqLt(socket.rcvUp, point)) socket.rcvUp = point;
    if (!isStreamPayload(seg.payload)) return;
    const offset = (point - 1 - seg.sequence) | 0;
    if (offset < 0 || offset >= seg.payload.length) return;
    const lastUrgentByte = String(sliceStream(seg.payload, offset, offset + 1));
    try { socket._fireUrgent(lastUrgentByte); }
    catch (e) { Logger.warn(this.host.id, 'tcp:onUrgent', String(e)); }
  }

  private acknowledgeReceivedData(socket: TcpSocket, fillsAGap: boolean): void {
    if (socket.state === 'time-wait' || socket.closed) return;
    socket.segmentsSinceAck++;
    if (fillsAGap || socket.segmentsSinceAck >= TCP_ACK_EVERY_N_SEGMENTS) {
      this.sendOwedAck(socket);
      return;
    }
    socketsOwingAck.add(socket);
    if (socket.delayedAckTimer) return;
    socket.delayedAckTimer = this.timers.setTimeout(() => {
      socket.delayedAckTimer = null;
      this.sendOwedAck(socket);
    }, TCP_DELAYED_ACK_MS);
  }

  private sendOwedAck(socket: TcpSocket): void {
    const stillOurs = this.sockets.get(socket.key()) === socket;
    if (socket.segmentsSinceAck === 0 || socket.closed || !stillOurs) {
      this.forgetOwedAck(socket);
      return;
    }
    this.sendAckNow(socket);
  }

  private forgetOwedAck(socket: TcpSocket): void {
    socket.segmentsSinceAck = 0;
    socketsOwingAck.delete(socket);
    if (!socket.delayedAckTimer) return;
    this.timers.clear(socket.delayedAckTimer);
    socket.delayedAckTimer = null;
  }

  _limitOrphan(socket: TcpSocket): void {
    if (socket.state !== 'fin-wait-2' || !socket.appClosed || socket.timeWaitTimer !== null) return;
    const configured = this.host.finWaitTimeoutMs?.() ?? null;
    if (configured === null) return;
    const finTime = Math.max(configured, socket.rtt.currentRto() * ORPHAN_TIMEOUT_IN_RTOS);
    const lifetime = finTime > TCP_TIME_WAIT_MS ? 2 * (finTime - TCP_TIME_WAIT_MS) : finTime;
    this._disableKeepAlive(socket);
    socket.timeWaitTimer = this.timers.setTimeout(() => {
      socket.timeWaitTimer = null;
      this._teardown(socket, 'fin');
    }, lifetime);
  }

  private enterTimeWait(socket: TcpSocket): void {
    if (socket.state === 'time-wait') return;
    this.forgetOwedAck(socket);
    this._transition(socket, 'time-wait');
    this.timers.clear(socket.rtoTimer);
    socket.rtoTimer = null;
    this.timers.clear(socket.persistTimer);
    socket.persistTimer = null;
    this.timers.clear(socket.keepAliveTimer);
    socket.keepAliveTimer = null;
    this.restartTimeWait(socket);
  }

  private restartTimeWait(socket: TcpSocket): void {
    this.timers.clear(socket.timeWaitTimer);
    socket.timeWaitTimer = this.timers.setTimeout(() => {
      socket.timeWaitTimer = null;
      this._teardown(socket, 'fin');
    }, TCP_TIME_WAIT_MS);
  }

  private deliverText(socket: TcpSocket, payload: unknown, length: number, psh: boolean): void {
    socket.recvNext = (socket.recvNext + length) >>> 0;
    if (!isStreamPayload(payload)) {
      try { socket._fireData(payload); } catch (e) { Logger.warn(this.host.id, 'tcp:onData', String(e)); }
      return;
    }
    socket.recvBuffer = appendStream(socket.recvBuffer, payload);
    const run = socket.reassemblyBuffer.takeFrom(socket.recvNext);
    let pushed = psh;
    if (run.payload !== null) {
      socket.recvBuffer = appendStream(socket.recvBuffer, run.payload);
      socket.recvNext = run.next;
      pushed = pushed || run.psh;
    }
    if (pushed) this.pushToApplication(socket);
  }

  private pushToApplication(socket: TcpSocket): void {
    const pending = socket.recvBuffer;
    if (pending === null) return;
    socket.recvBuffer = null;
    try { socket._fireData(pending); } catch (e) { Logger.warn(this.host.id, 'tcp:onData', String(e)); }
  }

  private processFin(socket: TcpSocket): void {
    socket.reassemblyBuffer.releaseFin();
    this.pushToApplication(socket);
    socket.recvNext = (socket.recvNext + 1) >>> 0;
    this.sendAckNow(socket);
    socket.peerFinished = true;
    switch (socket.state) {
      case 'established':
        this._transition(socket, 'close-wait');
        socket._deliverEndWhenDrained();
        if (!socket.allowHalfOpen) this._initiateClose(socket);
        break;
      case 'fin-wait-1':
        this._transition(socket, 'closing');
        socket._deliverEndWhenDrained();
        break;
      case 'fin-wait-2':
        this.enterTimeWait(socket);
        socket._deliverEndWhenDrained();
        break;
      default:
        break;
    }
  }

  private emitOpened(socket: TcpSocket): void {
    this.getBus().publish({
      topic: 'tcp.connection.opened',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        localIp: socket.localIp, localPort: socket.localPort,
        remoteIp: socket.remoteIp, remotePort: socket.remotePort,
        passive: socket.passive,
      },
    });
  }

  _teardown(socket: TcpSocket, reason: TcpCloseReason): void {
    if (socket.closed) return;
    socket.closed = true;
    if (socket.timeWaitTimer) {
      this.timers.clear(socket.timeWaitTimer);
      socket.timeWaitTimer = null;
    }
    this.timers.clear(socket.rtoTimer);
    socket.rtoTimer = null;
    socket.unackedQueue = [];
    this.timers.clear(socket.persistTimer);
    socket.persistTimer = null;
    this.timers.clear(socket.keepAliveTimer);
    socket.keepAliveTimer = null;
    this.timers.clear(socket.ecn.holdTimer);
    socket.ecn.holdTimer = null;
    this.forgetOwedAck(socket);
    socket.sndUp = null;
    socket.rcvUp = null;
    socket.sendBacklog = [];
    socket.reassemblyBuffer.clear();
    const unannounced = socket.pendingListener !== null;
    socket.pendingListener = null;
    this._transition(socket, 'closed');
    this.untrackSocket(socket);
    if (!unannounced) {
      this.getBus().publish({
        topic: 'tcp.connection.closed',
        payload: {
          deviceId: this.host.id, hostname: this.host.getHostname(),
          localIp: socket.localIp, localPort: socket.localPort,
          remoteIp: socket.remoteIp, remotePort: socket.remotePort,
          reason, passive: socket.passive,
        },
      });
    }
    try { socket._fireClose(reason); } catch (e) { Logger.warn(this.host.id, 'tcp:onClose', String(e)); }
  }

  private countTransition(mib: TcpMibSink, family: IpFamily, from: TcpState, to: TcpState): void {
    const counted = (state: TcpState): boolean => state === 'established' || state === 'close-wait';
    if (from === 'closed' && to === 'syn-sent') mib.activeOpen(family);
    if (from === 'closed' && to === 'syn-received') mib.passiveOpen(family);
    if (to === 'closed' && (from === 'syn-sent' || from === 'syn-received')) mib.attemptFail(family);
    if (to === 'closed' && counted(from)) mib.establishedReset(family);
    if (counted(to) && !counted(from)) mib.establishedEntered(family);
    if (counted(from) && !counted(to)) mib.establishedLeft(family);
  }

  _transition(socket: TcpSocket, newState: TcpState): void {
    if (socket.state === newState) return;
    const oldState = socket.state;
    socket.state = newState;
    if (this.host.mib) this.countTransition(this.host.mib, socket.family, oldState, newState);
    if (newState === 'established') {
      socket.everEstablished = true;
      socket.establishedAtMs = this.getScheduler().now();
    }
    this.getBus().publish({
      topic: 'tcp.state.changed',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        localIp: socket.localIp, localPort: socket.localPort,
        remoteIp: socket.remoteIp, remotePort: socket.remotePort,
        oldState, newState,
        ...(socket.viaIpv6 ? { viaIpv6: true } : {}),
      },
    });
  }

  _abort(socket: TcpSocket): void {
    if (socket.closed) return;
    if (ABORT_SENDS_RESET.has(socket.state)) {
      const flags = noFlags(); flags.rst = true; flags.ack = true;
      this.transmit(socket, flags, socket.sendNext, socket.recvNext, undefined);
    }
    this._teardown(socket, 'rst');
  }

  dropRequest(socket: TcpSocket): boolean {
    if (socket.closed || socket.state !== 'syn-received' || socket.pendingListener === null) return false;
    this._teardown(socket, 'shutdown');
    return true;
  }

  /** PRD-TCP.md P8 — arm idle-probe keepalive monitoring for this socket. */
  _enableKeepAlive(socket: TcpSocket, idleMs: number, intervalMs: number, maxProbes: number): void {
    socket.keepAliveEnabled = true;
    socket.keepAliveIdleMs = idleMs;
    socket.keepAliveIntervalMs = intervalMs;
    socket.keepAliveMaxProbes = maxProbes;
    socket.keepAliveProbesSent = 0;
    this.rearmKeepAliveTimer(socket);
  }

  /** PRD-TCP.md P8 — disable idle-probe keepalive monitoring for this socket. */
  _disableKeepAlive(socket: TcpSocket): void {
    socket.keepAliveEnabled = false;
    this.timers.clear(socket.keepAliveTimer);
    socket.keepAliveTimer = null;
  }

  /** (Re)start the keepalive idle/probe-interval timer, or leave it disarmed when not applicable. */
  private rearmKeepAliveTimer(socket: TcpSocket): void {
    this.timers.clear(socket.keepAliveTimer);
    socket.keepAliveTimer = null;
    if (!socket.keepAliveEnabled || socket.state !== 'established') return;
    const delay = socket.keepAliveProbesSent === 0 ? socket.keepAliveIdleMs : socket.keepAliveIntervalMs;
    socket.keepAliveTimer = this.timers.setTimeout(() => this.onKeepAliveFired(socket), delay);
  }

  /** RFC 9293 §3.8.4 — no traffic for the idle period: probe, and give up after `keepAliveMaxProbes` unanswered probes. */
  private onKeepAliveFired(socket: TcpSocket): void {
    socket.keepAliveTimer = null;
    if (socket.closed || socket.state !== 'established') return;
    socket.keepAliveProbesSent++;
    if (socket.keepAliveProbesSent > socket.keepAliveMaxProbes) {
      this._teardown(socket, 'timeout');
      return;
    }
    // Probe with a sequence number one behind SND.UNA — already
    // acknowledged, so it doesn't disturb real data or sequence-space
    // bookkeeping, just elicits a duplicate ACK from a still-alive peer.
    const flags = noFlags(); flags.ack = true;
    const probeSeq = (socket.sendUnacked - 1) >>> 0;
    this.transmit(socket, flags, probeSeq, socket.recvNext, undefined);
    this.rearmKeepAliveTimer(socket);
  }

  private sendRst(localIp: string, remoteIp: string, offending: TcpSegment): void {
    const egress = this.resolveEgress(remoteIp, undefined, localIp);
    if (!egress) return;
    const seg = resetSegmentFor(offending, localIp, remoteIp);
    this.shipSegment(egress, localIp, remoteIp, seg);
  }

  /**
   * `extraOptions` carries SYN-specific capability offers (mss/window-scale/
   * sack-permitted) that only make sense on a handshake segment — callers
   * building a SYN/SYN-ACK pass them explicitly (and `UnackedSegment`
   * remembers them so a retransmitted SYN offers the same capabilities,
   * not a bare one). Timestamps (PRD-TCP.md P6, RFC 7323) and outstanding
   * SACK blocks are attached automatically here instead, since they apply
   * uniformly to every segment once negotiated, independent of call site.
   */
  /**
   * Returns the `tsVal` this call actually put on the wire (for the
   * caller's RTTM bookkeeping — PRD-TCP.md P6), or `undefined` if none
   * was sent. That's `socket.timestampsEnabled`'s auto-attached value for
   * any post-negotiation segment, but also covers the one case where
   * `timestampsEnabled` is still false yet a timestamp genuinely goes out
   * anyway: the client's very first SYN, which manually offers a
   * timestamp in `extraOptions` before negotiation has had a chance to
   * complete. Without this fallback, a lost-and-retransmitted initial SYN
   * could never be RTTM-sampled, only Karn-restricted (i.e. never).
   */
  private transmit(
    socket: TcpSocket, sentFlags: TcpFlags, sequence: number, ackNum: number, payload: unknown,
    extraOptions: TcpOption[] = [], emission: TcpEmission = 'new',
  ): number | undefined {
    const egress = this.resolveEgress(socket.remoteIp, socket.boundIface, socket.localIp);
    if (!egress) { this.dropped(socket.remoteIp, socket.remotePort, 'no-egress'); return undefined; }
    const marking = socket.ecn.mark(sentFlags, emission, segmentPayloadSize({ payload } as TcpSegment));
    const flags = marking.flags;
    if (flags.ack && ackNum === socket.recvNext) this.forgetOwedAck(socket);
    if (flags.ack) socket.lastAckSent = ackNum;
    const payloadLength = segmentPayloadSize({ payload } as TcpSegment);
    if (!socket.isRequestSock) socket.segsOut++;
    if (payloadLength > 0) {
      socket.lastDataSentAtMs = this.getScheduler().now();
      socket.dataSegsOut++;
      socket.bytesSent += payloadLength;
    }
    if (emission === 'retransmission') {
      socket.totalRetrans++;
      socket.bytesRetrans += payloadLength;
    }
    const options = [...extraOptions];
    let sentTsVal: number | undefined;
    if (socket.timestampsEnabled) {
      sentTsVal = Math.floor(this.getScheduler().now());
      options.push({ kind: 'timestamp', tsVal: sentTsVal, tsEcr: socket.peerLastTsVal ?? 0 });
    } else {
      const manualTs = extraOptions.find((o): o is Extract<TcpOption, { kind: 'timestamp' }> => o.kind === 'timestamp');
      if (manualTs) sentTsVal = manualTs.tsVal;
    }
    if (socket.sackEnabled && flags.ack && socket.reassemblyBuffer.length > 0) {
      const capacity = socket.timestampsEnabled ? SACK_MAX_BLOCKS_WITH_TIMESTAMPS : SACK_MAX_BLOCKS;
      const blocks = socket.sackReporter.report(socket.reassemblyBuffer.blocks(), socket.sackTrigger, capacity);
      socket.sackTrigger = null;
      if (blocks.length > 0) options.push({ kind: 'sack', blocks });
    }
    const secret = this.md5Keys.secretFor(socket.remoteIp, socket.remotePort, socket.localPort);
    if (secret !== undefined) options.push({ kind: 'md5-signature', digest: '' });
    const stillUrgent = socket.sndUp !== null && seqLt(sequence, socket.sndUp);
    const urgent = stillUrgent ? (socket.sndUp! - sequence) >>> 0 : 0;
    if (stillUrgent) flags.urg = true;
    const window = this.encodeWindowField(socket, flags);
    if (flags.ack && !flags.rst) socket.rcvEdge = (ackNum + this.decodedOwnWindow(socket, flags, window)) >>> 0;
    const seg: TcpSegment = {
      type: 'tcp',
      sourcePort: socket.localPort, destinationPort: socket.remotePort,
      sequence, acknowledgement: flags.ack ? ackNum : 0,
      dataOffset: optionsDataOffset(options), flags,
      window, checksum: 0,
      urgentPointer: urgent, options, payload,
    };
    const source = sourceAddressOf(socket, egress.srcIp);
    if (secret !== undefined) signTcpSegment(seg, source, socket.remoteIp, secret);
    seg.checksum = computeTcpChecksum(seg, source, socket.remoteIp);
    this.shipSegment(egress, source, socket.remoteIp, seg, {
      ttl: socket.ttl?.value, tos: socket.diffServ.withEcn(marking.codepoint).value, ...(socket.discoversPathMtu ? {} : { dontFragment: false }),
    }, emission === 'retransmission');
    return sentTsVal;
  }

  // RFC 7323 §2.2 — only scale once both sides negotiated it; SYN/SYN-ACK
  // window fields are never scaled.
  private encodeWindowField(socket: TcpSocket, flags: TcpFlags): number {
    if (flags.syn) return Math.min(0xffff, socket.windowSize);
    const offered = this.offeredWindow(socket);
    if (socket.peerWindowScale === null) return Math.min(0xffff, offered);
    return Math.min(0xffff, offered >>> socket.windowScale);
  }

  private decodedOwnWindow(socket: TcpSocket, flags: TcpFlags, field: number): number {
    if (flags.syn || socket.peerWindowScale === null) return field;
    return (field << socket.windowScale) >>> 0;
  }

  private heldWindow(socket: TcpSocket): number {
    if (socket.rcvEdge === null) return socket.windowSize;
    const distance = (socket.rcvEdge - socket.recvNext) >>> 0;
    return distance > 0x7fffffff ? 0 : distance;
  }

  private windowUpdateThreshold(socket: TcpSocket): number {
    return Math.min(Math.floor(socket.windowSize / 2), this.sendMss(socket));
  }

  private offeredWindow(socket: TcpSocket): number {
    const free = Math.max(0, socket.windowSize - socket.unreadBytes);
    if (socket.rcvEdge === null || socket.unreadBytes === 0) return free;
    const proposedEdge = (socket.recvNext + free) >>> 0;
    if (!seqLt(socket.rcvEdge, proposedEdge)) return free;
    const growth = (proposedEdge - socket.rcvEdge) >>> 0;
    return growth >= this.windowUpdateThreshold(socket) ? free : this.heldWindow(socket);
  }

  _receiveSpaceFreed(socket: TcpSocket): void {
    if (socket.closed || socket.rcvEdge === null) return;
    if (socket.state !== 'established' && socket.state !== 'fin-wait-1' && socket.state !== 'fin-wait-2') return;
    const growth = this.offeredWindow(socket) - this.heldWindow(socket);
    if (growth > 0 && growth >= this.windowUpdateThreshold(socket)) this.sendAckNow(socket);
  }

  private decodeWindowField(socket: TcpSocket, seg: TcpSegment): number {
    if (seg.flags.syn || socket.peerWindowScale === null) return seg.window;
    return (seg.window << socket.peerWindowScale) >>> 0;
  }

  /**
   * Like `transmit()`, but for a segment that consumes sequence space
   * (SYN, FIN, or data) — PRD-TCP.md P1. Queues it for retransmission and
   * (re)arms the socket's single RTO timer (RFC 6298: one retransmission
   * timer per connection, not per segment). Pure ACKs/RSTs go through
   * plain `transmit()` and are never retransmitted on their own.
   */
  private transmitTracked(
    socket: TcpSocket, flags: TcpFlags, sequence: number, ackNum: number, payload: unknown, length: number,
    extraOptions: TcpOption[] = [], windowProbe = false,
  ): void {
    // Queue BEFORE transmitting: Cable delivery is synchronous, so the
    // peer's ACK can re-enter this stack and prune the queue before
    // `transmit()` even returns (same reentrancy this file already works
    // around for `sendNext` above) — pruning an entry that was never
    // pushed would leave it stuck in the queue forever, retransmitting a
    // segment the peer already acknowledged. The entry is a live object
    // reference, so filling in `lastSentTsVal`/`lastSentAtMs` from
    // `transmit()`'s return value after the fact still lands correctly
    // even if a reentrant ACK already looked at (or even pruned) it.
    const now = this.getScheduler().now();
    const entry: UnackedSegment = {
      sequence, length, flags, payload, extraOptions,
      firstSentAtMs: now,
      retransmitCount: 0,
      ...(windowProbe ? { windowProbe } : {}),
    };
    socket.unackedQueue.push(entry);
    const sentTsVal = this.transmit(
      socket, flags, sequence, ackNum, payload, extraOptions, windowProbe ? 'probe' : 'new');
    if (sentTsVal !== undefined) { entry.lastSentTsVal = sentTsVal; entry.lastSentAtMs = now; }
    this.rearmRtoTimer(socket);
  }

  /** Returns the number of genuinely new bytes this ACK covered (0 if it was stale/duplicate). */
  private pruneUnackedQueue(socket: TcpSocket, ackNum: number, ackTsEcr?: number): number {
    // Advance SND.UNA on any forward progress. Several state branches in
    // `_processSegment` already set `sendUnacked` themselves, but only in
    // narrower sub-cases (e.g. established only does it when the incoming
    // segment carries no data) — flow control (P3) needs a value that's
    // always current, since a peer piggybacks ACKs on data constantly.
    const priorUnacked = socket.sendUnacked;
    if (seqLt(socket.sendUnacked, ackNum)) {
      if (!socket.isRequestSock) socket.bytesAcked += (ackNum - socket.sendUnacked) >>> 0;
      socket.sendUnacked = ackNum;
      socket.timeoutsInRow = 0;
    }
    let progressed = false;
    while (socket.unackedQueue.length > 0) {
      const head = socket.unackedQueue[0];
      const coveredUpTo = (head.sequence + head.length) >>> 0;
      const fullyAcked = coveredUpTo === ackNum || seqLt(coveredUpTo, ackNum);
      if (!fullyAcked) break;
      // RTTM (PRD-TCP.md P6, RFC 7323 §4.3) bypasses Karn's restriction:
      // if this ACK echoes the timestamp of this segment's most recent
      // (re)transmission, we know unambiguously which attempt it covers.
      // Otherwise fall back to Karn's algorithm (P4, RFC 6298 §2.3): only
      // clock a segment that was never retransmitted at all. Deliberately
      // NOT gated on `socket.timestampsEnabled`: for the handshake-completing
      // SYN-ACK, this prune runs (from `_processSegment`'s generic ack
      // handling) *before* the `syn-sent` case below flips that flag, so
      // gating on it would always miss the one segment (the SYN itself)
      // RTTM most needs to rescue from Karn's restriction.
      if (ackTsEcr !== undefined
        && head.lastSentTsVal === ackTsEcr && head.lastSentAtMs !== undefined) {
        socket.rtt.sample(this.getScheduler().now() - head.lastSentAtMs);
      } else if (head.retransmitCount === 0) {
        socket.rtt.sample(this.getScheduler().now() - head.firstSentAtMs);
      }
      socket.unackedQueue.shift();
      socket.delivered++;
      progressed = true;
    }
    this.rearmRtoTimer(socket);
    return progressed ? (ackNum - priorUnacked) >>> 0 : 0;
  }

  /** (Re)start the RTO timer for the current head of the queue, or clear it when nothing is outstanding. */
  private rearmRtoTimer(socket: TcpSocket): void {
    this.timers.clear(socket.rtoTimer);
    socket.rtoTimer = null;
    const head = socket.unackedQueue[0];
    if (!head) return;
    const delay = Math.min(socket.rtt.currentRto(), this.timeUntilGiveUp(socket, head));
    socket.rtoTimer = this.timers.setTimeout(() => this.onRtoFired(socket), delay);
  }

  _userTimeoutChanged(socket: TcpSocket): void {
    if (!socket.closed) this.rearmRtoTimer(socket);
  }

  _retryPolicy(): TcpRetryPolicy {
    return this.host.retryPolicy?.() ?? RFC_RETRY_POLICY;
  }

  private giveUpLimit(socket: TcpSocket): TcpGiveUp {
    if (socket.userTimeoutMs !== null) return { kind: 'elapsed', ms: socket.userTimeoutMs };
    const policy = this._retryPolicy();
    if (socket.state === 'syn-sent') return policy.activeOpen;
    if (socket.state === 'syn-received') return policy.passiveOpen;
    return policy.established;
  }

  private retransmissionBaselineMs(socket: TcpSocket, head: UnackedSegment): number {
    const handshaking = socket.state === 'syn-sent' || socket.state === 'syn-received';
    if (socket.peerWindow === 0 && !handshaking) return Math.max(head.firstSentAtMs, socket.lastHeardAtMs);
    return head.firstSentAtMs;
  }

  private timeUntilGiveUp(socket: TcpSocket, head: UnackedSegment): number {
    const elapsed = this.getScheduler().now() - this.retransmissionBaselineMs(socket, head);
    return giveUpDeadlineMs(this.giveUpLimit(socket), elapsed);
  }

  private retransmissionGivenUp(socket: TcpSocket, head: UnackedSegment): boolean {
    const elapsed = this.getScheduler().now() - this.retransmissionBaselineMs(socket, head);
    return giveUpReached(this.giveUpLimit(socket), head.retransmitCount, elapsed);
  }

  private reportRetransmissionTrouble(socket: TcpSocket, head: UnackedSegment): void {
    const elapsed = this.getScheduler().now() - this.retransmissionBaselineMs(socket, head);
    if (!giveUpReached(this._retryPolicy().delivery, head.retransmitCount, elapsed)
      || socket.troubleReportedFor === head.sequence) return;
    socket.troubleReportedFor = head.sequence;
    this.host.adviseNegative?.(this.resolveEgress(socket.remoteIp, undefined, socket.localIp)?.nextHopIp ?? socket.remoteIp);
    this.reportError(socket, { source: 'retransmission', attempts: head.retransmitCount, sequence: head.sequence });
  }

  private reportError(socket: TcpSocket, report: TcpErrorReport): void {
    this.getBus().publish({
      topic: 'tcp.error.reported',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        localIp: socket.localIp, localPort: socket.localPort,
        remoteIp: socket.remoteIp, remotePort: socket.remotePort,
        report,
      },
    });
    socket._fireErrorReport(report);
  }

  onIcmpSoftError(quote: QuotedSegment, icmpType: string, icmpCode: number, icmpFrom: string): void {
    const socket = this.socketQuotedByIcmp(quote);
    if (!socket || !this.admitsQuote(socket, quote)) return;
    if (socket.state === 'syn-sent' && icmpType === 'destination-unreachable') {
      const outcome = prohibitedConnectOutcome(ipFamilyOf(socket.remoteIp) === 'ipv6', icmpCode);
      if (outcome !== 'prohibited') socket.unreachableWhileOpening = outcome;
    }
    this.reportError(socket, { source: 'icmp', icmpType, code: icmpCode, from: icmpFrom });
  }

  /** RFC 6298 §5: retransmit the earliest unacked segment, back off the RTO, and restart the timer. */
  private onRtoFired(socket: TcpSocket): void {
    this.withinBurst(() => this.rtoWithinBurst(socket));
  }

  private rtoWithinBurst(socket: TcpSocket): void {
    socket.rtoTimer = null;
    const head = socket.unackedQueue[0];
    if (!head) return;
    if (this.retransmissionGivenUp(socket, head)) {
      this._teardown(socket, 'timeout');
      return;
    }
    head.retransmitCount++;
    socket.timeoutsInRow++;
    this.reportRetransmissionTrouble(socket, head);
    // RFC 5681 §3.1 — a real timeout means slow start starts over.
    if (!head.windowProbe) {
      socket.cc.onRtoTimeout((socket.sendNext - socket.sendUnacked) >>> 0);
      if (!head.flags.syn) socket.ecn.windowReduced(socket.sendNext);
      socket.sackScoreboard.clear();
      socket.limitedTransmitBytes = 0;
      if (!head.flags.syn) socket.recovery.enter('timeout', socket.sendNext, (head.sequence + head.length) >>> 0);
    }
    if (head.flags.syn && !head.flags.ack && this.ecnFallsBack()) {
      head.flags = socket.ecn.withdrawFromSyn(head.flags);
    }
    const rtoMs = socket.rtt.backoff();
    // Resend with the segment's ORIGINAL flags (and, for a SYN, its
    // original capability offer — `extraOptions`) — a bare SYN must stay a
    // bare SYN (no ack piggybacked) or the peer stops treating it as a
    // connection request; `transmit()` already zeroes `acknowledgement`
    // itself whenever `flags.ack` is false, so `socket.recvNext` here is
    // only actually used for segments that genuinely carry an ACK.
    this.resend(socket, head, 'timeout', rtoMs);
    socket.rtoTimer = this.timers.setTimeout(
      () => this.onRtoFired(socket), Math.min(rtoMs, this.timeUntilGiveUp(socket, head)));
  }

  private retransmitEntry(socket: TcpSocket, entry: UnackedSegment, reason: TcpRetransmitReason): void {
    entry.retransmitCount++;
    this.resend(socket, entry, reason, socket.rtt.currentRto());
  }

  private resend(socket: TcpSocket, entry: UnackedSegment, reason: TcpRetransmitReason, rtoMs: number): void {
    this.host.mib?.retransmitted(socket.family);
    this.getBus().publish({
      topic: 'tcp.retransmit',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        localIp: socket.localIp, localPort: socket.localPort,
        remoteIp: socket.remoteIp, remotePort: socket.remotePort,
        sequence: entry.sequence, attempt: entry.retransmitCount, rtoMs, reason,
      },
    });
    const now = this.getScheduler().now();
    const sentTsVal = this.transmit(
      socket, entry.flags, entry.sequence, socket.recvNext, entry.payload, entry.extraOptions ?? [], 'retransmission');
    if (sentTsVal !== undefined) { entry.lastSentTsVal = sentTsVal; entry.lastSentAtMs = now; }
  }

  private shipSegment(
    egress: { name: string; port?: import('../hardware/Port').Port; nextHopIp?: string },
    srcIp: string, dstIp: string, seg: TcpSegment, shape?: ScanProbeShape, retransmission = false,
  ): void {
    const family = ipFamilyOf(dstIp);
    const local = this.isLocalDestination(dstIp, family);
    const ttl = shape?.ttl ?? this.defaultTtl(family);
    if (!retransmission) this.host.mib?.segmentOut(family);
    if (seg.flags.rst) this.host.mib?.outReset(family);
    const l3Packet = family === 'ipv6'
      ? this.buildIpv6Segment(srcIp, dstIp, seg, ttl, shape?.tos)
      : this.buildIpv4Segment(srcIp, dstIp, seg, ttl, shape?.fragmentMtu, shape);
    const origination: TcpOrigination = this.host.originate?.(l3Packet, local ? null : egress)
      ?? (local
        ? { outcome: 'looped', packet: l3Packet }
        : { outcome: 'routed', packet: l3Packet, egress: egress.name, nextHopIp: egress.nextHopIp ?? dstIp });
    if (origination.outcome === 'refused') return;
    const emitted = origination.packet;
    const carried = emitted.payload as TcpSegment;
    this.getBus().publish({
      topic: 'tcp.segment.sent',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        sourceIp: emitted.sourceIP.toString(), destinationIp: emitted.destinationIP.toString(),
        sourcePort: carried.sourcePort, destinationPort: carried.destinationPort,
        flagsText: flagsString(seg.flags),
        sequence: seg.sequence, acknowledgement: seg.acknowledgement,
        payloadSize: segmentPayloadSize(seg),
        iface: origination.outcome === 'routed' ? origination.egress : 'lo',
        ...(origination.outcome === 'routed' ? {} : { packet: emitted }),
      },
    });
    if (origination.outcome === 'lost') return;
    if (origination.outcome === 'looped') {
      const ipv4 = emitted.type === 'ipv6' ? undefined : emitted;
      this.handleSegment(emitted.sourceIP.toString(), emitted.destinationIP.toString(), carried, {
        ttl,
        ecn: EcnCodepoint.ofField(ipv4 === undefined ? shape?.tos ?? 0 : ipv4.tos),
        device: 'lo',
        header: ipv4 === undefined ? undefined : receivedIpHeaderOf(ipv4),
      });
      return;
    }
    if (emitted.type === 'ipv6') {
      this.host.sendIpv6FrameNdpAware?.(origination.egress, emitted, new IPv6Address(origination.nextHopIp));
      return;
    }
    const nextHop = new IPAddress(origination.nextHopIp);
    if (shape?.fragmentMtu === undefined) {
      this.host.sendIpv4FrameArpAware(origination.egress, emitted, nextHop);
      return;
    }
    // `fragmentIPv4` compte la MTU du LIEN, en-tete compris ; `fragscan`
    // compte la charge seule.
    const fragments = fragmentIPv4(emitted, emitted.ihl * 4 + shape.fragmentMtu);
    for (const fragment of fragments) {
      this.host.sendIpv4FrameArpAware(origination.egress, fragment, nextHop);
    }
  }

  private defaultTtl(family: IpFamily): number {
    return this.host.defaultTtl?.(family) ?? TCP_DEFAULT_TTL;
  }

  private buildIpv4Segment(
    srcIp: string, dstIp: string, seg: TcpSegment, ttl: number,
    fragmentMtu?: number, shape?: ScanProbeShape,
  ): IPv4Packet {
    const tcpHeaderBytes = seg.dataOffset * 4;
    // PRD-TCP.md P7 (RFC 1191 §1) — DF set, matching real TCP stacks:
    // without it, a smaller-MTU router would just silently fragment
    // instead of reporting back so PMTUD can shrink our MSS.
    return createIPv4Packet(
      new IPAddress(srcIp), new IPAddress(dstIp), IP_PROTO_TCP, ttl,
      seg, tcpHeaderBytes + payloadBytes(seg.payload).length,
      {
        flags: fragmentMtu === undefined && shape?.dontFragment !== false ? IPV4_FLAG_DF : 0,
        ...(shape?.tos === undefined ? {} : { tos: shape.tos }),
        ...(shape?.identification === undefined
          ? {} : { identification: shape.identification }),
      });
  }

  private buildIpv6Segment(
    srcIp: string, dstIp: string, seg: TcpSegment, hopLimit: number, trafficClass = 0,
  ): IPv6Packet {
    const tcpHeaderBytes = seg.dataOffset * 4;
    const payloadLength = tcpHeaderBytes + payloadBytes(seg.payload).length;
    return {
      ...createIPv6Packet(
        new IPv6Address(srcIp), new IPv6Address(dstIp), IP_PROTO_TCP, hopLimit,
        seg, payloadLength,
      ),
      trafficClass,
    };
  }

  private findListener(
    dstIp: string, port: number, device: string | null = null, from?: { ip: string; port: number },
  ): import('./TcpStack').TcpListener | undefined {
    const family = ipFamilyOf(dstIp);
    for (const address of [dstIp, ...(family === 'ipv4' ? ['0.0.0.0', '::'] : ['::', '0.0.0.0'])]) {
      const candidates = this.membersAt(makeListenerKey(address, port)).filter((listener) => listener.accepting
        && (family === 'ipv6' ? address !== '0.0.0.0' || listener.dualStack !== false : address !== '::' || listener.dualStack === true)
        && (device === null || listener.boundDevice === null || listener.boundDevice === device));
      if (candidates.length === 0) continue;
      return candidates.length === 1 || from === undefined ? candidates[0] : candidates[reusePortHash(from.ip, from.port) % candidates.length];
    }
    return undefined;
  }

  private ephemeralForConnect(localIp: string, remoteIp: string, remotePort: number): number {
    return this.portSelection.forConnect(
      this.getEphemeralRange(), { localIp, remoteIp, remotePort }, this.nowMs(),
      this.portOccupancy(localIp, { localIp, remoteIp, remotePort }));
  }

  private ephemeralForBind(localIp: string, reuseAddress: boolean): number {
    return this.portSelection.forBind(this.getEphemeralRange(), this.portOccupancy(localIp, null), reuseAddress);
  }

  private portOccupancy(localIp: string, destination: ConnectDestination | null): TcpPortOccupancy {
    const listening = new Set<number>();
    for (const listener of this.listeners.values()) listening.add(listener.localPort);
    return {
      heldForBind: (port) => listening.has(port) || this.portHeldBySocket(port, localIp),
      heldForConnect: (port) => listening.has(port)
        || (destination !== null && this.connectBucketTaken(port, destination)),
    };
  }

  private connectBucketTaken(port: number, destination: ConnectDestination): boolean {
    this.ensureIndexes();
    for (const socket of this.socketsByLocalPort.get(port) ?? []) {
      if (!socket.ephemeralBound) return true;
      if (socket.localIp === destination.localIp && socket.remoteIp === destination.remoteIp
        && socket.remotePort === destination.remotePort && !this.timeWaitYields(socket, false)) return true;
    }
    return false;
  }

  private timeWaitYields(socket: TcpSocket, portAlreadyBound: boolean): boolean {
    if (socket.state !== 'time-wait') return false;
    const reuse = this.host.timeWaitReuse?.() ?? null;
    if (reuse === null) return portAlreadyBound;
    if (!socket.timestampsEnabled || socket.peerLastTsVal === null) return false;
    if (portAlreadyBound) return true;
    const permitted = reuse === TCP_TW_REUSE_GLOBAL
      || (reuse === TCP_TW_REUSE_LOOPBACK_ONLY && timeWaitOnLoopback(socket));
    return permitted && wholeSeconds(this.getScheduler().now()) > wholeSeconds(socket.peerTsRecentAtMs);
  }

  private timeWaitHolding(localIp: string, localPort: number, remoteIp: string, remotePort: number): TcpSocket | null {
    const holder = this.sockets.get(makeSocketKey(localIp, localPort, remoteIp, remotePort));
    return holder !== undefined && holder.state === 'time-wait' ? holder : null;
  }

  hasFreeEphemeralPort(localIp?: string): boolean {
    this.ensureIndexes();
    const inUse = new Set<number>();
    for (const [port, bucket] of this.socketsByLocalPort) {
      if (port < this.ephemeralMin || port > this.ephemeralMax) continue;
      if (!localIp) { inUse.add(port); continue; }
      for (const socket of bucket) if (socket.localIp === localIp) { inUse.add(port); break; }
    }
    for (const l of this.listeners.values()) {
      if (l.localPort >= this.ephemeralMin && l.localPort <= this.ephemeralMax) inUse.add(l.localPort);
    }
    const size = this.ephemeralMax - this.ephemeralMin + 1;
    return inUse.size < size;
  }

  private dropped(remoteIp: string, remotePort: number, reason: TcpDropReason, local: { readonly ip: string; readonly port: number } = { ip: '0.0.0.0', port: 0 }): void {
    this.getBus().publish({
      topic: 'tcp.segment.dropped',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        sourceIp: local.ip, destinationIp: remoteIp,
        sourcePort: local.port, destinationPort: remotePort,
        reason,
      },
    });
    void this.startedAtMs;
  }

  private nextHopThrough(iface: string, targetIp: string, localIp?: string): string {
    const routed = this.host.resolveRoute?.(targetIp, localIp);
    return routed?.iface === iface ? routed.nextHopIp : targetIp;
  }

  private resolveEgress(
    targetIp: string, iface?: string, localIp?: string,
  ): { name: string; port?: import('../hardware/Port').Port; srcIp: string; nextHopIp: string } | null {
    if (iface !== undefined) {
      const forced = this.host.getPort(iface);
      const src = forced?.getIPAddress();
      const virtual = forced === undefined ? this.host.virtualInterface?.(iface) : undefined;
      if (virtual?.up === true) return { name: iface, srcIp: virtual.ip, nextHopIp: this.nextHopThrough(iface, targetIp, localIp) };
      if (!forced || !src) return null;
      return { name: forced.getName(), port: forced, srcIp: src.toString(), nextHopIp: this.nextHopThrough(iface, targetIp, localIp) };
    }
    if (ipFamilyOf(targetIp) === 'ipv6') return this.resolveEgress6(targetIp);
    // Ce qui arrive ici est censé être une adresse : la résolution de nom
    // est le travail de l'appelant. Mais un nom non résolu y parvenait,
    // et `new IPAddress('localhost')` levait — une exception traversant
    // `connect()` jusqu'à une promesse non rattrapée, donc une trace dans
    // la console de l'utilisateur au lieu d'un refus propre. Une adresse
    // qu'on ne sait pas lire est simplement une destination sans route.
    const parsedTarget = IPAddress.tryParse(targetIp);
    if (!parsedTarget) return null;
    if (!isUnicastDestination(parsedTarget, this.connectedPrefixes())) return null;
    // Avant la recherche de route, et c'est l'ordre du noyau : la table
    // `local` est consultée en premier, si bien qu'un paquet adressé à
    // une adresse que la machine PORTE ne sort jamais sur le fil.
    if (this.isLocalDestination(targetIp, 'ipv4')) {
      return { name: 'lo', srcIp: targetIp, nextHopIp: targetIp };
    }

    if (this.host.resolveRoute) {
      const route = this.host.resolveRoute(targetIp, localIp);
      if (route) {
        const port = this.host.getPort(route.iface);
        const src = port?.getIPAddress();
        if (port && src && port.getIsUp()) {
          return { name: port.getName(), port, srcIp: route.sourceIp ?? src.toString(), nextHopIp: route.nextHopIp };
        }
        const virtual = port === undefined ? this.host.virtualInterface?.(route.iface) : undefined;
        if (virtual?.up === true) {
          return { name: route.iface, srcIp: virtual.ip, nextHopIp: route.nextHopIp };
        }
      }
    }
    const target = targetIp.split('.').map(Number);
    for (const port of this.host.getPorts()) {
      const ip = port.getIPAddress();
      const mask = port.getSubnetMask();
      if (!ip || !mask || !port.getIsUp()) continue;
      const local = ip.toString().split('.').map(Number);
      const maskBits = mask.toString().split('.').map(Number);
      let same = true;
      for (let i = 0; i < 4; i++) {
        if ((local[i] & maskBits[i]) !== (target[i] & maskBits[i])) { same = false; break; }
      }
      if (same) return { name: port.getName(), port, srcIp: ip.toString(), nextHopIp: targetIp };
    }
    return null;
  }

  /**
   * La destination est-elle la machine elle-même ?
   *
   * `127.0.0.1` n'est pas la seule réponse, et c'est le défaut que ceci
   * corrige : sur un vrai Linux la table de routage `local` porte une
   * entrée `local <adresse> dev lo` pour CHAQUE adresse configurée, si
   * bien que `curl http://<ma-propre-adresse>/` atteint le serveur local
   * sans qu'aucune trame ne parte. Ici, seule la boucle locale était
   * traitée : un serveur joignable de toute la topologie ne l'était pas
   * depuis la machine qui l'exécute — `curl 127.0.0.1` répondait et
   * `curl 10.0.0.2` restait sur « Trying… » indéfiniment.
   */
  private connectedPrefixes(): ConnectedIpv4Prefix[] {
    return this.host.getPorts().flatMap((port) => connectedPrefixesOfPort(port));
  }

  private isLocalDestination(targetIp: string, family: IpFamily): boolean {
    if (family === 'ipv6') {
      let v6: IPv6Address;
      try { v6 = new IPv6Address(targetIp); } catch { return false; }
      if (v6.isLoopback()) return true;
      if (this.host.isLocalAddress6 !== undefined) return this.host.isLocalAddress6(v6);
      const cible = v6.toString();
      for (const port of this.host.getPorts()) {
        for (const entry of port.getIPv6Addresses?.() ?? []) {
          if (entry.address.toString() === cible) return true;
        }
      }
      return false;
    }
    const v4 = IPAddress.tryParse(targetIp);
    if (!v4) return false;
    if (v4.isLoopback()) return true;
    if (this.host.isLocalAddress !== undefined) return this.host.isLocalAddress(v4);
    for (const port of this.host.getPorts()) {
      const own = port.getIPAddress();
      if (own && own.equals(v4)) return true;
    }
    return false;
  }

  private resolveEgress6(
    targetIp: string,
  ): { name: string; port?: import('../hardware/Port').Port; srcIp: string; nextHopIp: string } | null {
    const parsed6 = (() => { try { return new IPv6Address(targetIp); } catch { return null; } })();
    if (parsed6?.isMulticast()) return null;
    if (this.isLocalDestination(targetIp, 'ipv6')) {
      return { name: 'lo', srcIp: targetIp, nextHopIp: targetIp };
    }
    if (!this.host.resolveRoute6 || !this.host.localAddress6) return null;
    const route = this.host.resolveRoute6(targetIp);
    if (!route) return null;
    const port = this.host.getPort(route.iface);
    if (!port || !port.getIsUp()) return null;
    const srcIp = this.host.localAddress6(route.iface, targetIp);
    if (!srcIp) return null;
    return { name: port.getName(), port, srcIp, nextHopIp: route.nextHopIp };
  }
}

function sourceAddressOf(socket: TcpSocket, routed: string): string {
  const pinned = socket.localIp;
  if (pinned === '' || pinned === '0.0.0.0' || pinned === '::') return routed;
  return pinned;
}

function prohibitedConnectOutcome(v6: boolean, code: number): 'prohibited' | 'unreachable' | 'host-unreachable' {
  const error = v6 ? udpSocketErrorForV6('destination-unreachable', code) : udpSocketErrorFor('destination-unreachable', code);
  if (error?.errno === 'EACCES') return 'prohibited';
  return error?.errno === 'ENETUNREACH' ? 'unreachable' : 'host-unreachable';
}
