import type { NameServiceSwitch } from '../nss/NameServiceSwitch';
import type { NssNetworkEntry } from '../nss/types';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export interface KernelRoute {
  readonly network: string;
  readonly gateway: string | null;
  readonly mask: string;
  readonly prefixLength: number;
  readonly metric: number;
  readonly iface: string;
}

export type RouteNamer = (address: string, kind: 'host' | 'network') => string;
export const numericNames: RouteNamer = (address) => address;

export const symbolicNames = (nss: NameServiceSwitch, hostName: (address: string) => string | null): RouteNamer => (address, kind) => {
  if (kind === 'host') return hostName(address) ?? address;
  const found = nss.lookup<NssNetworkEntry>('networks', (source) => source.getnetbyaddr?.(address));
  return found.status === 'SUCCESS' && found.entry !== undefined ? found.entry.name : address;
};

export type RouteDetail = 'metric' | 'socket' | 'everything';

const HEADINGS: Readonly<Record<RouteDetail, string>> = {
  metric: 'Destination     Gateway         Genmask         Flags Metric Ref    Use Iface',
  socket: 'Destination     Gateway         Genmask         Flags   MSS Window  irtt Iface',
  everything: 'Destination     Gateway         Genmask         Flags Metric Ref    Use Iface    MSS   Window irtt',
};
const ADDRESS_WIDTH = 15;
const UNSPECIFIED = '0.0.0.0';

const field = (text: string): string => `${padToWidth(text.slice(0, ADDRESS_WIDTH), ADDRESS_WIDTH)} `;
const addressOrder = (address: string): number => address.split('.').reduce((value, octet) => value * 256 + Number(octet), 0);

function flagsOf({ gateway, prefixLength }: KernelRoute): string {
  return `U${gateway === null ? '' : 'G'}${prefixLength === 32 ? 'H' : ''}`;
}

function destinationOf(route: KernelRoute, names: RouteNamer): string {
  if (names === numericNames) return route.network;
  if (route.network === UNSPECIFIED) return route.prefixLength === 0 ? 'default' : UNSPECIFIED;
  return names(route.network, route.prefixLength === 32 ? 'host' : 'network');
}

export function kernelRouteTable(routes: readonly KernelRoute[], detail: RouteDetail, names: RouteNamer): string {
  const ordered = [...routes].sort((a, b) => addressOrder(a.network) - addressOrder(b.network) || a.metric - b.metric);
  return ['Kernel IP routing table', HEADINGS[detail], ...ordered.map((route) => {
    const gateway = route.gateway === null ? UNSPECIFIED : names(route.gateway, 'host');
    const head = field(destinationOf(route, names)) + field(gateway) + field(route.mask) + `${padToWidth(flagsOf(route), 5)} `;
    if (detail === 'socket') return `${head}    0 0          0 ${route.iface}`;
    const metric = padToWidth(String(route.metric), 6);
    if (detail === 'metric') return `${head}${metric} 0        0 ${route.iface}`;
    return `${head}${metric} 0        0 ${padToWidth(route.iface.slice(0, 6), 6)}   0     0      0`;
  })].join('\n');
}
