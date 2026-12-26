import { UfwError, UfwSyntaxError } from './UfwErrors';

export const UFW_PROTOCOLS: readonly string[] = ['tcp', 'udp', 'ipv6', 'esp', 'ah', 'igmp', 'gre'];
export const PORTLESS_PROTOCOLS: readonly string[] = ['ipv6', 'esp', 'ah', 'igmp', 'gre'];
export const IPV4_ONLY_PROTOCOLS: readonly string[] = ['ipv6', 'igmp'];

export type ServicePortLookup = (name: string, protocol?: 'tcp' | 'udp') => number | null;

export function protocolOfService(name: string, lookup: ServicePortLookup): string | null {
  if (lookup(name) === null) return null;
  const [tcp, udp] = [lookup(name, 'tcp') !== null, lookup(name, 'udp') !== null];
  if (tcp && udp) return 'any';
  return tcp ? 'tcp' : udp ? 'udp' : '';
}

export function parsePortAndProtocol(text: string): readonly [port: string, protocol: string] {
  const parts = text.split('/');
  if (parts.length === 1) return [parts[0], 'any'];
  if (parts.length > 2) throw new UfwSyntaxError('Bad port');
  if (PORTLESS_PROTOCOLS.includes(parts[1])) throw new UfwSyntaxError(`Invalid port with protocol '${parts[1]}'`);
  return [parts[0], parts[1]];
}

export function servicePort(name: string, lookup: ServicePortLookup): number {
  const port = lookup(name);
  if (port === null) throw new UfwError(`Bad port '${name}'`);
  return port;
}

const PYTHON_INTEGER = /^\s*[+-]?\d+(?:_\d+)*\s*$/;

export const pythonInteger = (text: string): number | null => (PYTHON_INTEGER.test(text) ? Number(text.replace(/_/g, '')) : null);
