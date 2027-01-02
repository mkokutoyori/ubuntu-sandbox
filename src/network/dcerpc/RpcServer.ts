import type { TcpSocket } from '@/network/tcp/TcpStack';
import { RpcContextResult, RpcPduStream, RpcPduType, encodeRpcPdu, sameSyntax, type RpcPdu, type RpcSyntaxId } from './RpcPdu';

const NCA_S_OP_RNG_ERROR = 0x1c010002;

export interface RpcInterface {
  readonly id: RpcSyntaxId;
  readonly call: (operation: number, stub: Uint8Array) => Uint8Array | null;
}

export function onRpcPdus(socket: TcpSocket, handle: (pdu: RpcPdu) => void): () => void {
  const stream = new RpcPduStream();
  return socket.onData((data) => {
    try {
      const chunk = data instanceof Uint8Array ? data : new TextEncoder().encode(String(data));
      for (const pdu of stream.push(chunk)) handle(pdu);
    } catch {
      socket.close();
    }
  });
}

export function serveRpcInterfaces(socket: TcpSocket, offered: readonly RpcInterface[]): void {
  let bound: RpcInterface | undefined;
  onRpcPdus(socket, (pdu) => {
    if (pdu.type === RpcPduType.BIND) {
      bound = offered.find((candidate) => sameSyntax(candidate.id, pdu.abstractSyntax));
      socket.send(encodeRpcPdu({
        type: RpcPduType.BIND_ACK, callId: pdu.callId, secondaryAddress: String(socket.localPort),
        result: bound === undefined ? RpcContextResult.PROVIDER_REJECTION : RpcContextResult.ACCEPTANCE,
      }));
    } else if (pdu.type === RpcPduType.REQUEST) {
      const stub = bound?.call(pdu.operation, pdu.stub) ?? null;
      socket.send(encodeRpcPdu(stub === null
        ? { type: RpcPduType.FAULT, callId: pdu.callId, status: NCA_S_OP_RNG_ERROR }
        : { type: RpcPduType.RESPONSE, callId: pdu.callId, stub }));
    }
  });
}
