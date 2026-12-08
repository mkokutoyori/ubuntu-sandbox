import { ipv6Text } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export const AODV_PORT = 654;

const TRUNCATED = ' [|aodv]';
const EXTENSION_HEADER_BYTES = 2;
const HELLO_BYTES = 6;
const RERR_HEADER_BYTES = 4;
const EXTENSION_HELLO = 1;

const FLAG_JOIN = 0x80;
const FLAG_REPAIR = 0x40;
const FLAG_GRATUITOUS = 0x20;
const FLAG_DESTINATION_ONLY = 0x10;
const FLAG_UNKNOWN_SEQUENCE = 0x08;
const REPLY_REPAIR = 0x80;
const REPLY_ACKNOWLEDGEMENT = 0x40;
const REPLY_PREFIX_MASK = 0x1f;
const ERROR_NO_DELETE = 0x80;

const REQUEST = 1;
const REPLY = 2;
const ERROR = 3;
const REPLY_ACK = 4;
const DRAFT_REQUEST = 16;
const DRAFT_REPLY = 17;
const DRAFT_ERROR = 18;
const DRAFT_REPLY_ACK = 19;

interface Shape {
  readonly address: number;
  readonly request: number;
  readonly reply: number;
  readonly unreachable: number;
}

const IPV4: Shape = { address: 4, request: 24, reply: 20, unreachable: 8 };
const IPV6: Shape = { address: 16, request: 48, reply: 44, unreachable: 20 };

export function aodvText(bytes: readonly number[], length: number, isIpv6: boolean, host: (address: string) => string): string {
  let text = '';
  const byteAt = (index: number): number => {
    if (index >= bytes.length) throw new LongjmpTruncated();
    return bytes[index];
  };
  const u32 = (index: number): number => ((byteAt(index) << 24) | (byteAt(index + 1) << 16) | (byteAt(index + 2) << 8) | byteAt(index + 3)) >>> 0;
  const need = (index: number, count: number): void => {
    if (index + count > bytes.length) throw new Truncated();
  };
  const address = (index: number, version: 4 | 6): string => {
    if (version === 4) return host(`${byteAt(index)}.${byteAt(index + 1)}.${byteAt(index + 2)}.${byteAt(index + 3)}`);
    need(index, 16);
    return host(ipv6Text(bytes, index));
  };
  const hex8 = (value: number): string => value.toString(16).padStart(8, '0');
  const extension = (at: number, remaining: number): void => {
    need(at, EXTENSION_HEADER_BYTES);
    if (byteAt(at) === EXTENSION_HELLO) {
      need(at, HELLO_BYTES);
      if (remaining < HELLO_BYTES) throw new Truncated();
      if (byteAt(at + 1) < 4) text += `\n\text HELLO - bad length ${byteAt(at + 1)}`;
      else text += `\n\text HELLO ${u32(at + 2)} ms`;
    } else text += `\n\text ${byteAt(at)} ${byteAt(at + 1)}`;
  };
  const request = (shape: Shape | 'draft', version: 4 | 6, prefix: string): void => {
    const size = shape === 'draft' ? IPV6.request : shape.request;
    need(0, size);
    if (length < size) throw new Truncated();
    const type = byteAt(0);
    const draft = shape === 'draft';
    const addressStart = draft ? 16 : 8;
    const destinationSequence = draft ? 8 : 8 + (version === 4 ? 4 : 16);
    const originatorAddress = draft ? 16 + 16 : 8 + (version === 4 ? 4 : 16) + 4;
    const originatorSequence = draft ? 12 : originatorAddress + (version === 4 ? 4 : 16);
    const destination = address(addressStart, version);
    const originator = address(originatorAddress, version);
    text += ` ${prefix}rreq ${length} ${type & FLAG_JOIN ? '[J]' : ''}${type & FLAG_REPAIR ? '[R]' : ''}${type & FLAG_GRATUITOUS ? '[G]' : ''}`
      + `${type & FLAG_DESTINATION_ONLY ? '[D]' : ''}${type & FLAG_UNKNOWN_SEQUENCE ? '[U] ' : ' '}hops ${byteAt(3)} id 0x${hex8(u32(4))}`
      + `\n\tdst ${destination} seq ${u32(destinationSequence)} src ${originator} seq ${u32(originatorSequence)}`;
    const rest = length - size;
    if (rest >= EXTENSION_HEADER_BYTES) extension(size, rest);
  };
  const reply = (shape: Shape | 'draft', version: 4 | 6, prefix: string): void => {
    const size = shape === 'draft' ? IPV6.reply : shape.reply;
    need(0, size);
    if (length < size) throw new Truncated();
    const type = byteAt(0);
    const draft = shape === 'draft';
    const destinationAt = draft ? 8 : 4;
    const addressBytes = version === 4 ? 4 : 16;
    const destinationSequence = draft ? 4 : destinationAt + addressBytes;
    const originatorAt = draft ? 8 + 16 : destinationSequence + 4;
    const lifetimeAt = originatorAt + addressBytes;
    const destination = address(destinationAt, version);
    const originator = address(originatorAt, version);
    text += ` ${prefix}rrep ${length} ${type & REPLY_REPAIR ? '[R]' : ''}${type & REPLY_ACKNOWLEDGEMENT ? '[A] ' : ' '}prefix ${byteAt(2) & REPLY_PREFIX_MASK} hops ${byteAt(3)}`
      + `\n\tdst ${destination} dseq ${u32(destinationSequence)} src ${originator} ${u32(lifetimeAt)} ms`;
    const rest = length - size;
    if (rest >= EXTENSION_HEADER_BYTES) extension(size, rest);
  };
  const failure = (version: 4 | 6, unreachable: number): void => {
    need(0, RERR_HEADER_BYTES);
    if (length < RERR_HEADER_BYTES) throw new Truncated();
    text += ` rerr ${byteAt(1) & ERROR_NO_DELETE ? '[D]' : ''} [items ${byteAt(3)}] [${length}]:`;
    let rest = length - RERR_HEADER_BYTES;
    let at = RERR_HEADER_BYTES;
    for (let count = byteAt(3); count !== 0; count--) {
      need(at, unreachable);
      if (rest < unreachable) throw new Truncated();
      text += ` {${address(at, version)}}(${u32(at + (version === 4 ? 4 : 16))})`;
      at += unreachable;
      rest -= unreachable;
    }
  };
  try {
    const type = byteAt(0);
    text += ' aodv';
    switch (type) {
      case REQUEST: request(isIpv6 ? IPV6 : IPV4, isIpv6 ? 6 : 4, isIpv6 ? 'v6 ' : ''); break;
      case REPLY: reply(isIpv6 ? IPV6 : IPV4, isIpv6 ? 6 : 4, ''); break;
      case ERROR: failure(isIpv6 ? 6 : 4, isIpv6 ? IPV6.unreachable : IPV4.unreachable); break;
      case REPLY_ACK: case DRAFT_REPLY_ACK: text += ` rrep-ack ${length}`; break;
      case DRAFT_REQUEST: request('draft', 6, ''); break;
      case DRAFT_REPLY: reply('draft', 6, ''); break;
      case DRAFT_ERROR: failure(6, IPV6.unreachable); break;
      default: text += ` type ${type} ${length}`;
    }
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
  return text;
}
