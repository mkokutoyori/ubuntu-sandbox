import type { BgpPathRow } from '@/network/bgp/BGPEngine';
import { classfulMask, prefixLengthToMaskUint32, uint32ToIp } from '@/network/core/ip';
import { bgpPathColumns, bgpPathTail } from '../../../../shells/cli/bgpPathColumns';
import { padToWidth } from '../../../../shells/cli/TextTable';
import { formatIosElapsed } from '../../../../shells/cisco/iosElapsed';
import type { AsaFirewall } from '../AsaFirewall';
import type { AsaBgpProcess } from '../routing/AsaBgpState';

const NETWORK_ENTRY_BYTES = 200;
const PATH_ENTRY_BYTES = 80;
const ATTRIBUTE_ENTRY_BYTES = 208;
const AS_PATH_ENTRY_BYTES = 40;
const COMMUNITY_ENTRY_BYTES = 24;

const LEGEND: readonly string[] = [
  'Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,',
  '              r RIB-failure, S Stale, m multipath, b backup-path, x best-external',
  'Origin codes: i - IGP, e - EGP, ? - incomplete',
  '',
  '   Network          Next Hop            Metric LocPrf Weight Path',
];

const distinct = (values: readonly string[]): number => new Set(values).size;
const attributesOf = ({ asPath, origin, med, localPref, communities, nextHop }: BgpPathRow): string => JSON.stringify([asPath, origin, med, localPref, communities, nextHop]);

function prefixText({ network, prefixLength }: BgpPathRow): string {
  return uint32ToIp(prefixLengthToMaskUint32(prefixLength)) === classfulMask(network) ? network : `${network}/${prefixLength}`;
}

export class AsaBgpViews {
  constructor(private readonly fw: AsaFirewall) {}

  table(): string {
    const bgp = this.fw.getRouting().getBgp();
    const paths = bgp.pathTable();
    return [
      `BGP table version is ${bgp.tableVersion()}, local router ID is ${bgp.routerId()}`,
      ...LEGEND,
      ...paths.map((path, at) => {
        const above = paths[at - 1];
        const repeated = above?.network === path.network && above.prefixLength === path.prefixLength;
        const cells = {
          ...path, internal: path.source === 'ibgp', med: path.source === 'originated' ? path.med ?? 0 : path.med, localPref: path.source === 'ibgp' ? path.localPref : undefined,
        };
        return `${bgpPathColumns(repeated ? '' : prefixText(path), cells)} ${bgpPathTail(cells)}`;
      }),
    ].join('\n');
  }

  summary(process: AsaBgpProcess): string {
    const bgp = this.fw.getRouting().getBgp();
    const facts = bgp.summaryFacts();
    const paths = bgp.pathTable();
    const best = paths.filter((path) => path.best);
    const activity = bgp.tableActivity();
    const entries: ReadonlyArray<readonly [count: number, label: string, bytes: number]> = [
      [best.length, `${best.length} network entries`, NETWORK_ENTRY_BYTES],
      [paths.length, `${paths.length} path entries`, PATH_ENTRY_BYTES],
      [distinct(paths.map(attributesOf)), `${distinct(paths.map(attributesOf))}/${distinct(best.map(attributesOf))} BGP path/bestpath attribute entries`, ATTRIBUTE_ENTRY_BYTES],
      ...this.optional(distinct(paths.filter((path) => path.asPath.length > 0).map((path) => path.asPath.join(' '))), 'BGP AS-PATH entries', AS_PATH_ENTRY_BYTES),
      ...this.optional(distinct(paths.filter((path) => path.communities.length > 0).map((path) => path.communities.join(' '))), 'BGP community entries', COMMUNITY_ENTRY_BYTES),
      [0, '0 BGP route-map cache entries', 0],
      [0, '0 BGP filter-list cache entries', 0],
    ];
    return [
      `BGP router identifier ${bgp.routerId()}, local AS number ${process.asn}`,
      `BGP table version is ${facts.tableVersion}, main routing table version ${facts.tableVersion}`,
      ...entries.map(([count, label, bytes]) => `${label} using ${count * bytes} bytes of memory`),
      `BGP using ${entries.reduce((total, [count, , bytes]) => total + count * bytes, 0)} total bytes of memory`,
      `BGP activity ${activity.prefixesAdded}/${activity.prefixesRemoved} prefixes, ${activity.pathsAdded}/${activity.pathsRemoved} paths, scan interval 60 secs`,
      '',
      'Neighbor        V           AS MsgRcvd MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd',
      ...facts.neighbours.map((peer) => {
        const state = process.neighbors.get(peer.address)?.shutdown === true ? 'Idle (Admin)' : peer.isUp ? String(peer.prefixesReceived) : peer.state;
        return `${padToWidth(peer.address, 16)}4${padToWidth(String(peer.remoteAs), 13, 'right')} ${padToWidth(String(peer.messages.received), 7)} ${padToWidth(String(peer.messages.sent), 7)}`
          + `${padToWidth(String(peer.tableVersionSent), 9, 'right')}${padToWidth('0', 5, 'right')}${padToWidth('0', 5, 'right')} ${peer.isUp ? formatIosElapsed(peer.uptimeSec * 1000) : 'never'}  ${padToWidth(state, 8)}`;
      }),
    ].join('\n');
  }

  private optional(count: number, label: string, bytes: number): ReadonlyArray<readonly [number, string, number]> {
    return count === 0 ? [] : [[count, `${count} ${label}`, bytes]];
  }
}
