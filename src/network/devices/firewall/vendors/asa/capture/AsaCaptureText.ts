import { MACAddress } from '@/network/core/types';
import type { StoredFrame } from '@/network/capture/EmbeddedCapture';
import { hexGroups, hexRows } from '@/network/capture/HexDump';
import type { CaptureFrame, CaptureTcpFlags } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { icmpText } from '@/network/devices/linux/network/tcpdump/TcpdumpIcmp';
import { tcpOptionsText } from '@/network/devices/linux/network/tcpdump/TcpdumpTcpOptions';

const FLAG_LETTERS: readonly (readonly [keyof CaptureTcpFlags, string])[] = [['syn', 'S'], ['fin', 'F'], ['rst', 'R'], ['psh', 'P']];
const ABSOLUTE_SEQUENCES = { reverse: false, sequence: 0, acknowledgement: 0 };
const HEADER_GAP = '       ';
const DETAIL_INDENT = '      ';

export interface PacketTextOptions { readonly detail: boolean; readonly dump: boolean }

export function packetText({ frame, note }: StoredFrame, number: number, { detail, dump }: PacketTextOptions): string {
  const head = `${String(number).padStart(4)}: ${timeOfDay(frame)}`;
  const body = `${bodyOf(frame, detail)}${detail && frame.ttl !== undefined ? ` (${(frame.ipFlags ?? 0) & 2 ? 'DF) (' : ''}ttl ${frame.ttl}, id ${frame.ipId ?? 0})` : ''}${note === undefined ? '' : ` ${note}`}`;
  const lines = detail
    ? [`${head} ${linkHeader(frame)}`, `${DETAIL_INDENT}${body}`] : [`${head}${HEADER_GAP}${body}`];
  return [...lines, ...(dump ? dumpLines(frame) : [])].join('\n');
}

function timeOfDay(frame: CaptureFrame): string {
  const micros = frame.atMicros ?? frame.at.getTime() * 1000;
  return `${new Date(Math.floor(micros / 1000)).toISOString().slice(11, 19)}.${String(micros % 1_000_000).padStart(6, '0')}`;
}

function linkHeader(frame: CaptureFrame): string {
  const dotted = (mac: string): string => MACAddress.tryParse(mac)?.toCiscoString() ?? mac;
  return `${dotted(frame.srcMac)} ${dotted(frame.dstMac)} 0x${frame.etherType.toString(16).padStart(4, '0')} Length: ${frame.length}`;
}

function bodyOf(frame: CaptureFrame, detail: boolean): string {
  const vlan = frame.vlanId === undefined ? '' : `802.1Q vlan#${frame.vlanId} P${frame.vlanPriority ?? 0} `;
  if (frame.l3 === 'arp') {
    return vlan + (frame.arpOp === 'reply' ? `arp reply ${frame.arpSenderIp} is-at ${frame.arpSenderMac}` : `arp who-has ${frame.arpTargetIp} tell ${frame.arpSenderIp}`);
  }
  if (frame.srcIp === undefined || frame.dstIp === undefined) return `${vlan}${linkHeader(frame)}: ${hexGroups(frame.raw.slice(frame.rawLinkOffset), 2, ' ')}`;
  const end = (address: string, port: number | undefined): string => (port === undefined ? address : `${address}.${port}`);
  const ends = `${vlan}${end(frame.srcIp, frame.srcPort)} > ${end(frame.dstIp, frame.dstPort)}: `;
  if (frame.l4 === 'tcp') return ends + tcpBody(frame, detail);
  if (frame.l4 === 'udp') return `${ends}${detail && frame.udpChecksumOk === true ? '[udp sum ok] ' : ''}udp ${frame.payloadLength ?? 0}`;
  if (frame.l4 === 'icmp') return `${ends}icmp: ${icmpBody(frame)}`;
  return `${ends} ip-proto-${frame.ipProtocol ?? 0}, length ${(frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? 0)}`;
}

function tcpBody(frame: CaptureFrame, detail: boolean): string {
  const flags = frame.tcpFlags;
  const letters = FLAG_LETTERS.filter(([flag]) => flags?.[flag] === true).map(([, letter]) => letter).join('');
  const bytes = frame.payloadLength ?? 0;
  const sequence = frame.tcpSeq ?? 0;
  const numbered = bytes > 0 || flags?.syn === true || flags?.fin === true || flags?.rst === true;
  const options = transportBytes(frame).length < 20 ? '' : tcpOptionsText(transportBytes(frame), ABSOLUTE_SEQUENCES).text;
  return [
    letters === '' ? '.' : letters,
    ...(detail && frame.tcpChecksumOk === true ? ['[tcp sum ok]'] : []),
    ...(numbered ? [`${sequence}:${(sequence + bytes) >>> 0}(${bytes})`] : []),
    ...(flags?.ack === true ? [`ack ${frame.tcpAck ?? 0}`] : []),
    `win ${frame.tcpWindow ?? 0}`,
    ...(flags?.urg === true ? [`urg ${frame.tcpUrgentPointer ?? 0}`] : []),
    ...(options === '' ? [] : [options.replace(/^, options \[(.*)\]$/, '<$1>').replace(/TS val (\d+) ecr (\d+)/, 'timestamp $1 $2')]),
  ].join(' ');
}

function transportBytes(frame: CaptureFrame): number[] { return frame.raw.slice(frame.rawLinkOffset + (frame.ipHeaderLen ?? 20)); }

function icmpBody(frame: CaptureFrame): string {
  const text = icmpText(transportBytes(frame), (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? 20), false, {
    verbose: 0, host: (address) => address, port: (port) => String(port), ip: () => '',
  });
  return text.replace(/^ICMP /, '').replace(/(, id \d+, seq \d+)?, length \d+.*$/, '');
}

function dumpLines(frame: CaptureFrame): string[] {
  return hexRows(frame.raw.slice(frame.rawLinkOffset)).map(({ offset, bytes, ascii }) =>
    `0x${offset.toString(16).padStart(4, '0')}   ${hexGroups(bytes, 2, ' ').padEnd(39)}        ${ascii}`);
}
