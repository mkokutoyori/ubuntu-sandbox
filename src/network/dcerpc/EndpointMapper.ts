import type { TcpSocket, TcpStack } from '@/network/tcp/TcpStack';
import { IPAddress } from '@/network/core/types';
import { PORT_ANY, PortNumber } from '@/network/core/ports/PortNumber';
import { NdrReader, NdrWriter } from './NdrStream';
import { decodeTcpTower, encodeTcpTower, type TcpTower } from './ProtocolTower';
import { NDR_TRANSFER_SYNTAX, RpcContextResult, RpcPduType, encodeRpcPdu, type RpcPdu, type RpcSyntaxId } from './RpcPdu';
import { onRpcPdus, serveRpcInterfaces } from './RpcServer';

export const ENDPOINT_MAPPER_PORT = PortNumber.of(135);

const ENDPOINT_MAPPER_INTERFACE: RpcSyntaxId = { uuid: 'e1af8308-5d1f-11c9-91a4-08002b14a0fa', major: 3, minor: 0 };
const EPT_MAP = 3;
const EPT_S_NOT_REGISTERED = 0x16c9a0d6;
const MAX_TOWERS = 4;
const LOOKUP_HANDLE_LENGTH = 20;
const FIRST_REFERENT = 1;
const SECOND_REFERENT = 2;
const ANY_ADDRESS = '0.0.0.0';

export type EndpointLookup =
  | { readonly outcome: 'mapped'; readonly port: PortNumber }
  | { readonly outcome: 'unavailable' | 'not-registered' | 'call-failed' };

export type EndpointResolver = (interfaceId: RpcSyntaxId) => PortNumber | null;

function writeTower(writer: NdrWriter, tower: TcpTower): void {
  const octets = encodeTcpTower(tower);
  writer.u32(octets.length).u32(octets.length).bytes(octets).align(4);
}

function readTower(reader: NdrReader): TcpTower {
  reader.u32();
  const tower = decodeTcpTower(reader.bytes(reader.u32()));
  reader.align(4);
  return tower;
}

function encodeMapRequest(interfaceId: RpcSyntaxId): Uint8Array {
  const writer = new NdrWriter().u32(FIRST_REFERENT).uuid('00000000-0000-0000-0000-000000000000').u32(SECOND_REFERENT);
  writeTower(writer, { interfaceId, port: ENDPOINT_MAPPER_PORT, address: new IPAddress(ANY_ADDRESS) });
  return writer.bytes(new Uint8Array(LOOKUP_HANDLE_LENGTH)).u32(MAX_TOWERS).finish();
}

function decodeMapRequest(stub: Uint8Array): RpcSyntaxId {
  const reader = new NdrReader(stub);
  if (reader.u32() !== 0) reader.uuid();
  reader.u32();
  return readTower(reader).interfaceId;
}

function encodeMapResponse(tower: TcpTower | null): Uint8Array {
  const count = tower === null ? 0 : 1;
  const writer = new NdrWriter().bytes(new Uint8Array(LOOKUP_HANDLE_LENGTH)).u32(count).u32(MAX_TOWERS).u32(0).u32(count);
  if (tower !== null) writeTower(writer.u32(FIRST_REFERENT), tower);
  return writer.u32(tower === null ? EPT_S_NOT_REGISTERED : 0).finish();
}

export function decodeMapResponse(stub: Uint8Array): EndpointLookup {
  const reader = new NdrReader(stub);
  reader.bytes(LOOKUP_HANDLE_LENGTH);
  if (reader.u32() === 0) return { outcome: 'not-registered' };
  reader.bytes(12);
  const returned = reader.u32();
  if (returned === 0) return { outcome: 'not-registered' };
  const { port } = readTower(reader);
  return port.value === PORT_ANY ? { outcome: 'not-registered' } : { outcome: 'mapped', port };
}

export function serveEndpointMapper(socket: TcpSocket, resolve: EndpointResolver): void {
  const address = new IPAddress(IPAddress.isValid(socket.localIp) ? socket.localIp : ANY_ADDRESS);
  serveRpcInterfaces(socket, [{
    id: ENDPOINT_MAPPER_INTERFACE,
    call: (operation, stub) => {
      if (operation !== EPT_MAP) return null;
      const interfaceId = decodeMapRequest(stub);
      const port = resolve(interfaceId);
      return encodeMapResponse(port === null ? null : { interfaceId, port, address });
    },
  }]);
}

export function mapEndpoint(tcpStack: TcpStack, address: string, interfaceId: RpcSyntaxId): EndpointLookup {
  const socket = tcpStack.connectNow(address, ENDPOINT_MAPPER_PORT.value);
  if (socket === null) return { outcome: 'unavailable' };
  const answers: RpcPdu[] = [];
  const unsubscribe = onRpcPdus(socket, (pdu) => { answers.push(pdu); });
  const call = (pdu: RpcPdu): RpcPdu | undefined => {
    socket.send(encodeRpcPdu(pdu));
    return answers.shift();
  };
  const bound = call({
    type: RpcPduType.BIND, callId: 1, abstractSyntax: ENDPOINT_MAPPER_INTERFACE, transferSyntax: NDR_TRANSFER_SYNTAX,
  });
  const mapped = bound?.type === RpcPduType.BIND_ACK && bound.result === RpcContextResult.ACCEPTANCE
    ? call({ type: RpcPduType.REQUEST, callId: 2, operation: EPT_MAP, stub: encodeMapRequest(interfaceId) })
    : undefined;
  unsubscribe();
  socket.close();
  if (mapped?.type !== RpcPduType.RESPONSE) return { outcome: 'call-failed' };
  return decodeMapResponse(mapped.stub);
}
