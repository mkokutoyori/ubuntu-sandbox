import { IPAddress } from '@/network/core/types';
import type { PortNumber } from '@/network/core/ports/PortNumber';
import {
  NsPacketType, NS_MAX_TDU_SIZE, NS_NT_PROTO_CHARACTERISTICS, NS_LINE_TURNAROUND,
  NS_SDU_SIZE, NS_SERVICE_OPTIONS, NS_VERSION_19C, NS_VERSION_COMPATIBLE,
  decodeAccept, decodeRefuse, encodeConnect,
  readNsHeader,
} from './wire/NsPacket';
import { NsDataAssembler, NsPacketStream, encodeDataPackets } from './wire/NsStream';
import { renderConnectDescriptor, type ConnectDescriptorRequest } from './wire/ConnectDescriptor';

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

export class OracleNetClient {
  constructor(private readonly transport: OracleNetTransport) {}

  connect(
    ip: IPAddress,
    port: PortNumber,
    request: ConnectDescriptorRequest,
  ): OracleNetHandshake {
    const socket = this.transport.connect(ip, port.value);
    if (!socket) return { ok: false, error: 'ORA-12541: TNS:no listener' };
    if (!socket.everEstablished) {
      socket.close();
      return { ok: false, error: 'ORA-12541: TNS:no listener' };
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
      connectData: renderConnectDescriptor(request),
    }));
    stop();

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
      return { ok: false, error: 'ORA-12547: TNS:lost contact' };
    }
    return { ok: true, session: new OracleNetSession(socket, stream, accepted.sduSize, frames) };
  }
}
