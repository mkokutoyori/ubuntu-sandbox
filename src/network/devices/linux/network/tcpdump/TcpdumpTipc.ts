const TRUNCATED = ' [|tipc]';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const USER_LOW = 0;
const USER_MEDIUM = 1;
const USER_HIGH = 2;
const USER_CRITICAL = 3;
const USER_BROADCAST = 5;
const USER_BUNDLER = 6;
const USER_LINK_PROTOCOL = 7;
const USER_CONNECTION_MANAGER = 8;
const USER_CHANGEOVER = 10;
const USER_NAME_DISTRIBUTOR = 11;
const USER_FRAGMENTER = 12;
const USER_LINK_CONFIG = 13;

const USERS: Readonly<Record<number, string>> = {
  0: 'Low Importance Data payload', 1: 'Medium Importance Data payload', 2: 'High Importance Data payload', 3: 'Critical Importance Data payload',
  5: 'Broadcast Link Protocol internal', 6: 'Message Bundler Protocol internal', 7: 'Link State Protocol internal', 8: 'Connection Manager internal',
  10: 'Link Changeover Protocol internal', 11: 'Name Table Update Protocol internal', 12: 'Message Fragmentation Protocol internal',
  13: 'Neighbor Detection Protocol internal',
};
const MESSAGE_TYPES: Readonly<Record<number, string>> = { 0: 'CONN_MSG', 1: 'MCAST_MSG', 2: 'NAMED_MSG', 3: 'DIRECT_MSG' };
const LINK_CONFIG_TYPES: Readonly<Record<number, string>> = { 0: 'Link request', 1: 'Link response' };

function zone(address: number): number {
  return (address >>> 24) & 0xff;
}

function cluster(address: number): number {
  return (address >>> 12) & 0xfff;
}

function node(address: number): number {
  return address & 0xfff;
}

function dotted(address: number): string {
  return `${zone(address)}.${cluster(address)}.${node(address)}`;
}

export function tipcText(bytes: readonly number[], verbose: number): string {
  let text = '';
  const u32 = (word: number): number => {
    const at = word * 4;
    if (at + 3 >= bytes.length) throw new LongjmpTruncated();
    return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
  };
  const header = (w0: number): { user: number; headerSize: number; messageSize: number; version: number } => ({
    user: (w0 >>> 25) & 0x0f, headerSize: (w0 >>> 21) & 0x0f, messageSize: w0 & 0x1ffff, version: (w0 >>> 29) & 0x07,
  });
  const payload = (): void => {
    const w0 = u32(0);
    const { user, headerSize, messageSize, version } = header(w0);
    const w1 = u32(1);
    const messageType = (w1 >>> 29) & 0x07;
    const previousNode = u32(3);
    const originPort = u32(4);
    const destinationPort = u32(5);
    const tail = `headerlength ${headerSize * 4} bytes, MessageSize ${messageSize} bytes, ${USERS[user] ?? 'unknown'}, messageType ${MESSAGE_TYPES[messageType] ?? 'Unknown'}`;
    if (headerSize <= 6) {
      text += `TIPC v${version}.0 ${dotted(previousNode)}:${originPort} > ${destinationPort}, ${tail}`;
      return;
    }
    const originNode = u32(6);
    const destinationNode = u32(7);
    text += `TIPC v${version}.0 ${dotted(originNode)}:${originPort} > ${dotted(destinationNode)}:${destinationPort}, ${tail}`;
    if (verbose) {
      const broadcastAck = w1 & 0xffff;
      const w2 = u32(2);
      text += `\n\tPrevious Node ${dotted(previousNode)}, Broadcast Ack ${broadcastAck}, Link Ack ${(w2 >>> 16) & 0xffff}, Link Sequence ${w2 & 0xffff}`;
    }
  };
  const internal = (): void => {
    const w0 = u32(0);
    const { user, headerSize, messageSize, version } = header(w0);
    const w1 = u32(1);
    const messageType = (w1 >>> 29) & 0x07;
    const originNode = u32(6);
    const destinationNode = u32(7);
    text += `TIPC v${version}.0 ${dotted(originNode)} > ${dotted(destinationNode)}, headerlength ${headerSize * 4} bytes, MessageSize ${messageSize} bytes, ${USERS[user] ?? 'unknown'}, `
      + `messageType ${MESSAGE_TYPES[messageType] ?? 'Unknown'} (0x${w1.toString(16).padStart(8, '0')})`;
    if (verbose) {
      const sequenceGap = (w1 >>> 16) & 0x1fff;
      const broadcastAck = w1 & 0xffff;
      const w2 = u32(2);
      const previousNode = u32(3);
      const w4 = u32(4);
      const w5 = u32(5);
      const transportSequence = u32(8);
      const w9 = u32(9);
      text += `\n\tPrevious Node ${dotted(previousNode)}, Session No. ${(w5 >>> 16) & 0xffff}, Broadcast Ack ${broadcastAck}, Sequence Gap ${sequenceGap},  `
        + `Broadcast Gap After ${(w2 >>> 16) & 0xffff}, Broadcast Gap To ${w2 & 0xffff}, Last Sent Packet No. ${(w4 >>> 16) & 0xffff}, Next sent Packet No. ${w4 & 0xffff}, `
        + `Transport Sequence ${transportSequence}, msg_count ${(w9 >>> 16) & 0xffff}, Link Tolerance ${w9 & 0xffff}`;
    }
  };
  const linkConfig = (): void => {
    const w0 = u32(0);
    const { user, headerSize, messageSize, version } = header(w0);
    const w1 = u32(1);
    const messageType = (w1 >>> 29) & 0x07;
    const destinationDomain = u32(2);
    const previousNode = u32(3);
    text += `TIPC v${version}.0 ${dotted(previousNode)} > ${dotted(destinationDomain)}, headerlength ${headerSize * 4} bytes, MessageSize ${messageSize} bytes, `
      + `${USERS[user] ?? 'unknown'}, messageType ${LINK_CONFIG_TYPES[messageType] ?? 'Unknown'}`;
    if (verbose) {
      const networkId = u32(4);
      const w5 = u32(5);
      text += `\n\tNodeSignature ${w1 & 0xffff}, network_id ${networkId}, media_id ${w5 & 0xff}`;
    }
  };
  try {
    const user = (u32(0) >>> 25) & 0x0f;
    switch (user) {
      case USER_LOW: case USER_MEDIUM: case USER_HIGH: case USER_CRITICAL: case USER_NAME_DISTRIBUTOR: case USER_CONNECTION_MANAGER:
        payload();
        break;
      case USER_LINK_CONFIG:
        linkConfig();
        break;
      case USER_BROADCAST: case USER_BUNDLER: case USER_LINK_PROTOCOL: case USER_CHANGEOVER: case USER_FRAGMENTER:
        internal();
        break;
      default:
        break;
    }
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
  return text;
}
