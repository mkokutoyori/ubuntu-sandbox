import { peerOf, ipv6SourceFor, type PeerAddress, type Ipv6EgressHost } from './sourceAddress';
import { clientSourceAddress } from './sourceAddress';
import { simulationNowMs } from '@/network/core/SystemClock';

import type { IEventBus } from '@/events/EventBus';
import { getDefaultScheduler, type IScheduler, type TimerHandle } from '@/events/Scheduler';
import { type RadiusPacket, type RadiusAttribute, type RadiusAttributePolicy, defaultAttributePolicy, UDP_PORT_RADIUS_ACCT, attr } from './types';
import {
  withAccountingRequestAuthenticator, verifyResponseAuthenticator, withMessageAuthenticator, verifyMessageAuthenticator,
  randomRequestAuthenticator,
} from './authenticators';
import { encodeRadiusPacket, radiusDatagramBytes } from './codec';
import { acctAttributesFor, generateAcctSessionId, type AcctRecord, type AcctTerminateCause } from './accounting';
import {
  MACAddress, IPAddress, type IPv6Address,
  type EthernetFrame, type UDPPacket,
} from '../core/types';
import { Logger } from '../core/Logger';
import { PathClock } from '../core/time/PathClock';
import { ServerCounters } from './ServerCounters';
import { type UdpSendRequest } from '../layers/transport/UdpEgress';

export interface RadiusAcctServerConfig {
  ip: string;
  acctPort: number;
  sharedSecret: string;
  timeoutMs: number;
  retransmit: number;
}

export interface RadiusAccountingHost extends Ipv6EgressHost {
  readonly id: string;
  readonly name: string;
  getHostname(): string;
  getPort(name: string): import('../hardware/Port').Port | undefined;
  getPorts(): import('../hardware/Port').Port[];
  sendFrame(portName: string, frame: EthernetFrame): void;
  sendUdpDatagram(request: UdpSendRequest): boolean;
  sendUdpDatagramTo?(destination: PeerAddress, destinationPort: number, sourcePort: number, payload: unknown, payloadBytes?: number): boolean;
  sourceAddressFor(destination: IPAddress): IPAddress | null;
}

export interface RawAcctExchange {
  request: RadiusPacket;
  sourcePort: number;
  serverIp: string;
  serverPort: number;
  length: number;
  transmissions: number;
  reply: RadiusPacket | null;
  replyLength: number;
  localIp: string;
}

export type RawRequestCode = 'accounting-request' | 'status-server' | 'access-request';

interface PendingRaw {
  identifier: number;
  code: RawRequestCode;
  requestAuthenticator: string;
  server: RadiusAcctServerConfig;
  attributes: RadiusAttribute[];
  sourcePort: number;
  exchange: RawAcctExchange;
  resolve: (exchange: RawAcctExchange) => void;
  timer: TimerHandle | null;
  attemptsLeft: number;
  lastWaitMs?: number;
}

export interface RadiusAcctSessionInfo {
  sessionId: string;
  username: string;
  startedAt: number;
  inputOctets: number;
  outputOctets: number;
}

interface ActiveSession {
  sessionId: string;
  username: string;
  server: RadiusAcctServerConfig;
  startedAt: number;
  inputOctets: number;
  outputOctets: number;
}

interface PendingAcct {
  identifier: number;
  server: RadiusAcctServerConfig;
  record: AcctRecord;
  /** Set once transmit() computes it — needed to verify the matching Accounting-Response. */
  authenticator: string;
  firstAttemptAt: number;
  timer: TimerHandle | null;
  attemptsLeft: number;
  transmissions: number;
  sentAtMs: number;
}

/** NAS-side RADIUS accounting client (RFC 2866): Start/Interim-Update/Stop with retransmission. */
export class RadiusAccountingClient {
  private servers: RadiusAcctServerConfig[] = [];
  private sessions = new Map<string, ActiveSession>();
  private pending = new Map<number, PendingAcct>();
  private nextIdentifier = 1;
  private scheduler: IScheduler | null = null;
  private running = false;
  private counters = new ServerCounters(simulationNowMs);

  useCounters(shared: ServerCounters): void { this.counters = shared; }

  private attributePolicy: RadiusAttributePolicy = defaultAttributePolicy();

  setAttributePolicy(policy: RadiusAttributePolicy): void { this.attributePolicy = policy; }

  constructor(
    private readonly host: RadiusAccountingHost,
    private readonly getBus: () => IEventBus,
    private readonly getScheduler: () => IScheduler = () => getDefaultScheduler(),
  ) {}

  start(): void { if (!this.running) this.running = true; }

  stop(): void {
    this.running = false;
    for (const p of this.pending.values()) {
      if (p.timer !== null) (this.scheduler ?? this.getScheduler()).clear(p.timer);
    }
    this.pending.clear();
  }

  addServer(ip: string, sharedSecret: string, opts: { port?: number; timeoutMs?: number; retransmit?: number } = {}): void {
    const acctPort = opts.port ?? UDP_PORT_RADIUS_ACCT;
    const existing = this.servers.find((s) => s.ip === ip);
    if (existing) {
      existing.sharedSecret = sharedSecret;
      existing.acctPort = acctPort;
      if (opts.timeoutMs) existing.timeoutMs = opts.timeoutMs;
      if (opts.retransmit !== undefined) existing.retransmit = opts.retransmit;
      return;
    }
    this.servers.push({
      ip, acctPort, sharedSecret,
      timeoutMs: opts.timeoutMs ?? 5000, retransmit: opts.retransmit ?? 2,
    });
  }

  removeServer(ip: string): void { this.servers = this.servers.filter((s) => s.ip !== ip); }
  listServers(): RadiusAcctServerConfig[] { return this.servers.slice(); }

  listSessions(): RadiusAcctSessionInfo[] {
    return Array.from(this.sessions.values()).map((s) => ({
      sessionId: s.sessionId, username: s.username, startedAt: s.startedAt,
      inputOctets: s.inputOctets, outputOctets: s.outputOctets,
    }));
  }

  /** Begin a session and send Acct-Start. Returns the generated session id, or null if no server is configured. */
  startSession(username: string, serverIp?: string): string | null {
    return this.beginSession(username, serverIp, true);
  }

  beginSession(username: string, serverIp: string | undefined, announce: boolean): string | null {
    const server = serverIp ? this.servers.find((s) => s.ip === serverIp) : this.servers[0];
    if (!server) return null;
    const sessionId = generateAcctSessionId();
    this.sessions.set(sessionId, {
      sessionId, username, server, startedAt: simulationNowMs(), inputOctets: 0, outputOctets: 0,
    });
    if (announce) {
      this.send(server, {
        sessionId, username, nasIp: '0.0.0.0', status: 'start',
        delaySec: 0, sessionTimeSec: 0, inputOctets: 0, outputOctets: 0,
      });
    }
    return sessionId;
  }

  acknowledgedCount(serverIp: string): number {
    return this.counters.phase(serverIp, 'accounting').transactionSuccess;
  }

  /** Send an Acct-Interim-Update reflecting cumulative counters for an active session. */
  interimUpdate(sessionId: string, opts: { inputOctets?: number; outputOctets?: number } = {}): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    if (opts.inputOctets !== undefined) session.inputOctets = opts.inputOctets;
    if (opts.outputOctets !== undefined) session.outputOctets = opts.outputOctets;
    this.send(session.server, {
      sessionId, username: session.username, nasIp: '0.0.0.0', status: 'interim-update',
      delaySec: 0, sessionTimeSec: elapsedSeconds(session.startedAt),
      inputOctets: session.inputOctets, outputOctets: session.outputOctets,
    });
  }

  /** Close a session with Acct-Stop and stop tracking it locally. */
  stopSession(sessionId: string, cause: AcctTerminateCause = 'user-request'): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    this.send(session.server, {
      sessionId, username: session.username, nasIp: '0.0.0.0', status: 'stop',
      delaySec: 0, sessionTimeSec: elapsedSeconds(session.startedAt),
      inputOctets: session.inputOctets, outputOctets: session.outputOctets,
      terminateCause: cause,
    });
    this.sessions.delete(sessionId);
  }

  sendAttributes(
    serverIp: string, attributes: RadiusAttribute[],
    opts: { sourcePort: number; port?: number; timeoutMs?: number; retransmit?: number; lastWaitMs?: number; code?: RawRequestCode },
  ): Promise<RawAcctExchange> {
    const server = this.servers.find((candidate) => candidate.ip === serverIp);
    const code = opts.code ?? 'accounting-request';
    const empty: RawAcctExchange = {
      request: { type: 'radius', code, identifier: 0, authenticator: '00'.repeat(16), attributes },
      sourcePort: opts.sourcePort, serverIp, serverPort: opts.port ?? UDP_PORT_RADIUS_ACCT, length: 0, transmissions: 0,
      reply: null, replyLength: 0, localIp: '0.0.0.0',
    };
    if (!server) return Promise.resolve(empty);
    const identifier = this.nextIdentifier;
    this.nextIdentifier = (this.nextIdentifier + 1) & 0xff;
    return new Promise<RawAcctExchange>((resolve) => {
      const pending: PendingRaw = {
        identifier, code, requestAuthenticator: randomRequestAuthenticator(),
        server, attributes, sourcePort: opts.sourcePort, exchange: { ...empty },
        resolve, timer: null, attemptsLeft: opts.retransmit ?? server.retransmit, lastWaitMs: opts.lastWaitMs,
      };
      this.rawPending.set(identifier, pending);
      this.transmitRaw(pending, opts.port ?? server.acctPort);
      this.armRawTimeout(pending, opts.timeoutMs ?? server.timeoutMs, opts.port ?? server.acctPort);
    });
  }

  private transmitRaw(pending: PendingRaw, port: number): void {
    if (pending.server.ip.includes(':')) {
      if (this.host.sendUdpDatagramTo === undefined) return;
      const payload = this.signRaw(pending);
      pending.exchange = {
        ...pending.exchange, request: payload, serverPort: port, length: encodeRadiusPacket(payload).length,
        transmissions: pending.exchange.transmissions + 1, localIp: '::',
      };
      this.host.sendUdpDatagramTo(peerOf(pending.server.ip), port, pending.sourcePort, payload, radiusDatagramBytes(payload));
      return;
    }
    const srcIp = clientSourceAddress(this.host, new IPAddress(pending.server.ip));
    if (!srcIp) return;
    const payload = this.signRaw(pending);
    pending.exchange = {
      ...pending.exchange, request: payload, serverPort: port, length: encodeRadiusPacket(payload).length,
      transmissions: pending.exchange.transmissions + 1, localIp: srcIp.toString(),
    };
    this.host.sendUdpDatagram({
      destination: new IPAddress(pending.server.ip), destinationPort: port, sourcePort: pending.sourcePort,
      payload, payloadBytes: radiusDatagramBytes(payload), source: srcIp,
    });
  }

  private signRaw(pending: PendingRaw): RadiusPacket {
    if (pending.code === 'accounting-request') {
      return withAccountingRequestAuthenticator({
        type: 'radius', code: pending.code, identifier: pending.identifier,
        authenticator: '00'.repeat(16), attributes: pending.attributes,
      }, pending.server.sharedSecret);
    }
    const unsigned: RadiusPacket = {
      type: 'radius', code: pending.code, identifier: pending.identifier, authenticator: pending.requestAuthenticator,
      attributes: [
        attr('message-authenticator', '00'.repeat(16)),
        ...pending.attributes.filter((attribute) => attribute.type !== 'message-authenticator'),
      ],
    };
    return withMessageAuthenticator(unsigned, pending.requestAuthenticator, pending.server.sharedSecret);
  }

  private armRawTimeout(pending: PendingRaw, timeoutMs: number, port: number): void {
    const s = this.getScheduler();
    this.scheduler = s;
    pending.timer = s.setTimeout(() => {
      if (!this.rawPending.has(pending.identifier)) return;
      if (pending.attemptsLeft > 0) {
        pending.attemptsLeft--;
        this.transmitRaw(pending, port);
        this.armRawTimeout(pending, timeoutMs, port);
      } else {
        this.rawPending.delete(pending.identifier);
        pending.resolve(pending.exchange);
      }
    }, pending.attemptsLeft === 0 ? pending.lastWaitMs ?? timeoutMs : timeoutMs);
  }

  private readonly rawPending = new Map<number, PendingRaw>();

  giveUpOn(serverIp: string): void {
    for (const [identifier, pending] of [...this.rawPending]) {
      if (pending.server.ip !== serverIp) continue;
      if (pending.timer !== null) (this.scheduler ?? this.getScheduler()).clear(pending.timer);
      this.rawPending.delete(identifier);
      pending.resolve(pending.exchange);
    }
  }

  handleUdp(_inPort: string, srcIp: PeerAddress, udp: UDPPacket): void {
    if (!this.running) return;
    const payload = udp.payload as RadiusPacket | undefined;
    if (!payload || payload.type !== 'radius') return;
    const raw = this.rawPending.get(payload.identifier);
    if (raw && raw.server.ip === srcIp.toString()) {
      if (raw.code === 'accounting-request' && payload.code !== 'accounting-response') return;
      const requestAuthenticator = raw.exchange.request.authenticator;
      if (!verifyResponseAuthenticator(payload, requestAuthenticator, raw.server.sharedSecret)) return;
      if (!verifyMessageAuthenticator(payload, requestAuthenticator, raw.server.sharedSecret)) return;
      if (raw.timer !== null) (this.scheduler ?? this.getScheduler()).clear(raw.timer);
      this.rawPending.delete(payload.identifier);
      raw.exchange = { ...raw.exchange, reply: payload, replyLength: encodeRadiusPacket(payload).length };
      raw.resolve(raw.exchange);
      return;
    }
    if (payload.code !== 'accounting-response') return;
    const pending = this.pending.get(payload.identifier);
    if (!pending) return;
    if (pending.server.ip !== srcIp.toString()) return;
    if (!verifyResponseAuthenticator(payload, pending.authenticator, pending.server.sharedSecret)) {
      Logger.warn(this.host.id, 'radius:bad-response-authenticator',
        `${this.host.name}: dropped Accounting-Response from ${srcIp} — invalid Response Authenticator`);
      return;
    }
    if (pending.timer !== null) (this.scheduler ?? this.getScheduler()).clear(pending.timer);
    this.pending.delete(payload.identifier);
    const answered = this.counters.phase(pending.server.ip, 'accounting');
    answered.transactionSuccess++;
    answered.lastResponseMs = Math.max(0, Math.round(PathClock.now() - pending.sentAtMs));
    if (pending.record.status === 'start') answered.startResponses++;
    else if (pending.record.status === 'stop') answered.stopResponses++;
    else answered.interimResponses++;
    this.getBus().publish({
      topic: 'radius.packet.received',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        fromIp: srcIp.toString(), code: payload.code, identifier: payload.identifier,
      },
    });
    Logger.info(this.host.id, 'radius:accounting',
      `${this.host.name}: ${pending.record.status} acknowledged for ${pending.record.sessionId} (${pending.record.username})`);
  }

  private send(server: RadiusAcctServerConfig, record: AcctRecord): void {
    const identifier = this.nextIdentifier;
    this.nextIdentifier = (this.nextIdentifier + 1) & 0xff;
    const pending: PendingAcct = {
      identifier, server, record, authenticator: '',
      firstAttemptAt: simulationNowMs(), timer: null, attemptsLeft: server.retransmit,
      transmissions: 0, sentAtMs: 0,
    };
    this.pending.set(identifier, pending);
    this.transmit(pending);
    this.armTimeout(pending);
  }

  private armTimeout(pending: PendingAcct): void {
    const s = this.getScheduler();
    this.scheduler = s;
    pending.timer = s.setTimeout(() => {
      if (!this.pending.has(pending.identifier)) return;
      const silent = this.counters.phase(pending.server.ip, 'accounting');
      silent.timeouts++;
      if (pending.attemptsLeft > 0) {
        pending.attemptsLeft--;
        this.transmit(pending);
        this.armTimeout(pending);
      } else {
        silent.transactionFailure++;
        this.pending.delete(pending.identifier);
        Logger.warn(this.host.id, 'radius:acct-timeout',
          `${this.host.name}: ${pending.record.status} for ${pending.record.sessionId} never acknowledged`);
      }
    }, pending.server.timeoutMs);
  }

  private transmit(pending: PendingAcct): void {
    const overIpv6 = pending.server.ip.includes(':');
    const srcIp = overIpv6 ? null : clientSourceAddress(this.host, new IPAddress(pending.server.ip));
    if (!overIpv6 && !srcIp) return;
    if (overIpv6 && this.host.sendUdpDatagramTo === undefined) return;
    const source6 = ipv6SourceFor(this.host, peerOf(pending.server.ip));
    const record: AcctRecord = {
      ...pending.record, nasIp: srcIp === null ? '' : srcIp.toString(), ...(source6 === null ? {} : { nasIpv6: source6.toString() }),
      delaySec: elapsedSeconds(pending.firstAttemptAt),
    };
    let payload: RadiusPacket = {
      type: 'radius', code: 'accounting-request', identifier: pending.identifier,
      authenticator: '00'.repeat(16),
      attributes: acctAttributesFor(record, this.attributePolicy),
    };
    payload = withAccountingRequestAuthenticator(payload, pending.server.sharedSecret);
    pending.authenticator = payload.authenticator;
    const sourcePort = 49200 + (pending.identifier & 0x3fff);
    this.getBus().publish({
      topic: 'radius.packet.sent',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        destinationIp: pending.server.ip, code: 'accounting-request',
        identifier: pending.identifier, username: pending.record.username,
      },
    });
    const sent = this.counters.phase(pending.server.ip, 'accounting');
    sent.requests++;
    if (pending.transmissions > 0) sent.retransmissions++;
    if (pending.record.status === 'start') sent.starts++;
    else if (pending.record.status === 'stop') sent.stops++;
    else sent.interims++;
    pending.transmissions++;
    pending.sentAtMs = PathClock.now();
    if (srcIp === null) {
      if (source6 !== null && this.host.sendUdpDatagramFrom !== undefined) {
        this.host.sendUdpDatagramFrom(source6, peerOf(pending.server.ip) as IPv6Address, pending.server.acctPort, sourcePort, payload, radiusDatagramBytes(payload));
        return;
      }
      this.host.sendUdpDatagramTo!(peerOf(pending.server.ip), pending.server.acctPort, sourcePort, payload, radiusDatagramBytes(payload));
      return;
    }
    this.host.sendUdpDatagram({
      destination: new IPAddress(pending.server.ip),
      destinationPort: pending.server.acctPort, sourcePort,
      payload, payloadBytes: radiusDatagramBytes(payload),
      source: srcIp,
    });
  }

}

function elapsedSeconds(sinceMs: number): number {
  return Math.max(0, Math.floor((simulationNowMs() - sinceMs) / 1000));
}
