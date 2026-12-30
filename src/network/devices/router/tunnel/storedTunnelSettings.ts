import type { TunnelEncapsulation, TunnelSettings } from './TunnelInterfaces';

export interface StoredTunnelConfig {
  tunnelMode?: string;
  tunnelProtocol?: string;
  tunnelSource?: string;
  tunnelDest?: string;
  tunnelKey?: string;
  greKey?: number;
  tunnelChecksum?: boolean;
  tunnelSequence?: boolean;
  tunnelTtl?: string;
  tunnelTos?: string;
  tunnelVrf?: string;
  tunnelKeepalivePeriod?: number;
  tunnelKeepaliveRetry?: number;
  tunnelPathMtuDiscovery?: { enabled: boolean; ageTimer?: number; minMtu?: number };
}

export const DEFAULT_KEEPALIVE_RETRIES = 3;

const ENCAPSULATIONS: ReadonlyMap<string, TunnelEncapsulation> = new Map([
  ['gre ip', 'gre'], ['gre', 'gre'],
  ['gre multipoint', 'gre-multipoint'], ['gre p2mp', 'gre-multipoint'],
  ['ipip', 'ipip'], ['ipv4-ipv4', 'ipip'],
  ['ipv6ip', 'ipv6ip'], ['ipv6-ipv4', 'ipv6ip'],
  ['ipsec ipv4', 'ipsec'], ['ipsec', 'ipsec'],
  ['mpls', 'mpls'], ['none', 'none'],
]);

function numberOrUndefined(text: string | undefined): number | undefined {
  return text === undefined || text === '' ? undefined : Number(text);
}

export function tunnelSettingsFrom(
  stored: StoredTunnelConfig | undefined, unconfigured: TunnelEncapsulation,
): TunnelSettings {
  const declared = (stored?.tunnelMode ?? stored?.tunnelProtocol)?.toLowerCase().replace(/\s+/g, ' ');
  return {
    encapsulation: declared === undefined ? unconfigured : ENCAPSULATIONS.get(declared) ?? 'none',
    ...(stored?.tunnelSource ? { source: stored.tunnelSource } : {}),
    ...(stored?.tunnelDest ? { destination: stored.tunnelDest } : {}),
    key: numberOrUndefined(stored?.tunnelKey) ?? stored?.greKey ?? null,
    checksum: stored?.tunnelChecksum === true,
    sequence: stored?.tunnelSequence === true,
    ttl: numberOrUndefined(stored?.tunnelTtl),
    tos: numberOrUndefined(stored?.tunnelTos),
    pathMtuDiscovery: stored?.tunnelPathMtuDiscovery?.enabled === true,
    vrf: stored?.tunnelVrf ?? null,
    keepalive: stored?.tunnelKeepalivePeriod ? {
      periodSeconds: stored.tunnelKeepalivePeriod,
      retries: stored.tunnelKeepaliveRetry ?? DEFAULT_KEEPALIVE_RETRIES,
    } : null,
  };
}
