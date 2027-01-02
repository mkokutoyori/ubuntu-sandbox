import { formatIosElapsed } from '../cisco/iosElapsed';
import { padToWidth, type ColumnAlign } from './TextTable';

export const BGP_SUMMARY_HEADING = 'Neighbor        V           AS MsgRcvd MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd';

export interface BgpSummaryPeer {
  readonly address: string;
  readonly remoteAs: number;
  readonly messages: { readonly received: number; readonly sent: number };
  readonly tableVersionSent: number;
  readonly stateForSec: number | null;
  readonly state: string;
}

export const bgpSummaryHead = (routerId: string, asn: number, version: number): readonly string[] => [
  `BGP router identifier ${routerId}, local AS number ${asn}`,
  `BGP table version is ${version}, main routing table version ${version}`,
];

function upDownAndState({ stateForSec, state }: BgpSummaryPeer, counters: ColumnAlign): string {
  const upDown = stateForSec === null ? 'never' : formatIosElapsed(stateForSec * 1000);
  return counters === 'left' ? `${upDown}  ${padToWidth(state, 8)}` : `${padToWidth(upDown, 8)} ${padToWidth(state, 8, /^\d/.test(state) ? 'right' : 'left')}`;
}

export const bgpSummaryRow = (peer: BgpSummaryPeer, counters: ColumnAlign = 'left'): string =>
  `${peer.address.length < 16 ? padToWidth(peer.address, 16) : `${peer.address}\n${' '.repeat(16)}`}4${padToWidth(String(peer.remoteAs), 13, 'right')} ${padToWidth(String(peer.messages.received), 7, counters)} ${padToWidth(String(peer.messages.sent), 7, counters)}`
  + `${padToWidth(String(peer.tableVersionSent), 9, 'right')}${padToWidth('0', 5, 'right')}${padToWidth('0', 5, 'right')} ${upDownAndState(peer, counters)}`;
