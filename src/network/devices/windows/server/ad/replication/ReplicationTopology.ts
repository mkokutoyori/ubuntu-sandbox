export interface TopologyDc {
  readonly name: string;
  readonly address: string;
  readonly site: string | null;
}

export interface TopologySiteLink {
  readonly sites: readonly string[];
  readonly minutes: number;
}

export interface TopologyPartner {
  readonly dc: TopologyDc;
  readonly sameSite: boolean;
  readonly minutes: number;
}

const DEFAULT_SITE_LINK_MINUTES = 180;

const byName = (a: TopologyDc, b: TopologyDc): number => a.name.toLowerCase().localeCompare(b.name.toLowerCase());

/**
 * The partners a domain controller replicates with, as the KCC would draw them. Inside a site the controllers form a ring (each one pulls from
 * the previous and the next in name order, so a site of any size converges through relays); between sites each site has one bridgehead (the first
 * controller by name) and the bridgeheads of two sites joined by a site link are partners, at the link's shortest interval.
 */
export function replicationPartners(own: TopologyDc, controllers: readonly TopologyDc[], links: readonly TopologySiteLink[]): TopologyPartner[] {
  const partners: TopologyPartner[] = [];
  const inOwnSite = controllers.filter((dc) => dc.site === own.site).sort(byName);
  const position = inOwnSite.findIndex((dc) => dc.name.toLowerCase() === own.name.toLowerCase());
  if (position !== -1 && inOwnSite.length > 1) {
    const neighbours = new Map<string, TopologyDc>();
    for (const offset of [-1, 1]) {
      const neighbour = inOwnSite[(position + offset + inOwnSite.length) % inOwnSite.length];
      neighbours.set(neighbour.name.toLowerCase(), neighbour);
    }
    for (const dc of neighbours.values()) partners.push({ dc, sameSite: true, minutes: 0 });
  }
  if (own.site === null || inOwnSite[0]?.name.toLowerCase() !== own.name.toLowerCase()) return partners;
  const otherSites = [...new Set(controllers.map((dc) => dc.site).filter((site): site is string => site !== null && site !== own.site))];
  for (const site of otherSites) {
    const shared = links.filter((link) => link.sites.includes(own.site as string) && link.sites.includes(site));
    if (shared.length === 0 && links.length > 0) continue;
    const bridgehead = controllers.filter((dc) => dc.site === site).sort(byName)[0];
    const minutes = shared.length === 0 ? DEFAULT_SITE_LINK_MINUTES : Math.min(...shared.map((link) => link.minutes));
    partners.push({ dc: bridgehead, sameSite: false, minutes });
  }
  return partners;
}
