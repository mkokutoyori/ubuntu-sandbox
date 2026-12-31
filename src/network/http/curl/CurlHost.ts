import type { IPAddress, IPv6Address } from '@/network/core/types';
import type { DestinationSelectionPort } from '@/network/layers/internet/DestinationSelection';
import type { TcpStack } from '@/network/tcp/TcpStack';
import type { X509Certificate } from '@/network/pki/X509Certificate';

export type CurlIpFamily = 4 | 6;

export interface CurlNameLookup {
  v4(name: string): Promise<IPAddress | null>;
  v6(name: string): Promise<IPv6Address | null>;
  readonly destinations: DestinationSelectionPort;
}

export async function resolveCurlName(name: string, family: CurlIpFamily | null, lookup: CurlNameLookup): Promise<string | null> {
  const address = family === 6 || name.includes(':') ? null : await lookup.v4(name);
  if (address !== null && (family === 4 || lookup.destinations.sourceFor(address) !== null)) return address.toString();
  if (family === 4) return null;
  return (await lookup.v6(name) ?? address)?.toString() ?? null;
}

export interface CurlHost {
  resolveHostname(name: string, family?: CurlIpFamily): Promise<string | null>;
  tcpStack(): TcpStack;
  interfaceAddress(name: string): string | null;
  ownsAddress(address: string): boolean;
  trustAnchors(): readonly X509Certificate[];
  readFile(path: string): string | null;
  fileStatus?(path: string): { readonly kind: 'file' | 'directory'; readonly mtimeMs: number } | null;
  readonly manualBuiltIn?: boolean;
  readonly resetText?: string;
  writeFile(target: string, content: string): boolean;
  writeRefusal?(target: string): string | null;
  readonly signal?: AbortSignal;
}
