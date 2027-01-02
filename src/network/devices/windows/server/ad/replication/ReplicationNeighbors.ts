import { guidFromText, type DirectoryStore } from '../DirectoryStore';
import type { ReplicationLogEntry } from './ReplicationSession';
import { replicationPartners, type TopologyPartner } from './ReplicationTopology';

export type ReplicationDirection = 'inbound' | 'outbound';

export interface ReplicationLink {
  readonly partner: string;
  readonly partnerSite: string | null;
  readonly partnerGuid: string | null;
  readonly partnerInvocationId: string | null;
  readonly attempts: readonly ReplicationLogEntry[];
  readonly lastAttempt: ReplicationLogEntry | null;
  readonly lastSuccess: ReplicationLogEntry | null;
  readonly firstFailure: ReplicationLogEntry | null;
  readonly consecutiveFailures: number;
}

const GUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function invocationGuid(invocationId: string): string {
  return GUID.test(invocationId) ? invocationId : guidFromText(invocationId);
}

export function directoryNamingContexts(store: DirectoryStore, holdsDnsPartitions: boolean): string[] {
  const configuration = store.getConfigurationNamingContext();
  const forestRoot = configuration.replace(/^CN=Configuration,/i, '');
  return [
    store.getDomainDn(), configuration, `CN=Schema,${configuration}`,
    ...(holdsDnsPartitions ? [`DC=DomainDnsZones,${store.getDomainDn()}`, `DC=ForestDnsZones,${forestRoot}`] : []),
  ];
}

export function serverObjectDn(store: DirectoryStore, controller: string): string {
  return `CN=${controller},CN=Servers,CN=${store.siteForDc(controller) ?? 'Default-First-Site-Name'},CN=Sites,${store.getConfigurationNamingContext()}`;
}

export function ntdsSettingsDn(store: DirectoryStore, controller: string): string {
  return `CN=NTDS Settings,${serverObjectDn(store, controller)}`;
}

function guidOfControllerObject(store: DirectoryStore, controller: string, object: string): string | null {
  const own = store.controllerObjectGuid(controller);
  return own === null ? null : guidFromText(`${object}:${own}`);
}

export function dsaObjectGuid(store: DirectoryStore, controller: string): string | null {
  return guidOfControllerObject(store, controller, 'NTDS Settings');
}

export function serverObjectGuid(store: DirectoryStore, controller: string): string | null {
  return guidOfControllerObject(store, controller, 'Server');
}

export function dsaDnsAlias(store: DirectoryStore, controller: string): string {
  const forestRoot = store.getConfigurationNamingContext().split(',').slice(1).map((rdn) => rdn.slice(3)).join('.');
  return `${dsaObjectGuid(store, controller) ?? controller}._msdcs.${forestRoot}`;
}

export function scheduledPartners(store: DirectoryStore, controller: string): TopologyPartner[] {
  const controllers = store.listDomainControllers().flatMap((dc) => {
    const address = store.ipForDc(dc.name);
    return address === null ? [] : [{ name: dc.name, address, site: store.siteForDc(dc.name) }];
  });
  const own = controllers.find((dc) => dc.name.toLowerCase() === controller.toLowerCase());
  const links = store.listSiteLinks().map((link) => ({ sites: link.sitesIncluded, minutes: link.replicationFrequencyInMinutes }));
  return own === undefined ? [] : replicationPartners(own, controllers, links);
}

export interface ReplicationLinkQuery {
  readonly store: DirectoryStore;
  readonly controller: string;
  readonly log: readonly ReplicationLogEntry[];
  readonly direction: ReplicationDirection;
}

export function replicationLinks(query: ReplicationLinkQuery): ReplicationLink[] {
  const { store, log, direction } = query;
  const byPartner = new Map<string, ReplicationLogEntry[]>(
    direction === 'inbound' ? scheduledPartners(store, query.controller).map(({ dc }) => [dc.name, []]) : [],
  );
  for (const entry of log) {
    const partner = (entry.direction ?? 'inbound') === direction ? store.dcForIp(entry.partnerAddress) : null;
    if (partner === null || partner.toLowerCase() === query.controller.toLowerCase()) continue;
    const attempts = byPartner.get(partner);
    if (attempts === undefined) byPartner.set(partner, [entry]);
    else attempts.push(entry);
  }
  return [...byPartner].map(([partner, attempts]) => {
    const newestFirst = [...attempts].reverse();
    const lastSuccess = newestFirst.find((attempt) => attempt.ok) ?? null;
    const failing = lastSuccess === null ? attempts : attempts.slice(attempts.lastIndexOf(lastSuccess) + 1);
    return {
      partner, partnerSite: store.siteForDc(partner), partnerGuid: dsaObjectGuid(store, partner),
      partnerInvocationId: newestFirst.find((attempt) => attempt.remoteInvocationId !== undefined)?.remoteInvocationId ?? null,
      attempts, lastAttempt: newestFirst[0] ?? null, lastSuccess,
      firstFailure: failing[0] ?? null, consecutiveFailures: failing.length,
    };
  });
}
