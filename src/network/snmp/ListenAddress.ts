import { IPv6Address, type UDPPacket } from '../core/types';
import type { DialAddress } from '../tcp/dial';
import type { IpFamily } from '../tcp/TcpStack';
import { parseEndpoint, readEndpointHost, scopedAddress, transportTarget } from './Endpoint';

export interface ListenEndpoint {
  readonly address: DialAddress;
  readonly iface: string | null;
  readonly port: number;
}

export interface ListenSpec {
  readonly text: string;
  readonly candidates: readonly ListenEndpoint[];
}

export interface ListenPlatform {
  udpBind(endpoint: ListenEndpoint, listener: (datagram: ListenDatagram) => void): boolean;
  udpClose(endpoint: ListenEndpoint): void;
  isLocalAddress(address: DialAddress): boolean;
  hasInterface(name: string): boolean;
  resolveHost(name: string, family: IpFamily): DialAddress | null;
}

export interface ListenDatagram {
  readonly inPort: string;
  readonly udp: UDPPacket;
  readonly sourceIP: DialAddress;
  readonly sourcePort: number;
  readonly destinationIP: DialAddress;
  readonly payload: unknown;
}

const PRIVILEGED_PORT_LIMIT = 1024;

function failure(text: string, errno: string): string {
  return `couldn't open ${text} -- errno ${errno}`;
}

export const EACCES = (text: string): string => failure(text, '13 ("Permission denied")');
export const EADDRINUSE = (text: string): string => failure(text, '98 ("Address already in use")');
export const EADDRNOTAVAIL = (text: string): string => failure(text, '99 ("Cannot assign requested address")');
export const EINVAL = (text: string): string => failure(text, '22 ("Invalid argument")');
export const EPROTONOSUPPORT = (text: string): string => failure(text, '93 ("Protocol not supported")');
export const ENODEV = (text: string, iface: string): string =>
  `Binding socket to interface ${iface} failed: No such device\n${failure(text, '19 ("No such device")')}`;

export function parseListenSpec(
  text: string, defaultPort: number, resolve: (name: string, family: IpFamily) => DialAddress | null,
): ListenSpec | { error: string } {
  const target = transportTarget(text);
  const endpoint = target.kind === 'udp' ? parseEndpoint(target.endpoint) : null;
  if (target.kind !== 'udp' || endpoint === null) return { error: EPROTONOSUPPORT(text) };
  const candidates = target.families.flatMap((family) => {
    const host = readEndpointHost(endpoint.address, family);
    const address = host.kind === 'address' ? host.address : host.kind === 'name' ? scopedAddress(resolve(host.name, family), host.scope) : null;
    return address === null ? [] : [{ address, iface: endpoint.iface, port: endpoint.port ?? defaultPort }];
  });
  return candidates.length === 0 ? { error: EPROTONOSUPPORT(text) } : { text, candidates };
}

function openEndpoint(
  text: string, endpoint: ListenEndpoint, callerUid: number, platform: ListenPlatform, deliver: (port: number, datagram: ListenDatagram) => void,
): string | null {
  const { address, iface, port } = endpoint;
  if (iface !== null && !platform.hasInterface(iface)) return ENODEV(text, iface);
  if (address instanceof IPv6Address && address.isLinkLocal() && !platform.hasInterface(iface ?? address.getScopeId() ?? '')) return EINVAL(text);
  if (callerUid !== 0 && port < PRIVILEGED_PORT_LIMIT) return EACCES(text);
  if (!address.isUnspecified() && !platform.isLocalAddress(address)) return EADDRNOTAVAIL(text);
  return platform.udpBind(endpoint, (datagram) => deliver(port, datagram)) ? null : EADDRINUSE(text);
}

export function openListeners(
  texts: readonly string[], defaultPort: number, callerUid: number, platform: ListenPlatform,
  deliver: (port: number, datagram: ListenDatagram) => void,
): { endpoints: ListenEndpoint[] } | { error: string; endpoints: ListenEndpoint[] } {
  const endpoints: ListenEndpoint[] = [];
  const fail = (error: string): { error: string; endpoints: ListenEndpoint[] } => {
    for (const endpoint of endpoints) platform.udpClose(endpoint);
    return { error, endpoints: [] };
  };
  for (const text of texts) {
    const spec = parseListenSpec(text, defaultPort, (name, family) => platform.resolveHost(name, family));
    if ('error' in spec) return fail(spec.error);
    const failures: string[] = [];
    const opened = spec.candidates.find((endpoint) => {
      const error = openEndpoint(spec.text, endpoint, callerUid, platform, deliver);
      if (error !== null) failures.push(error);
      return error === null;
    });
    if (opened === undefined) return fail(failures[failures.length - 1]);
    endpoints.push(opened);
  }
  return { endpoints };
}
