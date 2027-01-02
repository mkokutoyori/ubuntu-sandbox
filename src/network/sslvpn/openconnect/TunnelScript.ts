import type { IPAddress } from '@/network/core/types';

export interface Ipv6Tunnel { readonly includes: readonly string[]; readonly excludes: readonly string[] }

export interface TunnelAddressing {
  readonly winsServers: readonly string[];
  readonly ipv6Address: string | null;
  readonly ipv6: Ipv6Tunnel | null;
  readonly gateway: IPAddress;
  readonly address: string | null;
  readonly netmask: string | null;
  readonly nameServers: readonly string[];
  readonly domain: string | null;
  readonly includes: readonly string[];
  readonly excludes: readonly string[];
  readonly banner: string | null;
}

export interface TunnelScript { protectGateway(): void; connect(): void; disconnect(): void }
