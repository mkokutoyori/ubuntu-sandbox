import { getDefaultScheduler } from '@/events/Scheduler';
import { TimerSet } from '@/events/TimerSet';
import { ORACLE_ERRORS, TNS_ERRORS } from '@/database/oracle/OracleConfig';
import type { ListenerControl } from '@/database/oracle/listener/ListenerControl';
import {
  NsConnectFlag, NsPacketType, NsRefuseReason, NS_SDU_SIZE, NS_MAX_TDU_SIZE, NS_SERVICE_OPTIONS,
  NS_VERSION_19C, decodeConnect, encodeAccept, encodeRefuse,
  readNsHeader,
} from './wire/NsPacket';
import { NsDataAssembler, NsPacketStream, encodeDataPackets } from './wire/NsStream';
import { isNativeServicesPacket } from './native/NativeServicesPacket';
import { NativeServerNegotiation } from './native/NativeNegotiation';
import type { NativeChannel, NativeServicesInUse } from './native/NativeChannel';
import { wantsNegotiation } from './native/NativeServiceOffer';
import { administrationCommand, asksForPing, findBalancedGroups, pingAccepted, parseConnectDescriptor } from './wire/ConnectDescriptor';

export interface OracleNetPeer {
  readonly remoteIp: string;
  readonly remotePort: number;
}

export interface OracleNetCallContext {
  readonly peer: OracleNetPeer;
  readonly service: string;
  readonly programName?: string;
  readonly hostName?: string;
  readonly userName?: string;
  readonly networkServices?: NativeServicesInUse;
  readonly overTls?: boolean;
}

export interface OracleNetCallHandler {
  handleCall(request: Uint8Array, context: OracleNetCallContext): Uint8Array | null;
  connectionClosed?(context: OracleNetCallContext): void;
}

export interface OracleNetSocket extends OracleNetPeer {
  readonly encrypted?: boolean;
  send(data: unknown): void;
  close(): void;
  reset?(): void;
  onData(handler: (data: unknown) => void): () => void;
  onClose(handler: (reason: unknown) => void): () => void;
}

const ACCEPT_DATA = '';
const UNAUTHENTICATED = 1189;

class OracleNetConnection {
  private readonly stream = new NsPacketStream();
  private readonly assembler = new NsDataAssembler();
  private sduSize = NS_SDU_SIZE;
  private context: OracleNetCallContext | null = null;
  private sawConnect = false;
  private negotiation: NativeServerNegotiation | null = null;
  private channel: NativeChannel | null = null;
  private expectsServices = false;
  private readonly timers = new TimerSet(getDefaultScheduler);

  constructor(
    private readonly socket: OracleNetSocket,
    private readonly listener: ListenerControl,
    private readonly handler: OracleNetCallHandler | null,
  ) {}

  attach(): void {
    if (!this.listener.admits(this.socket.remoteIp)) {
      this.listener.recordRejectedNode(this.socket.remoteIp);
      if (this.socket.reset === undefined) this.socket.close();
      else this.socket.reset();
      return;
    }
    this.limitWaitForRequest();
    this.socket.onData((data) => this.receive(data));
    this.socket.onClose(() => {
      this.timers.clearAll();
      if (!this.sawConnect) this.listener.recordScanAttempt(this.socket.remoteIp, 'syn-probe');
      if (this.context !== null) this.handler?.connectionClosed?.(this.context);
    });
  }

  private limitWaitForRequest(): void {
    const seconds = Number(this.listener.setting('inbound_connect_timeout'));
    if (seconds <= 0) return;
    this.timers.setTimeout(() => {
      this.listener.recordTimedOutConnection({ address: this.socket.remoteIp, port: this.socket.remotePort });
      this.socket.close();
    }, seconds * 1000);
  }

  private receive(data: unknown): void {
    for (const packet of this.stream.push(data)) this.dispatch(packet);
  }

  private dispatch(packet: Uint8Array): void {
    const header = readNsHeader(packet);
    if (!header) return;
    if (header.type === NsPacketType.Connect) { this.onConnect(packet); return; }
    if (header.type === NsPacketType.Data) { this.onData(packet); return; }
  }

  private onConnect(packet: Uint8Array): void {
    this.sawConnect = true;
    this.timers.clearAll();
    const body = decodeConnect(packet);
    if (!body) {
      this.refuse(NsRefuseReason.System, ORACLE_ERRORS.ORA_12547);
      return;
    }
    if (asksForPing(body.connectData)) {
      this.answerPing();
      return;
    }
    const administration = administrationCommand(body.connectData);
    if (administration !== null) {
      this.listener.recordCommand(administration.command, UNAUTHENTICATED, administration.hostName, TNS_ERRORS.TNS_01189, [], administration.listener);
      this.refuse(NsRefuseReason.User, TNS_ERRORS.TNS_01189);
      return;
    }
    const descriptor = parseConnectDescriptor(body.connectData);
    const service = descriptor?.service
      ?? body.connectData.replace(/.*SERVICE_NAME\s*=\s*([^)\s]+).*/is, '$1').toUpperCase();
    const outcome = this.listener.attemptConnect(service, {
      address: this.socket.remoteIp, port: this.socket.remotePort, connectData: findBalancedGroups(body.connectData, 'CONNECT_DATA')[0]?.replace(/^\s*CONNECT_DATA\s*=\s*/i, ''),
    });
    if (outcome.ok === false) {
      this.refuse(NsRefuseReason.User, outcome.error);
      return;
    }
    this.context = {
      peer: { remoteIp: this.socket.remoteIp, remotePort: this.socket.remotePort },
      service,
      programName: descriptor?.programName,
      hostName: descriptor?.hostName,
      userName: descriptor?.userName,
      ...(this.socket.encrypted === true ? { overTls: true } : {}),
    };
    this.sduSize = Math.min(body.sduSize, NS_SDU_SIZE);
    const offered = this.listener.nativeServices();
    this.negotiation = null;
    this.expectsServices = true;
    this.socket.send(encodeAccept({
      version: Math.min(body.version, NS_VERSION_19C),
      serviceOptions: NS_SERVICE_OPTIONS,
      sduSize: this.sduSize,
      maxTduSize: Math.min(body.maxTduSize, NS_MAX_TDU_SIZE),
      connectFlags: wantsNegotiation(offered) ? NsConnectFlag.ServicesWanted : NsConnectFlag.ServicesDisabled,
      acceptData: ACCEPT_DATA,
    }));
  }

  private onData(packet: Uint8Array): void {
    if (!this.context) {
      this.refuse(NsRefuseReason.System, ORACLE_ERRORS.ORA_12547);
      return;
    }
    const request = this.assembler.accept(packet);
    if (this.assembler.tampered) {
      this.socket.close();
      return;
    }
    if (request === null || this.negotiatesServices(request)) return;
    const answer = this.handler?.handleCall(request, this.context) ?? null;
    if (answer === null) return;
    for (const part of encodeDataPackets(answer, this.sduSize, this.channel)) this.socket.send(part);
  }

  private negotiatesServices(request: Uint8Array): boolean {
    if (!this.expectsServices) return false;
    if (this.negotiation !== null) {
      this.expectsServices = false;
      this.protectWith(this.negotiation.complete(request));
      return true;
    }
    const offered = this.listener.nativeServices();
    if ('fault' in offered || (this.socket.encrypted === true && offered.offer.encryption.level === 'REQUIRED')) {
      if (!isNativeServicesPacket(request)) return false;
      this.socket.close();
      return true;
    }
    const negotiation = new NativeServerNegotiation(offered.offer);
    const answer = negotiation.answer(request);
    if (answer === null) {
      this.expectsServices = false;
      return false;
    }
    for (const part of encodeDataPackets(answer.reply, this.sduSize)) this.socket.send(part);
    if (answer.settled === 'REFUSED') this.socket.close();
    if (answer.settled === 'AWAITING_KEY') this.negotiation = negotiation;
    else this.expectsServices = false;
    return true;
  }

  private protectWith(channel: NativeChannel | null): void {
    if (channel === null || this.context === null) {
      this.socket.close();
      return;
    }
    this.channel = channel;
    this.assembler.protectWith(channel);
    this.context = { ...this.context, networkServices: channel.services };
  }

  private answerPing(): void {
    this.listener.recordPing();
    this.socket.send(encodeRefuse({
      userReason: NsRefuseReason.None, systemReason: NsRefuseReason.None, refuseData: `(DESCRIPTION=${pingAccepted(this.listener.alias)})`,
    }));
    this.socket.close();
  }

  private refuse(reason: NsRefuseReason, text: string): void {
    this.socket.send(encodeRefuse({
      userReason: reason,
      systemReason: NsRefuseReason.None,
      refuseData: `(DESCRIPTION=(ERR=${errorNumber(text)})(ERROR_STACK=(ERROR=(CODE=${errorNumber(text)})(EMFI=4)))(TEXT=${text}))`,
    }));
    this.socket.close();
  }
}

function errorNumber(text: string): number {
  const match = /(?:ORA|TNS)-(\d+)/.exec(text);
  return match ? Number.parseInt(match[1], 10) : 12500;
}

export class OracleNetService {
  private handler: OracleNetCallHandler | null = null;

  constructor(private readonly listener: ListenerControl) {}

  setCallHandler(handler: OracleNetCallHandler | null): void {
    this.handler = handler;
  }

  accept(socket: OracleNetSocket): void {
    new OracleNetConnection(socket, this.listener, this.handler).attach();
  }
}
