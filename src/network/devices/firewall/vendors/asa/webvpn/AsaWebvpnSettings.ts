import type { AsaVpnConfiguration } from '../vpn/AsaVpnConfiguration';

export const DEFAULT_WEBVPN_GROUP = 'DefaultWEBVPNGroup';
export const DEFAULT_WEBVPN_PORT = 443;
export const DEFAULT_WEBVPN_IDLE_SECONDS = 1800;

export interface AsaTunnelGroupWebAttributes {
  readonly aliases: Map<string, boolean>;
  readonly urls: Map<string, boolean>;
}

export interface AsaSslCertificate { readonly trustpoint: string; readonly nameif?: string }

const stated = (name: string, on: boolean): string => `${name} ${on ? 'enable' : 'disable'}`;

export class AsaWebvpnSettings {
  readonly interfaces = new Set<string>();
  readonly images = new Map<number, string>();
  readonly groups = new Map<string, AsaTunnelGroupWebAttributes>();
  port = DEFAULT_WEBVPN_PORT;
  idleSeconds = DEFAULT_WEBVPN_IDLE_SECONDS;
  servesClient = false;
  listsGroups = false;
  certificates: AsaSslCertificate[] = [];

  reset(): void {
    this.interfaces.clear();
    this.images.clear();
    this.port = DEFAULT_WEBVPN_PORT;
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
      ...(this.port === DEFAULT_WEBVPN_PORT ? [] : [` port ${this.port}`]), ...[...this.interfaces].map((nameif) => ` enable ${nameif}`),
      ...(this.idleSeconds === DEFAULT_WEBVPN_IDLE_SECONDS ? [] : [` default-idle-timeout ${this.idleSeconds}`]),
      ...[...this.images].sort(([left], [right]) => left - right).map(([order, path]) => ` anyconnect image ${path} ${order}`),
      ...(this.servesClient ? [' anyconnect enable'] : []), ...(this.listsGroups ? [' tunnel-group-list enable'] : []),
    ];
    return lines.length === 0 ? [] : ['webvpn', ...lines];
  }

  groupLines(name: string): string[] {
    const held = this.groups.get(name);
    if (held === undefined || held.aliases.size + held.urls.size === 0) return [];
    return [
      `tunnel-group ${name} webvpn-attributes`,
      ...[...held.aliases].map(([alias, on]) => ` group-alias ${stated(alias, on)}`), ...[...held.urls].map(([url, on]) => ` group-url ${stated(url, on)}`),
    ];
  }

  certificateLines(): string[] { return this.certificates.map(({ trustpoint, nameif }) => `ssl trust-point ${trustpoint}${nameif === undefined ? '' : ` ${nameif}`}`); }
}
