import { WindowsServer } from '@/network/devices/WindowsServer';
import type { ReceiveConnectorDef, SendConnectorDef } from '@/network/devices/windows/server/exchange/TransportConnector';
import type { TransportRule } from '@/network/devices/windows/server/exchange/TransportRuleEngine';
import type { DhcpKeptLease } from '@/network/devices/windows/server/dhcp/WindowsDhcpServerRole';
import { certToPem, csrToPem, pemToCert, pemToCsr, pemToPrivateKey, privateKeyToPem } from '@/network/pki/pem';
import { reserveCertificateSerial } from '@/network/pki/serialReservation';
import type { WsusState } from '@/network/devices/windows/server/wsus/WsusRole';
import type { NpsState } from '@/network/devices/windows/server/nps/WindowsNpsRole';
import type { AppPoolInfo, IisStateDelta, WebsiteInfo } from '@/network/devices/windows/server/iis/WindowsIisRole';
import type {
  DnsDynamicUpdateMode, DnsTransferPolicy, DnsZoneInfo, DnsZoneType,
} from '@/network/devices/windows/server/dns/WindowsDnsServerRole';

interface DnsZoneState {
  name: string;
  type: DnsZoneType;
  zoneFile: string;
  dynamicUpdate: DnsDynamicUpdateMode;
  secureSecondaries: DnsTransferPolicy;
  secondaryServers: string[];
  notify: string;
  notifyServers: string[];
  masters: string[];
}

interface DhcpScopeState {
  name: string;
  startRange: string;
  endRange: string;
  subnetMask: string;
  leaseDuration: number;
  state: 'Active' | 'Inactive';
  reservations: Array<{ ipAddress: string; clientId: string }>;
  options: Array<{ optionId: number; values: string[] }>;
}

interface SmbShareState {
  name: string;
  path: string;
  description: string;
  permissions: Array<{ principal: string; access: 'Full' | 'Change' | 'Read' }>;
  encryptData?: boolean;
}

interface DsDnsRecordState {
  zone: string;
  name: string;
  type: string;
  ttl: number;
  data: Record<string, string | number>;
}

interface ExchangeState {
  organization: string;
  roles: string[];
  receiveConnectors: ReceiveConnectorDef[];
  sendConnectors: SendConnectorDef[];
  transportRules: TransportRule[];
  mailboxes: Array<{ adIdentity: string; primarySmtpAddress: string; quotaBytes: number | null }>;
}

export interface WindowsServerRolesState {
  smbShares?: SmbShareState[];
  exchange?: ExchangeState;
  dnsZones?: DnsZoneState[];
  dsDnsRecords?: DsDnsRecordState[];
  iis?: IisStateDelta;
  adcs?: AdcsPersistedState;
  nps?: NpsState;
  wsus?: WsusState;
  dhcp?: {
    scopes: DhcpScopeState[];
    exclusions: Array<{ start: string; end: string }>;
    serverOptions: Array<{ optionId: number; values: string[] }>;
    leases?: DhcpKeptLease[];
  };
}

interface PemIdentity {
  certificate: string;
  privateKey: string;
}

interface IssuedIdentity {
  certificate: string;
  privateKey?: string;
  requestId?: number;
}

interface AdcsPersistedState {
  caCommonName: string;
  ca?: PemIdentity;
  issued: IssuedIdentity[];
  requestCount?: number;
  pending?: { caCommonName: string; privateKey: string; standalone?: boolean };
  standalone?: boolean;
  held?: { requestId: number; request: string }[];
}

interface RolePersister {
  capture(server: WindowsServer, twin: WindowsServer): Partial<WindowsServerRolesState>;
  restore(server: WindowsServer, state: WindowsServerRolesState): void;
}

const zoneState = (z: DnsZoneInfo): DnsZoneState => ({
  name: z.name, type: z.type, zoneFile: z.zoneFile, dynamicUpdate: z.dynamicUpdate,
  secureSecondaries: z.secureSecondaries, secondaryServers: z.secondaryServers,
  notify: z.notify, notifyServers: z.notifyServers, masters: z.masterServers,
});

const dnsZones: RolePersister = {
  capture(server, twin) {
    const role = server.getDnsServerRole();
    if (!role) return {};
    const factory = new Set((twin.getDnsServerRole()?.listZones() ?? []).map((z) => JSON.stringify(zoneState(z))));
    const zones = role.listZones()
      .filter((z) => !z.isDsIntegrated)
      .filter((z) => !factory.has(JSON.stringify(zoneState(z))))
      .map(zoneState);
    return zones.length > 0 ? { dnsZones: zones } : {};
  },
  restore(server, state) {
    const role = server.getDnsServerRole();
    if (!role) return;
    for (const zone of state.dnsZones ?? []) {
      if (zone.type === 'Primary') {
        role.addPrimaryZone(zone.name, { loadExisting: true, zoneFile: zone.zoneFile, dynamicUpdate: zone.dynamicUpdate });
        role.setPrimaryZone(zone.name, {
          secureSecondaries: zone.secureSecondaries, secondaryServers: zone.secondaryServers,
          notify: zone.notify as never, notifyServers: zone.notifyServers,
        });
      } else if (zone.type === 'Secondary') {
        role.addSecondaryZone(zone.name, zone.masters, zone.zoneFile, true);
      } else {
        role.addConditionalForwarderZone(zone.name, zone.masters, undefined, undefined, zone.zoneFile);
      }
    }
  },
};

const relativeName = (fqdn: string, origin: string): string => {
  const name = fqdn.toLowerCase().replace(/\.$/, '');
  const zone = origin.toLowerCase().replace(/\.$/, '');
  return name === zone ? '@' : name.endsWith(`.${zone}`) ? name.slice(0, -zone.length - 1) : name;
};

const dsDnsRecords: RolePersister = {
  capture(server) {
    const role = server.getDnsServerRole();
    if (!role) return {};
    const records: DsDnsRecordState[] = [];
    for (const zone of role.listZones().filter((z) => z.isDsIntegrated)) {
      for (const record of role.getRecords(zone.name) ?? []) {
        if (record.type === 'SOA' || record.type === 'NS' || role.isProvisionedRecord(zone.name, record)) continue;
        records.push({ zone: zone.name, name: relativeName(record.name, zone.name), type: record.type, ttl: record.ttl, data: record.data });
      }
    }
    return records.length > 0 ? { dsDnsRecords: records } : {};
  },
  restore(server, state) {
    const role = server.getDnsServerRole();
    if (!role) return;
    for (const record of state.dsDnsRecords ?? []) {
      const present = (role.getRecords(record.zone, record.name === '@' ? undefined : record.name, record.type) ?? [])
        .some((existing) => JSON.stringify(existing.data) === JSON.stringify(record.data));
      if (!present) role.addRecord(record.zone, record.name, { type: record.type, data: record.data }, record.ttl);
    }
  },
};

const exchange: RolePersister = {
  capture(server) {
    const organization = server.getExchangeOrganizationName();
    const record = server.getExchangeServer();
    if (organization === null || record === null) return {};
    return {
      exchange: {
        organization,
        roles: [...record.roles],
        receiveConnectors: server.listReceiveConnectors(),
        sendConnectors: server.listSendConnectors(),
        transportRules: server.listTransportRules(),
        mailboxes: (server.getMailboxStore()?.list() ?? []).map((m) => ({
          adIdentity: m.adIdentity, primarySmtpAddress: m.primarySmtpAddress, quotaBytes: m.quotaBytes,
        })),
      },
    };
  },
  restore(server, state) {
    const saved = state.exchange;
    if (!saved) return;
    server.installExchangeServer(saved.organization, saved.roles);
    const keptReceive = new Set(saved.receiveConnectors.map((c) => c.name.toLowerCase()));
    for (const present of server.listReceiveConnectors()) {
      if (!keptReceive.has(present.name.toLowerCase())) server.removeReceiveConnector(present.name);
    }
    for (const connector of saved.receiveConnectors) {
      if (server.getReceiveConnector(connector.name) === null) server.newReceiveConnector(connector);
    }
    for (const connector of saved.sendConnectors) server.newSendConnector(connector);
    for (const rule of saved.transportRules) server.newTransportRule(rule);
    const store = server.getMailboxStore();
    for (const mailbox of saved.mailboxes) {
      if (store?.get(mailbox.adIdentity)) continue;
      store?.enable(mailbox.adIdentity, mailbox.primarySmtpAddress);
      if (mailbox.quotaBytes !== null) store?.setQuota(mailbox.adIdentity, mailbox.quotaBytes);
    }
  },
};

const dhcpScopes: RolePersister = {
  capture(server) {
    const role = server.getDhcpServerRole();
    if (!role) return {};
    const scopes = role.listScopes().map((s): DhcpScopeState => ({
      name: s.name, startRange: s.startRange, endRange: s.endRange, subnetMask: s.subnetMask,
      leaseDuration: s.leaseDuration, state: s.state,
      reservations: role.listReservations(s.name).map((r) => ({ ipAddress: r.ipAddress, clientId: r.clientId })),
      options: role.listOptionValues(s.name).map((o) => ({ optionId: o.optionId, values: o.values })),
    }));
    const exclusions = role.listCustomExclusionRanges();
    const serverOptions = role.listOptionValues().map((o) => ({ optionId: o.optionId, values: o.values }));
    if (scopes.length + exclusions.length + serverOptions.length === 0) return {};
    const leases = role.keptLeases();
    return { dhcp: { scopes, exclusions, serverOptions, ...(leases.length > 0 ? { leases } : {}) } };
  },
  restore(server, state) {
    const role = server.getDhcpServerRole();
    if (!role || !state.dhcp) return;
    for (const o of state.dhcp.serverOptions) role.setOptionValue(undefined, o.optionId, o.values);
    for (const s of state.dhcp.scopes) {
      role.addScope(s.name, s.startRange, s.endRange, s.subnetMask, s.leaseDuration);
      for (const r of s.reservations) role.addReservation(s.name, r.ipAddress, r.clientId);
      for (const o of s.options) role.setOptionValue(s.name, o.optionId, o.values);
      if (s.state === 'Inactive') role.setScope(s.name, { state: 'Inactive' });
    }
    for (const r of state.dhcp.exclusions) role.addExclusionRange(r.start, r.end);
    role.restoreLeases(state.dhcp.leases ?? []);
  },
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const differing = <T extends { name: string }>(live: readonly T[], factory: readonly T[]): T[] => {
  const baseline = new Map(factory.map((item) => [item.name, item]));
  return live.filter((item) => !same(item, baseline.get(item.name)));
};

const missing = <T extends { name: string }>(live: readonly T[], factory: readonly T[]): string[] => {
  const present = new Set(live.map((item) => item.name));
  return factory.map((item) => item.name).filter((name) => !present.has(name));
};

const iisSites: RolePersister = {
  capture(server, twin) {
    const role = server.getIisRole();
    if (!role) return {};
    const factory = twin.getIisRole();
    const liveSites: WebsiteInfo[] = role.listWebsites();
    const factorySites: WebsiteInfo[] = factory?.listWebsites() ?? [];
    const livePools: AppPoolInfo[] = role.listAppPools();
    const factoryPools: AppPoolInfo[] = factory?.listAppPools() ?? [];
    const delta: IisStateDelta = {
      sites: differing(liveSites, factorySites), removedSites: missing(liveSites, factorySites),
      appPools: differing(livePools, factoryPools), removedAppPools: missing(livePools, factoryPools),
    };
    return Object.values(delta).some((list) => list.length > 0) ? { iis: delta } : {};
  },
  restore(server, state) {
    if (state.iis) server.getIisRole()?.restoreState(state.iis);
  },
};

const adcsAuthority: RolePersister = {
  capture(server) {
    const pending = server.getAdcsRole()?.pendingAuthority();
    if (pending) return { adcs: { caCommonName: pending.caCommonName, issued: [], pending: { caCommonName: pending.caCommonName, privateKey: privateKeyToPem(pending.privateKey), standalone: pending.standalone } } };
    const state = server.getAdcsRole()?.exportState();
    if (!state) return {};
    return {
      adcs: {
        caCommonName: state.caCommonName,
        ca: { certificate: certToPem(state.caCertificate), privateKey: privateKeyToPem(state.caPrivateKey) },
        issued: state.issued.map((i) => ({ certificate: certToPem(i.cert), ...(i.privateKey ? { privateKey: privateKeyToPem(i.privateKey) } : {}), ...(i.requestId === undefined ? {} : { requestId: i.requestId }) })),
        requestCount: state.requestCount,
        ...(state.standalone ? { standalone: true } : {}),
        ...(state.held?.length ? { held: state.held.map(({ requestId, request }) => ({ requestId, request: csrToPem(request) })) } : {}),
      },
    };
  },
  restore(server, state) {
    const role = server.getAdcsRole();
    const saved = state.adcs;
    if (!role || !saved) return;
    const pendingKey = saved.pending ? pemToPrivateKey(saved.pending.privateKey) : null;
    if (saved.pending && pendingKey) role.restorePendingAuthority({ caCommonName: saved.pending.caCommonName, privateKey: pendingKey, standalone: saved.pending.standalone === true });
    if (!saved.ca) return;
    const caCertificate = pemToCert(saved.ca.certificate);
    const caPrivateKey = pemToPrivateKey(saved.ca.privateKey);
    if (!caCertificate || !caPrivateKey) return;
    const issued = saved.issued.flatMap((i) => {
      const cert = pemToCert(i.certificate);
      const privateKey = i.privateKey ? pemToPrivateKey(i.privateKey) : null;
      return cert ? [{ cert, ...(privateKey ? { privateKey } : {}), ...(i.requestId === undefined ? {} : { requestId: i.requestId }) }] : [];
    });
    for (const certificate of [caCertificate, ...issued.map((i) => i.cert)]) reserveCertificateSerial(certificate.serialNumber);
    const held = (saved.held ?? []).flatMap(({ requestId, request: pem }) => {
      const request = pemToCsr(pem);
      return request ? [{ requestId, request }] : [];
    });
    role.restoreState({
      standalone: saved.standalone === true, held,
      caCommonName: saved.caCommonName, caCertificate, caPrivateKey, issued, requestCount: saved.requestCount,
    });
  },
};

const npsPolicies: RolePersister = {
  capture(server) {
    const state = server.getNpsRole()?.exportState();
    return state ? { nps: state } : {};
  },
  restore(server, state) {
    if (state.nps) server.getNpsRole()?.restoreState(state.nps);
  },
};

const wsusDecisions: RolePersister = {
  capture(server) {
    const state = server.getWsusRole()?.exportState();
    return state ? { wsus: state } : {};
  },
  restore(server, state) {
    if (state.wsus) server.getWsusRole()?.restoreState(state.wsus);
  },
};

const smbShares: RolePersister = {
  capture(server, twin) {
    const factory = new Set(twin.smbShares.list().map((share) => share.name.toLowerCase()));
    const shares = server.smbShares.list()
      .filter((share) => !share.special && !factory.has(share.name.toLowerCase()))
      .map((share) => server.smbShares.toView(share))
      .filter((view) => !['sysvol', 'netlogon'].includes(view.name.toLowerCase()))
      .map((view): SmbShareState => ({
        name: view.name, path: view.path, description: view.description, permissions: view.permissions, ...(view.encryptData ? { encryptData: true } : {}),
      }));
    return shares.length > 0 ? { smbShares: shares } : {};
  },
  restore(server, state) {
    for (const saved of state.smbShares ?? []) {
      server.smbShares.add(saved.name, saved.path, {
        description: saved.description,
        permissions: new Map(saved.permissions.map((entry) => [entry.principal, entry.access])),
        encryptData: saved.encryptData === true,
      });
    }
  },
};

const PERSISTERS: readonly RolePersister[] = [smbShares, exchange, dnsZones, dsDnsRecords, dhcpScopes, iisSites, adcsAuthority, npsPolicies, wsusDecisions];

export function captureWindowsServerRoles(server: WindowsServer, twin: WindowsServer): WindowsServerRolesState | undefined {
  const state = Object.assign({}, ...PERSISTERS.map((p) => p.capture(server, twin))) as WindowsServerRolesState;
  return Object.keys(state).length > 0 ? state : undefined;
}

export function restoreWindowsServerRoles(server: WindowsServer, state: WindowsServerRolesState): void {
  for (const persister of PERSISTERS) persister.restore(server, state);
}
