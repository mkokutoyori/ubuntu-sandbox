import type { TcpStack } from '@/network/tcp/TcpStack';
import type { X509Certificate } from '@/network/pki/X509Certificate';

export type CurlIpFamily = 4 | 6;

export async function resolveCurlName(
  name: string, family: CurlIpFamily | null,
  lookup: { v4(name: string): Promise<{ toString(): string } | null>; v6(name: string): Promise<{ toString(): string } | null> },
): Promise<string | null> {
  if (family !== 6 && !name.includes(':')) {
    const address = await lookup.v4(name);
    if (address) return address.toString();
  }
  if (family === 4) return null;
  const address6 = await lookup.v6(name);
  return address6 ? address6.toString() : null;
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
  writeFile(target: string, content: string): boolean;
  writeRefusal?(target: string): string | null;
  readonly signal?: AbortSignal;
}
