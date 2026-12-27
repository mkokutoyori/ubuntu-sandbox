import { IPAddress, IPv6Address, type UDPPacket } from '../core/types';

export interface ListenSpec {
  readonly text: string;
  readonly address: string;
  readonly port: number;
}

export interface Endpoint {
  readonly address: string;
  readonly port: number;
}

export interface ListenPlatform {
  udpBind(address: string, port: number, listener: (datagram: ListenDatagram) => void): boolean;
  udpClose(address: string, port: number): void;
  isLocalAddress(address: IPAddress | IPv6Address): boolean;
  resolveHost(name: string): IPAddress | null;
}

export interface ListenDatagram {
  readonly inPort: string;
  readonly udp: UDPPacket;
  readonly sourceIP: IPAddress;
  readonly sourcePort: number;
  readonly destinationIP: IPAddress;
  readonly payload: unknown;
}

const BRACKETED_IPV6 = /^(?:(?:udp6|udpv6|udpipv6):)?\[([^\]]+)\](?::(\d+))?$/i;
const PRIVILEGED_PORT_LIMIT = 1024;
const UNSUPPORTED_TRANSPORT = /^(udp6|tcp|tcp6|unix|udpipv6|tcpipv6|ipx|aal5pvc|dtlsudp|tlstcp|ssh):|^\//i;

function failure(text: string, errno: string): string {
  return `couldn't open ${text} -- errno ${errno}`;
}

export const EACCES = (text: string): string => failure(text, '13 ("Permission denied")');
export const EADDRINUSE = (text: string): string => failure(text, '98 ("Address already in use")');
export const EADDRNOTAVAIL = (text: string): string => failure(text, '99 ("Cannot assign requested address")');
export const EPROTONOSUPPORT = (text: string): string => failure(text, '93 ("Protocol not supported")');

export function parseListenSpec(text: string, defaultPort: number, resolve: (name: string) => IPAddress | null): ListenSpec | { error: string } {
  const bracketed = BRACKETED_IPV6.exec(text);
  const sixth = bracketed === null ? null : IPv6Address.tryParse(bracketed[1]);
  if (sixth !== null) return { text, address: sixth.toString(), port: bracketed?.[2] === undefined ? defaultPort : Number(bracketed[2]) };
  if (UNSUPPORTED_TRANSPORT.test(text)) return { error: EPROTONOSUPPORT(text) };
  const endpoint = text.replace(/^(udp|udpipv4):/i, '');
  if (/^\d+$/.test(endpoint)) return { text, address: '0.0.0.0', port: Number(endpoint) };
  const colon = endpoint.lastIndexOf(':');
  const hostText = colon < 0 ? endpoint : endpoint.slice(0, colon);
  const port = colon < 0 ? defaultPort : Number(endpoint.slice(colon + 1));
  const address = IPAddress.tryParse(hostText) ?? resolve(hostText);
  if (address === null || !Number.isInteger(port)) return { error: EPROTONOSUPPORT(text) };
  return { text, address: address.toString(), port };
}

export function openListeners(
  texts: readonly string[], defaultPort: number, callerUid: number, platform: ListenPlatform,
  deliver: (port: number, datagram: ListenDatagram) => void,
): { endpoints: Endpoint[] } | { error: string; endpoints: Endpoint[] } {
  const endpoints: Endpoint[] = [];
  const fail = (error: string): { error: string; endpoints: Endpoint[] } => {
    for (const endpoint of endpoints) platform.udpClose(endpoint.address, endpoint.port);
    return { error, endpoints: [] };
  };
  for (const text of texts) {
    const spec = parseListenSpec(text, defaultPort, (name) => platform.resolveHost(name));
    if ('error' in spec) return fail(spec.error);
    if (callerUid !== 0 && spec.port < PRIVILEGED_PORT_LIMIT) return fail(EACCES(spec.text));
    if (spec.address !== '0.0.0.0' && !platform.isLocalAddress(IPAddress.tryParse(spec.address) ?? new IPv6Address(spec.address))) return fail(EADDRNOTAVAIL(spec.text));
    if (!platform.udpBind(spec.address, spec.port, (datagram) => deliver(spec.port, datagram))) return fail(EADDRINUSE(spec.text));
    endpoints.push({ address: spec.address, port: spec.port });
  }
  return { endpoints };
}
