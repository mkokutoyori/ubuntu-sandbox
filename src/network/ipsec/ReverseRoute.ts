import { IPAddress, SubnetMask } from '../core/types';
import type { SATrafficSelector } from './IPSecTypes';

export interface ReverseRouteSettings {
  enabled?: boolean;
  permanent?: boolean;
  remotePeer?: { readonly nextHop: IPAddress; readonly gateway: boolean };
  distance?: number;
  tag?: number;
  gateway?: IPAddress;
}

export interface ReverseRoute {
  readonly network: IPAddress;
  readonly mask: SubnetMask;
  readonly nextHop: IPAddress;
  readonly distance: number;
  readonly tag?: number;
  readonly fromAccessList: boolean;
}

export const DEFAULT_REVERSE_ROUTE_DISTANCE = 1;
export const REVERSE_ROUTE_DISTANCES: [number, number] = [1, 255];
export const REVERSE_ROUTE_TAGS: [number, number] = [1, 4294967295];

const HOST_MASK = '255.255.255.255';

function protectedNetwork(selector: SATrafficSelector): Pick<ReverseRoute, 'network' | 'mask'> | null {
  const address = IPAddress.tryParse(selector.dstAddress);
  const wildcard = IPAddress.tryParse(selector.dstWildcard || '0.0.0.0');
  if (address === null || wildcard === null || wildcard.toString() === HOST_MASK) return null;
  const mask = new SubnetMask(wildcard.getOctets().map((octet) => 255 - octet));
  const contiguous = SubnetMask.fromCIDR(mask.toCIDR()).toString() === mask.toString();
  return contiguous ? { network: address.networkAddress(mask), mask } : null;
}

export function reverseRoutesOf(
  settings: ReverseRouteSettings, peer: IPAddress, selectors: readonly SATrafficSelector[], fromAccessList: boolean,
): ReverseRoute[] {
  const { remotePeer, distance = DEFAULT_REVERSE_ROUTE_DISTANCE, tag } = settings;
  const common = { distance, tag, fromAccessList };
  const towardsPeer = settings.gateway ?? (remotePeer?.gateway ? remotePeer.nextHop : undefined);
  const nextHop = remotePeer !== undefined && !remotePeer.gateway ? remotePeer.nextHop : peer;
  const routes: ReverseRoute[] = settings.enabled
    ? selectors.flatMap((selector) => protectedNetwork(selector) ?? []).map((target) => ({ ...target, nextHop, ...common })) : [];
  if (towardsPeer !== undefined) routes.push({ network: peer, mask: new SubnetMask(HOST_MASK), nextHop: towardsPeer, ...common });
  return routes;
}

export function reverseRouteLines(settings: ReverseRouteSettings | undefined): string[] {
  if (settings === undefined) return [];
  const { remotePeer } = settings;
  return [
    ...(settings.distance === undefined ? [] : [` set reverse-route distance ${settings.distance}`]),
    ...(settings.tag === undefined ? [] : [` set reverse-route tag ${settings.tag}`]),
    ...(settings.gateway === undefined ? [] : [` set reverse-route gateway ${settings.gateway}`]),
    ...(settings.enabled ? [[' reverse-route', ...(remotePeer ? [`remote-peer ${remotePeer.nextHop}`] : []), ...(remotePeer?.gateway ? ['gateway'] : []),
      ...(settings.permanent ? ['static'] : [])].join(' ')] : []),
  ];
}

export function renderCryptoRoutes(routes: readonly ReverseRoute[], exitOf: (route: ReverseRoute) => string | undefined): string {
  const lines = [
    'VPN Routing Table: Shows RRI and VTI created routes', 'Codes: RRI - Reverse-Route, VTI- Virtual Tunnel Interface',
    '        S - Static Map ACLs', '', 'Routes created in table GLOBAL DEFAULT',
  ];
  for (const route of routes) {
    lines.push(`${route.network}/${route.mask} [${route.distance}/0] via ${route.nextHop}`);
    lines.push(`                                on ${exitOf(route) ?? 'unknown'} ${route.fromAccessList ? 'S' : 'RRI'}`);
  }
  return lines.join('\n');
}
