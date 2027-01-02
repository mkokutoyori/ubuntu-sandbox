import type { AsaGroupRule, AsaVpnConfiguration } from '../vpn/AsaVpnConfiguration';

export const DEFAULT_WEBVPN_GROUP = 'DefaultWEBVPNGroup';
export const DEFAULT_WEBVPN_PORT = 443;
export const DEFAULT_WEBVPN_IDLE_SECONDS = 1800;

export interface AsaTunnelGroupWebAttributes {
  readonly aliases: Map<string, boolean>;
  readonly urls: Map<string, boolean>;
  proofs?: readonly AsaWebProof[];
  prefillsUser?: boolean;
}

export type AsaWebProof = 'aaa' | 'certificate';

const USUAL_PROOFS: readonly AsaWebProof[] = ['aaa'];

export interface AsaSslCertificate { readonly trustpoint: string; readonly nameif?: string }

const stated = (name: string, on: boolean): string => `${name} ${on ? 'enable' : 'disable'}`;

export class AsaWebvpnSettings {
  readonly interfaces = new Set<string>();
  readonly images = new Map<number, string>();
  readonly groups = new Map<string, AsaTunnelGroupWebAttributes>();
  port = DEFAULT_WEBVPN_PORT;
  dtlsPort = DEFAULT_WEBVPN_PORT;
  readonly withoutDtls = new Set<string>();
  idleSeconds = DEFAULT_WEBVPN_IDLE_SECONDS;
  servesClient = false;
  listsGroups = false;
  certificates: AsaSslCertificate[] = [];
  readonly certificateInterfaces = new Set<string>();
  certificateRules: readonly AsaGroupRule[] = [];

  reset(): void {
    this.interfaces.clear();
    this.images.clear();
    this.certificateInterfaces.clear();
    this.certificateRules = [];
    this.port = this.dtlsPort = DEFAULT_WEBVPN_PORT;
    this.withoutDtls.clear();
    this.idleSeconds = DEFAULT_WEBVPN_IDLE_SECONDS;
    this.servesClient = this.listsGroups = false;
  }

  attributesOf(group: string): AsaTunnelGroupWebAttributes {
    const held = this.groups.get(group) ?? { aliases: new Map<string, boolean>(), urls: new Map<string, boolean>() };
    this.groups.set(group, held);
    return held;
  }

  forgetUnknownGroups({ tunnelGroups }: AsaVpnConfiguration): void {
    for (const name of this.groups.keys()) if (!tunnelGroups.has(name)) this.groups.delete(name);
  }

  proofsOf(group: string): readonly AsaWebProof[] { return this.groups.get(group)?.proofs ?? USUAL_PROOFS; }

  wantsCertificates(): boolean { return [...this.groups.values()].some(({ proofs }) => proofs?.includes('certificate')); }

  ownerOfUrl(url: string): string | undefined { return [...this.groups].find(([, { urls }]) => urls.has(url))?.[0]; }

  groupServing(url: string): string | undefined { return [...this.groups].find(([, { urls }]) => urls.get(url) === true)?.[0]; }

  groupCalled(alias: string): string | undefined { return [...this.groups].find(([, { aliases }]) => aliases.get(alias) === true)?.[0]; }

  offeredAliases(): readonly string[] {
    return this.listsGroups ? [...this.groups.values()].flatMap(({ aliases }) => [...aliases].filter(([, on]) => on).map(([alias]) => alias)) : [];
  }

  trustpointOn(nameif: string): string | undefined {
    return (this.certificates.find((each) => each.nameif === nameif) ?? this.certificates.find((each) => each.nameif === undefined))?.trustpoint;
  }

  globalLines(): string[] {
    const lines = [
      ...(this.port === DEFAULT_WEBVPN_PORT ? [] : [` port ${this.port}`]), ...(this.dtlsPort === DEFAULT_WEBVPN_PORT ? [] : [` dtls port ${this.dtlsPort}`]), ...[...this.interfaces].map((nameif) => ` enable ${nameif}`),
      ...[...this.withoutDtls].map((nameif) => ` no anyconnect ssl dtls enable ${nameif}`),
      ...[...this.certificateInterfaces].map((nameif) => ` authentication-certificate ${nameif}`),
      ...(this.idleSeconds === DEFAULT_WEBVPN_IDLE_SECONDS ? [] : [` default-idle-timeout ${this.idleSeconds}`]),
      ...[...this.images].sort(([left], [right]) => left - right).map(([order, path]) => ` anyconnect image ${path} ${order}`),
      ...this.certificateRules.map(({ map, index, group }) => ` certificate-group-map ${map} ${index} ${group}`),
      ...(this.servesClient ? [' anyconnect enable'] : []), ...(this.listsGroups ? [' tunnel-group-list enable'] : []),
    ];
    return lines.length === 0 ? [] : ['webvpn', ...lines];
  }

  groupLines(name: string): string[] {
    const held = this.groups.get(name);
    if (held === undefined) return [];
    const lines = [
      ...(held.proofs === undefined ? [] : [` authentication ${held.proofs.join(' ')}`]), ...(held.prefillsUser ? [' pre-fill-username client'] : []),
      ...[...held.aliases].map(([alias, on]) => ` group-alias ${stated(alias, on)}`), ...[...held.urls].map(([url, on]) => ` group-url ${stated(url, on)}`),
    ];
    return lines.length === 0 ? [] : [`tunnel-group ${name} webvpn-attributes`, ...lines];
  }

  certificateLines(): string[] { return this.certificates.map(({ trustpoint, nameif }) => `ssl trust-point ${trustpoint}${nameif === undefined ? '' : ` ${nameif}`}`); }
}
