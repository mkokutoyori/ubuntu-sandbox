import { IPAddress } from '@/network/core/types';
import { PortNumber } from '@/network/core/ports/PortNumber';
import { NdrError, NdrReader, NdrWriter } from './NdrStream';
import { NDR_TRANSFER_SYNTAX, type RpcSyntaxId } from './RpcPdu';

const UUID_DERIVED = 0x0d;
const RPC_CONNECTION_ORIENTED = 0x0b;
const DOD_TCP = 0x07;
const DOD_IP = 0x09;
const TCP_TOWER_FLOORS = 5;

export interface TcpTower {
  readonly interfaceId: RpcSyntaxId;
  readonly port: PortNumber;
  readonly address: IPAddress;
}

function floor(writer: NdrWriter, identifier: Uint8Array, related: Uint8Array): void {
  writer.u16(identifier.length).bytes(identifier).u16(related.length).bytes(related);
}

function syntaxFloor(writer: NdrWriter, syntax: RpcSyntaxId): void {
  floor(writer, new NdrWriter().u8(UUID_DERIVED).uuid(syntax.uuid).u16(syntax.major).finish(), new NdrWriter().u16(syntax.minor).finish());
}

export function encodeTcpTower(tower: TcpTower): Uint8Array {
  const writer = new NdrWriter().u16(TCP_TOWER_FLOORS);
  syntaxFloor(writer, tower.interfaceId);
  syntaxFloor(writer, NDR_TRANSFER_SYNTAX);
  floor(writer, Uint8Array.of(RPC_CONNECTION_ORIENTED), new NdrWriter().u16(0).finish());
  floor(writer, Uint8Array.of(DOD_TCP), Uint8Array.of(tower.port.value >>> 8, tower.port.value & 0xff));
  floor(writer, Uint8Array.of(DOD_IP), Uint8Array.from(tower.address.getOctets()));
  return writer.finish();
}

interface TowerFloor { readonly identifier: Uint8Array; readonly related: Uint8Array }

function interfaceOf(first: TowerFloor): RpcSyntaxId {
  const identifier = new NdrReader(first.identifier);
  if (identifier.u8() !== UUID_DERIVED) throw new NdrError('the first floor names no interface');
  return { uuid: identifier.uuid(), major: identifier.u16(), minor: new NdrReader(first.related).u16() };
}

export function decodeTcpTower(data: Uint8Array): TcpTower {
  const reader = new NdrReader(data);
  const floors = Array.from({ length: reader.u16() }, (): TowerFloor => ({
    identifier: reader.bytes(reader.u16()), related: reader.bytes(reader.u16()),
  }));
  const [first, , , transport, network] = floors;
  if (floors.length !== TCP_TOWER_FLOORS || transport.identifier[0] !== DOD_TCP || network.identifier[0] !== DOD_IP) {
    throw new NdrError('not an ncacn_ip_tcp tower');
  }
  return {
    interfaceId: interfaceOf(first),
    port: PortNumber.of((transport.related[0] << 8) | transport.related[1]),
    address: new IPAddress([...network.related].join('.')),
  };
}
