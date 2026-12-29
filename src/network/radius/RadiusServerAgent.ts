import { RadiusClientTable } from './ClientTable';
import { simulationNowMs } from '@/network/core/SystemClock';

import type { IEventBus } from '@/events/EventBus';
import type { RadiusAuthDecidedPayload } from './events';
import { encodeRadiusPacket, radiusDatagramBytes } from './codec';
import type { UdpSendRequest } from '../layers/transport/UdpEgress';
import { hexToBytes, bytesToHex, utf8ToBytes } from '@/crypto/encoding';
import { md4 } from '@/crypto/hash';
import { getDefaultScheduler, type IScheduler, type TimerHandle } from '@/events/Scheduler';
import {
  type RadiusServerAgentConfig, type RadiusPacket, type RadiusUser,
  type RadiusAttribute, type ProxyRoute, type StatusCheck,
  createDefaultServerConfig, attr, getAttr, getVsa, RADIUS_PACKET_NAME,
  decryptUserPassword, encryptUserPassword, isPrintablePassword,
  eapMessageAttributes, eapMessageHex,
} from './types';
import {
  verifyMessageAuthenticator, withMessageAuthenticator, withResponseAuthenticator,
  randomOpaqueToken, randomRequestAuthenticator, verifyResponseAuthenticator,
  verifyAccountingRequestAuthenticator, withAccountingRequestAuthenticator,
} from './authenticators';
import { parseChapPasswordHex, verifyChapResponse } from './passwords';
import { loginTimeSecondsLeft } from './LoginTime';
import { formatRadiusAttribute } from './attributeText';
import {
  ACCT_STATUS_TYPE, ACCT_TERMINATE_CAUSE, type AcctStatusType, type AcctTerminateCause,
} from './accounting';
import { EAP_TYPE, type EapPacket, type EapType, eapPacketFromWireHex, eapPacketToWireHex, encodeEapPacket } from './eap';
import { EVERY_PASSWORD_METHOD, openPasswordConversation, type EapPasswordConversation, type EapPasswordMethods, type EapPasswordType } from './EapPasswordMethod';
import { MICROSOFT_VENDOR_ID, FREERADIUS_VENDOR_ID, FREERADIUS_AUTH_COUNTERS, FREERADIUS_ACCT_COUNTERS, FREERADIUS_PROXY_AUTH_COUNTERS, FREERADIUS_PROXY_ACCT_COUNTERS, FREERADIUS_INTERNAL_COUNTERS, FREERADIUS_STATS_CLIENT_ADDRESS, FREERADIUS_STATS_CLIENT_NUMBER, FREERADIUS_STATS_CLIENT_NETMASK, FREERADIUS_STATS_ERROR, FREERADIUS_STATS_SERVER_ADDRESS, FREERADIUS_STATS_SERVER_PORT, FREERADIUS_STATS_SERVER_OUTSTANDING, FREERADIUS_STATS_SERVER_STATE, type FreeradiusCounter } from './dictionary';
import {
  ntPasswordHash, generateNtResponse, generateAuthenticatorResponse,
  deriveMppeKeys, encryptMppeKey,
} from './mschapv2';
import { EapTlsServerSession } from './eaptls/EapTlsServerSession';
import type { EapTlsConfig } from './eaptls/EapTlsConfig';
import {
  IPAddress, IPv6Address,
  type EthernetFrame, type UDPPacket,
  type IPv4Packet,
} from '../core/types';
import type { Port } from '../hardware/Port';
import { Logger } from '../core/Logger';
import { buildUdpOverIpv4 } from '../layers/transport/UdpEgress';

/** RFC 2548 §2.4.1 — Salt only needs to be unique-ish per attribute; `encryptMppeKey` forces its top bit to 1. */
function randomSalt(): number {
  return Math.floor(Math.random() * 0x10000);
}

const UTMP_PORT_TYPES = ['A', 'S', 'I', 'T', 'X'];

const ACCT_STATUS_BY_NUMBER = new Map<number, AcctStatusType>(
  (Object.keys(ACCT_STATUS_TYPE) as AcctStatusType[]).map((k) => [ACCT_STATUS_TYPE[k], k]),
);
const ACCT_TERMINATE_CAUSE_BY_NUMBER = new Map<number, AcctTerminateCause>(
  (Object.keys(ACCT_TERMINATE_CAUSE) as AcctTerminateCause[]).map((k) => [ACCT_TERMINATE_CAUSE[k], k]),
);

export interface AcctSessionRecord {
  sessionId: string;
  username: string;
  nasIp: string;
  status: AcctStatusType;
  startedAt: number;
  updatedAt: number;
  sessionTimeSec: number;
  inputOctets: number;
  outputOctets: number;
  terminateCause?: AcctTerminateCause;
  utmp?: UtmpFields;
}

export interface UtmpFields {
  nasPort: number;
  protocol: 'P' | 'S' | 'T';
  portType: string;
  framedAddress: string | null;
  callerId: string;
  startedAtMs: number;
}

import { peerOf, type PeerAddress } from './sourceAddress';
export { peerOf, type PeerAddress };

export interface RadiusServerHost {
  readonly id: string;
  readonly name: string;
  getHostname(): string;
  getPort(name: string): import('../hardware/Port').Port | undefined;
  getPorts(): import('../hardware/Port').Port[];
  sendFrame(portName: string, frame: EthernetFrame): void;
  /** ARP-resolved next-hop MAC, when known — falls back to broadcast otherwise (mirrors `TcpHost`). */
  sendIpv4FrameArpAware(outPortName: string, ipPkt: IPv4Packet, nextHopIP: IPAddress): void;
  resolveRoute?(destination: string): { iface: string; nextHopIp: string } | null;
  sendUdpDatagram(request: UdpSendRequest): boolean;
  sendUdpDatagramTo?(destination: PeerAddress, destinationPort: number, sourcePort: number, payload: unknown, payloadBytes?: number): boolean;
  sendUdpDatagramFrom?(source: IPv6Address, destination: IPv6Address, destinationPort: number, sourcePort: number, payload: unknown, payloadBytes?: number): boolean;
  sourceAddressFor(destination: IPAddress): IPAddress | null;
  /** Real RIB lookup (LPM) — needed to reach a proxy realm's home server on another subnet (mirrors `RadiusClientHost`). */
}

/** How long a served response is kept for retransmission dedup (RFC 2865 §2). */
const DEDUP_TTL_MS = 30_000;
/** How long an issued Access-Challenge's State stays redeemable (RFC 2865 §4.4). */
const EAP_SUBMODULE: Readonly<Record<'tls' | 'peap' | 'ttls', string>> = { tls: 'eap_tls', peap: 'eap_peap', ttls: 'eap_ttls' };
const EAP_METHOD_NAME: Readonly<Record<'tls' | 'peap' | 'ttls', string>> = { tls: 'EAP TLS (13)', peap: 'PEAP (25)', ttls: 'TTLS (21)' };
const EAP_PASSWORD_SUBMODULE: Readonly<Record<EapPasswordType, string>> = { 'md5-challenge': 'eap_md5', mschapv2: 'eap_mschapv2', gtc: 'eap_gtc' };
const EAP_PASSWORD_NAME: Readonly<Record<EapPasswordType, string>> = { 'md5-challenge': 'MD5 (4)', mschapv2: 'MSCHAPv2 (26)', gtc: 'GTC (6)' };
const EAP_CHALLENGE_TRACE: Readonly<Record<EapPasswordType, readonly string[]>> = { 'md5-challenge': ['eap_md5: Issuing MD5 Challenge'], mschapv2: ['eap_mschapv2: Issuing Challenge'], gtc: [] };
const EAP_FIRST_METHOD_TYPE = 4;
const isPasswordType = (type: EapType | undefined): type is EapPasswordType => type === 'md5-challenge' || type === 'mschapv2' || type === 'gtc';

const CHALLENGE_TTL_MS = 60_000;

type RejectReason = 'unknown-user' | 'bad-password' | 'bad-secret' | 'client-not-authorized' | 'outside-login-time' | 'simultaneous-use';

const LOGIN_TIME_MINIMUM_TIMEOUT_SECONDS = 60;

/** RFC 2607 — a realm this server proxies to a home server instead of authenticating locally. */
interface RealmRoute {
  radSec?: boolean;
  homeServerIp: string;
  homePort: number;
  homeSecret: string;
  timeoutMs: number;
  statusCheck?: StatusCheck;
}

/** Context kept while an Access-Request forwarded to a realm's home server is in flight. */
interface PendingProxyContext {
  nasInPort: string;
  nasIp: string;
  nasPort: number;
  originalIdentifier: number;
  originalAuthenticator: string;
  nasSecret: string;
  homeServerIp: string;
  homePort: number;
  homeSecret: string;
  outAuthenticator: string;
  dedupKey: string;
  timer: TimerHandle | null;
  kind: 'auth' | 'acct';
  realm: string;
  listenPort: number;
  request: RadiusAttribute[];
  proxyState: string;
}

/** Extra context a `setUserResolver` callback may need beyond the username itself. */
export interface RadiusPacketTrace {
  number: number;
  direction: 'received' | 'sent';
  packet: RadiusPacket;
  sourceIp: string;
  sourcePort: number;
  destinationIp: string;
  destinationPort: number;
  length: number;
}

export interface RadiusStats {
  requests: number; responses: number; accepts: number; rejects: number; challenges: number; dup: number; invalid: number;
  malformed: number; badAuthenticator: number; dropped: number; unknownTypes: number; noRecords: number; conflicts: number;
  unresponsiveChild: number; lastPacket: number; elapsed: number[]; timeouts: number;
}

const emptyStats = (): RadiusStats => ({ requests: 0, responses: 0, accepts: 0, rejects: 0, challenges: 0, dup: 0, invalid: 0, malformed: 0, badAuthenticator: 0, dropped: 0, unknownTypes: 0, noRecords: 0, conflicts: 0, unresponsiveChild: 0, lastPacket: 0, elapsed: new Array(8).fill(0), timeouts: 0 });

export interface RequestDebugInfo {
  port: number;
  request: RadiusPacket;
  username: string;
  user: RadiusUser | undefined;
  accepted: boolean;
  receivedLines: string[];
  replyLines: string[];
  postAuthLines: string[];
  eap?: { lines: string[]; result: 'ok' | 'handled' | 'reject' };
  authenticate?: { type: string; name: string; file: string; line: number; lines: string[]; result: 'ok' | 'handled' | 'updated' | 'noop' | 'notfound' | 'reject' | 'fail' | 'userlock' | 'invalid' };
}

export interface AuthenticateOutcome {
  accepted: boolean;
  reply: RadiusAttribute[];
  trace: NonNullable<RequestDebugInfo['authenticate']>;
}

export interface ProxyHooks {
  pre(info: { kind: 'auth' | 'acct'; port: number; realm: string; request: readonly RadiusAttribute[]; outbound: RadiusAttribute[] }): RadiusAttribute[] | null;
  post(info: { kind: 'auth' | 'acct'; port: number; realm: string; request: readonly RadiusAttribute[]; reply: RadiusAttribute[] }): RadiusAttribute[] | null;
}

export interface AccountingRun {
  packet: RadiusPacket;
  sourceIp: string;
  destinationIp: string;
  sourcePort: number;
  destinationPort: number;
  atMs: number;
  recordUtmp: (attributes: readonly RadiusAttribute[]) => void;
}

export type RequestFeature = 'pap' | 'chap' | 'mschap' | 'eap' | 'session' | 'accounting-utmp';

export interface RadiusUserResolverContext {
  listenPort?: number;
  packet?: { sourceIp: string; sourcePort: number; destinationIp: string; destinationPort: number; type: string; authenticator: string };
  /** The requesting NAS's source IP, as seen on this Access-Request. */
  nasIp: string;
  attributes: RadiusAttribute[];
}

function srcIpOfPort(port: { getIPAddress(): { toString(): string } | null } | undefined): string {
  return port?.getIPAddress()?.toString() ?? '0.0.0.0';
}

export class RadiusServerAgent {
  private config: RadiusServerAgentConfig = createDefaultServerConfig();
  private running = false;
  /** Keyed by client IP:port:identifier:authenticator — replays the exact response instead of re-processing a retransmission. */
  private readonly recentReplies = new Map<string, { response: RadiusPacket; sentAt: number }>();
  /** Keyed by the opaque State value handed out with an Access-Challenge — redeemed exactly once. */
  private readonly challenges = new Map<string, { username: string; expiresAt: number }>();
  /** Accounting dedup cache, same shape/purpose as recentReplies but for Accounting-Request/Response. */
  private readonly recentAcctReplies = new Map<string, { response: RadiusPacket; sentAt: number }>();
  /** Accounting journal, keyed by Acct-Session-Id — last known state per session (Start → Interim-Update* → Stop). */
  private readonly acctSessions = new Map<string, AcctSessionRecord>();
  /** EAP-MD5 relay sessions (RFC 3579), keyed by the opaque State handed out with the Access-Challenge carrying the MD5 challenge. */
  private readonly eapSessions = new Map<string, { username: string; conversation: EapPasswordConversation; expiresAt: number }>();
  private eapPasswordMethods: EapPasswordMethods = EVERY_PASSWORD_METHOD;
  /** RFC 5216 EAP-TLS sessions, keyed by the (single, reused-for-the-whole-conversation) opaque State. Only one EAP method is offered per server — no NAK negotiation — selected by whether `eapTlsConfig` is set. */
  private readonly eapTlsSessions = new Map<string, { session: EapTlsServerSession; username: string; expiresAt: number; previousMore: boolean; received: number }>();
  private eapTlsConfig: EapTlsConfig | null = null;
  private currentSessionState = new Map<string, string>();
  private readonly sessionStates = new Map<string, { attributes: Map<string, string>; expiresAt: number }>();

  get sessionState(): Map<string, string> { return this.currentSessionState; }
  /** RFC 2607 §2 — realm → home-server route, keyed by the realm suffix in `user@realm`. */
  private readonly realms = new Map<string, RealmRoute>();
  /** Forwarded Access-Requests awaiting the home server's Access-Accept/Reject, keyed by the identifier this proxy issued to the home server (its own space, distinct from the NAS's). */
  private readonly pendingProxy = new Map<number, PendingProxyContext>();
  private readonly probeLoops = new Map<string, { timer: TimerHandle | null; answers: number; route: RealmRoute; accounting: boolean }>();
  private readonly pendingProbes = new Map<number, { key: string; authenticator: string; secret: string; address: string; port: number; timer: TimerHandle | null }>();
  private readonly homeActivity = new Map<string, { lastReplyMs: number | null; timedOutAtMs: number | null; adminDown?: boolean }>();
  private nextProxyIdentifier = 1;

  constructor(
    private readonly host: RadiusServerHost,
    private readonly getBus: () => IEventBus,
    private readonly getScheduler: () => IScheduler = () => getDefaultScheduler(),
  ) {}

  start(): void { if (!this.running) this.running = true; }
  stop(): void {
    this.running = false;
    for (const ctx of this.pendingProxy.values()) {
      if (ctx.timer !== null) this.getScheduler().clear(ctx.timer);
    }
    this.pendingProxy.clear();
    for (const loop of this.probeLoops.values()) if (loop.timer !== null) this.getScheduler().clear(loop.timer);
    this.probeLoops.clear();
    for (const probe of this.pendingProbes.values()) if (probe.timer !== null) this.getScheduler().clear(probe.timer);
    this.pendingProbes.clear();
  }

  getConfig(): Readonly<RadiusServerAgentConfig> { return this.config; }

  setEnabled(on: boolean): void { this.config.enabled = on; }

  setRejectReplyMessage(message: string | null): void { this.config.rejectReplyMessage = message; }

  setStatusServer(on: boolean): void { this.config.statusServer = on; }

  setDeniedMessage(message: string): void { this.config.deniedMessage = message; }

  private featurePolicy: (feature: RequestFeature, listenPort: number) => boolean = () => true;

  setFeaturePolicy(policy: (feature: RequestFeature, listenPort: number) => boolean): void { this.featurePolicy = policy; }

  private allows(feature: RequestFeature): boolean {
    return this.featurePolicy(feature, this.servedPort ?? this.config.port);
  }

  private simultaneousUseDenial(user: RadiusUser | undefined, username: string, request: readonly RadiusAttribute[] = []): { reply: RadiusAttribute[]; note: string } | null {
    if (user?.simultaneousUse === undefined) return null;
    const maximum = user.simultaneousUse;
    const active = this.utmpSessions().filter((record) => record.username === username);
    if (this.sessionHook === null ? !this.allows('session') : false) return null;
    const answered = this.sessionHook === null ? active.length : this.sessionHook({ port: this.servedPort ?? this.config.port, username, active: active.length, maximum, request });
    if (answered === null) return null;
    const counted = typeof answered === 'number' ? answered : answered.count;
    const multilink = typeof answered === 'object' && answered.mpp;
    if (counted < maximum) return null;
    const portLimit = Number(user.replyAttributes?.find((attribute) => attribute.type === 'port-limit')?.value ?? 0);
    if (multilink && portLimit > maximum) return null;
    for (const record of active) {
      const nasType = this.clientTable.find(peerOf(record.nasIp))?.nasType ?? 'other';
      if (nasType !== 'other' && nasType !== '') return null;
    }
    const denied = this.config.deniedMessage ?? 'You are already logged in - access denied';
    return { reply: [attr('reply-message', maximum > 1 ? `${denied} (${maximum})` : denied)], note: `Multiple logins (max ${maximum}) ${multilink ? '[MPP attempt]' : ''}` };
  }

  private wallClockMs: () => number = () => simulationNowMs();
  private minuteOfWeek: (epochMs: number) => number = (epochMs) => {
    const date = new Date(epochMs);
    return date.getUTCDay() * 1440 + date.getUTCHours() * 60 + date.getUTCMinutes();
  };

  setWallClock(nowMs: () => number, minuteOfWeek: (epochMs: number) => number): void {
    this.wallClockMs = nowMs;
    this.minuteOfWeek = minuteOfWeek;
  }

  private loginTimeVerdict(user: RadiusUser | undefined): { allowed: boolean; secondsLeft: number } {
    if (user?.loginTime === undefined) return { allowed: true, secondsLeft: 0 };
    const left = loginTimeSecondsLeft(user.loginTime, this.minuteOfWeek(this.wallClockMs()));
    if (left < 0) return { allowed: false, secondsLeft: 0 };
    if (left > 0 && left < LOGIN_TIME_MINIMUM_TIMEOUT_SECONDS) return { allowed: false, secondsLeft: 0 };
    return { allowed: true, secondsLeft: left };
  }

  private anyPort = false;
  private servedPort: number | null = null;

  setAnyPort(on: boolean): void { this.anyPort = on; }

  private authSource(): number { return this.servedPort ?? this.config.port; }
  private acctSource(): number { return this.servedPort ?? this.config.acctPort; }

  private unknownClientListener: ((event: { kind: 'auth' | 'acct'; port: number; clientIp: string; clientPort: number }) => void) | null = null;
  private lastUnknownClientSecond = -1;

  setUnknownClientListener(listener: ((event: { kind: 'auth' | 'acct'; port: number; clientIp: string; clientPort: number }) => void) | null): void {
    this.unknownClientListener = listener;
  }

  private countGlobal(kind: 'auth' | 'acct', change: (stats: RadiusStats) => void): void {
    for (const key of [`${kind}:*`, `${kind}@${this.servedPort ?? this.config.port}`]) {
      let stats = this.statistics.get(key);
      if (stats === undefined) { stats = emptyStats(); this.statistics.set(key, stats); }
      change(stats);
    }
  }

  listenerStatistics(kind: 'auth' | 'acct', port: number): RadiusStats {
    return this.statistics.get(`${kind}@${port}`) ?? emptyStats();
  }

  private reportUnknownClient(kind: 'auth' | 'acct', senderIp: string, clientPort: number, listenPort: number): void {
    this.countGlobal(kind, (stats) => { stats.invalid++; stats.lastPacket = Math.floor(simulationNowMs() / 1000); });
    if (this.unknownClientListener === null) return;
    if (this.packetTrace === null) {
      const second = Math.floor(simulationNowMs() / 1000);
      if (second === this.lastUnknownClientSecond) return;
      this.lastUnknownClientSecond = second;
    }
    this.unknownClientListener({ kind, port: listenPort, clientIp: senderIp, clientPort });
  }

  private warningListener: ((message: string) => void) | null = null;

  setWarningListener(listener: ((message: string) => void) | null): void { this.warningListener = listener; }

  setPorts(authPort: number, acctPort: number): void {
    this.config.port = authPort;
    this.config.acctPort = acctPort;
  }

  setSharedSecret(secret: string): void {
    this.config.sharedSecret = secret;
    this.clientTable.clear();
  }

  /** RFC 5216 EAP-TLS / PEAP / RFC 5281 EAP-TTLS — when set, an Access-Request's EAP-Response/Identity starts a TLS-tunnel conversation instead of EAP-MD5 (no NAK negotiation between methods: exactly one is offered, chosen by `config.eapType`, default 'tls'). PEAP/EAP-TTLS additionally need `config.innerAuth` (see `InnerAuth.ts`) — without it they'd behave like plain EAP-TLS under a different wire type. `null` restores EAP-MD5 (the default). */
  setEapTlsConfig(config: EapTlsConfig | null): void { this.eapTlsConfig = config; }

  setEapPasswordMethods(methods: EapPasswordMethods): void { this.eapPasswordMethods = methods; }

  addUser(
    username: string, password: string, attrs: RadiusAttribute[] = [],
    opts: { challenge?: { prompt: string } } = {},
  ): void {
    const user: RadiusUser = { username, password, replyAttributes: attrs, challenge: opts.challenge };
    this.config.users.set(username, user);
  }

  removeUser(username: string): void { this.config.users.delete(username); }

  requireAuthorizedClient(on: boolean): void { this.config.requireAuthorizedClient = on; }

  readonly clientTable = new RadiusClientTable();

  private accountingListener: ((record: { sourceIp: string; destinationIp: string; sourcePort: number; destinationPort: number; packet: RadiusPacket; atMs: number }) => void) | null = null;

  setAccountingListener(listener: ((record: { sourceIp: string; destinationIp: string; sourcePort: number; destinationPort: number; packet: RadiusPacket; atMs: number }) => void) | null): void {
    this.accountingListener = listener;
  }

  private requestNumber = -1;

  private packetTrace: ((event: RadiusPacketTrace) => void) | null = null;
  private traceOpen = false;

  setPacketTrace(listener: ((event: RadiusPacketTrace) => void) | null): void {
    this.packetTrace = listener;
    this.traceOpen = false;
  }

  private displayAttributes(packet: RadiusPacket, srcIp: PeerAddress, decrypt: boolean): RadiusAttribute[] {
    return decrypt
      ? packet.attributes.map((attribute) => {
        if (attribute.type !== 'user-password') return attribute;
        const clear = decryptUserPassword(String(attribute.value), this.secretFor(srcIp), packet.authenticator);
        return isPrintablePassword(clear) ? { ...attribute, value: clear } : attribute;
      })
      : packet.attributes;
  }

  private radSecClient: ((address: string, port: number, request: RadiusPacket) => RadiusPacket | null) | null = null;

  setRadSecClient(client: ((address: string, port: number, request: RadiusPacket) => RadiusPacket | null) | null): void { this.radSecClient = client; }

  private statusHook: ((info: { port: number; accounting: boolean; request: readonly RadiusAttribute[] }) => { verdict: 'ok' | 'reject' | 'drop'; reply: RadiusAttribute[] } | null) | null = null;

  setStatusHook(hook: ((info: { port: number; accounting: boolean; request: readonly RadiusAttribute[] }) => { verdict: 'ok' | 'reject' | 'drop'; reply: RadiusAttribute[] } | null) | null): void { this.statusHook = hook; }

  private sessionHook: ((info: { port: number; username: string; active: number; maximum: number; request: readonly RadiusAttribute[] }) => number | { count: number; mpp: boolean } | null) | null = null;

  setSessionHook(hook: ((info: { port: number; username: string; active: number; maximum: number; request: readonly RadiusAttribute[] }) => number | { count: number; mpp: boolean } | null) | null): void { this.sessionHook = hook; }

  private authenticateHook: ((info: { port: number; accepted: boolean; user: RadiusUser | undefined; request: readonly RadiusAttribute[]; messages?: readonly string[] }) => AuthenticateOutcome | null) | null = null;

  setAuthenticateHook(hook: ((info: { port: number; accepted: boolean; user: RadiusUser | undefined; request: readonly RadiusAttribute[]; messages?: readonly string[] }) => AuthenticateOutcome | null) | null): void { this.authenticateHook = hook; }

  private readonly statistics = new Map<string, RadiusStats>();

  private count(kind: 'auth' | 'acct', clientIp: string, change: (stats: RadiusStats) => void): void {
    for (const key of [`${kind}:*`, `${kind}:${clientIp}`, `${kind}@${this.servedPort ?? this.config.port}`]) {
      let stats = this.statistics.get(key);
      if (stats === undefined) { stats = emptyStats(); this.statistics.set(key, stats); }
      change(stats);
    }
  }

  private readonly homeStatistics = new Map<string, RadiusStats>();

  private countHome(kind: 'auth' | 'acct', address: string, port: number, change: (stats: RadiusStats) => void): void {
    for (const key of [`${kind}:*`, `${kind}:${address}:${port}`]) {
      let stats = this.homeStatistics.get(key);
      if (stats === undefined) { stats = emptyStats(); this.homeStatistics.set(key, stats); }
      change(stats);
    }
  }

  private countHomeAnswer(kind: 'auth' | 'acct', address: string, port: number, answer: RadiusPacket): void {
    this.countHome(kind, address, port, (stats) => {
      stats.responses++;
      stats.elapsed[0]++;
      stats.lastPacket = Math.floor(simulationNowMs() / 1000);
      if (answer.code === 'access-accept') stats.accepts++;
      else if (answer.code === 'access-reject') stats.rejects++;
      else if (answer.code === 'access-challenge') stats.challenges++;
    });
  }

  private isHomeServer(address: string, port: number): boolean {
    for (const route of this.realms.values()) if (route.homeServerIp === address && route.homePort === port) return true;
    return this.homeStatistics.has(`auth:${address}:${port}`) || this.homeStatistics.has(`acct:${address}:${port}`);
  }

  private countStrayProxyReply(srcIp: PeerAddress, port: number, payload: RadiusPacket): void {
    const kind = payload.code === 'accounting-response' ? 'acct' : payload.code === 'access-accept' || payload.code === 'access-reject' || payload.code === 'access-challenge' ? 'auth' : null;
    if (kind === null || !this.isHomeServer(srcIp.toString(), port)) return;
    let stats = this.homeStatistics.get(`${kind}:*`);
    if (stats === undefined) { stats = emptyStats(); this.homeStatistics.set(`${kind}:*`, stats); }
    stats.noRecords++;
  }

  homeServerStatistics(kind: 'auth' | 'acct', address: string | null, port: number | null): { stats: RadiusStats; outstanding: number } {
    const stats = this.homeStatistics.get(`${kind}:${address === null ? '*' : `${address}:${port}`}`) ?? emptyStats();
    const outstanding = address === null ? 0 : [...this.pendingProxy.values()].filter((pending) => pending.homeServerIp === address && pending.homePort === port).length;
    return { stats, outstanding };
  }

  clientStatistics(kind: 'auth' | 'acct', clientIp: string | null): RadiusStats {
    return this.statistics.get(`${kind}:${clientIp ?? '*'}`) ?? emptyStats();
  }

  private proxyHooks: ProxyHooks | null = null;

  setProxyHooks(hooks: ProxyHooks | null): void { this.proxyHooks = hooks; }

  private accountingRunner: ((run: AccountingRun) => boolean | ProxyRoute) | null = null;

  setAccountingRunner(runner: ((run: AccountingRun) => boolean | ProxyRoute) | null): void { this.accountingRunner = runner; }

  private postAuthHook: ((info: { port: number; accepted: boolean; userReply: readonly RadiusAttribute[] }) => { reply: RadiusAttribute[]; lines: string[] } | null) | null = null;

  setPostAuthHook(hook: ((info: { port: number; accepted: boolean; userReply: readonly RadiusAttribute[] }) => { reply: RadiusAttribute[]; lines: string[] } | null) | null): void { this.postAuthHook = hook; }

  private debugEmit: ((number: number, lines: string[]) => void) | null = null;
  private debugBuilder: ((info: RequestDebugInfo) => string[]) | null = null;

  setDebugEmit(emit: ((number: number, lines: string[]) => void) | null): void { this.debugEmit = emit; }

  emitDebugLines(lines: string[]): void { this.debugEmit?.(this.requestNumber, lines); }

  setDebugBuilder(builder: ((info: RequestDebugInfo) => string[]) | null): void { this.debugBuilder = builder; }

  loginTimeOutcome(user: RadiusUser | undefined): { result: 'noop' | 'ok' | 'updated' | 'userlock'; secondsLeft: number } {
    if (user?.loginTime === undefined) return { result: 'noop', secondsLeft: 0 };
    const verdict = this.loginTimeVerdict(user);
    if (!verdict.allowed) return { result: 'userlock', secondsLeft: 0 };
    return { result: verdict.secondsLeft > 0 ? 'updated' : 'ok', secondsLeft: verdict.secondsLeft };
  }

  private emitRequestDebug(request: RadiusPacket, srcIp: PeerAddress, username: string, user: RadiusUser | undefined, accepted: boolean, postAuthLines: string[], finalReply: readonly RadiusAttribute[], eap?: RequestDebugInfo['eap'], authenticate?: RequestDebugInfo['authenticate']): void {
    if (this.debugEmit === null || this.debugBuilder === null) return;
    const lineOf = (attribute: RadiusAttribute) => `  ${formatRadiusAttribute(attribute)}`;
    this.debugEmit(this.requestNumber, this.debugBuilder({
      port: this.servedPort ?? this.config.port, request, username, user, accepted,
      receivedLines: this.displayAttributes(request, srcIp, true).map(lineOf),
      replyLines: finalReply.map(lineOf), postAuthLines,
      ...(eap === undefined ? {} : { eap }),
      ...(authenticate === undefined ? {} : { authenticate }),
    }));
  }

  private traceReceived(packet: RadiusPacket, srcIp: PeerAddress, srcPort: number, dstPort: number, inPort: string, decrypt: boolean): void {
    if (this.packetTrace === null) return;
    const attributes = this.displayAttributes(packet, srcIp, decrypt);
    this.traceOpen = true;
    this.packetTrace({
      number: this.requestNumber, direction: 'received', packet: { ...packet, attributes },
      sourceIp: srcIp.toString(), sourcePort: srcPort, destinationIp: srcIpOfPort(this.host.getPort(inPort)), destinationPort: dstPort,
      length: encodeRadiusPacket(packet).length,
    });
  }

  private traceSent(packet: RadiusPacket, srcIp: PeerAddress, srcPort: number, dstIp: PeerAddress, dstPort: number): void {
    if (this.packetTrace === null || !this.traceOpen) return;
    this.traceOpen = false;
    this.packetTrace({
      number: this.requestNumber, direction: 'sent', packet,
      sourceIp: srcIp.toString(), sourcePort: srcPort, destinationIp: dstIp.toString(), destinationPort: dstPort,
      length: encodeRadiusPacket(packet).length,
    });
  }

  private decisionListener: ((payload: RadiusAuthDecidedPayload) => void) | null = null;

  setDecisionListener(listener: ((payload: RadiusAuthDecidedPayload) => void) | null): void { this.decisionListener = listener; }

  private publishDecision(request: RadiusPacket, clientIp: PeerAddress, accepted: boolean, precedingMessage?: string): void {
    const passwordAttr = getAttr(request, 'user-password');
    const chapAttr = getAttr(request, 'chap-password');
    let password = '<no User-Password attribute>';
    if (chapAttr) password = '<CHAP-Password>';
    else if (passwordAttr) password = decryptUserPassword(String(passwordAttr.value), this.secretFor(clientIp), request.authenticator);
    const payload: RadiusAuthDecidedPayload = {
      deviceId: this.host.id, hostname: this.host.getHostname(),
      number: this.requestNumber, accepted, clientIp: clientIp.toString(),
      clientShortname: this.clientTable.find(clientIp, this.transport())?.shortname ?? clientIp.toString(),
      username: getAttr(request, 'user-name')?.value ?? null,
      password, nasPort: Number(getAttr(request, 'nas-port')?.value ?? 0),
      callingStationId: getAttr(request, 'calling-station-id')?.value ?? null,
      request: request.attributes,
      ...(precedingMessage === undefined ? {} : { precedingMessage }),
    };
    this.getBus().publish({ topic: 'radius.auth.decided', payload });
    this.decisionListener?.(payload);
  }

  private clientRefused(senderIp: string): boolean {
    if (this.clientTable.size > 0 && this.clientTable.find(peerOf(senderIp), this.transport()) !== null) return false;
    const restricted = this.config.requireAuthorizedClient === true || this.config.clients.size > 0 || this.clientTable.size > 0;
    return restricted && !this.config.clients.has(senderIp);
  }

  private secretFor(ip: PeerAddress | string): string {
    if (this.secretOverride !== null) return this.secretOverride;
    if (this.clientTable.size === 0) return this.config.sharedSecret;
    const entry = this.clientTable.find(typeof ip === 'string' ? peerOf(ip) : ip, this.transport());
    return entry === null ? this.config.sharedSecret : entry.secret;
  }

  authorizeClient(clientIp: string): void { this.config.clients.add(clientIp); }
  revokeClient(clientIp: string): void { this.config.clients.delete(clientIp); }

  listUsers(): RadiusUser[] { return Array.from(this.config.users.values()); }

  utmpSessions(): AcctSessionRecord[] {
    return Array.from(this.acctSessions.values()).filter((record) => record.status !== 'stop' && record.utmp !== undefined);
  }

  /** Accounting journal — last known state per Acct-Session-Id (RFC 2866). */
  listAccountingSessions(): AcctSessionRecord[] { return Array.from(this.acctSessions.values()); }

  /**
   * RFC 2607 — proxy every `user@realm` request to a home server instead of
   * authenticating it locally. Scoped to PAP/CHAP only (both survive a hop:
   * CHAP-Password doesn't depend on the RADIUS shared secret at all, and
   * User-Password is decrypted with this server's NAS-facing secret then
   * re-encrypted with the home server's) — no EAP or Access-Challenge
   * proxying, no accounting proxying.
   */
  addRealm(realm: string, homeServerIp: string, homeSecret: string, opts: { port?: number; timeoutMs?: number } = {}): void {
    this.realms.set(realm, {
      homeServerIp, homeSecret,
      homePort: opts.port ?? this.config.port,
      timeoutMs: opts.timeoutMs ?? 2000,
    });
  }

  removeRealm(realm: string): void { this.realms.delete(realm); }

  setHomeServerState(address: string, port: number, timing: { pingIntervalMs: number; zombiePeriodMs: number }, state: 'alive' | 'dead' | 'down'): void {
    const now = simulationNowMs();
    const key = `${address}:${port}`;
    if (state === 'alive') this.homeActivity.set(key, { lastReplyMs: now, timedOutAtMs: null });
    else if (state === 'dead') this.homeActivity.set(key, { lastReplyMs: null, timedOutAtMs: now - timing.zombiePeriodMs });
    else this.homeActivity.set(key, { lastReplyMs: null, timedOutAtMs: null, adminDown: true });
  }

  homeServerState(address: string, port: number, timing: { pingIntervalMs: number; zombiePeriodMs: number; reviveIntervalMs: number }): { state: 'alive' | 'zombie' | 'dead' | 'down' | 'unknown'; outstanding: number } {
    const outstanding = Array.from(this.pendingProxy.values()).filter((ctx) => ctx.homeServerIp === address && ctx.homePort === port).length;
    const activity = this.homeActivity.get(`${address}:${port}`);
    const now = simulationNowMs();
    if (activity?.adminDown === true) return { state: 'down', outstanding };
    if (activity?.timedOutAtMs !== null && activity?.timedOutAtMs !== undefined) {
      const silent = now - activity.timedOutAtMs;
      if (silent < timing.zombiePeriodMs) return { state: 'zombie', outstanding };
      if (silent < timing.zombiePeriodMs + timing.reviveIntervalMs) return { state: 'dead', outstanding };
      return { state: 'unknown', outstanding };
    }
    if (activity?.lastReplyMs !== null && activity?.lastReplyMs !== undefined && now - activity.lastReplyMs <= timing.pingIntervalMs) return { state: 'alive', outstanding };
    return { state: 'unknown', outstanding };
  }
  listRealms(): Array<{ realm: string } & RealmRoute> {
    return Array.from(this.realms.entries()).map(([realm, route]) => ({ realm, ...route }));
  }

  /** External user store lookup (e.g. Windows NPS resolving against the SAM/AD directory), tried when `username` isn't in the static `addUser` table — RFC 2865 doesn't mandate a static user list; this keeps that model without hosts needing to mirror a live directory into it. The optional `context` (currently just the requesting NAS's IP) lets a resolver evaluate conditions that need to know who's asking — e.g. NPS Connection Request Policies (PRD-Windows-Server-Advanced.md §5 P22) keyed on NAS identity. */
  private userResolver: ((username: string, context?: RadiusUserResolverContext) => RadiusUser | undefined) | null = null;
  setUserResolver(fn: ((username: string, context?: RadiusUserResolverContext) => RadiusUser | undefined) | null): void { this.userResolver = fn; }

  /** RFC 2866: Accounting-Request/Response on the accounting port (default UDP/1813). */
  handleStreamRequest(
    srcIp: PeerAddress, srcPort: number, localIp: PeerAddress, localPort: number,
    request: RadiusPacket, reply: (response: RadiusPacket) => void, secret?: string, encrypted = false,
  ): void {
    const inPort = this.host.getPorts().find((candidate) => localIp instanceof IPv6Address
      ? candidate.getIPv6Addresses().some((entry) => entry.address.toString() === localIp.toString())
      : candidate.getIPAddress()?.toString() === localIp.toString());
    if (!inPort) return;
    const udp = { type: 'udp', sourcePort: srcPort, destinationPort: localPort, length: 0, checksum: 0, payload: request } as UDPPacket;
    const previousSink = this.streamSink;
    const previousPort = this.servedPort;
    const previousSecret = this.secretOverride;
    const previousEncrypted = this.streamEncrypted;
    this.streamEncrypted = encrypted;
    this.secretOverride = secret ?? null;
    this.streamSink = reply;
    this.servedPort = localPort;
    try {
      if (request.code === 'accounting-request') this.handleAcctUdp(inPort.getName(), srcIp, udp, true);
      else this.handleUdp(inPort.getName(), srcIp, udp, true);
    } finally {
      this.streamSink = previousSink;
      this.servedPort = previousPort;
      this.secretOverride = previousSecret;
      this.streamEncrypted = previousEncrypted;
    }
  }

  private streamEncrypted = false;

  private transport(): 'udp' | 'tcp' | 'tls' { return this.streamSink === null ? 'udp' : this.streamEncrypted ? 'tls' : 'tcp'; }

  private secretOverride: string | null = null;
  private streamSink: ((response: RadiusPacket) => void) | null = null;

  private requestLocal: { peer: string; local: PeerAddress } | null = null;

  noteLocalAddress(peer: PeerAddress, local: PeerAddress): void { this.requestLocal = { peer: peer.toString(), local }; }

  handleAcctUdp(inPort: string, srcIp: PeerAddress, udp: UDPPacket, viaStream = false): void {
    if (!this.running || !this.config.enabled) return;
    if (!viaStream && !this.anyPort && udp.destinationPort !== this.config.acctPort) return;
    if (this.anyPort) this.servedPort = udp.destinationPort;
    const payload = udp.payload as RadiusPacket | undefined;
    if (payload?.type === 'radius' && payload.code === 'status-server') {
      this.handleStatusServer(inPort, srcIp, udp, payload, 'accounting-response', this.recentAcctReplies);
      return;
    }
    if (payload?.type === 'radius' && payload.code === 'accounting-response' && this.tryCompleteProxyReply(srcIp, udp, payload)) return;
    if (!payload || payload.type !== 'radius') {
      this.countGlobal('acct', (stats) => { stats.requests++; stats.malformed++; });
      return;
    }
    if (payload.code !== 'accounting-request') {
      if (payload.code !== 'accounting-response') this.countGlobal('acct', (stats) => { stats.requests++; stats.unknownTypes++; });
      return;
    }

    const senderIp = srcIp.toString();
    if (this.clientRefused(senderIp)) {
      this.countGlobal('acct', (stats) => { stats.requests++; });
      this.reportUnknownClient('acct', senderIp, udp.sourcePort, udp.destinationPort);
      return;
    }
    if (!verifyAccountingRequestAuthenticator(payload, this.secretFor(srcIp))) {
      this.count('acct', senderIp, (stats) => { stats.requests++; stats.badAuthenticator++; stats.lastPacket = Math.floor(simulationNowMs() / 1000); });
      Logger.warn(this.host.id, 'radius:bad-accounting-authenticator',
        `${this.host.name}: dropped Accounting-Request from ${srcIp} — invalid Authenticator (shared secret mismatch?)`);
      return;
    }
    const dedupKey = `acct:${senderIp}:${udp.sourcePort}:${payload.identifier}:${payload.authenticator}`;
    this.pruneAcctDedupCache();
    const cached = this.recentAcctReplies.get(dedupKey);
    this.count('acct', senderIp, (stats) => { stats.requests++; stats.lastPacket = Math.floor(simulationNowMs() / 1000); if (cached) stats.dup++; });
    if (cached) {
      this.resendAcct(inPort, srcIp, udp.sourcePort, cached.response);
      return;
    }

    this.requestNumber++;
    this.traceReceived(payload, srcIp, udp.sourcePort, udp.destinationPort, inPort, false);
    const sessionIdAttr = getAttr(payload, 'acct-session-id');
    const usernameAttr = getAttr(payload, 'user-name');
    const statusAttr = getAttr(payload, 'acct-status-type');
    const nasRebootStatus = statusAttr === undefined ? undefined : ACCT_STATUS_BY_NUMBER.get(Number(statusAttr.value));
    if (nasRebootStatus === 'accounting-on' || nasRebootStatus === 'accounting-off') {
      const rebootedNas = String(getAttr(payload, 'nas-ip-address')?.value ?? senderIp);
      const at = simulationNowMs();
      for (const record of this.acctSessions.values()) {
        if (record.nasIp === rebootedNas && record.status !== 'stop') {
          Object.assign(record, { status: 'stop', updatedAt: at, terminateCause: 'nas-reboot' });
        }
      }
      if (this.accountingRunner !== null) {
        const answered = this.accountingRunner({
          packet: payload, sourceIp: senderIp, destinationIp: srcIpOfPort(this.host.getPort(inPort)), sourcePort: udp.sourcePort,
          destinationPort: udp.destinationPort, atMs: at, recordUtmp: () => undefined,
        });
        if (answered === false) {
          this.count('acct', senderIp, (stats) => { stats.dropped++; });
          return;
        }
      } else {
        this.accountingListener?.({
          sourceIp: senderIp, destinationIp: srcIpOfPort(this.host.getPort(inPort)), sourcePort: udp.sourcePort, destinationPort: udp.destinationPort,
          packet: payload, atMs: at,
        });
      }
      this.replyAcct(inPort, srcIp, udp.sourcePort, payload, dedupKey);
      return;
    }
    if (!sessionIdAttr || !usernameAttr || !statusAttr) return; // malformed — nothing sane to journal or ack
    const status = ACCT_STATUS_BY_NUMBER.get(Number(statusAttr.value));
    if (status !== 'start' && status !== 'interim-update' && status !== 'stop') return;

    const sessionId = String(sessionIdAttr.value);
    const username = String(usernameAttr.value);
    const nasIp = String(getAttr(payload, 'nas-ip-address')?.value ?? senderIp);
    const sessionTimeSec = Number(getAttr(payload, 'acct-session-time')?.value ?? 0);
    const inputOctets = Number(getAttr(payload, 'acct-input-octets')?.value ?? 0);
    const outputOctets = Number(getAttr(payload, 'acct-output-octets')?.value ?? 0);
    const terminateCauseAttr = getAttr(payload, 'acct-terminate-cause');
    const terminateCause = terminateCauseAttr
      ? ACCT_TERMINATE_CAUSE_BY_NUMBER.get(Number(terminateCauseAttr.value)) : undefined;

    const now = simulationNowMs();
    const wallNow = this.wallClockMs();
    const sessionKey = `${nasIp}|${sessionId}`;
    const existing = this.acctSessions.get(sessionKey);
    const nasPortAttribute = getAttr(payload, 'nas-port');
    const framedProtocol = Number(getAttr(payload, 'framed-protocol')?.value);
    this.acctSessions.set(sessionKey, {
      sessionId, username, nasIp, status,
      startedAt: status === 'start' ? now : (existing?.startedAt ?? now),
      updatedAt: now, sessionTimeSec, inputOctets, outputOctets, terminateCause,
      ...(existing?.utmp === undefined ? {} : { utmp: existing.utmp }),
    });
    const recordUtmp = (attributes: readonly RadiusAttribute[]): void => {
      const record = this.acctSessions.get(sessionKey);
      if (record === undefined || record.utmp !== undefined || status === 'stop' || username === '!root') return;
      const nasPortOf = attributes.find((attribute) => attribute.type === 'nas-port');
      if (nasPortOf === undefined) return;
      const protocolOf = Number(attributes.find((attribute) => attribute.type === 'framed-protocol')?.value);
      record.utmp = {
        nasPort: Number(nasPortOf.value),
        protocol: protocolOf === 1 ? 'P' : protocolOf === 2 ? 'S' : 'T',
        portType: UTMP_PORT_TYPES[Number(attributes.find((attribute) => attribute.type === 'nas-port-type')?.value)] ?? 'A',
        framedAddress: String(attributes.find((attribute) => attribute.type === 'framed-ip-address')?.value ?? attributes.find((attribute) => attribute.type === 'login-ip-host')?.value ?? '') || null,
        callerId: this.config.callerIdInUtmp === false ? '' : String(attributes.find((attribute) => attribute.type === 'calling-station-id')?.value ?? '').slice(0, 15),
        startedAtMs: wallNow - Number(attributes.find((attribute) => attribute.type === 'acct-delay-time')?.value ?? 0) * 1000,
      };
    };

    this.getBus().publish({
      topic: 'radius.accounting.record',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        serverIp: senderIp, sessionId, username, status,
        sessionTimeSec, inputOctets, outputOctets,
        terminateCause: terminateCause ?? null,
      },
    });
    Logger.info(this.host.id, 'radius:accounting',
      `${this.host.name}: ${status} for ${username} (session ${sessionId})`);

    if (this.accountingRunner !== null) {
      const answered = this.accountingRunner({
        packet: payload, sourceIp: senderIp, destinationIp: srcIpOfPort(this.host.getPort(inPort)), sourcePort: udp.sourcePort,
        destinationPort: udp.destinationPort, atMs: now, recordUtmp,
      });
      if (typeof answered === 'object') {
        const { realm: proxiedRealm, forwardName, fallbacks, ...route } = answered;
        this.forwardToRealm(inPort, srcIp, udp.sourcePort, payload, forwardName, proxiedRealm, route, dedupKey, fallbacks, 'acct');
        return;
      }
      if (!answered) {
        this.count('acct', senderIp, (stats) => { stats.dropped++; });
        return;
      }
    } else {
      if (this.allows('accounting-utmp')) recordUtmp(payload.attributes);
      this.accountingListener?.({
        sourceIp: senderIp, destinationIp: srcIpOfPort(this.host.getPort(inPort)), sourcePort: udp.sourcePort, destinationPort: udp.destinationPort,
        packet: payload, atMs: now,
      });
    }
    this.replyAcct(inPort, srcIp, udp.sourcePort, payload, dedupKey);
  }

  handleUdp(inPort: string, srcIp: PeerAddress, udp: UDPPacket, viaStream = false): void {
    if (!this.running || !this.config.enabled) return;
    if (!viaStream && !this.anyPort && udp.destinationPort !== this.config.port) return;
    if (this.anyPort) this.servedPort = udp.destinationPort;
    const payload = udp.payload as RadiusPacket | undefined;
    if (!payload || payload.type !== 'radius') {
      this.countGlobal('auth', (stats) => { stats.requests++; stats.malformed++; });
      return;
    }

    if (payload.code === 'access-accept' || payload.code === 'access-reject' || payload.code === 'access-challenge') {
      if (this.tryCompleteProxyReply(srcIp, udp, payload)) return;
    }
    if (payload.code === 'status-server') {
      this.handleStatusServer(inPort, srcIp, udp, payload, 'access-accept', this.recentReplies);
      return;
    }
    if (payload.code !== 'access-request') {
      if (payload.code !== 'access-accept' && payload.code !== 'access-reject' && payload.code !== 'access-challenge') this.countGlobal('auth', (stats) => { stats.requests++; stats.unknownTypes++; });
      return;
    }

    const eapAttr = getAttr(payload, 'eap-message');
    if (eapAttr && !getAttr(payload, 'message-authenticator')) {
      Logger.warn(this.host.id, 'radius:missing-message-authenticator',
        `${this.host.name}: dropped Access-Request from ${srcIp} — EAP-Message without Message-Authenticator (RFC 3579 §3.2)`);
      return;
    }
    if (!verifyMessageAuthenticator(payload, payload.authenticator, this.secretFor(srcIp))) {
      this.count('auth', srcIp.toString(), (stats) => { stats.requests++; stats.badAuthenticator++; stats.lastPacket = Math.floor(simulationNowMs() / 1000); });
      Logger.warn(this.host.id, 'radius:bad-message-authenticator',
        `${this.host.name}: dropped Access-Request from ${srcIp} — invalid Message-Authenticator`);
      return; // RFC 3579 §3.2 — silently discarded, no reply, no event
    }

    const senderIp = srcIp.toString();
    if (this.clientTable.find(srcIp, this.transport())?.requireMessageAuthenticator === 'yes' && !getAttr(payload, 'message-authenticator')) {
      Logger.warn(this.host.id, 'radius:insecure-packet',
        `${this.host.name}: Insecure packet from host ${senderIp}:  Packet does not contain required Message-Authenticator attribute.  You may need to set 'require_message_authenticator = no' in the configuration`);
      return;
    }
    const dedupKey = `${senderIp}:${udp.sourcePort}:${payload.identifier}:${payload.authenticator}`;
    this.pruneDedupCache();
    const cached = this.recentReplies.get(dedupKey);
    this.count('auth', senderIp, (stats) => { stats.requests++; stats.lastPacket = Math.floor(simulationNowMs() / 1000); if (cached) stats.dup++; });
    if (cached) {
      this.resend(inPort, srcIp, udp.sourcePort, cached.response);
      return;
    }

    this.requestNumber++;
    this.traceReceived(payload, srcIp, udp.sourcePort, udp.destinationPort, inPort, true);
    this.getBus().publish({
      topic: 'radius.packet.received',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        fromIp: senderIp, code: payload.code, identifier: payload.identifier,
      },
    });

    if (this.clientRefused(senderIp)) {
      this.reportUnknownClient('auth', senderIp, udp.sourcePort, udp.destinationPort);
      this.publishRejected(senderIp, getAttr(payload, 'user-name')?.value as string ?? '', 'client-not-authorized');
      return;
    }

    const usernameAttr = getAttr(payload, 'user-name');
    if (!usernameAttr) {
      this.publishRejected(senderIp, '', 'bad-password');
      return;
    }
    const username = String(usernameAttr.value);

    const realm = this.extractRealm(username);
    const realmRoute = realm ? this.realms.get(realm) : undefined;
    if (realm && realmRoute) {
      this.forwardToRealm(inPort, srcIp, udp.sourcePort, payload, username, realm, realmRoute, dedupKey);
      return;
    }

    this.loadSessionState(getAttr(payload, 'state'));
    const resolved = this.config.users.get(username) ?? this.userResolver?.(username, { nasIp: senderIp, attributes: this.displayAttributes(payload, srcIp, true), listenPort: this.servedPort ?? this.config.port, packet: { sourceIp: senderIp, sourcePort: udp.sourcePort, destinationIp: srcIpOfPort(this.host.getPort(inPort)), destinationPort: udp.destinationPort, type: RADIUS_PACKET_NAME[payload.code], authenticator: payload.authenticator } });
    if (resolved?.proxy !== undefined) {
      const { realm: proxiedRealm, forwardName, fallbacks, ...route } = resolved.proxy;
      this.forwardToRealm(inPort, srcIp, udp.sourcePort, payload, forwardName, proxiedRealm, route, dedupKey, fallbacks);
      return;
    }
    const loginTime = this.loginTimeVerdict(resolved);
    if (!loginTime.allowed) {
      this.publishRejected(senderIp, username, 'outside-login-time');
      this.reply(inPort, srcIp, udp.sourcePort, payload, false, resolved, dedupKey);
      return;
    }
    let user = loginTime.secondsLeft === 0 || resolved === undefined ? resolved : this.withSessionTimeout(resolved, loginTime.secondsLeft);

    if (eapAttr && !this.allows('eap')) {
      this.publishRejected(senderIp, username, 'bad-password');
      this.reply(inPort, srcIp, udp.sourcePort, payload, false, user, dedupKey);
      return;
    }
    if (eapAttr) {
      this.handleEapRequest(inPort, srcIp, udp.sourcePort, payload, username, user, dedupKey);
      return;
    }

    const msChap2ResponseVsa = getVsa(payload, MICROSOFT_VENDOR_ID, 25);
    if (msChap2ResponseVsa) {
      this.handleMsChapV2Request(inPort, srcIp, udp.sourcePort, payload, username, user, msChap2ResponseVsa, dedupKey);
      return;
    }

    // RFC 2865 §4.4: a State means this request is the answer to a challenge
    // we issued; redeem it before falling through to the normal PAP/CHAP
    // check below. No State + a challenge-configured user means issue one
    // instead of deciding accept/reject on this round.
    const stateAttr = getAttr(payload, 'state');
    const incomingState = stateAttr ? String(stateAttr.value) : null;
    if (incomingState) {
      this.pruneChallenges();
      const ctx = this.challenges.get(incomingState);
      this.challenges.delete(incomingState); // one-shot
      if (!ctx || ctx.username !== username) {
        this.publishRejected(senderIp, username, 'bad-password');
        this.reply(inPort, srcIp, udp.sourcePort, payload, false, user, dedupKey);
        return;
      }
    } else if (user?.challenge) {
      this.issueChallenge(inPort, srcIp, udp.sourcePort, payload, user, dedupKey);
      return;
    }

    const chapAttr = getAttr(payload, 'chap-password');
    const passwordAttr = getAttr(payload, 'user-password');
    if (!chapAttr && !passwordAttr) {
      this.publishRejected(senderIp, username, 'bad-password');
      return;
    }

    let credentialVerdict: boolean;
    let gate: boolean;
    let reason: RejectReason;
    if (chapAttr) {
      const parsed = parseChapPasswordHex(String(chapAttr.value));
      const challengeAttr = getAttr(payload, 'chap-challenge');
      const challenge = challengeAttr ? hexToBytes(String(challengeAttr.value)) : hexToBytes(payload.authenticator);
      credentialVerdict = !!user && (user.acceptAny === true || (!!parsed && user.password !== '' && verifyChapResponse(parsed.chapIdentifier, parsed.response, user.password, challenge)));
      gate = this.allows('chap');
      reason = !user ? 'unknown-user' : 'bad-password';
    } else {
      const decrypted = decryptUserPassword(String(passwordAttr!.value), this.secretFor(srcIp), payload.authenticator);
      const secretLooksWrong = !isPrintablePassword(decrypted);
      credentialVerdict = !secretLooksWrong && !!user && (user.acceptAny === true || (user.verify ? user.verify(decrypted) : user.password === decrypted));
      gate = user?.acceptAny === true || this.allows('pap');
      reason = secretLooksWrong ? 'bad-secret' : !user ? 'unknown-user' : 'bad-password';
    }

    const authenticated = this.authenticateHook?.({ port: this.servedPort ?? this.config.port, accepted: credentialVerdict, user, request: payload.attributes }) ?? null;
    let accepted = authenticated === null ? credentialVerdict && gate : credentialVerdict;
    if (authenticated !== null) {
      accepted = authenticated.accepted;
      if (!accepted && reason !== 'unknown-user') reason = 'bad-password';
      if (accepted && user !== undefined && authenticated.reply.length > 0) user = { ...user, replyAttributes: [...(user.replyAttributes ?? []), ...authenticated.reply] };
    }
    const denial = accepted ? this.simultaneousUseDenial(user, username, payload.attributes) : null;
    const finalAccepted = accepted && denial === null;
    const post = this.postAuthHook?.({ port: this.servedPort ?? this.config.port, accepted: finalAccepted, userReply: user?.replyAttributes ?? [] }) ?? null;
    const finalUser = finalAccepted && post !== null && user !== undefined ? { ...user, replyAttributes: post.reply } : user;
    const rejectExtra = !finalAccepted && post !== null ? post.reply : [];
    this.emitRequestDebug(payload, srcIp, username, user, accepted, post?.lines ?? [], finalAccepted ? (finalUser?.replyAttributes ?? []) : rejectExtra, undefined, authenticated?.trace);
    if (denial !== null) {
      this.publishRejected(senderIp, username, 'simultaneous-use');
      this.reply(inPort, srcIp, udp.sourcePort, payload, false, user, dedupKey, denial, rejectExtra);
      return;
    }
    if (!accepted) this.publishRejected(senderIp, username, reason);
    this.reply(inPort, srcIp, udp.sourcePort, payload, accepted, finalUser, dedupKey, null, rejectExtra);
  }

  handleStatusUdp(inPort: string, srcIp: PeerAddress, udp: UDPPacket, clients: RadiusClientTable): void {
    if (!this.running || !this.config.enabled) return;
    const payload = udp.payload as RadiusPacket | undefined;
    if (!payload || payload.type !== 'radius' || payload.code !== 'status-server') return;
    this.handleStatusServer(inPort, srcIp, udp, payload, 'access-accept', this.recentReplies, clients, true);
  }

  private handleStatusServer(
    inPort: string, srcIp: PeerAddress, udp: UDPPacket, request: RadiusPacket,
    replyCode: 'access-accept' | 'accounting-response',
    cache: Map<string, { response: RadiusPacket; sentAt: number }>,
    clients: RadiusClientTable | null = null,
    statisticsListener = false,
  ): void {
    const senderIp = srcIp.toString();
    const refused = clients === null ? this.clientRefused(senderIp) : clients.find(srcIp, this.transport()) === null;
    if (refused) {
      this.countGlobal(replyCode === 'access-accept' ? 'auth' : 'acct', (stats) => { stats.requests++; });
      this.reportUnknownClient(replyCode === 'access-accept' ? 'auth' : 'acct', senderIp, udp.sourcePort, udp.destinationPort);
      return;
    }
    if (this.config.statusServer !== true) {
      this.countGlobal(replyCode === 'access-accept' ? 'auth' : 'acct', (stats) => { stats.requests++; stats.unknownTypes++; });
      const message = 'Ignoring Status-Server request due to security configuration';
      Logger.warn(this.host.id, 'radius:status-server-ignored', `${this.host.name}: ${message}`);
      this.warningListener?.(message);
      return;
    }
    if (!getAttr(request, 'message-authenticator')) {
      Logger.warn(this.host.id, 'radius:insecure-packet',
        `${this.host.name}: Insecure packet from host ${senderIp}:  Packet does not contain required Message-Authenticator attribute.  You may need to set 'require_message_authenticator = no' in the configuration`);
      return;
    }
    const secret = clients === null ? this.secretFor(srcIp) : clients.find(srcIp, this.transport())!.secret;
    if (!verifyMessageAuthenticator(request, request.authenticator, secret)) {
      Logger.warn(this.host.id, 'radius:bad-message-authenticator',
        `${this.host.name}: Received packet from ${senderIp} with invalid Message-Authenticator!  (Shared secret is incorrect.)`);
      return;
    }
    const port = this.host.getPort(inPort);
    const localIp = port?.getIPAddress();
    if (!port || !localIp) return;
    const dedupKey = `status:${senderIp}:${udp.sourcePort}:${udp.destinationPort}:${request.identifier}:${request.authenticator}`;
    this.pruneDedupCache();
    this.pruneAcctDedupCache();
    const cached = cache.get(dedupKey);
    if (!cached) {
      this.requestNumber++;
      this.traceReceived(request, srcIp, udp.sourcePort, udp.destinationPort, inPort, false);
    }
    const decided = cached ? null : this.statusHook?.({ port: udp.destinationPort, accounting: replyCode === 'accounting-response', request: request.attributes }) ?? null;
    if (decided?.verdict === 'drop' || (decided?.verdict === 'reject' && replyCode === 'accounting-response')) return;
    let response: RadiusPacket = cached?.response ?? {
      type: 'radius', code: decided?.verdict === 'reject' ? 'access-reject' : replyCode, identifier: request.identifier, authenticator: '00'.repeat(16),
      attributes: [...(decided?.reply ?? []), ...(statisticsListener ? this.statisticsAttributes(request) : []), ...this.proxyStatesOf(request)],
    };
    if (!cached) {
      response = withMessageAuthenticator(response, request.authenticator, secret);
      response = withResponseAuthenticator(response, request.authenticator, secret);
      cache.set(dedupKey, { response, sentAt: simulationNowMs() });
    }
    this.sendRadiusFrame(inPort, port, localIp, srcIp, udp.sourcePort, udp.destinationPort, response);
  }

  private internalStatistics: (() => Readonly<Record<number, number>>) | null = null;

  setInternalStatistics(provider: (() => Readonly<Record<number, number>>) | null): void { this.internalStatistics = provider; }

  private internalAttributes(): RadiusAttribute[] {
    const values = this.internalStatistics?.() ?? {};
    return FREERADIUS_INTERNAL_COUNTERS.map(([type]): RadiusAttribute => ({ type: 'vendor-specific', value: values[type] ?? 0, vendor: { id: FREERADIUS_VENDOR_ID, type } }));
  }

  private homeServerLookup: ((address: string, port: number) => { state: 'alive' | 'zombie' | 'dead' | 'down' | 'unknown'; type: 'auth' | 'acct' | 'auth+acct'; authPort: number; acctPort: number } | null) | null = null;

  setHomeServerLookup(lookup: RadiusServerAgent['homeServerLookup']): void { this.homeServerLookup = lookup; }

  private homeServerAttributes(request: RadiusPacket, flag: number): RadiusAttribute[] {
    const find = (type: number) => request.attributes.find((attribute) => attribute.type === 'vendor-specific' && attribute.vendor?.id === FREERADIUS_VENDOR_ID && attribute.vendor.type === type);
    const vsa = (type: number, value: string | number): RadiusAttribute => ({ type: 'vendor-specific', value, vendor: { id: FREERADIUS_VENDOR_ID, type } });
    const error = (message: string): RadiusAttribute[] => [vsa(FREERADIUS_STATS_ERROR, message)];
    const port = find(FREERADIUS_STATS_SERVER_PORT);
    if (port === undefined) return error('No home server port supplied');
    const address = find(FREERADIUS_STATS_SERVER_ADDRESS);
    if (address === undefined) return error('No home server IP supplied');
    const home = this.homeServerLookup?.(String(address.value), Number(port.value)) ?? null;
    if (home === null) return error('Failed to find home server IP');
    const stateNumber = { alive: 0, zombie: 1, dead: 2, unknown: 3, down: 4 }[home.state];
    const outstanding = this.homeServerStatistics('auth', String(address.value), home.authPort).outstanding + (home.acctPort === home.authPort ? 0 : this.homeServerStatistics('acct', String(address.value), home.acctPort).outstanding);
    const sections = [
      { kind: 'auth' as const, bit: 0x01, serves: home.type !== 'acct', port: home.authPort, counters: FREERADIUS_PROXY_AUTH_COUNTERS, refusal: 'Home server is not auth' },
      { kind: 'acct' as const, bit: 0x02, serves: home.type !== 'auth', port: home.acctPort, counters: FREERADIUS_PROXY_ACCT_COUNTERS, refusal: 'Home server is not acct' },
    ].filter(({ bit }) => (flag & bit) !== 0);
    return [
      address, port, vsa(FREERADIUS_STATS_SERVER_OUTSTANDING, outstanding), vsa(FREERADIUS_STATS_SERVER_STATE, stateNumber),
      ...sections.flatMap(({ kind, serves, port: counterPort, counters, refusal }) => {
        if (!serves) return error(refusal);
        const { stats } = this.homeServerStatistics(kind, String(address.value), counterPort);
        return counters.map(([type, , field]): RadiusAttribute => vsa(type, stats[field]));
      }),
    ];
  }

  private listenerLookup: ((address: string, port: number) => boolean) | null = null;

  setListenerLookup(lookup: ((address: string, port: number) => boolean) | null): void { this.listenerLookup = lookup; }

  private serverAttributes(request: RadiusPacket, flag: number): RadiusAttribute[] {
    const find = (type: number) => request.attributes.find((attribute) => attribute.type === 'vendor-specific' && attribute.vendor?.id === FREERADIUS_VENDOR_ID && attribute.vendor.type === type);
    const error = (message: string): RadiusAttribute[] => [{ type: 'vendor-specific', value: message, vendor: { id: FREERADIUS_VENDOR_ID, type: FREERADIUS_STATS_ERROR } }];
    const port = find(FREERADIUS_STATS_SERVER_PORT);
    if (port === undefined) return [];
    const address = find(FREERADIUS_STATS_SERVER_ADDRESS);
    if (address === undefined) return error('No listener IP address supplied');
    if (this.listenerLookup?.(String(address.value), Number(port.value)) !== true) return error('No such listener');
    const listenerPort = Number(port.value);
    return [
      address, port,
      ...[
        { kind: 'auth' as const, bit: 0x01, counters: FREERADIUS_AUTH_COUNTERS },
        { kind: 'acct' as const, bit: 0x02, counters: FREERADIUS_ACCT_COUNTERS },
      ].filter(({ bit }) => (flag & bit) !== 0).flatMap(({ kind, counters }) => {
        const stats = this.listenerStatistics(kind, listenerPort);
        return counters.map(([type, , field]): RadiusAttribute => ({ type: 'vendor-specific', value: stats[field], vendor: { id: FREERADIUS_VENDOR_ID, type } }));
      }),
    ];
  }

  private clientAttributes(request: RadiusPacket, flag: number): RadiusAttribute[] {
    const find = (type: number) => request.attributes.find((attribute) => attribute.type === 'vendor-specific' && attribute.vendor?.id === FREERADIUS_VENDOR_ID && attribute.vendor.type === type);
    const vsa = (type: number, value: string | number): RadiusAttribute => ({ type: 'vendor-specific', value, vendor: { id: FREERADIUS_VENDOR_ID, type } });
    const noSuchClient: RadiusAttribute[] = [vsa(FREERADIUS_STATS_ERROR, 'No such client')];
    const byAddress = find(FREERADIUS_STATS_CLIENT_ADDRESS);
    const byNumber = find(FREERADIUS_STATS_CLIENT_NUMBER);
    if (byAddress === undefined && byNumber === undefined) return [];
    let counted: string;
    let echo: RadiusAttribute[];
    if (byAddress !== undefined) {
      const address = IPAddress.tryParse(String(byAddress.value));
      if (address === null || this.clientTable.find(address) === null) return noSuchClient;
      counted = String(byAddress.value);
      echo = [byAddress];
    } else {
      const entry = this.clientTable.list()[Number(byNumber!.value)];
      if (entry === undefined || !(entry.address instanceof IPAddress)) return noSuchClient;
      counted = entry.address.toString();
      echo = [byNumber!, vsa(FREERADIUS_STATS_CLIENT_ADDRESS, counted), ...(entry.prefix === 32 ? [] : [vsa(FREERADIUS_STATS_CLIENT_NETMASK, entry.prefix)])];
    }
    const withoutConflicts = (counters: readonly FreeradiusCounter[]): readonly FreeradiusCounter[] => counters.filter(([, , field]) => field !== 'conflicts');
    const wanted = [
      ...((flag & 0x01) !== 0 ? [{ kind: 'auth' as const, counters: withoutConflicts(FREERADIUS_AUTH_COUNTERS) }] : []),
      ...((flag & 0x02) !== 0 ? [{ kind: 'acct' as const, counters: withoutConflicts(FREERADIUS_ACCT_COUNTERS) }] : []),
    ];
    return [
      ...echo,
      ...wanted.flatMap(({ kind, counters }) => {
        const stats = this.statistics.get(`${kind}:${counted}`) ?? emptyStats();
        return counters.map(([type, , field]): RadiusAttribute => vsa(type, stats[field]));
      }),
    ];
  }

  private statisticsAttributes(request: RadiusPacket): RadiusAttribute[] {
    const asked = request.attributes.find((attribute) => attribute.type === 'vendor-specific' && attribute.vendor?.id === FREERADIUS_VENDOR_ID && attribute.vendor.type === 127);
    const flag = asked === undefined ? 0 : Number(asked.value);
    const kinds: { kind: 'auth' | 'acct'; bit: number; mask: number; proxied: boolean; counters: readonly FreeradiusCounter[] }[] = [
      { kind: 'auth', bit: 0x01, mask: 0xe0, proxied: false, counters: FREERADIUS_AUTH_COUNTERS },
      { kind: 'acct', bit: 0x02, mask: 0xe0, proxied: false, counters: FREERADIUS_ACCT_COUNTERS },
      { kind: 'auth', bit: 0x04, mask: 0x20, proxied: true, counters: FREERADIUS_PROXY_AUTH_COUNTERS },
      { kind: 'acct', bit: 0x08, mask: 0x20, proxied: true, counters: FREERADIUS_PROXY_ACCT_COUNTERS },
    ];
    const internal = [...((flag & 0x10) !== 0 ? this.internalAttributes() : []), ...((flag & 0x20) !== 0 ? this.clientAttributes(request, flag) : []), ...((flag & 0x40) !== 0 && (flag & 0x03) !== 0 ? this.serverAttributes(request, flag) : []), ...((flag & 0x80) !== 0 && (flag & 0x03) !== 0 ? this.homeServerAttributes(request, flag) : [])];
    return kinds
      .filter(({ bit, mask }) => (flag & bit) !== 0 && (flag & mask) === 0)
      .flatMap(({ kind, proxied, counters }) => {
        const stats = (proxied ? this.homeStatistics : this.statistics).get(`${kind}:*`) ?? emptyStats();
        return counters.map(([type, , field]): RadiusAttribute => ({ type: 'vendor-specific', value: stats[field], vendor: { id: FREERADIUS_VENDOR_ID, type } }));
      })
      .concat(internal);
  }

  private withSessionTimeout(user: RadiusUser, secondsLeft: number): RadiusUser {
    const reply = user.replyAttributes ?? [];
    const existing = reply.find((attribute) => attribute.type === 'session-timeout');
    if (existing === undefined) return { ...user, replyAttributes: [...reply, attr('session-timeout', secondsLeft)] };
    if (Number(existing.value) <= secondsLeft) return user;
    return { ...user, replyAttributes: reply.map((attribute) => (attribute === existing ? attr('session-timeout', secondsLeft) : attribute)) };
  }

  private pruneDedupCache(): void {
    const cutoff = simulationNowMs() - DEDUP_TTL_MS;
    for (const [key, entry] of this.recentReplies) {
      if (entry.sentAt < cutoff) this.recentReplies.delete(key);
    }
  }

  private pruneChallenges(): void {
    const now = simulationNowMs();
    for (const [key, entry] of this.challenges) {
      if (entry.expiresAt < now) this.challenges.delete(key);
    }
  }

  private pruneAcctDedupCache(): void {
    const cutoff = simulationNowMs() - DEDUP_TTL_MS;
    for (const [key, entry] of this.recentAcctReplies) {
      if (entry.sentAt < cutoff) this.recentAcctReplies.delete(key);
    }
  }

  private pruneEapSessions(): void {
    const now = simulationNowMs();
    for (const [key, entry] of this.eapSessions) {
      if (entry.expiresAt < now) this.eapSessions.delete(key);
    }
  }

  /**
   * EAP relayed over RADIUS (RFC 3579): the request carries an EAP-Message
   * instead of (or alongside) User-Password/CHAP-Password. EAP-MD5 is
   * structurally CHAP (RFC 3748 §4.2) — the challenge/response math is
   * shared with `passwords.ts` via `eap.ts`'s wrappers.
   */
  private eapTrace: RequestDebugInfo['eap'] | null = null;

  private handleEapRequest(
    inPort: string, dstIp: PeerAddress, clientPort: number, request: RadiusPacket,
    username: string, user: RadiusUser | undefined, dedupKey: string,
  ): void {
    const eap = eapPacketFromWireHex(eapMessageHex(request.attributes) ?? '');
    if (!eap) return; // malformed EAP-Message — nothing sane to answer

    const stateAttr = getAttr(request, 'state');
    const incomingState = stateAttr ? String(stateAttr.value) : null;

    if (eap.code === 'response' && eap.eapType === 'identity' && !incomingState) {
      if (this.eapTlsConfig) {
        const session = new EapTlsServerSession(this.eapTlsConfig);
        const state = randomOpaqueToken(16);
        const eapIdentifier = (eap.identifier + 1) & 0xff;
        this.eapTlsSessions.set(state, { session, username, expiresAt: simulationNowMs() + CHALLENGE_TTL_MS, previousMore: false, received: 0 });
        const first = session.start(eapIdentifier);
        this.eapTrace = { result: 'handled', lines: [
          'eap: Peer sent packet with method EAP Identity (1)', `eap: Calling submodule ${EAP_SUBMODULE[this.eapTlsConfig.eapType ?? 'tls']} to process data`,
          `eap: Sending EAP Request (code 1) ID ${eapIdentifier} length ${encodeEapPacket(first).length}`, `eap: EAP session adding &reply:State = 0x${state.slice(0, 16)}`,
        ] };
        this.replyEapChallenge(inPort, dstIp, clientPort, request, first, state, dedupKey);
        return;
      }
      if (!user) {
        this.publishRejected(dstIp.toString(), username, 'unknown-user');
        this.replyEap(inPort, dstIp, clientPort, request, { type: 'eap', code: 'failure', identifier: eap.identifier }, false, undefined, dedupKey);
        return;
      }
      this.issueEapChallenge(inPort, dstIp, clientPort, request, username, eap, this.eapPasswordMethods.preferred,
        ['eap: Peer sent packet with method EAP Identity (1)'], dedupKey);
      return;
    }

    if (eap.code === 'response' && eap.eapType === 'nak' && incomingState) {
      this.handleEapNak(inPort, dstIp, clientPort, request, username, user, eap, incomingState, dedupKey);
      return;
    }

    if (eap.code === 'response' && isPasswordType(eap.eapType) && incomingState) {
      this.handleEapPasswordResponse(inPort, dstIp, clientPort, request, username, user, eap, incomingState, dedupKey);
      return;
    }

    if (eap.code === 'response'
        && (eap.eapType === 'tls' || eap.eapType === 'peap' || eap.eapType === 'ttls')
        && incomingState) {
      this.handleEapTlsResponse(inPort, dstIp, clientPort, request, username, eap, incomingState, dedupKey);
      return;
    }

    // Unrecognized shape mid-conversation (e.g. Nak, replayed Identity with a
    // stale State) — fail cleanly instead of leaving the supplicant hanging.
    this.replyEap(inPort, dstIp, clientPort, request, { type: 'eap', code: 'failure', identifier: eap.identifier }, false, user, dedupKey);
  }

  private issueEapChallenge(
    inPort: string, dstIp: PeerAddress, clientPort: number, request: RadiusPacket, username: string,
    eap: EapPacket, type: EapPasswordType, before: readonly string[], dedupKey: string,
  ): void {
    const conversation = openPasswordConversation(type, username, this.eapPasswordMethods.gtcChallenge);
    const challenge = conversation.start((eap.identifier + 1) & 0xff);
    this.keepEapConversation(inPort, dstIp, clientPort, request, username, conversation, challenge,
      [...before, `eap: Calling submodule ${EAP_PASSWORD_SUBMODULE[type]} to process data`, ...EAP_CHALLENGE_TRACE[type]], dedupKey);
  }

  private keepEapConversation(
    inPort: string, dstIp: PeerAddress, clientPort: number, request: RadiusPacket, username: string,
    conversation: EapPasswordConversation, next: EapPacket, before: readonly string[], dedupKey: string,
  ): void {
    const state = randomOpaqueToken(16);
    this.eapSessions.set(state, { username, conversation, expiresAt: simulationNowMs() + CHALLENGE_TTL_MS });
    this.eapTrace = { result: 'handled', lines: [
      ...before, `eap: Sending EAP Request (code 1) ID ${next.identifier} length ${encodeEapPacket(next).length}`,
      `eap: EAP session adding &reply:State = 0x${state.slice(0, 16)}`,
    ] };
    this.replyEapChallenge(inPort, dstIp, clientPort, request, next, state, dedupKey);
  }

  private handleEapNak(
    inPort: string, dstIp: PeerAddress, clientPort: number, request: RadiusPacket, username: string, user: RadiusUser | undefined,
    eap: EapPacket, state: string, dedupKey: string,
  ): void {
    this.pruneEapSessions();
    this.pruneEapTlsSessions();
    const session = this.eapSessions.get(state) ?? this.eapTlsSessions.get(state);
    this.eapSessions.delete(state);
    this.eapTlsSessions.delete(state);
    const lines = [`eap: Previous EAP request found for state 0x${state.slice(0, 16)}, released from the list`, 'eap: Peer sent packet with method EAP NAK (3)'];
    const wanted = session?.username === username && user !== undefined ? this.methodWantedInNak(eap.nakTypes ?? [], lines) : null;
    if (wanted !== null) {
      this.issueEapChallenge(inPort, dstIp, clientPort, request, username, eap, wanted, lines, dedupKey);
      return;
    }
    this.publishRejected(dstIp.toString(), username, user === undefined ? 'unknown-user' : 'bad-password');
    lines.push(`eap: Sending EAP Failure (code 4) ID ${eap.identifier} length 4`, 'eap: Freeing handler');
    this.eapTrace = { result: 'reject', lines };
    this.replyEap(inPort, dstIp, clientPort, request, { type: 'eap', code: 'failure', identifier: eap.identifier }, false, user, dedupKey);
  }

  private methodWantedInNak(types: readonly number[], lines: string[]): EapPasswordType | null {
    if (types.length === 0) {
      lines.push("eap: ERROR: Peer sent empty (invalid) NAK. Can't select method to continue with");
      return null;
    }
    for (const number of types) {
      if (number === 0) {
        lines.push("eap: Peer NAK'd indicating it is not willing to continue ");
        return null;
      }
      if (number < EAP_FIRST_METHOD_TYPE) return null;
      const type = this.eapPasswordMethods.offered.find((candidate) => EAP_TYPE[candidate] === number);
      if (type === undefined) continue;
      lines.push(`eap: Found mutually acceptable type ${EAP_PASSWORD_NAME[type]}`);
      return type;
    }
    lines.push('eap: ERROR: No mutually acceptable types found');
    return null;
  }

  private handleEapPasswordResponse(
    inPort: string, dstIp: PeerAddress, clientPort: number, request: RadiusPacket, username: string, user: RadiusUser | undefined,
    eap: EapPacket, state: string, dedupKey: string,
  ): void {
    this.pruneEapSessions();
    const session = this.eapSessions.get(state);
    this.eapSessions.delete(state);
    const type = eap.eapType as EapPasswordType;
    const lines = [
      `eap: Previous EAP request found for state 0x${state.slice(0, 16)}, released from the list`, `eap: Peer sent packet with method EAP ${EAP_PASSWORD_NAME[type]}`,
      `eap: Calling submodule ${EAP_PASSWORD_SUBMODULE[type]} to process data`,
    ];
    const answer = session === undefined || session.username !== username || session.conversation.type !== type
      ? { next: null, result: 'reject' as const } : session.conversation.answer(eap, user);
    if (session !== undefined && answer.result === null && answer.next !== null) {
      this.keepEapConversation(inPort, dstIp, clientPort, request, username, session.conversation, answer.next, lines, dedupKey);
      return;
    }
    const accepted = answer.result === 'accept';
    if (!accepted) this.publishRejected(dstIp.toString(), username, !user ? 'unknown-user' : 'bad-password');
    lines.push(`eap: Sending EAP ${accepted ? 'Success (code 3)' : 'Failure (code 4)'} ID ${eap.identifier} length 4`, 'eap: Freeing handler');
    this.eapTrace = { result: accepted ? 'ok' : 'reject', lines };
    this.replyEap(inPort, dstIp, clientPort, request,
      { type: 'eap', code: accepted ? 'success' : 'failure', identifier: eap.identifier }, accepted, user, dedupKey);
  }

  private tlsFragmentLines(ctx: { previousMore: boolean; received: number }, eap: EapPacket): string[] {
    const flags = eap.tlsFlags ?? { length: false, more: false, start: false };
    const fragment = (eap.tlsData ?? '').length / 2;
    if (fragment === 0 && !flags.length && !flags.more) return [];
    const lines: string[] = [];
    if (flags.length) {
      const total = eap.tlsMessageLength ?? fragment;
      lines.push(`(TLS) EAP Peer says that the final record size will be ${total} bytes`);
      if (flags.more) {
        lines.push(`(TLS) EAP Expecting ${Math.floor(((total - fragment) + ((fragment + 4) - 1)) / (fragment + 4)) + 1} fragments`);
        lines.push(ctx.previousMore
          ? `(TLS) EAP Got additional fragment with length (${fragment} bytes).  Peer says more fragments will follow`
          : `(TLS) EAP Got first TLS fragment (${fragment} bytes).  Peer says more fragments will follow`);
        ctx.received = ctx.previousMore ? ctx.received + fragment : fragment;
      } else {
        lines.push(`(TLS) EAP Got all data (${fragment} bytes)`);
        ctx.received = fragment;
      }
    } else if (ctx.previousMore && !flags.more) {
      ctx.received += fragment;
      lines.push(`(TLS) EAP Got final fragment (${fragment} bytes) total ${ctx.received}`);
    } else if (flags.more) {
      ctx.received += fragment;
      lines.push(`(TLS) EAP Got additional fragment (${fragment} bytes).  Peer says more fragments will follow`);
    }
    ctx.previousMore = flags.more;
    return lines;
  }

  private loadSessionState(state: RadiusAttribute | undefined): void {
    const now = simulationNowMs();
    for (const [key, entry] of this.sessionStates) if (entry.expiresAt < now) this.sessionStates.delete(key);
    const kept = state === undefined ? undefined : this.sessionStates.get(String(state.value));
    if (state !== undefined) this.sessionStates.delete(String(state.value));
    this.currentSessionState = kept?.attributes ?? new Map();
  }

  private pruneEapTlsSessions(): void {
    const now = simulationNowMs();
    for (const [key, entry] of this.eapTlsSessions) {
      if (entry.expiresAt < now) this.eapTlsSessions.delete(key);
    }
  }

  /** RFC 5216 — one round of an ongoing EAP-TLS conversation: unlike EAP-MD5's single challenge/response, this can take many rounds (fragmentation both ways), all sharing the same State. */
  private handleEapTlsResponse(
    inPort: string, dstIp: PeerAddress, clientPort: number, request: RadiusPacket,
    username: string, eap: EapPacket, state: string, dedupKey: string,
  ): void {
    this.pruneEapTlsSessions();
    const ctx = this.eapTlsSessions.get(state);
    if (!ctx) {
      this.replyEap(inPort, dstIp, clientPort, request, { type: 'eap', code: 'failure', identifier: eap.identifier }, false, undefined, dedupKey);
      return;
    }
    ctx.expiresAt = simulationNowMs() + CHALLENGE_TTL_MS;
    const method = this.eapTlsConfig?.eapType ?? 'tls';
    const lines = [
      `eap: Previous EAP request found for state 0x${state.slice(0, 16)}, released from the list`,
      `eap: Peer sent packet with method ${EAP_METHOD_NAME[method]}`, `eap: Calling submodule ${EAP_SUBMODULE[method]} to process data`,
      ...this.tlsFragmentLines(ctx, eap),
    ];
    const nextRequest = ctx.session.handle(eap);
    if (ctx.session.result === null) {
      lines.push(`eap: Sending EAP Request (code 1) ID ${nextRequest.identifier} length ${encodeEapPacket(nextRequest).length}`, `eap: EAP session adding &reply:State = 0x${state.slice(0, 16)}`);
      this.eapTrace = { result: 'handled', lines };
      this.replyEapChallenge(inPort, dstIp, clientPort, request, nextRequest, state, dedupKey);
      return;
    }
    this.eapTlsSessions.delete(state);
    const eapName = ctx.session.authenticatedUser ?? ctx.username;
    const eapUser = this.config.users.get(eapName) ?? this.userResolver?.(eapName, { nasIp: dstIp.toString(), attributes: request.attributes });
    const accepted = ctx.session.result === 'accept' && !(ctx.session.resumed && eapUser === undefined);
    const outgoing: EapPacket = accepted || ctx.session.result !== 'accept' ? nextRequest : { type: 'eap', code: 'failure', identifier: nextRequest.identifier };
    lines.push(`eap: Sending EAP ${accepted ? 'Success (code 3)' : 'Failure (code 4)'} ID ${outgoing.identifier} length ${encodeEapPacket(outgoing).length}`, 'eap: Freeing handler');
    this.eapTrace = { result: accepted ? 'ok' : 'reject', lines };
    if (!accepted) this.publishRejected(dstIp.toString(), ctx.username, 'bad-password');
    this.replyEap(inPort, dstIp, clientPort, request, outgoing, accepted, eapUser, dedupKey);
  }

  /**
   * MS-CHAPv2 over RADIUS (RFC 2759, RFC 2548 §2.3/2.4): unlike EAP, every
   * crypto value the peer will ever send is already in this one
   * Access-Request (MS-CHAP-Challenge + MS-CHAP2-Response) — a single
   * accept/reject decision, no challenge round-trip of our own.
   */
  private proxyStatesOf(request: RadiusPacket): RadiusAttribute[] {
    return request.attributes.filter((candidate) => candidate.type === 'proxy-state');
  }

  private postAuth(accepted: boolean, userReply: readonly RadiusAttribute[]): { reply: RadiusAttribute[]; lines: string[] } | null {
    return this.postAuthHook?.({ port: this.servedPort ?? this.config.port, accepted, userReply }) ?? null;
  }

  private handleMsChapV2Request(
    inPort: string, dstIp: PeerAddress, clientPort: number, request: RadiusPacket,
    username: string, initialUser: RadiusUser | undefined, responseVsa: RadiusAttribute, dedupKey: string,
  ): void {
    let user = initialUser;
    const settle = (shown: boolean, final: boolean, authenticate?: RequestDebugInfo['authenticate']): RadiusAttribute[] => {
      const post = this.postAuth(final, []);
      this.emitRequestDebug(request, dstIp, username, user, shown, post?.lines ?? [], post?.reply ?? [], undefined, authenticate);
      return post?.reply ?? [];
    };
    const challengeVsa = getVsa(request, MICROSOFT_VENDOR_ID, 11);
    const blob = hexToBytes(String(responseVsa.value));
    if (!challengeVsa || blob.length < 50) {
      const extra = settle(false, false);
      this.publishRejected(dstIp.toString(), username, 'bad-password');
      this.reply(inPort, dstIp, clientPort, request, false, undefined, dedupKey, null, extra);
      return;
    }
    if (!user) {
      const extra = settle(false, false);
      this.publishRejected(dstIp.toString(), username, 'unknown-user');
      this.reply(inPort, dstIp, clientPort, request, false, undefined, dedupKey, null, extra);
      return;
    }

    const authChallenge = hexToBytes(String(challengeVsa.value));
    const peerChallenge = blob.subarray(2, 18);
    const ntResponse = blob.subarray(26, 50);

    const expected = generateNtResponse(authChallenge, peerChallenge, username, user.password);
    const verdict = bytesToHex(expected) === bytesToHex(ntResponse);
    const authenticated = this.authenticateHook?.({ port: this.servedPort ?? this.config.port, accepted: verdict, user, request: request.attributes }) ?? null;
    const credentialsOk = authenticated === null ? verdict && this.allows('mschap') : authenticated.accepted;
    if (authenticated !== null && credentialsOk && authenticated.reply.length > 0) user = { ...user, replyAttributes: [...(user.replyAttributes ?? []), ...authenticated.reply] };
    if (!credentialsOk) {
      const extra = settle(false, false, authenticated?.trace);
      this.publishRejected(dstIp.toString(), username, 'bad-password');
      this.reply(inPort, dstIp, clientPort, request, false, undefined, dedupKey, null, extra);
      return;
    }

    const denial = this.simultaneousUseDenial(user, username, request.attributes);
    if (denial !== null) {
      const extra = settle(true, false, authenticated?.trace);
      this.publishRejected(dstIp.toString(), username, 'simultaneous-use');
      this.reply(inPort, dstIp, clientPort, request, false, user, dedupKey, denial, extra);
      return;
    }
    this.replyMsChapV2Success(inPort, dstIp, clientPort, request, username, user, peerChallenge, authChallenge, ntResponse, dedupKey, authenticated?.trace);
  }

  /** Access-Accept carrying MS-CHAP2-Success (mutual-auth proof) and the MPPE session-key VSAs (RFC 3079/2548). */
  private replyMsChapV2Success(
    inPort: string, dstIp: PeerAddress, clientPort: number, request: RadiusPacket,
    username: string, user: RadiusUser, peerChallenge: Uint8Array, authChallenge: Uint8Array,
    ntResponse: Uint8Array, dedupKey: string, authenticateTrace?: RequestDebugInfo['authenticate'],
  ): void {
    const port = this.host.getPort(inPort);
    if (!port) return;
    const srcIp = this.sourceOnPort(port, dstIp);
    if (!srcIp) return;

    const authenticatorResponse = generateAuthenticatorResponse(user.password, ntResponse, peerChallenge, authChallenge, username);
    const authResponseBytes = utf8ToBytes(authenticatorResponse);
    const successBlob = new Uint8Array(1 + authResponseBytes.length);
    successBlob.set(authResponseBytes, 1); // byte 0 (Ident) left at 0

    const passwordHashHash = md4(ntPasswordHash(user.password));
    const { sendKey, recvKey } = deriveMppeKeys(passwordHashHash, ntResponse);
    // RFC 2548 §2.4.3: encrypted against the Access-Request's own Request
    // Authenticator (not this Access-Accept's Response Authenticator, which
    // isn't known yet) — the same convention `encryptUserPassword` already
    // uses for User-Password.
    const attrs: RadiusAttribute[] = [
      attr('vendor-specific', bytesToHex(successBlob), { id: MICROSOFT_VENDOR_ID, type: 26 }),
      attr('vendor-specific', encryptMppeKey(sendKey, this.secretFor(dstIp), request.authenticator, randomSalt()), { id: MICROSOFT_VENDOR_ID, type: 16 }),
      attr('vendor-specific', encryptMppeKey(recvKey, this.secretFor(dstIp), request.authenticator, randomSalt()), { id: MICROSOFT_VENDOR_ID, type: 17 }),
    ];
    const post = this.postAuth(true, user.replyAttributes ?? []);
    if (post !== null) attrs.push(...post.reply);
    else if (user.replyAttributes) attrs.push(...user.replyAttributes);
    this.emitRequestDebug(request, dstIp, username, user, true, post?.lines ?? [], attrs, undefined, authenticateTrace);
    this.publishDecision(request, dstIp, true);

    let response: RadiusPacket = {
      type: 'radius', code: 'access-accept', identifier: request.identifier,
      authenticator: '00'.repeat(16), attributes: [...attrs, ...this.proxyStatesOf(request)],
    };
    response = withMessageAuthenticator(response, request.authenticator, this.secretFor(dstIp));
    response = withResponseAuthenticator(response, request.authenticator, this.secretFor(dstIp));
    this.recentReplies.set(dedupKey, { response, sentAt: simulationNowMs() });
    this.getBus().publish({
      topic: 'radius.packet.sent',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        destinationIp: dstIp.toString(), code: response.code,
        identifier: response.identifier, username: user.username,
      },
    });
    this.sendRadiusFrame(inPort, port, srcIp, dstIp, clientPort, this.authSource(), response);
    Logger.info(this.host.id, 'radius:mschapv2',
      `${this.host.name}: ${dstIp} access-accept (MS-CHAPv2) for ${user.username}`);
  }

  /** Access-Challenge carrying an EAP-Request (RFC 3579 §3.1) — always Message-Authenticator-signed. */
  private replyEapChallenge(
    inPort: string, dstIp: PeerAddress, clientPort: number, request: RadiusPacket,
    eapRequest: EapPacket, state: string, dedupKey: string,
  ): void {
    const port = this.host.getPort(inPort);
    if (!port) return;
    const srcIp = this.sourceOnPort(port, dstIp);
    if (!srcIp) return;
    this.sessionStates.set(state, { attributes: this.currentSessionState, expiresAt: simulationNowMs() + CHALLENGE_TTL_MS });
    let response: RadiusPacket = {
      type: 'radius', code: 'access-challenge', identifier: request.identifier,
      authenticator: '00'.repeat(16),
      attributes: [...eapMessageAttributes(eapPacketToWireHex(eapRequest)), attr('state', state), ...this.proxyStatesOf(request)],
    };
    response = withMessageAuthenticator(response, request.authenticator, this.secretFor(dstIp));
    response = withResponseAuthenticator(response, request.authenticator, this.secretFor(dstIp));
    this.recentReplies.set(dedupKey, { response, sentAt: simulationNowMs() });
    this.getBus().publish({
      topic: 'radius.packet.sent',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        destinationIp: dstIp.toString(), code: response.code,
        identifier: response.identifier, username: null,
      },
    });
    const challengeTrace = this.eapTrace;
    this.eapTrace = null;
    this.emitRequestDebug(request, dstIp, String(getAttr(request, 'user-name')?.value ?? ''), undefined, false, [], response.attributes, challengeTrace ?? undefined);
    this.sendRadiusFrame(inPort, port, srcIp, dstIp, clientPort, this.authSource(), response);
    Logger.info(this.host.id, 'radius:eap', `${this.host.name}: ${dstIp} EAP-Request/MD5-Challenge issued`);
  }

  /** Final Access-Accept/Reject carrying EAP-Success/Failure, plus any authorization attributes on accept. */
  private replyEap(
    inPort: string, dstIp: PeerAddress, clientPort: number, request: RadiusPacket,
    eapResult: EapPacket, accepted: boolean, user: RadiusUser | undefined, dedupKey: string,
  ): void {
    const port = this.host.getPort(inPort);
    if (!port) return;
    const srcIp = this.sourceOnPort(port, dstIp);
    if (!srcIp) return;
    const authenticated = this.authenticateHook?.({ port: this.servedPort ?? this.config.port, accepted, user, request: request.attributes, ...(this.eapTrace === null ? {} : { messages: this.eapTrace.lines }) }) ?? null;
    if (authenticated !== null) {
      accepted = authenticated.accepted;
      eapResult = { type: 'eap', code: accepted ? 'success' : 'failure', identifier: eapResult.identifier };
      if (accepted && user !== undefined && authenticated.reply.length > 0) user = { ...user, replyAttributes: [...(user.replyAttributes ?? []), ...authenticated.reply] };
    }
    const denial = accepted && user ? this.simultaneousUseDenial(user, user.username, request.attributes) : null;
    if (denial !== null) {
      accepted = false;
      eapResult = { type: 'eap', code: 'failure', identifier: eapResult.identifier };
      this.publishRejected(dstIp.toString(), user!.username, 'simultaneous-use');
    }
    const attrs: RadiusAttribute[] = [...eapMessageAttributes(eapPacketToWireHex(eapResult))];
    this.publishDecision(request, dstIp, accepted, denial?.note);
    if (denial !== null) attrs.push(...denial.reply);
    const post = this.postAuth(accepted, user?.replyAttributes ?? []);
    if (post !== null) attrs.push(...post.reply);
    else if (accepted && user?.replyAttributes) attrs.push(...user.replyAttributes);
    let response: RadiusPacket = {
      type: 'radius', code: accepted ? 'access-accept' : 'access-reject', identifier: request.identifier,
      authenticator: '00'.repeat(16), attributes: [...attrs, ...this.proxyStatesOf(request)],
    };
    response = withMessageAuthenticator(response, request.authenticator, this.secretFor(dstIp));
    response = withResponseAuthenticator(response, request.authenticator, this.secretFor(dstIp));
    this.recentReplies.set(dedupKey, { response, sentAt: simulationNowMs() });
    this.getBus().publish({
      topic: 'radius.packet.sent',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        destinationIp: dstIp.toString(), code: response.code,
        identifier: response.identifier, username: user?.username ?? null,
      },
    });
    const finalTrace = this.eapTrace;
    this.eapTrace = null;
    this.emitRequestDebug(request, dstIp, user?.username ?? String(getAttr(request, 'user-name')?.value ?? ''), user, accepted, post?.lines ?? [], response.attributes, finalTrace ?? undefined, authenticated?.trace);
    this.sendRadiusFrame(inPort, port, srcIp, dstIp, clientPort, this.authSource(), response);
    Logger.info(this.host.id, 'radius:eap',
      `${this.host.name}: ${dstIp} ${response.code} (EAP-${eapResult.code}) for ${user?.username ?? '(unknown)'}`);
  }

  private publishRejected(fromIp: string, username: string, reason: RejectReason): void {
    this.getBus().publish({
      topic: 'radius.auth.rejected',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        fromIp, username, reason,
      },
    });
  }

  /** RFC 2865 §4.4: answer with Access-Challenge instead of a final decision, and remember the State so the next round can be redeemed. */
  private issueChallenge(
    inPort: string, dstIp: PeerAddress, clientPort: number, request: RadiusPacket,
    user: RadiusUser, dedupKey: string,
  ): void {
    const port = this.host.getPort(inPort);
    if (!port) return;
    const srcIp = this.sourceOnPort(port, dstIp);
    if (!srcIp) return;
    const state = randomOpaqueToken(16);
    this.challenges.set(state, { username: user.username, expiresAt: simulationNowMs() + CHALLENGE_TTL_MS });
    let response: RadiusPacket = {
      type: 'radius', code: 'access-challenge', identifier: request.identifier,
      authenticator: '00'.repeat(16),
      attributes: [attr('state', state), attr('reply-message', user.challenge!.prompt), ...this.proxyStatesOf(request)],
    };
    response = withMessageAuthenticator(response, request.authenticator, this.secretFor(dstIp));
    response = withResponseAuthenticator(response, request.authenticator, this.secretFor(dstIp));
    this.recentReplies.set(dedupKey, { response, sentAt: simulationNowMs() });
    // Published before the actual send: delivery is synchronous, so the
    // client may run the rest of the challenge round-trip to completion
    // *inside* this call — publishing after would report this challenge's
    // own "sent" event only once everything it triggered is done.
    this.getBus().publish({
      topic: 'radius.packet.sent',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        destinationIp: dstIp.toString(), code: response.code,
        identifier: response.identifier, username: user.username,
      },
    });
    this.sendRadiusFrame(inPort, port, srcIp, dstIp, clientPort, this.authSource(), response);
    Logger.info(this.host.id, 'radius:challenge',
      `${this.host.name}: ${dstIp} Access-Challenge for ${user.username}`);
  }

  private reply(
    inPort: string, dstIp: PeerAddress, clientPort: number, request: RadiusPacket,
    accepted: boolean, user: RadiusUser | undefined, dedupKey: string,
    denial: { reply: RadiusAttribute[]; note: string } | null = null,
    rejectExtra: readonly RadiusAttribute[] = [],
  ): void {
    const port = this.host.getPort(inPort);
    if (!port) return;
    const srcIp = this.sourceOnPort(port, dstIp);
    if (!srcIp) return;
    const replyAttrs: RadiusAttribute[] = [];
    if (accepted && user?.replyAttributes) replyAttrs.push(...user.replyAttributes);
    const rejectMessage = this.config.rejectReplyMessage === undefined ? 'Authentication failed' : this.config.rejectReplyMessage;
    if (denial !== null) replyAttrs.push(...denial.reply);
    else if (!accepted && rejectMessage !== null) replyAttrs.push(attr('reply-message', rejectMessage));
    if (!accepted) replyAttrs.push(...rejectExtra);
    this.publishDecision(request, dstIp, accepted, denial?.note);
    let response: RadiusPacket = {
      type: 'radius',
      code: accepted ? 'access-accept' : 'access-reject',
      identifier: request.identifier,
      authenticator: '00'.repeat(16), // placeholder — replaced below once Message-Authenticator is finalized
      attributes: [...replyAttrs, ...this.proxyStatesOf(request)],
    };
    // RFC 2869 §5.14: Message-Authenticator must be computed and folded in
    // before the Response Authenticator itself is computed over the packet.
    response = withMessageAuthenticator(response, request.authenticator, this.secretFor(dstIp));
    response = withResponseAuthenticator(response, request.authenticator, this.secretFor(dstIp));
    this.recentReplies.set(dedupKey, { response, sentAt: simulationNowMs() });
    // Published before the actual send — see the comment in issueChallenge().
    this.getBus().publish({
      topic: 'radius.packet.sent',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        destinationIp: dstIp.toString(), code: response.code,
        identifier: response.identifier,
        username: user?.username ?? null,
      },
    });
    this.sendRadiusFrame(inPort, port, srcIp, dstIp, clientPort, this.authSource(), response);
    Logger.info(this.host.id, 'radius:reply',
      `${this.host.name}: ${dstIp} ${response.code} for ${user?.username ?? '(unknown)'}`);
  }

  /** Retransmission of a request already answered: replay the cached response on the wire without re-processing (no duplicate accept/reject decision, no duplicate received/rejected events). */
  private resend(inPort: string, dstIp: PeerAddress, clientPort: number, response: RadiusPacket): void {
    const port = this.host.getPort(inPort);
    if (!port) return;
    const srcIp = this.sourceOnPort(port, dstIp);
    if (!srcIp) return;
    this.sendRadiusFrame(inPort, port, srcIp, dstIp, clientPort, this.authSource(), response);
    Logger.info(this.host.id, 'radius:resend',
      `${this.host.name}: retransmission from ${dstIp} → cached ${response.code}`);
  }

  /** RFC 2866 §3: Accounting-Response, signed with the plain Response Authenticator (no Message-Authenticator). */
  private replyAcct(
    inPort: string, dstIp: PeerAddress, clientPort: number, request: RadiusPacket, dedupKey: string,
  ): void {
    const port = this.host.getPort(inPort);
    if (!port) return;
    const srcIp = this.sourceOnPort(port, dstIp);
    if (!srcIp) return;
    let response: RadiusPacket = {
      type: 'radius', code: 'accounting-response', identifier: request.identifier,
      authenticator: '00'.repeat(16), attributes: this.proxyStatesOf(request),
    };
    response = withResponseAuthenticator(response, request.authenticator, this.secretFor(dstIp));
    this.recentAcctReplies.set(dedupKey, { response, sentAt: simulationNowMs() });
    this.sendRadiusFrame(inPort, port, srcIp, dstIp, clientPort, this.acctSource(), response);
  }

  private resendAcct(inPort: string, dstIp: PeerAddress, clientPort: number, response: RadiusPacket): void {
    const port = this.host.getPort(inPort);
    if (!port) return;
    const srcIp = this.sourceOnPort(port, dstIp);
    if (!srcIp) return;
    this.sendRadiusFrame(inPort, port, srcIp, dstIp, clientPort, this.acctSource(), response);
    Logger.info(this.host.id, 'radius:resend',
      `${this.host.name}: accounting retransmission from ${dstIp} → cached ${response.code}`);
  }

  private extractRealm(username: string): string | null {
    const m = /^.+@([^@]+)$/.exec(username);
    return m ? m[1] : null;
  }

  /** RFC 2607 — forward this Access-Request to the realm's home server, tracking it under our own identifier space. */
  private forwardToRealm(
    inPort: string, nasIp: PeerAddress, nasPort: number, request: RadiusPacket,
    username: string, realm: string, route: RealmRoute, dedupKey: string, fallbacks: readonly RealmRoute[] = [], kind: 'auth' | 'acct' = 'auth',
  ): void {
    const homeIsV6 = route.homeServerIp.includes(':');
    const homeSrcIp = homeIsV6 ? null : this.host.sourceAddressFor(new IPAddress(route.homeServerIp));
    if (homeIsV6 ? this.host.sendUdpDatagramTo === undefined : !homeSrcIp) {
      if (kind === 'acct') return;
      this.publishRejected(nasIp.toString(), username, 'client-not-authorized');
      this.reply(inPort, nasIp, nasPort, request, false, undefined, dedupKey);
      return;
    }

    const outIdentifier = this.freeProxyIdentifier();
    let outAuthenticator = randomRequestAuthenticator();

    const attrs: RadiusAttribute[] = kind === 'acct'
      ? [attr('user-name', username), ...request.attributes.filter((candidate) => candidate.type !== 'user-name' && candidate.type !== 'message-authenticator')]
      : [attr('user-name', username)];
    const ownProxyState = attr('proxy-state', this.requestNumber.toString(16).padStart(8, '0'));
    const chapAttr = kind === 'acct' ? undefined : getAttr(request, 'chap-password');
    if (chapAttr) {
      // CHAP-Password doesn't depend on the RADIUS shared secret — safe to forward verbatim across hops.
      attrs.push(attr('chap-password', String(chapAttr.value)));
      const challengeAttr = getAttr(request, 'chap-challenge');
      attrs.push(attr('chap-challenge', challengeAttr ? String(challengeAttr.value) : request.authenticator));
    } else {
      const passwordAttr = kind === 'acct' ? undefined : getAttr(request, 'user-password');
      if (passwordAttr) {
        // User-Password is encrypted per-hop: decrypt with the NAS-facing secret, re-encrypt with the home server's.
        const decrypted = decryptUserPassword(String(passwordAttr.value), this.secretFor(nasIp), request.authenticator);
        attrs.push(attr('user-password', encryptUserPassword(decrypted, route.homeSecret, outAuthenticator)));
      }
    }
    if (kind === 'auth') attrs.push(...(homeSrcIp === null ? [] : [attr('nas-ip-address', homeSrcIp.toString())]), ...this.proxyStatesOf(request));
    attrs.push(ownProxyState);
    const listenPort = this.servedPort ?? (kind === 'acct' ? this.config.acctPort : this.config.port);
    const staged = this.proxyHooks === null ? attrs : this.proxyHooks.pre({ kind, port: listenPort, realm, request: request.attributes, outbound: attrs });
    if (staged === null) {
      if (kind === 'auth') {
        this.publishRejected(nasIp.toString(), username, 'bad-password');
        this.reply(inPort, nasIp, nasPort, request, false, undefined, dedupKey);
      }
      return;
    }
    attrs.splice(0, attrs.length, ...staged);

    let outbound: RadiusPacket = {
      type: 'radius', code: kind === 'acct' ? 'accounting-request' : 'access-request', identifier: outIdentifier,
      authenticator: outAuthenticator, attributes: attrs,
    };
    if (kind === 'acct') {
      outbound = withAccountingRequestAuthenticator(outbound, route.homeSecret);
      outAuthenticator = outbound.authenticator;
    }

    this.countHome(kind, route.homeServerIp, route.homePort, (stats) => { stats.requests++; });
    const onSilence = (): void => {
      this.countHome(kind, route.homeServerIp, route.homePort, (stats) => { stats.timeouts++; });
      const activity = this.homeActivity.get(`${route.homeServerIp}:${route.homePort}`) ?? { lastReplyMs: null, timedOutAtMs: null };
      if (activity.timedOutAtMs === null) activity.timedOutAtMs = simulationNowMs();
      this.homeActivity.set(`${route.homeServerIp}:${route.homePort}`, activity);
      this.startProbing(route, kind === 'acct');
      if (fallbacks.length > 0) this.forwardToRealm(inPort, nasIp, nasPort, request, username, realm, fallbacks[0], dedupKey, fallbacks.slice(1), kind);
      else this.count(kind, nasIp.toString(), (stats) => { stats.dropped++; });
    };
    const context = (timer: TimerHandle | null): PendingProxyContext => ({
      nasInPort: inPort, nasIp: nasIp.toString(), nasPort,
      originalIdentifier: request.identifier, originalAuthenticator: request.authenticator,
      nasSecret: this.secretFor(nasIp),
      homeServerIp: route.homeServerIp, homePort: route.homePort, homeSecret: route.homeSecret,
      outAuthenticator, dedupKey, timer, kind, realm, listenPort, request: [...request.attributes], proxyState: String(ownProxyState.value),
    });
    if (route.radSec === true) {
      this.getBus().publish({ topic: 'radius.proxy.forwarded', payload: { deviceId: this.host.id, hostname: this.host.getHostname(), username, realm, homeServerIp: route.homeServerIp } });
      Logger.info(this.host.id, 'radius:proxy', `${this.host.name}: forwarding ${username} (realm ${realm}) → home server ${route.homeServerIp} over RadSec`);
      const answer = this.radSecClient?.(route.homeServerIp, route.homePort, outbound) ?? null;
      if (answer === null || !verifyResponseAuthenticator(answer, outAuthenticator, route.homeSecret)) {
        onSilence();
        return;
      }
      this.countHomeAnswer(kind, route.homeServerIp, route.homePort, answer);
      this.homeActivity.set(`${route.homeServerIp}:${route.homePort}`, { lastReplyMs: simulationNowMs(), timedOutAtMs: null });
      this.finishProxy(context(null), answer);
      return;
    }
    const timer = this.getScheduler().setTimeout(() => {
      this.pendingProxy.delete(outIdentifier);
      onSilence();
    }, route.timeoutMs);

    this.pendingProxy.set(outIdentifier, context(timer));

    this.getBus().publish({
      topic: 'radius.proxy.forwarded',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        username, realm, homeServerIp: route.homeServerIp,
      },
    });
    Logger.info(this.host.id, 'radius:proxy',
      `${this.host.name}: forwarding ${username} (realm ${realm}) → home server ${route.homeServerIp}`);
    this.sendToHome(route, kind === 'acct', homeSrcIp, outbound);
  }

  private proxyPort6: number | null = null;

  setProxyPort6(port: number | null): void { this.proxyPort6 = port; }

  private sendToHome(route: RealmRoute, accounting: boolean, homeSrcIp: IPAddress | null, payload: RadiusPacket): void {
    if (homeSrcIp === null) {
      this.host.sendUdpDatagramTo?.(peerOf(route.homeServerIp), route.homePort, this.proxyPort6 ?? this.config.port, payload, radiusDatagramBytes(payload));
      return;
    }
    this.host.sendUdpDatagram({
      destination: new IPAddress(route.homeServerIp), source: homeSrcIp,
      destinationPort: route.homePort, sourcePort: accounting ? this.acctSource() : this.config.port,
      payload, payloadBytes: radiusDatagramBytes(payload),
    });
  }

  handleProxyReply(srcIp: PeerAddress, udp: UDPPacket): void {
    const payload = udp.payload as RadiusPacket | undefined;
    if (!this.running || payload === undefined || payload.type !== 'radius') return;
    this.tryCompleteProxyReply(srcIp, udp, payload);
  }

  private freeProxyIdentifier(): number {
    let identifier = this.nextProxyIdentifier;
    for (let i = 0; i < 256 && (this.pendingProxy.has(identifier) || this.pendingProbes.has(identifier)); i++) identifier = (identifier + 1) & 0xff;
    this.nextProxyIdentifier = (identifier + 1) & 0xff;
    return identifier;
  }

  private startProbing(route: RealmRoute, accounting: boolean): void {
    const key = `${route.homeServerIp}:${route.homePort}`;
    if (route.statusCheck === undefined || this.probeLoops.has(key)) return;
    const loop = { timer: null as TimerHandle | null, answers: 0, route, accounting };
    this.probeLoops.set(key, loop);
    const tick = (): void => {
      const check = route.statusCheck!;
      if (route.radSec === true) {
        const authenticator = randomRequestAuthenticator();
        const probe = withMessageAuthenticator(
          { type: 'radius', code: 'status-server', identifier: this.freeProxyIdentifier(), authenticator, attributes: [] }, authenticator, route.homeSecret,
        );
        const answer = this.radSecClient?.(route.homeServerIp, route.homePort, probe) ?? null;
        if (answer !== null && verifyResponseAuthenticator(answer, authenticator, route.homeSecret)) this.acknowledgeProbe(key);
        else loop.answers = 0;
        if (this.probeLoops.has(key)) loop.timer = this.getScheduler().setTimeout(tick, check.intervalMs);
        return;
      }
      const homeIsV6 = route.homeServerIp.includes(':');
      const homeSrcIp = homeIsV6 ? null : this.host.sourceAddressFor(new IPAddress(route.homeServerIp));
      if (homeIsV6 ? this.host.sendUdpDatagramTo !== undefined : homeSrcIp !== null) {
        const identifier = this.freeProxyIdentifier();
        const authenticator = randomRequestAuthenticator();
        const probe = withMessageAuthenticator(
          { type: 'radius', code: 'status-server', identifier, authenticator, attributes: [] }, authenticator, route.homeSecret,
        );
        const timer = this.getScheduler().setTimeout(() => {
          this.pendingProbes.delete(identifier);
          loop.answers = 0;
        }, check.timeoutMs);
        this.pendingProbes.set(identifier, { key, authenticator, secret: route.homeSecret, address: route.homeServerIp, port: route.homePort, timer });
        this.sendToHome(route, accounting, homeSrcIp, probe);
      }
      loop.timer = this.getScheduler().setTimeout(tick, check.intervalMs);
    };
    loop.timer = this.getScheduler().setTimeout(tick, route.statusCheck.intervalMs);
  }

  private tryCompleteProbe(srcIp: PeerAddress, udp: UDPPacket, payload: RadiusPacket): boolean {
    const probe = this.pendingProbes.get(payload.identifier);
    if (probe === undefined || srcIp.toString() !== probe.address || udp.sourcePort !== probe.port) return false;
    if (!verifyResponseAuthenticator(payload, probe.authenticator, probe.secret)) return false;
    this.pendingProbes.delete(payload.identifier);
    if (probe.timer !== null) this.getScheduler().clear(probe.timer);
    this.acknowledgeProbe(probe.key);
    return true;
  }

  private acknowledgeProbe(key: string): void {
    const loop = this.probeLoops.get(key);
    if (loop === undefined) return;
    loop.answers++;
    if (loop.answers >= (loop.route.statusCheck?.answers ?? 1)) {
      if (loop.timer !== null) this.getScheduler().clear(loop.timer);
      this.probeLoops.delete(key);
      this.homeActivity.set(key, { lastReplyMs: simulationNowMs(), timedOutAtMs: null });
    }
  }

  /** The home server's Access-Accept/Reject for a request we forwarded — translate it back to the original NAS. Returns false when the reply doesn't match any pending proxied request (so the caller can fall through to normal handling). */
  private tryCompleteProxyReply(srcIp: PeerAddress, udp: UDPPacket, payload: RadiusPacket): boolean {
    if (this.tryCompleteProbe(srcIp, udp, payload)) return true;
    const ctx = this.pendingProxy.get(payload.identifier);
    if (!ctx || srcIp.toString() !== ctx.homeServerIp || udp.sourcePort !== ctx.homePort) {
      this.countStrayProxyReply(srcIp, udp.sourcePort, payload);
      return false;
    }
    if (!verifyResponseAuthenticator(payload, ctx.outAuthenticator, ctx.homeSecret)) {
      this.countHome(ctx.kind, ctx.homeServerIp, ctx.homePort, (stats) => { stats.badAuthenticator++; });
      return false;
    }

    this.pendingProxy.delete(payload.identifier);
    if (ctx.timer !== null) this.getScheduler().clear(ctx.timer);
    this.countHomeAnswer(ctx.kind, ctx.homeServerIp, ctx.homePort, payload);
    this.homeActivity.set(`${ctx.homeServerIp}:${ctx.homePort}`, { lastReplyMs: simulationNowMs(), timedOutAtMs: null });

    this.finishProxy(ctx, payload);
    return true;
  }

  private finishProxy(ctx: PendingProxyContext, payload: RadiusPacket): void {
    const port = this.host.getPort(ctx.nasInPort);
    if (!port) return;
    const nasSrcIp = port.getIPAddress();
    if (!nasSrcIp) return;

    let forwardedAttrs = payload.attributes.filter(
      (a) => a.type !== 'message-authenticator' && a.type !== 'state' && !(a.type === 'proxy-state' && String(a.value) === ctx.proxyState),
    );
    let replyCode = payload.code;
    if (this.proxyHooks !== null) {
      const staged = this.proxyHooks.post({ kind: ctx.kind, port: ctx.listenPort, realm: ctx.realm, request: ctx.request, reply: forwardedAttrs });
      if (staged === null) {
        if (ctx.kind === 'acct') return;
        replyCode = 'access-reject';
        forwardedAttrs = [];
      } else forwardedAttrs = staged;
    }
    let response: RadiusPacket = {
      type: 'radius', code: replyCode, identifier: ctx.originalIdentifier,
      authenticator: '00'.repeat(16), attributes: forwardedAttrs,
    };
    if (ctx.kind === 'auth') response = withMessageAuthenticator(response, ctx.originalAuthenticator, ctx.nasSecret);
    response = withResponseAuthenticator(response, ctx.originalAuthenticator, ctx.nasSecret);
    (ctx.kind === 'acct' ? this.recentAcctReplies : this.recentReplies).set(ctx.dedupKey, { response, sentAt: simulationNowMs() });
    this.getBus().publish({
      topic: 'radius.packet.sent',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        destinationIp: ctx.nasIp, code: response.code,
        identifier: response.identifier, username: null,
      },
    });
    this.sendRadiusFrame(ctx.nasInPort, port, nasSrcIp, peerOf(ctx.nasIp), ctx.nasPort, ctx.kind === 'acct' ? this.acctSource() : this.config.port, response);
    Logger.info(this.host.id, 'radius:proxy',
      `${this.host.name}: proxied ${response.code} from ${ctx.homeServerIp} → NAS ${ctx.nasIp}`);
  }

  /** Egress toward an arbitrary target IP (the home server, typically off-subnet) — mirrors `RadiusClientAgent`'s own resolver. */

  private sourceOnPort(port: Port, peer: PeerAddress): PeerAddress | null {
    if (peer instanceof IPv6Address) {
      const own = port.getIPv6Addresses().find((entry) => !entry.address.isUnspecified());
      return own === undefined ? null : own.address;
    }
    return port.getIPAddress();
  }

  private sendRadiusFrame(
    inPort: string, port: Port, srcIp: PeerAddress, dstIp: PeerAddress,
    clientPort: number, sourcePort: number, response: RadiusPacket,
  ): void {
    const local = dstIp instanceof IPv6Address && this.requestLocal?.peer === dstIp.toString() && this.requestLocal.local instanceof IPv6Address ? this.requestLocal.local : null;
    if (local !== null) srcIp = local;
    this.traceSent(response, srcIp, sourcePort, dstIp, clientPort);
    this.count(response.code === 'accounting-response' ? 'acct' : 'auth', dstIp.toString(), (stats) => {
      stats.responses++;
      stats.elapsed[0]++;
      if (response.code === 'access-accept') stats.accepts++;
      else if (response.code === 'access-reject') stats.rejects++;
      else if (response.code === 'access-challenge') stats.challenges++;
    });
    if (this.streamSink !== null) {
      this.streamSink(response);
      return;
    }
    if (local !== null && dstIp instanceof IPv6Address && this.host.sendUdpDatagramFrom !== undefined) {
      this.host.sendUdpDatagramFrom(local, dstIp, clientPort, sourcePort, response, radiusDatagramBytes(response));
      return;
    }
    if (dstIp instanceof IPv6Address || srcIp instanceof IPv6Address) {
      this.host.sendUdpDatagramTo?.(dstIp, clientPort, sourcePort, response, radiusDatagramBytes(response));
      return;
    }
    if (dstIp.isLoopback() || dstIp.toString() === srcIp.toString()) {
      this.host.sendUdpDatagram({
        destination: dstIp, destinationPort: clientPort, sourcePort, payload: response, payloadBytes: radiusDatagramBytes(response), source: srcIp,
      });
      return;
    }
    const ipPkt = buildUdpOverIpv4(srcIp, {
      destination: dstIp,
      destinationPort: clientPort, sourcePort,
      payload: response, payloadBytes: radiusDatagramBytes(response),
    });
    const route = this.host.resolveRoute?.(dstIp.toString()) ?? null;
    this.host.sendIpv4FrameArpAware(route?.iface ?? inPort, ipPkt, route === null ? dstIp : new IPAddress(route.nextHopIp));
  }
}
