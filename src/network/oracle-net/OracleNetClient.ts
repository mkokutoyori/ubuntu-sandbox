import { ORACLE_ERRORS, TNS_ERRORS } from '@/database/oracle/OracleConfig';
import { IPAddress } from '@/network/core/types';
import type { PortNumber } from '@/network/core/ports/PortNumber';
import {
  NsPacketType, NS_MAX_TDU_SIZE, NS_NT_PROTO_CHARACTERISTICS, NS_LINE_TURNAROUND,
  NS_SDU_SIZE, NS_SERVICE_OPTIONS, NS_VERSION_19C, NS_VERSION_COMPATIBLE,
  decodeAccept, decodeRefuse, encodeConnect,
  readNsHeader,
} from './wire/NsPacket';
import type { OracleNetServerIdentity } from './wire/OracleNetCall';
import { NsDataAssembler, NsPacketStream, encodeDataPackets } from './wire/NsStream';
import { renderAdministrationDescriptor, renderConnectDescriptor, renderPingDescriptor, type AdministrationCommand, type ConnectDescriptorRequest } from './wire/ConnectDescriptor';

export interface OracleNetTransportSocket {
  readonly everEstablished: boolean;
  send(data: unknown): void;
  close(): void;
  onData(handler: (data: unknown) => void): () => void;
}

export interface OracleNetTransport {
  connect(ip: IPAddress, port: number): OracleNetTransportSocket | null;
}

export type OracleNetHandshake =
  | { readonly ok: true; readonly session: OracleNetSession }
  | { readonly ok: false; readonly error: string };

function readRefusalText(refuseData: string): string {
  return /\(\s*TEXT\s*=\s*([^)]*)\)/i.exec(refuseData)?.[1]?.trim()
    ?? 'ORA-12500: TNS:listener failed to start a dedicated server process';
}

export class OracleNetSession {
  private readonly assembler = new NsDataAssembler();
  private readonly answers: Uint8Array[] = [];
  private closed = false;
  server: OracleNetServerIdentity | null = null;

  constructor(
    private readonly socket: OracleNetTransportSocket,
    private readonly stream: NsPacketStream,
    private readonly sduSize: number,
    early: readonly Uint8Array[],
  ) {
    this.receive(early);
    this.socket.onData((data) => this.receive(this.stream.push(data)));
  }

  private receive(packets: readonly Uint8Array[]): void {
    for (const packet of packets) {
      if (readNsHeader(packet)?.type !== NsPacketType.Data) continue;
      const answer = this.assembler.accept(packet);
      if (answer !== null) this.answers.push(answer);
    }
  }

  call(request: Uint8Array): Uint8Array | null {
    if (this.closed) return null;
    for (const packet of encodeDataPackets(request, this.sduSize)) this.socket.send(packet);
    return this.answers.shift() ?? null;
  }

  isOpen(): boolean { return !this.closed; }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.socket.close();
  }
}

type PresentedConnect =
  | { readonly error: string }
  | { readonly socket: OracleNetTransportSocket; readonly stream: NsPacketStream; readonly frames: Uint8Array[] };

export class OracleNetClient {
  constructor(private readonly transport: OracleNetTransport) {}

  ping(ip: IPAddress, port: PortNumber): string | null {
    const opened = this.present(ip, port, renderPingDescriptor({ host: ip.toString(), port: port.value }));
    if ('error' in opened) return opened.error;
    opened.socket.close();
    const answer = opened.frames.find((packet) => readNsHeader(packet)?.type === NsPacketType.Refuse);
    return answer !== undefined && decodeRefuse(answer)?.refuseData.includes('(ERR=0)') === true ? null : ORACLE_ERRORS.ORA_12547;
  }

  administer(ip: IPAddress, port: PortNumber, command: AdministrationCommand): string {
    const opened = this.present(ip, port, renderAdministrationDescriptor({ host: ip.toString(), port: port.value }, command));
    if ('error' in opened) return opened.error;
    opened.socket.close();
    const answer = opened.frames.find((packet) => readNsHeader(packet)?.type === NsPacketType.Refuse);
    return answer === undefined ? TNS_ERRORS.TNS_12547 : readRefusalText(decodeRefuse(answer)?.refuseData ?? '');
  }

  connect(
    ip: IPAddress,
    port: PortNumber,
    request: ConnectDescriptorRequest,
  ): OracleNetHandshake {
    const opened = this.present(ip, port, renderConnectDescriptor(request));
    if ('error' in opened) return { ok: false, error: opened.error };
    const { socket, stream, frames } = opened;

    const refuse = frames.find((p) => readNsHeader(p)?.type === NsPacketType.Refuse);
    if (refuse) {
      socket.close();
      const body = decodeRefuse(refuse);
      return { ok: false, error: readRefusalText(body?.refuseData ?? '') };
    }

    const accept = frames.find((p) => readNsHeader(p)?.type === NsPacketType.Accept);
    const accepted = accept ? decodeAccept(accept) : null;
    if (!accepted) {
      socket.close();
      return { ok: false, error: ORACLE_ERRORS.ORA_12547 };
    }
    return { ok: true, session: new OracleNetSession(socket, stream, accepted.sduSize, frames) };
  }

  private present(ip: IPAddress, port: PortNumber, connectData: string): PresentedConnect {
    const socket = this.transport.connect(ip, port.value);
    if (!socket) return { error: ORACLE_ERRORS.ORA_12541 };
    if (!socket.everEstablished) {
      socket.close();
      return { error: ORACLE_ERRORS.ORA_12541 };
    }

    const stream = new NsPacketStream();
    const frames: Uint8Array[] = [];
    const stop = socket.onData((data) => { frames.push(...stream.push(data)); });

    socket.send(encodeConnect({
      version: NS_VERSION_19C,
      compatibleVersion: NS_VERSION_COMPATIBLE,
      serviceOptions: NS_SERVICE_OPTIONS,
      sduSize: NS_SDU_SIZE,
      maxTduSize: NS_MAX_TDU_SIZE,
      ntProtoCharacteristics: NS_NT_PROTO_CHARACTERISTICS,
      lineTurnaround: NS_LINE_TURNAROUND,
      connectData,
    }));
    stop();
    return { socket, stream, frames };
  }
}
