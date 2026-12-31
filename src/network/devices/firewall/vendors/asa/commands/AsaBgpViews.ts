import type { BgpPathRow } from '@/network/bgp/BGPEngine';
import { classfulMask, inSameSubnet, networkAddress, prefixLengthToMaskUint32, uint32ToIp } from '@/network/core/ip';
import { SubnetMask } from '@/network/core/types';
import { communityShown } from '../routing/AsaBgpLists';
import { bgpAsPathText, bgpPathColumns, bgpPathTail } from '../../../../shells/cli/bgpPathColumns';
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

const NOT_IN_TABLE = '% Network not in table';
const ORIGIN_NAMES: Readonly<Record<BgpPathRow['origin'], string>> = { igp: 'IGP', egp: 'EGP', incomplete: 'incomplete' };

const distinct = (values: readonly string[]): number => new Set(values).size;
const attributesOf = ({ asPath, origin, med, localPref, communities, nextHop }: BgpPathRow): string => JSON.stringify([asPath, origin, med, localPref, communities, nextHop]);

function prefixText({ network, prefixLength }: BgpPathRow): string {
  return uint32ToIp(prefixLengthToMaskUint32(prefixLength)) === classfulMask(network) ? network : `${network}/${prefixLength}`;
}

export class AsaBgpViews {
  constructor(private readonly fw: AsaFirewall) {}

  table(): string {
    const bgp = this.fw.getRouting().getBgp();
    return this.listed(bgp.pathTable());
  }

  private listed(paths: readonly BgpPathRow[]): string {
    const bgp = this.fw.getRouting().getBgp();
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

  entry(destination: string, typedMask: string | undefined): string {
    const bgp = this.fw.getRouting().getBgp();
    const mask = typedMask ?? classfulMask(destination);
    const length = new SubnetMask(mask).toCIDR();
    const table = bgp.pathTable();
    const exact = table.filter((path) => path.network === networkAddress(destination, mask) && path.prefixLength === length);
    const covering = [...table].filter((path) => inSameSubnet(destination, path.network, uint32ToIp(prefixLengthToMaskUint32(path.prefixLength))))
      .sort((left, right) => right.prefixLength - left.prefixLength)[0];
    const paths = exact.length > 0 || typedMask !== undefined || covering === undefined ? exact
      : table.filter((path) => path.network === covering.network && path.prefixLength === covering.prefixLength);
    if (paths.length === 0) return NOT_IN_TABLE;
    const [{ network, prefixLength }] = paths;
    const receivers = bgp.peersReceiving(network, prefixLength);
    const best = paths.findIndex((path) => path.best) + 1;
    return [
      `BGP routing table entry for ${network}/${prefixLength}, version ${bgp.tableVersion()}`,
      `Paths: (${paths.length} available, ${best === 0 ? 'no best path' : `best #${best}`}, table default)`,
      ...(receivers.length === 0 ? ['  Not advertised to any peer'] : ['  Advertised to non peer-group peers:', ...receivers.map((peer) => `    ${peer}`)]),
      ...paths.flatMap((path) => this.pathLines(path)),
    ].join('\n');
  }

  private pathLines(path: BgpPathRow): string[] {
    const local = path.source === 'originated';
    const { newCommunityFormat } = this.fw.dynamicRouting().bgpLists;
    const learnt = local ? 'sourced, local' : path.source === 'ebgp' ? 'external' : 'internal';
    return [
      `  ${bgpAsPathText(path) || 'Local'}${path.aggregator === undefined ? '' : `, (aggregated by ${path.aggregator.asn} ${path.aggregator.routerId})`}`,
      `    ${path.nextHop}${path.valid ? '' : ' (inaccessible)'} from ${local ? '0.0.0.0' : path.peerIp} (${path.peerRouterId})`,
      `      Origin ${ORIGIN_NAMES[path.origin]}${path.med === undefined && !local ? '' : `, metric ${path.med ?? 0}`}, localpref ${path.localPref}`
        + `${path.weight === 0 ? '' : `, weight ${path.weight}`}${path.valid ? ', valid' : ''}, ${learnt}${path.atomicAggregate ? ', atomic-aggregate' : ''}${path.best ? ', best' : ''}`,
      ...(path.communities.length === 0 ? [] : [`      Community: ${path.communities.map((community) => communityShown(community, newCommunityFormat)).join(' ')}`]),
    ];
  }

  neighborRoutes(ip: string, which: string): string {
    const bgp = this.fw.getRouting().getBgp();
    if (which === 'policy') return this.policies(ip);
    if (which === 'routes') return this.listed(bgp.pathsFrom(ip, 'accepted') ?? []);
    const announced = new Set((bgp.advertisedRoutes(ip)?.routes ?? []).map(({ nlri }) => `${nlri.network}/${nlri.prefixLength}`));
    return this.listed(bgp.pathTable().filter((path) => path.best && announced.has(`${path.network}/${path.prefixLength}`)));
  }

  private policies(ip: string): string {
    const neighbor = this.fw.dynamicRouting().state.bgp?.neighbors.get(ip);
    const { weight, prefixLimit } = neighbor ?? {};
    return [
      `Neighbor: ${ip}, Address-Family: IPv4 Unicast`, 'Locally configured policies:',
      ...Object.entries(neighbor?.filters ?? {}).map(([key, name]) => ` ${key.split(' ')[0]} ${name} ${key.split(' ')[1]}`),
      ...(weight === undefined ? [] : [` weight ${weight}`]), ...(prefixLimit === undefined ? [] : [` maximum-prefix ${prefixLimit.maximum}`]),
    ].join('\n');
  }

  neighbors(process: AsaBgpProcess, only: string | undefined): string {
    const bgp = this.fw.getRouting().getBgp();
    const engine = bgp.getEngine();
    return bgp.summaryFacts().neighbours.filter((peer) => only === undefined || peer.address === only).map((peer) => {
      const state = process.neighbors.get(peer.address)?.shutdown === true ? 'Idle (Admin)' : engine?.isOverPrefixLimit(peer.address) === true ? 'Idle (PfxCt)' : peer.state;
      const timers = engine?.sessionTimersOf(peer.address);
      const silence = engine?.sessionSilences(peer.address);
      const history = engine?.connectionHistory(peer.address);
      return [
        `BGP neighbor is ${peer.address}, remote AS ${peer.remoteAs}, ${peer.remoteAs === process.asn ? 'internal' : 'external'} link`,
        ...(peer.description === undefined ? [] : [` Description: ${peer.description}`]),
        `  BGP version 4, remote router ID ${peer.remoteRouterId || '0.0.0.0'}`,
        `  BGP state = ${state}${peer.isUp ? `, up for ${formatIosElapsed(peer.uptimeSec * 1000)}` : ''}`,
        ...(timers && silence ? [`  Last read ${formatIosElapsed(silence.readMs)}, last write ${formatIosElapsed(silence.writeMs)}, hold time is ${timers.holdSec}, keepalive interval is ${timers.keepaliveSec} seconds`] : []),
        ...(peer.isUp ? ['  Neighbor capabilities:', '    Route refresh: advertised and received(new)', '    Address family IPv4 Unicast: advertised and received'] : []),
        '',
        ' For address family: IPv4 Unicast',
        `  BGP table version ${bgp.tableVersion()}, neighbor version ${peer.tableVersionSent}/0`,
        `  Connections established ${history?.established ?? 0}; dropped ${history?.dropped ?? 0}`,
        `  Last reset ${history?.sinceResetMs === undefined ? 'never' : formatIosElapsed(history.sinceResetMs)}`,
      ].join('\n');
    }).join('\n\n');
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
        const state = process.neighbors.get(peer.address)?.shutdown === true ? 'Idle (Admin)' : bgp.getEngine()?.isOverPrefixLimit(peer.address) === true ? 'Idle (PfxCt)' : peer.isUp ? String(peer.prefixesReceived) : peer.state;
        return `${padToWidth(peer.address, 16)}4${padToWidth(String(peer.remoteAs), 13, 'right')} ${padToWidth(String(peer.messages.received), 7)} ${padToWidth(String(peer.messages.sent), 7)}`
          + `${padToWidth(String(peer.tableVersionSent), 9, 'right')}${padToWidth('0', 5, 'right')}${padToWidth('0', 5, 'right')} ${peer.isUp ? formatIosElapsed(peer.uptimeSec * 1000) : 'never'}  ${padToWidth(state, 8)}`;
      }),
    ].join('\n');
  }

  private optional(count: number, label: string, bytes: number): ReadonlyArray<readonly [number, string, number]> {
    return count === 0 ? [] : [[count, `${count} ${label}`, bytes]];
  }
}
