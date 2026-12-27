import type { DirectoryTree } from './ldap/DirectoryTree';
import { formatDN, parseDN, type DistinguishedName } from './ldap/LdapDN';

export interface RidPool { readonly first: number; readonly last: number }

export interface RidPoolRequest {
  readonly controller: string;
  readonly currentPool: RidPool | null;
}

export interface RidMasterLink {
  requestPool(master: string, request: RidPoolRequest): RidPool | null;
  poolExhausted(): void;
}

export interface RidDirectory {
  readonly tree: DirectoryTree;
  masterName(): string;
  controllerDn(name: string): DistinguishedName;
  issuedRids(): number[];
  objectGuid(seed: string): string;
}

const RID_BLOCK_SIZE = 500;
const FIRST_POOL_RID = 1100;
const FIRST_UNPOOLED_RID = 1000;
const LAST_DOMAIN_RID = 2 ** 30 - 1;
const PREFETCH_CONSUMPTION = 0.8;
const HIGH_PART = 32n;
const LOW_PART_MASK = 0xffffffffn;

const AVAILABLE_POOL = 'rIDAvailablePool';
const ALLOCATION_POOL = 'rIDAllocationPool';
const PREVIOUS_POOL = 'rIDPreviousAllocationPool';
const NEXT_RID = 'rIDNextRID';

export function encodeRidPool(pool: RidPool): string {
  return ((BigInt(pool.last) << HIGH_PART) | BigInt(pool.first)).toString();
}

export function decodeRidPool(text: string | undefined): RidPool | null {
  if (text === undefined || !/^\d+$/.test(text)) return null;
  const packed = BigInt(text);
  const pool = { first: Number(packed & LOW_PART_MASK), last: Number(packed >> HIGH_PART) };
  return pool.last === 0 ? null : pool;
}

export function ridManagerDn(rootDn: DistinguishedName): DistinguishedName {
  return [...parseDN('CN=RID Manager$,CN=System'), ...rootDn];
}

export function ridSetDn(controllerDn: DistinguishedName): DistinguishedName {
  return [...parseDN('CN=RID Set'), ...controllerDn];
}

const samePool = (a: RidPool | null, b: RidPool | null): boolean => a?.first === b?.first && a?.last === b?.last;
const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export class RidAllocator {
  private unpooledRid = FIRST_UNPOOLED_RID;
  private controller: string | null = null;
  private link: RidMasterLink | null = null;

  constructor(private readonly directory: RidDirectory) {}

  connect(link: RidMasterLink): void { this.link = link; }

  serve(controller: string): void { this.controller = controller; }

  seedManager(): void {
    this.directory.tree.addEntry(this.managerDn(), {
      objectClass: ['top', 'rIDManager'], cn: ['RID Manager$'], objectGUID: [this.directory.objectGuid('RID Manager$')],
      [AVAILABLE_POOL]: [encodeRidPool({ first: FIRST_POOL_RID, last: LAST_DOMAIN_RID })],
    });
  }

  takeRid(): number | null {
    if (this.controller === null) return this.unpooledRid++;
    if (this.unusedInCurrentPool() === null && !this.openPrefetchedPool() && !(this.requestPool() && this.openPrefetchedPool())) {
      this.link?.poolExhausted();
      return null;
    }
    const rid = this.unusedInCurrentPool()!;
    this.recordNext(rid + 1);
    this.prefetchWhenConsumed(rid);
    return rid;
  }

  obtainFirstPool(): RidPool | null {
    return this.controller === null ? null : this.poolFromMaster(null);
  }

  openFirstPool(pool: RidPool, next: number): void {
    this.recordAllocation(pool);
    this.openPool(pool, next);
  }

  firstUnissued(pool: RidPool): number {
    return Math.max(pool.first, ...this.directory.issuedRids().filter((rid) => rid >= pool.first && rid <= pool.last).map((rid) => rid + 1));
  }

  isMaster(): boolean {
    const master = this.directory.masterName();
    return master === '' || (this.controller !== null && sameName(master, this.controller));
  }

  grantPool(request: RidPoolRequest): RidPool | null {
    if (!this.isMaster()) return null;
    const recorded = this.poolOf(request.controller, ALLOCATION_POOL);
    if (recorded !== null && (request.currentPool?.last ?? 0) < recorded.last) return recorded;
    const available = this.availablePool();
    const last = (available?.first ?? 0) + RID_BLOCK_SIZE - 1;
    if (available === null || last > available.last) return null;
    const granted = { first: available.first, last };
    this.writeAvailable({ first: last + 1, last: available.last });
    if (this.directory.tree.getByDn(this.directory.controllerDn(request.controller)) !== null) {
      this.recordAllocation(granted, request.controller);
    }
    return granted;
  }

  adoptUnrecordedPosition(savedNextRid: number, controllerRid: number): void {
    if (this.controller === null) return;
    const issued = this.directory.issuedRids();
    const next = Math.max(savedNextRid, controllerRid + 1, FIRST_POOL_RID);
    const pool = this.blockHolding(next);
    const reserved = this.blockHolding(Math.max(FIRST_POOL_RID, ...issued));
    const available = this.availablePool();
    const free = Math.max(available?.first ?? FIRST_POOL_RID, pool.last + 1, reserved.last + 1);
    const taken = this.heldByAnotherController(pool);
    const own = taken ? this.blockHolding(free) : pool;
    this.writeAvailable({ first: taken ? own.last + 1 : free, last: available?.last ?? LAST_DOMAIN_RID });
    this.openFirstPool(own, taken ? own.first : next);
  }

  private blockHolding(rid: number): RidPool {
    const first = rid - ((rid - FIRST_POOL_RID) % RID_BLOCK_SIZE);
    return { first, last: first + RID_BLOCK_SIZE - 1 };
  }

  private heldByAnotherController(pool: RidPool): boolean {
    const own = this.ownSetDn();
    return this.directory.tree.allDescendants(this.directory.tree.getRootDn())
      .filter((entry) => entry.attributes.has(ALLOCATION_POOL.toLowerCase()) && formatDN(entry.dn).toLowerCase() !== formatDN(own).toLowerCase())
      .some((entry) => decodeRidPool(entry.attributes.get(ALLOCATION_POOL.toLowerCase())?.[0])?.first === pool.first);
  }

  private requestPool(): boolean {
    const pool = this.poolFromMaster(this.poolOf(this.controller!, ALLOCATION_POOL));
    if (pool === null) return false;
    this.recordAllocation(pool);
    return true;
  }

  private poolFromMaster(currentPool: RidPool | null): RidPool | null {
    const request = { controller: this.controller!, currentPool };
    return this.isMaster() ? this.grantPool(request) : this.link?.requestPool(this.directory.masterName(), request) ?? null;
  }

  private prefetchWhenConsumed(rid: number): void {
    const current = this.poolOf(this.controller!, PREVIOUS_POOL)!;
    const consumed = (rid - current.first + 1) / (current.last - current.first + 1);
    if (consumed >= PREFETCH_CONSUMPTION && samePool(current, this.poolOf(this.controller!, ALLOCATION_POOL))) this.requestPool();
  }

  private openPrefetchedPool(): boolean {
    const pool = this.poolOf(this.controller!, ALLOCATION_POOL);
    if (pool === null || samePool(pool, this.poolOf(this.controller!, PREVIOUS_POOL))) return false;
    this.openPool(pool, this.firstUnissued(pool));
    return true;
  }

  private openPool(pool: RidPool, next: number): void {
    this.directory.tree.recordLocally(this.ownSetDn(), PREVIOUS_POOL, encodeRidPool(pool));
    this.recordNext(next);
  }

  private recordNext(next: number): void {
    this.directory.tree.recordLocally(this.ownSetDn(), NEXT_RID, String(next));
  }

  private unusedInCurrentPool(): number | null {
    const pool = this.poolOf(this.controller!, PREVIOUS_POOL);
    const next = Number(this.directory.tree.getByDn(this.ownSetDn())?.attributes.get(NEXT_RID.toLowerCase())?.[0]);
    return pool !== null && next >= pool.first && next <= pool.last ? next : null;
  }

  private poolOf(controller: string, attribute: string): RidPool | null {
    const set = this.directory.tree.getByDn(ridSetDn(this.directory.controllerDn(controller)));
    return decodeRidPool(set?.attributes.get(attribute.toLowerCase())?.[0]);
  }

  private availablePool(): RidPool | null {
    return decodeRidPool(this.directory.tree.getByDn(this.managerDn())?.attributes.get(AVAILABLE_POOL.toLowerCase())?.[0]);
  }

  private writeAvailable(pool: RidPool): void {
    this.directory.tree.modifyEntry(this.managerDn(), [{ op: 'replace', type: AVAILABLE_POOL, values: [encodeRidPool(pool)] }]);
  }

  private recordAllocation(pool: RidPool, controller: string = this.controller!): void {
    if (samePool(pool, this.poolOf(controller, ALLOCATION_POOL))) return;
    const dn = ridSetDn(this.directory.controllerDn(controller));
    if (this.directory.tree.getByDn(dn) !== null) {
      this.directory.tree.modifyEntry(dn, [{ op: 'replace', type: ALLOCATION_POOL, values: [encodeRidPool(pool)] }]);
      return;
    }
    this.directory.tree.addEntry(dn, {
      objectClass: ['top', 'rIDSet'], cn: ['RID Set'], objectGUID: [this.directory.objectGuid(`RID Set ${controller}`)],
      [ALLOCATION_POOL]: [encodeRidPool(pool)],
    });
    this.directory.tree.modifyEntry(this.directory.controllerDn(controller), [{ op: 'replace', type: 'rIDSetReferences', values: [formatDN(dn)] }]);
  }

  private ownSetDn(): DistinguishedName {
    return ridSetDn(this.directory.controllerDn(this.controller!));
  }

  private managerDn(): DistinguishedName { return ridManagerDn(this.directory.tree.getRootDn()); }
}
