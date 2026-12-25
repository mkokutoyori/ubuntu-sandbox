import { hostNowDate } from '../time/OracleHostClock';

export type NetworkPrivilege = 'connect' | 'resolve' | 'http' | 'http_proxy' | 'smtp' | 'jdwp' | 'use_client_certificates' | 'use_passwords';

export const NETWORK_PRIVILEGES: readonly NetworkPrivilege[] = ['connect', 'resolve', 'http', 'http_proxy', 'smtp', 'jdwp', 'use_client_certificates', 'use_passwords'];

export interface AclEntry {
  readonly principal: string;
  readonly privilege: NetworkPrivilege;
  readonly granted: boolean;
  readonly startDate: Date | null;
  readonly endDate: Date | null;
}

export interface NamedAcl {
  readonly name: string;
  readonly description: string;
  readonly owner: string;
  readonly id: string;
  entries: AclEntry[];
}

export interface HostAssignment {
  readonly host: string;
  readonly lowerPort: number | null;
  readonly upperPort: number | null;
  aclName: string;
}

export interface HostAce {
  readonly host: string;
  readonly lowerPort: number | null;
  readonly upperPort: number | null;
  readonly aceOrder: number;
  readonly entry: AclEntry;
}

export type NetworkAclFault = 'ACL_NOT_FOUND' | 'ACL_EXISTS' | 'INVALID_PRIVILEGE' | 'INVALID_HOST_OR_PORT' | 'NOT_REVOKABLE';

export class NetworkAclError extends Error {
  constructor(readonly fault: NetworkAclFault, readonly aclName: string = '') {
    super(fault);
  }
}

export const ACL_FOLDER = '/sys/acls/';

const HOST_PATTERN = /^(?:\*|(?:\*\.)?[^*\s]+|(?:\d{1,3}\.){1,3}\*)$/;

const SHIPPED_ACLS: readonly { readonly name: string; readonly id: string; readonly host: string; readonly resolvers: readonly string[] }[] = [
  { name: `${ACL_FOLDER}oracle-sysman-ocm-Resolve-Access.xml`, id: '0000000080002760', host: 'localhost', resolvers: ['ORACLE_OCM'] },
  { name: 'NETWORK_ACL_86B64B66DF95012EE053F706E80A06B7', id: '0000000080002724', host: '*', resolvers: ['GSMADMIN_INTERNAL', 'GGSYS'] },
];

const covers = (pattern: string, host: string): boolean => pattern === host || pattern === '*'
  || (pattern.startsWith('*.') && host.endsWith(pattern.slice(1)))
  || (pattern.endsWith('.*') && /^[\d.]+$/.test(host) && host.startsWith(pattern.slice(0, -1)));

export class NetworkAclManager {
  private acls: NamedAcl[] = [];
  private assignments: HostAssignment[] = [];
  private sequence = 0x617bb21f;

  constructor(seedDefaults: boolean = true) {
    if (seedDefaults) this.seedDefaults();
  }

  private seedDefaults(): void {
    for (const { name, id, host, resolvers } of SHIPPED_ACLS) {
      this.acls.push({ name, description: '', owner: 'SYS', id, entries: resolvers.map(principal => ({ principal, privilege: 'resolve', granted: true, startDate: null, endDate: null })) });
      this.assignments.push({ host, lowerPort: null, upperPort: null, aclName: name });
    }
  }

  private hostOf(value: string): string {
    const host = value.trim().toLowerCase();
    if (!HOST_PATTERN.test(host)) throw new NetworkAclError('INVALID_HOST_OR_PORT');
    return host;
  }

  private refuseOverlap(host: string, lower: number | null, upper: number | null): void {
    if (lower === null || upper === null) return;
    const overlaps = this.assignments.some(a => a.host === host && a.lowerPort !== null && a.upperPort !== null && lower <= a.upperPort && a.lowerPort <= upper);
    if (overlaps) throw new NetworkAclError('INVALID_HOST_OR_PORT');
  }

  qualify(name: string): string {
    return name.startsWith('/') ? name : `${ACL_FOLDER}${name}`;
  }

  requireAcl(name: string): NamedAcl {
    const acl = this.acls.find(a => a.name === this.qualify(name) || a.name === name);
    if (!acl) throw new NetworkAclError('ACL_NOT_FOUND', this.qualify(name));
    return acl;
  }

  private privilegeOf(value: string): NetworkPrivilege {
    const privilege = value.trim() as NetworkPrivilege;
    if (!NETWORK_PRIVILEGES.includes(privilege)) throw new NetworkAclError('INVALID_PRIVILEGE');
    return privilege;
  }

  private portsOf(lower: number | null, upper: number | null): { lower: number | null; upper: number | null } {
    const lo = lower;
    const up = upper ?? lower;
    if (lo !== null && (lo < 0 || lo > 65535 || (up !== null && (up < lo || up > 65535)))) throw new NetworkAclError('INVALID_HOST_OR_PORT');
    if (lo === null && up !== null) throw new NetworkAclError('INVALID_HOST_OR_PORT');
    return { lower: lo, upper: up };
  }

  private same(a: HostAssignment, host: string, lower: number | null, upper: number | null): boolean {
    return a.host === host && a.lowerPort === lower && a.upperPort === upper;
  }

  private entryOf(principal: string, privilege: string, granted: boolean, start: Date | null, end: Date | null): AclEntry {
    return { principal: principal.toUpperCase(), privilege: this.privilegeOf(privilege), granted, startDate: start, endDate: end };
  }

  generatedName(): string {
    const serial = (this.sequence++).toString(16).toUpperCase().padStart(8, '0');
    return `NETWORK_ACL_${serial}40CB26AEE063020011ACF21B`;
  }

  createAcl(name: string, description: string, principal: string, granted: boolean, privilege: string, start: Date | null, end: Date | null): void {
    const qualified = this.qualify(name);
    if (this.acls.some(a => a.name === qualified)) throw new NetworkAclError('ACL_EXISTS', qualified);
    const entry = this.entryOf(principal, privilege, granted, start, end);
    this.acls.push({ name: qualified, description, owner: 'SYS', id: this.nextId(), entries: [entry] });
  }

  private nextId(): string {
    return (this.sequence++).toString(16).toUpperCase().padStart(16, '0');
  }

  dropAcl(name: string): void {
    const acl = this.requireAcl(name);
    this.assignments = this.assignments.filter(a => a.aclName !== acl.name);
    this.acls = this.acls.filter(a => a !== acl);
  }

  assignAcl(name: string, host: string, lowerPort: number | null, upperPort: number | null): void {
    const acl = this.requireAcl(name);
    const h = this.hostOf(host);
    const { lower, upper } = this.portsOf(lowerPort, upperPort);
    if (acl.entries.some(e => e.privilege === 'resolve') && lower !== null) throw new NetworkAclError('INVALID_HOST_OR_PORT');
    const existing = this.assignments.find(a => this.same(a, h, lower, upper));
    if (!existing) this.refuseOverlap(h, lower, upper);
    if (existing) existing.aclName = acl.name;
    else this.assignments.push({ host: h, lowerPort: lower, upperPort: upper, aclName: acl.name });
  }

  unassignAcl(name: string | null, host: string | null, lowerPort: number | null, upperPort: number | null): void {
    const aclName = name === null ? null : this.requireAcl(name).name;
    const h = host === null ? null : host.trim().toLowerCase();
    const { lower, upper } = this.portsOf(lowerPort, upperPort);
    this.assignments = this.assignments.filter(a => {
      if (aclName !== null && a.aclName !== aclName) return true;
      if (h !== null && (a.host !== h || a.lowerPort !== lower || a.upperPort !== upper)) return true;
      return false;
    });
  }

  addPrivilege(name: string, principal: string, granted: boolean, privilege: string, start: Date | null, end: Date | null): void {
    const acl = this.requireAcl(name);
    const entry = this.entryOf(principal, privilege, granted, start, end);
    acl.entries = acl.entries.filter(e => !(e.principal === entry.principal && e.privilege === entry.privilege));
    acl.entries.push(entry);
  }

  deletePrivilege(name: string, principal: string, granted: boolean | null, privilege: string | null): void {
    const acl = this.requireAcl(name);
    const p = principal.toUpperCase();
    const wanted = privilege === null ? null : this.privilegeOf(privilege);
    acl.entries = acl.entries.filter(e => !(e.principal === p && (wanted === null || e.privilege === wanted) && (granted === null || e.granted === granted)));
  }

  checkPrivilege(name: string, user: string, privilege: string): 1 | 0 | null {
    const acl = this.requireAcl(name);
    const wanted = this.privilegeOf(privilege);
    const entry = acl.entries.find(e => e.principal === user.toUpperCase() && e.privilege === wanted);
    return entry ? (entry.granted ? 1 : 0) : null;
  }

  appendHostAce(host: string, lowerPort: number | null, upperPort: number | null, entries: readonly { principal: string; privileges: readonly string[]; granted: boolean; start: Date | null; end: Date | null }[], reservedName?: string): void {
    const h = this.hostOf(host);
    const { lower, upper } = this.portsOf(lowerPort, upperPort);
    const built = entries.flatMap(e => e.privileges.map(p => this.entryOf(e.principal, p, e.granted, e.start, e.end)));
    if (lower !== null && built.some(e => e.privilege === 'resolve')) throw new NetworkAclError('INVALID_HOST_OR_PORT');
    let assignment = this.assignments.find(a => this.same(a, h, lower, upper));
    if (!assignment) {
      this.refuseOverlap(h, lower, upper);
      const name = reservedName ?? this.generatedName();
      this.acls.push({ name, description: '', owner: 'SYS', id: this.nextId(), entries: [] });
      assignment = { host: h, lowerPort: lower, upperPort: upper, aclName: name };
      this.assignments.push(assignment);
    }
    const acl = this.requireAcl(assignment.aclName);
    for (const entry of built) {
      if (!acl.entries.some(e => e.principal === entry.principal && e.privilege === entry.privilege && e.granted === entry.granted)) acl.entries.push(entry);
    }
  }

  hasHostEntry(host: string, lowerPort: number | null, upperPort: number | null): boolean {
    const { lower, upper } = this.portsOf(lowerPort, upperPort);
    return this.assignments.some(a => this.same(a, host.trim().toLowerCase(), lower, upper));
  }

  removeHostAce(host: string, lowerPort: number | null, upperPort: number | null, principal: string, privileges: readonly string[], granted: boolean, removeEmptyAcl: boolean): void {
    const h = host.trim().toLowerCase();
    const { lower, upper } = this.portsOf(lowerPort, upperPort);
    const assignment = this.assignments.find(a => this.same(a, h, lower, upper));
    if (!assignment) throw new NetworkAclError('NOT_REVOKABLE');
    const acl = this.requireAcl(assignment.aclName);
    const p = principal.toUpperCase();
    const wanted = privileges.map(x => this.privilegeOf(x));
    const before = acl.entries.length;
    acl.entries = acl.entries.filter(e => !(e.principal === p && e.granted === granted && wanted.includes(e.privilege)));
    if (acl.entries.length === before) throw new NetworkAclError('NOT_REVOKABLE');
    if (removeEmptyAcl && acl.entries.length === 0) this.dropAcl(acl.name);
  }

  removePrincipal(principal: string): void {
    const p = principal.toUpperCase();
    for (const acl of this.acls) acl.entries = acl.entries.filter(e => e.principal !== p);
  }

  getAcls(): readonly NamedAcl[] { return this.acls; }

  getAssignments(): readonly HostAssignment[] { return this.assignments; }

  getAssignedAcls(): readonly NamedAcl[] {
    const names = new Set(this.assignments.map(a => a.aclName));
    return this.acls.filter(a => names.has(a.name));
  }

  getHostAces(): HostAce[] {
    const out: HostAce[] = [];
    for (const assignment of this.assignments) {
      const acl = this.acls.find(a => a.name === assignment.aclName);
      (acl?.entries ?? []).forEach((entry, index) => out.push({ host: assignment.host, lowerPort: assignment.lowerPort, upperPort: assignment.upperPort, aceOrder: index + 1, entry }));
    }
    return out;
  }

  isAllowed(user: string, roles: readonly string[], host: string, port: number | null, privileges: readonly NetworkPrivilege[]): boolean {
    const principals = new Set([user.toUpperCase(), 'PUBLIC', ...roles.map(r => r.toUpperCase())]);
    const now = hostNowDate().getTime();
    const h = host.toLowerCase();
    const candidates = this.assignments
      .filter(a => covers(a.host, h))
      .filter(a => port === null ? a.lowerPort === null : a.lowerPort === null || (port >= a.lowerPort && port <= (a.upperPort ?? a.lowerPort)))
      .sort((x, y) => Number(y.host === h) - Number(x.host === h) || y.host.length - x.host.length || Number(y.lowerPort !== null) - Number(x.lowerPort !== null));
    for (const assignment of candidates) {
      const acl = this.acls.find(a => a.name === assignment.aclName);
      const deciding = acl?.entries.find(e => principals.has(e.principal) && privileges.includes(e.privilege)
        && (e.startDate === null || e.startDate.getTime() <= now) && (e.endDate === null || e.endDate.getTime() >= now));
      if (deciding !== undefined) return deciding.granted;
    }
    return false;
  }
}
