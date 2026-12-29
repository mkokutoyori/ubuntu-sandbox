import { IP_PROTO_ICMP, IP_PROTO_TCP, IP_PROTO_UDP } from '@/network/core/types';
import type { TcpFlags } from '@/network/tcp/types';
import type { NetFirewallProfileRow } from './netFirewallProfile';
import type { NetFirewallDirection } from './netFirewallRule';

const HEADER = [
  '#Version: 1.5',
  '#Software: Microsoft Windows Firewall',
  '#Time Format: Local',
  '#Fields: date time action protocol src-ip dst-ip src-port dst-port size tcpflags tcpsyn tcpack tcpwin icmptype icmpcode info path',
  '', '',
].join('\n');

const BYTES_PER_KILOBYTE = 1024;
const WINDOWS_DIRECTORY = 'C:\\Windows';
const NOT_APPLICABLE = '-';
const PROTOCOL_NAMES: Readonly<Record<number, string>> = { [IP_PROTO_ICMP]: 'ICMP', [IP_PROTO_TCP]: 'TCP', [IP_PROTO_UDP]: 'UDP' };
const FLAG_LETTERS: ReadonlyArray<readonly [keyof TcpFlags, string]> = [
  ['fin', 'F'], ['syn', 'S'], ['rst', 'R'], ['ack', 'A'], ['psh', 'P'], ['urg', 'U'],
];

export type FirewallLogAction = 'ALLOW' | 'DROP';

export interface FirewallLogEntry {
  readonly at: Date;
  readonly action: FirewallLogAction;
  readonly direction: NetFirewallDirection;
  readonly protocolNumber: number;
  readonly source: string;
  readonly destination: string;
  readonly sourcePort: number;
  readonly destinationPort: number;
  readonly bytes: number;
  readonly segment?: { readonly flags: TcpFlags; readonly sequence: number; readonly acknowledgement: number; readonly window: number };
  readonly icmpType?: number;
  readonly icmpCode?: number;
}

export interface FirewallLogFiles {
  sizeOf(path: string): number | null;
  append(path: string, content: string): void;
  setAside(path: string, aside: string): void;
}

function localStamp(at: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`;
}

function tcpColumns(entry: FirewallLogEntry, packetSeen: boolean): readonly string[] {
  if (entry.protocolNumber !== IP_PROTO_TCP) return [NOT_APPLICABLE, NOT_APPLICABLE, NOT_APPLICABLE, NOT_APPLICABLE];
  if (!packetSeen || entry.segment === undefined) return [NOT_APPLICABLE, '0', '0', '0'];
  const { flags, sequence, acknowledgement, window } = entry.segment;
  const letters = FLAG_LETTERS.filter(([flag]) => flags[flag]).map(([, letter]) => letter).join('');
  return [letters === '' ? NOT_APPLICABLE : letters, String(sequence), String(acknowledgement), String(window)];
}

export function renderFirewallLogEntry(entry: FirewallLogEntry): string {
  const packetSeen = entry.action === 'DROP' && entry.direction === 'Inbound';
  const hasPorts = entry.protocolNumber === IP_PROTO_TCP || entry.protocolNumber === IP_PROTO_UDP;
  return [
    localStamp(entry.at),
    entry.action,
    PROTOCOL_NAMES[entry.protocolNumber] ?? String(entry.protocolNumber),
    entry.source,
    entry.destination,
    hasPorts ? String(entry.sourcePort) : NOT_APPLICABLE,
    hasPorts ? String(entry.destinationPort) : NOT_APPLICABLE,
    packetSeen ? String(entry.bytes) : '0',
    ...tcpColumns(entry, packetSeen),
    entry.icmpType === undefined ? NOT_APPLICABLE : String(entry.icmpType),
    entry.icmpCode === undefined ? NOT_APPLICABLE : String(entry.icmpCode),
    NOT_APPLICABLE,
    entry.direction === 'Inbound' ? 'RECEIVE' : 'SEND',
  ].join(' ');
}

export function firewallLogPath(fileName: string): string {
  return fileName.replace(/%(?:windir|systemroot)%/gi, WINDOWS_DIRECTORY);
}

export function isFirewallLogged(profile: NetFirewallProfileRow, action: FirewallLogAction): boolean {
  return (action === 'DROP' ? profile.logBlocked : profile.logAllowed) === 'True';
}

export function appendFirewallLog(files: FirewallLogFiles, profile: NetFirewallProfileRow, entry: FirewallLogEntry): void {
  const path = firewallLogPath(profile.logFileName);
  const line = `${renderFirewallLogEntry(entry)}\n`;
  const size = files.sizeOf(path);
  const full = size !== null && size + line.length > profile.logMaxSizeKilobytes * BYTES_PER_KILOBYTE;
  if (full) files.setAside(path, `${path}.old`);
  files.append(path, size === null || full ? `${HEADER}${line}` : line);
}
