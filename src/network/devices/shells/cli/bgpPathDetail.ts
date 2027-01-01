import type { BgpPathRow } from '@/network/bgp/BGPEngine';
import { bgpAsPathText } from './bgpPathColumns';

const ORIGIN_NAMES: Readonly<Record<BgpPathRow['origin'], string>> = { igp: 'IGP', egp: 'EGP', incomplete: 'incomplete' };

const standingOf = (path: BgpPathRow): string => (path.source === 'originated' ? 'sourced, local' : path.relation === 'confederation' ? 'confed-external' : path.source === 'ebgp' ? 'external' : 'internal');

function pathLines(path: BgpPathRow, communityText: (community: string) => string): string[] {
  const local = path.source === 'originated';
  return [
    `  ${bgpAsPathText(path) || 'Local'}${path.aggregator === undefined ? '' : `, (aggregated by ${path.aggregator.asn} ${path.aggregator.routerId})`}${path.fromClient === true ? ', (Received from a RR-client)' : ''}`,
    `    ${path.nextHop}${path.valid ? '' : ' (inaccessible)'} from ${local ? path.nextHop : path.peerIp} (${path.peerRouterId})`,
    `      Origin ${ORIGIN_NAMES[path.origin]}${path.med === undefined && !local ? '' : `, metric ${path.med ?? 0}`}, localpref ${path.localPref}`
      + `${path.weight === 0 ? '' : `, weight ${path.weight}`}${path.valid ? ', valid' : ''}, ${standingOf(path)}${path.atomicAggregate ? ', atomic-aggregate' : ''}${path.best ? ', best' : ''}`,
    ...(path.communities.length === 0 ? [] : [`      Community: ${path.communities.map(communityText).join(' ')}`]),
    ...(path.originatorId === undefined ? [] : [`      Originator: ${path.originatorId}, Cluster list: ${(path.clusterList ?? []).join(', ')}`]),
  ];
}

export function bgpEntryLines(paths: readonly BgpPathRow[], receivers: readonly string[], version: number, communityText: (community: string) => string): string {
  const [{ network, prefixLength }] = paths;
  const best = paths.findIndex((path) => path.best) + 1;
  return [
    `BGP routing table entry for ${network}/${prefixLength}, version ${version}`,
    `Paths: (${paths.length} available, ${best === 0 ? 'no best path' : `best #${best}`}, table default)`,
    ...(receivers.length === 0 ? ['  Not advertised to any peer'] : ['  Advertised to non peer-group peers:', ...receivers.map((peer) => `    ${peer}`)]),
    ...paths.flatMap((path) => pathLines(path, communityText)),
  ].join('\n');
}
