export interface AccessProxyRealServer {
  readonly id: string;
  readonly address: string;
  readonly port: number;
  readonly weight: number;
  readonly enabled: boolean;
  readonly maxConnections: number;
}

export interface ComposedAccessProxyVip {
  readonly name: string;
  readonly externalAddress: string;
  readonly externalInterfaces: readonly string[];
  readonly sourceFilters: readonly string[];
  readonly arpReply: boolean;
  readonly protocol: number;
  readonly externalPort: number;
  readonly method: 'round-robin';
  readonly monitors: readonly string[];
  readonly servers: readonly AccessProxyRealServer[];
  readonly sslOffload: { readonly mode: 'half' | 'full'; readonly certificate: string };
  readonly clientCertificate?: { readonly emptyAction: 'accept' | 'block' };
  readonly comment: string;
}

export interface AccessProxyVip {
  readonly name: string;
  readonly externalAddress: string;
  readonly externalInterfaces: readonly string[];
  readonly externalPort: number;
  readonly certificate: string | undefined;
  readonly arpReply: boolean;
}

export interface AccessProxyGateway {
  readonly id: string;
  readonly service: 'http' | 'https';
  readonly virtualHost: string | undefined;
  readonly servers: readonly AccessProxyRealServer[];
}

export interface AccessProxyDefinition {
  readonly name: string;
  readonly vip: string;
  readonly gateway: AccessProxyGateway;
}

export interface AccessProxyVirtualHost {
  readonly name: string;
  readonly clientCert: boolean;
  readonly emptyCertAction: 'accept' | 'block' | 'accept-unmanageable';
}

export class AccessProxyRegistry {
  private readonly vips = new Map<string, AccessProxyVip>();
  private readonly proxies = new Map<string, AccessProxyDefinition>();
  private readonly virtualHosts = new Map<string, AccessProxyVirtualHost>();

  setVip(vip: AccessProxyVip): void { this.vips.set(vip.name, vip); }
  removeVip(name: string): void { this.vips.delete(name); }
  setProxy(proxy: AccessProxyDefinition): void { this.proxies.set(proxy.name, proxy); }
  removeProxy(name: string): void { this.proxies.delete(name); }
  setVirtualHost(host: AccessProxyVirtualHost): void { this.virtualHosts.set(host.name, host); }
  removeVirtualHost(name: string): void { this.virtualHosts.delete(name); }

  proxiesOfVip(vipName: string): readonly AccessProxyDefinition[] {
    return [...this.proxies.values()].filter((proxy) => proxy.vip === vipName);
  }

  proxyNames(): readonly string[] { return [...this.proxies.keys()]; }
  vipNameOf(proxyName: string): string { return this.proxies.get(proxyName)?.vip ?? ''; }

  compose(proxyName: string): ComposedAccessProxyVip | undefined {
    const proxy = this.proxies.get(proxyName);
    const vip = proxy === undefined ? undefined : this.vips.get(proxy.vip);
    if (proxy === undefined || vip === undefined || vip.certificate === undefined || vip.externalPort <= 0) return undefined;
    const host = proxy.gateway.virtualHost === undefined ? undefined : this.virtualHosts.get(proxy.gateway.virtualHost);
    const requiresCertificate = host?.clientCert ?? true;
    return {
      name: vip.name,
      externalAddress: vip.externalAddress,
      externalInterfaces: vip.externalInterfaces,
      sourceFilters: [],
      arpReply: vip.arpReply,
      protocol: 6,
      externalPort: vip.externalPort,
      method: 'round-robin',
      monitors: [],
      servers: proxy.gateway.servers,
      sslOffload: { mode: proxy.gateway.service === 'https' ? 'full' : 'half', certificate: vip.certificate },
      ...(requiresCertificate ? { clientCertificate: { emptyAction: host?.emptyCertAction === 'accept' ? 'accept' as const : 'block' as const } } : {}),
      comment: `access-proxy ${proxy.name}`,
    };
  }
}
